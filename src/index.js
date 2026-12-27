// 爐石猜卡多人版 — Cloudflare Workers + Durable Objects
// 一房一個 Durable Object：房間狀態強一致、單一寫入者，不會多人同時作答互相覆蓋；
// Alarm 負責離線自動公布與公布後自動下一題，不依賴任何人的輪詢。
// 靜態前端由 Workers Assets 供應（public/），/api/* 進 Worker。
import { TYPES, MAX_PLAYERS, SYNC_MS, REVEAL_MS, AFK_MS, buildDeckAsync } from './game.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map(b => CODE_CHARS[b % CODE_CHARS.length]).join('');
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
const now = () => Date.now();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // 卡圖同源代理：只允許固定格式的卡 ID，轉抓 art.hearthstonejson.com 並加 Cache
    const imgMatch = url.pathname.match(/^\/img\/([A-Za-z0-9_]+)\.png$/);
    if (imgMatch) {
      const cache = caches.default;
      const cacheKey = new Request(url.toString(), request);
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
      let upstream;
      try { upstream = await fetch(`https://art.hearthstonejson.com/v1/render/latest/zhTW/512x/${imgMatch[1]}.png`); }
      catch { return new Response('card image upstream error', { status: 502 }); }
      if (!upstream.ok) return new Response('card image not found', { status: 404 });
      const res = new Response(upstream.body, { headers: {
        'Content-Type': upstream.headers.get('Content-Type') || 'image/png',
        'Cache-Control': 'public, max-age=604800, immutable',
        'Access-Control-Allow-Origin': '*'
      }});
      await cache.put(cacheKey, res.clone());
      return res;
    }
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    let body = {};
    try { body = await request.json(); } catch {}
    const action = url.pathname.slice(5);

    if (action === 'createRoom') {
      for (let i = 0; i < 8; i++) {
        const code = newCode();
        const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
        const r = await stub.fetch('https://room/init', { method: 'POST', body: JSON.stringify({ code, nickname: body.nickname }) });
        const data = await r.json();
        if (data.ok) return json(data);
      }
      return json({ ok: false, error: '開房失敗，請再試一次' });
    }

    const code = String(body.code || '').toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) return json(action === 'getRoom' ? { found: false } : { ok: false, error: '房號格式不對' });
    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));

    if (action === 'startGame') {
      // 先讓房間驗證房主並回傳設定，Worker 抓卡表出題，再把整副題交回房間
      const prep = await (await stub.fetch('https://room/prepareStart', { method: 'POST', body: JSON.stringify(body) })).json();
      if (!prep.ok) return json(prep);
      const deck = await buildDeckAsync(prep.types, prep.questionCount);
      const r = await stub.fetch('https://room/startWithDeck', { method: 'POST', body: JSON.stringify({ ...body, deck }) });
      return json(await r.json());
    }
    const r = await stub.fetch('https://room/' + action, { method: 'POST', body: JSON.stringify(body) });
    return json(await r.json());
  }
};

export class Room {
  constructor(state) { this.state = state; this.room = null; }
  async load() {
    if (!this.room) this.room = (await this.state.storage.get('room')) || null;
    return this.room;
  }
  async save() { await this.state.storage.put('room', this.room); await this.schedule(); }
  async schedule() {
    const r = this.room; if (!r) return;
    let at = null;
    if (r.status === 'playing') at = Math.max(r.questionStartedAt + AFK_MS, now() + 1000);
    else if (r.status === 'revealed') at = r.revealEndsAt;
    if (at) await this.state.storage.setAlarm(at); else await this.state.storage.deleteAlarm();
  }
  async alarm() {
    const r = await this.load(); if (!r) return;
    this.maybeAdvance();
    // 離線判定可能還沒到（有人 lastSeen 較新）：排下一次檢查
    if (r.status === 'playing') {
      const unanswered = Object.values(r.players).filter(p => !r.answers[`${r.currentIdx}:${p.id}`]);
      if (unanswered.length) await this.state.storage.setAlarm(Math.max(...unanswered.map(p => p.lastSeen)) + AFK_MS);
    }
    await this.save();
  }
  maybeAdvance() {
    const r = this.room;
    if (r.status === 'playing') {
      const q = r.deck[r.currentIdx]; if (!q) return;
      const players = Object.values(r.players);
      const allAnswered = players.length && players.every(p => r.answers[`${r.currentIdx}:${p.id}`]);
      const afk = now() - r.questionStartedAt >= AFK_MS &&
        players.filter(p => !r.answers[`${r.currentIdx}:${p.id}`]).every(p => now() - p.lastSeen >= AFK_MS);
      if (allAnswered || afk) this.reveal();
    } else if (r.status === 'revealed' && now() >= r.revealEndsAt) {
      if (r.currentIdx + 1 >= r.deck.length) r.status = 'finished';
      else { r.currentIdx++; r.status = 'playing'; r.questionStartedAt = now() + SYNC_MS; }
    }
  }
  reveal() {
    const r = this.room, q = r.deck[r.currentIdx];
    for (const p of Object.values(r.players)) {
      const a = r.answers[`${r.currentIdx}:${p.id}`];
      if (a && a.choice === q.answerIdx) {
        const elapsed = Math.max(0, a.at - r.questionStartedAt);
        const speed = elapsed <= 2500 ? 50 : elapsed >= 25000 ? 0 : Math.round(50 * Math.sqrt(1 - (elapsed - 2500) / 22500));
        const streakBonus = Math.min(30, (p.streak || 0) * 10);
        a.speed = speed; a.streakBonus = streakBonus; a.points = 100 + speed + streakBonus;
        p.score += a.points; p.correctCount++; p.streak = (p.streak || 0) + 1;
      } else { if (a) { a.points = 0; a.speed = 0; a.streakBonus = 0; } p.streak = 0; }
    }
    r.status = 'revealed'; r.revealEndsAt = now() + REVEAL_MS;
  }
  publicRoom(me) {
    const r = this.room, q = r.deck[r.currentIdx];
    const revealed = r.status === 'revealed' || r.status === 'finished';
    return {
      code: r.code, status: r.status, maxPlayers: MAX_PLAYERS, serverNow: now(),
      types: r.types, questionCount: r.questionCount, currentIdx: r.currentIdx,
      totalQuestions: r.deck.length || r.questionCount,
      me: me ? { id: me.id, nickname: me.nickname, isHost: me.id === r.hostId } : null,
      players: Object.values(r.players).sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt).map(p => ({
        id: p.id, nickname: p.nickname, isHost: p.id === r.hostId, isMe: !!me && p.id === me.id,
        score: p.score, correctCount: p.correctCount,
        answeredCurrent: !!r.answers[`${r.currentIdx}:${p.id}`]
      })),
      // 公布前絕不送 answerIdx / fact
      question: (r.status === 'playing' || r.status === 'revealed') && q ? {
        idx: r.currentIdx, type: q.type, label: q.label, kind: q.kind, q: q.q, options: q.options,
        images: q.images || [], banner: q.type === 'taiwan' ? '台灣實況圈梗時間！' : '看清楚這張卡！'
      } : null,
      questionStartedAt: r.questionStartedAt, revealEndsAt: r.revealEndsAt,
      myChoice: me && r.answers[`${r.currentIdx}:${me.id}`] ? r.answers[`${r.currentIdx}:${me.id}`].choice : null,
      reveal: revealed && q ? {
        answerIdx: q.answerIdx, fact: q.fact || '',
        results: Object.values(r.players).map(p => {
          const a = r.answers[`${r.currentIdx}:${p.id}`];
          return { id: p.id, nickname: p.nickname, choice: a ? a.choice : null, points: a ? a.points : 0, speed: a ? a.speed : 0, streak: a ? a.streakBonus : 0 };
        })
      } : null
    };
  }
  async fetch(request) {
    const action = new URL(request.url).pathname.slice(1);
    let body = {}; try { body = await request.json(); } catch {}
    const r = await this.load();

    if (action === 'init') {
      if (r) return json({ ok: false, error: 'code taken' });
      const p = { id: 1, nickname: String(body.nickname || '房主').slice(0, 12), token: crypto.randomUUID(), resumeToken: crypto.randomUUID(), score: 0, correctCount: 0, streak: 0, joinedAt: now(), lastSeen: now() };
      this.room = { code: body.code, hostId: 1, status: 'lobby', types: TYPES, questionCount: 10, deck: [], currentIdx: 0, players: { 1: p }, answers: {}, questionStartedAt: 0, revealEndsAt: 0, createdAt: now(), nextId: 2 };
      await this.save();
      return json({ ok: true, code: body.code, playerId: 1, token: p.token, resumeToken: p.resumeToken });
    }
    if (!r) return json(action === 'getRoom' ? { found: false } : { ok: false, error: '找不到這個房間' });
    const me = body.token ? Object.values(r.players).find(p => p.token === body.token) : null;
    if (me) me.lastSeen = now();

    switch (action) {
      case 'joinRoom': {
        const nick = String(body.nickname || '玩家').slice(0, 12);
        const existing = Object.values(r.players).find(p => p.nickname === nick);
        if (existing) {
          if (body.resumeToken && body.resumeToken === existing.resumeToken) {
            existing.lastSeen = now(); await this.save();
            return json({ ok: true, code: r.code, playerId: existing.id, token: existing.token, resumeToken: existing.resumeToken, resumed: true });
          }
          return json({ ok: false, error: '這個暱稱已在房間裡（換個暱稱，或用原本的裝置回來）' });
        }
        if (Object.keys(r.players).length >= MAX_PLAYERS) return json({ ok: false, error: `房間人數已滿（${MAX_PLAYERS}/${MAX_PLAYERS} 人）` });
        const p = { id: r.nextId++, nickname: nick, token: crypto.randomUUID(), resumeToken: crypto.randomUUID(), score: 0, correctCount: 0, streak: 0, joinedAt: now(), lastSeen: now() };
        r.players[p.id] = p; await this.save();
        return json({ ok: true, code: r.code, playerId: p.id, token: p.token, resumeToken: p.resumeToken });
      }
      case 'getRoom': this.maybeAdvance(); await this.save(); return json({ found: true, ...this.publicRoom(me) });
      case 'updateSettings': {
        if (!me || me.id !== r.hostId || r.status !== 'lobby') return json({ ok: false, error: '只有房主能在大廳改設定' });
        if (Array.isArray(body.types) && body.types.length) r.types = body.types.filter(t => TYPES.includes(t));
        if (body.questionCount) r.questionCount = Math.min(100, Math.max(1, body.questionCount | 0));
        await this.save(); return json({ ok: true });
      }
      case 'prepareStart': {
        if (!me || me.id !== r.hostId) return json({ ok: false, error: '只有房主能開始' });
        return json({ ok: true, types: r.types, questionCount: r.questionCount });
      }
      case 'startWithDeck': {
        if (!me || me.id !== r.hostId) return json({ ok: false, error: '只有房主能開始' });
        for (const p of Object.values(r.players)) { p.score = 0; p.correctCount = 0; p.streak = 0; }
        r.answers = {}; r.deck = body.deck; r.currentIdx = 0; r.status = 'playing'; r.questionStartedAt = now() + SYNC_MS;
        await this.save(); return json({ ok: true });
      }
      case 'submitAnswer': {
        if (!me) return json({ ok: false, error: '不在房間裡' });
        if (r.status !== 'playing' || body.questionIdx !== r.currentIdx) return json({ ok: false, error: '這題已結束' });
        if (now() < r.questionStartedAt) return json({ ok: false, error: '題目準備中' });
        const key = `${r.currentIdx}:${me.id}`;
        if (r.answers[key]) return json({ ok: false, error: '已作答' });
        r.answers[key] = { choice: body.choiceIdx | 0, at: now(), points: 0, speed: 0, streakBonus: 0 };
        this.maybeAdvance(); await this.save(); return json({ ok: true });
      }
      case 'backToLobby': {
        if (!me || me.id !== r.hostId) return json({ ok: false, error: '只有房主能回大廳' });
        r.status = 'lobby'; r.deck = []; r.currentIdx = 0; r.answers = {};
        for (const p of Object.values(r.players)) { p.score = 0; p.correctCount = 0; p.streak = 0; }
        await this.save(); return json({ ok: true });
      }
      case 'leaveRoom': {
        if (me) {
          delete r.players[me.id];
          if (Object.keys(r.players).length === 0) { this.room = null; await this.state.storage.deleteAll(); return json({ ok: true }); }
          if (r.hostId === me.id) r.hostId = Object.values(r.players).sort((a, b) => a.joinedAt - b.joinedAt)[0].id;
          this.maybeAdvance(); await this.save();
        }
        return json({ ok: true });
      }
      default: return json({ ok: false, error: 'unknown api' }, 404);
    }
  }
}
