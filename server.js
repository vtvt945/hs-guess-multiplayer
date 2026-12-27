// 爐石猜卡多人版 — 單一 Node 服務（零依賴）
// 房間狀態存記憶體：適合免費部署朋友同樂；服務重啟房間會清空（見 README）。
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const BANK = require('./data/questions.json');

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 20, SYNC_MS = 2000, REVEAL_MS = 10000, AFK_MS = 30000;
const TYPES = ['race','racecard','set','setcard','art','artcard','effect','nameeffect','stats','statcard','cost','odd','trivia','taiwan'];
const TYPE_LABEL = {race:'猜種族',racecard:'種族猜卡',set:'猜卡包',setcard:'卡包猜卡',art:'看原畫猜卡',artcard:'卡名猜原畫',effect:'效果猜卡名',nameeffect:'卡名猜效果',stats:'看圖猜身材',statcard:'費用身材猜卡',cost:'猜費用',odd:'哪張不合群',trivia:'冷知識',taiwan:'台灣實況圈梗'};
const RACE = {MURLOC:'魚人',DEMON:'惡魔',BEAST:'野獸',DRAGON:'龍',MECH:'機械',PIRATE:'海盜',TOTEM:'圖騰',ELEMENTAL:'元素',QUILBOAR:'野豬人',NAGA:'納迦',UNDEAD:'不死族',DRAENEI:'德萊尼',ALL:'全部'};
const SET_NAME = {EXPERT1:'經典',GVG:'哥哥打地精',TGT:'銀白聯賽',LOE:'探險者協會',OG:'古神碎碎念',KARA:'卡拉贊',GANGS:'黑街英雄',UNGORO:'安戈洛歷險記',ICECROWN:'冰封王座',LOOTAPALOOZA:'狗頭人與地下世界',GILNEAS:'女巫森林',BOOMSDAY:'爆爆計畫',TROLL:'拉斯塔哈大混戰',DALARAN:'暗影崛起',ULDUM:'奧丹姆守護者',DRAGONS:'降臨！遠古巨龍',BLACK_TEMPLE:'外域之燼',SCHOLOMANCE:'通靈學院',DARKMOON_FAIRE:'暗月馬戲團',THE_BARRENS:'貧瘠之地',STORMWIND:'暴風城',ALTERAC_VALLEY:'奧特蘭克山谷',THE_SUNKEN_CITY:'沉沒之城',REVENDRETH:'納斯利亞堡懸案',RETURN_OF_THE_LICH_KING:'巫妖王的進軍',PATH_OF_ARTHAS:'阿薩斯之路',BATTLE_OF_THE_BANDS:'傳說音樂節',TITANS:'泰坦諸神',WILD_WEST:'決戰荒蕪之地',WHIZBANGS_WORKSHOP:'威茲邦的工作坊',ISLAND_VACATION:'天堂島',SPACE:'星外暗界',EMERALD_DREAM:'翡翠夢境',THE_LOST_CITY:'失落之城',NAXX:'納克薩瑪斯',BRM:'黑石山',CORE:'核心',VANILLA:'經典原版'};

// ---- 卡牌資料：啟動時抓 HearthstoneJSON zhTW collectible，失敗用內建備援 ----
let CARDS = [];
const FALLBACK = [
 ['炎爆術',10,null,null,'EXPERT1','MAGE','SPELL','造成10點傷害。','EX1_279'],['火球術',4,null,null,'EXPERT1','MAGE','SPELL','造成6點傷害。','EX1_277'],
 ['寒冰箭',2,null,null,'EXPERT1','MAGE','SPELL','造成3點傷害並凍結。','CS2_024'],['暴風雪',6,null,null,'EXPERT1','MAGE','SPELL','對所有敵方隨從造成2點傷害並凍結。','CS2_028'],
 ['死亡之翼',10,12,12,'EXPERT1','NEUTRAL','MINION','戰吼：消滅所有其他隨從並棄掉你的手牌。','NEW1_030','DRAGON'],
 ['拉格納羅斯',8,8,8,'EXPERT1','NEUTRAL','MINION','無法攻擊。回合結束隨機造成8點傷害。','EX1_298','ELEMENTAL'],
 ['魚人襲擊者',1,2,1,'EXPERT1','NEUTRAL','MINION','','EX1_506','MURLOC'],['藍腮戰士',2,2,1,'EXPERT1','NEUTRAL','MINION','衝鋒。','EX1_507','MURLOC'],
 ['虛空行者',1,1,3,'EXPERT1','WARLOCK','MINION','嘲諷。','CS2_065','DEMON'],['末日守衛',5,5,7,'EXPERT1','WARLOCK','MINION','衝鋒。戰吼：隨機棄掉兩張牌。','EX1_310','DEMON'],
 ['獅子王萊歐克',5,6,5,'EXPERT1','HUNTER','MINION','','EX1_017','BEAST'],['草原犀牛',3,2,5,'EXPERT1','HUNTER','MINION','你的野獸獲得衝鋒。','EX1_178','BEAST'],
 ['海盜船長',3,3,3,'EXPERT1','NEUTRAL','MINION','','NEW1_018','PIRATE'],['南海船長',3,3,3,'EXPERT1','NEUTRAL','MINION','你的其他海盜獲得+1/+1。','NEW1_027','PIRATE'],
 ['機械雪人',4,4,5,'GVG','NEUTRAL','MINION','','GVG_068','MECH'],['載人飛天魔像',4,4,3,'GVG','NEUTRAL','MINION','亡語：隨機召喚一個2費隨從。','GVG_096','MECH'],
 ['尤格薩倫',10,7,5,'OG','NEUTRAL','MINION','戰吼：隨機施放法術。','OG_134'],['克蘇恩',10,6,6,'OG','NEUTRAL','MINION','戰吼：造成等同攻擊力的傷害。','OG_280'],
 ['書桌小鬼',1,1,3,'SCHOLOMANCE','WARLOCK','MINION','','SCH_147','DEMON'],['先知諾柏多',4,3,6,'SPACE','PRIEST','MINION','','GDB_450','DRAENEI'],
].map(a=>({name:a[0],cost:a[1],attack:a[2],health:a[3],set:a[4],cardClass:a[5],type:a[6],text:a[7],id:a[8],race:a[9]||null,rarity:'LEGENDARY'}));
async function loadCards(){
  try{
    const r = await fetch('https://api.hearthstonejson.com/v1/latest/zhTW/cards.collectible.json');
    if(!r.ok) throw new Error(r.status);
    const all = await r.json();
    CARDS = all.filter(c=>['MINION','SPELL','WEAPON','LOCATION','HERO'].includes(c.type) && c.name && !['HERO_SKINS','CORE'].includes(c.set));
    console.log('cards loaded', CARDS.length);
  }catch(e){ CARDS = FALLBACK; console.log('card fetch failed, fallback', CARDS.length, e.message); }
}
const img = c => `https://art.hearthstonejson.com/v1/render/latest/zhTW/512x/${c.id}.png`;
const rnd = a => a[Math.floor(Math.random()*a.length)];
const shuffle = a => { a=[...a]; for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a; };
function pickOptions(correct, pool, n=4){
  const opts=[correct]; for(const x of shuffle(pool)){ if(opts.length>=n)break; if(!opts.includes(x))opts.push(x); }
  const s=shuffle(opts); return {options:s, answerIdx:s.indexOf(correct)};
}
function quad(cards, correctCard, masks){ return {kind:'quad', images:cards.map(c=>({img:img(c),masks})), _correctName:correctCard.name}; }

// ---- 出題（14 題型）----
function makeQuestion(type, used){
  const minions = CARDS.filter(c=>c.type==='MINION');
  const withRace = minions.filter(c=>c.race && RACE[c.race]);
  const fresh = pool => { const f=pool.filter(c=>!used.has(c.name)); return f.length?f:pool; };
  const base = {type, label:TYPE_LABEL[type]};
  if(type==='trivia'||type==='taiwan'){
    if(type==='trivia' && Math.random()<0.45){ // 歷年環境
      const m=rnd(BANK.meta), others=shuffle(BANK.meta.filter(x=>x!==m));
      const mode=rnd(['era','deck','setyear']);
      if(mode==='era'){ const o=pickOptions(m.era, BANK.meta.map(x=>x.era)); return {...base,kind:'poster',q:`《${m.set}》是哪個年號的資料片？`,...o,fact:`${m.year} 年，代表牌組：${m.deck}（策展自歷年環境報告）`}; }
      if(mode==='deck'){ const o=pickOptions(m.deck, BANK.meta.map(x=>x.deck)); return {...base,kind:'poster',q:`《${m.set}》時期的代表牌組是？`,...o,fact:`${m.year} ${m.era}（策展自 Vicious Syndicate / Hearthstone Top Decks 等環境報告）`}; }
      const o=pickOptions(String(m.year), BANK.meta.map(x=>String(x.year))); return {...base,kind:'poster',q:`《${m.set}》是哪一年推出的？`,...o,fact:`${m.era}，代表牌組：${m.deck}`};
    }
    const pool=(type==='trivia'?BANK.trivia:BANK.memes).filter(x=>!used.has(x.q));
    const item=rnd(pool.length?pool:(type==='trivia'?BANK.trivia:BANK.memes)); used.add(item.q);
    const opts=shuffle(item.options.map((t,i)=>({t,ok:i===item.answer})));
    return {...base,kind:'poster',q:item.q,options:opts.map(o=>o.t),answerIdx:opts.findIndex(o=>o.ok),fact:item.fact};
  }
  let c;
  switch(type){
    case 'race': c=rnd(fresh(withRace)); used.add(c.name);
      { const o=pickOptions(RACE[c.race], [...Object.values(RACE),'無種族']);
        return {...base,kind:'card',q:'這張卡是什麼<b>種族</b>？',images:[{img:img(c),masks:['race']}],...o,fact:`${c.name}：${RACE[c.race]}`}; }
    case 'racecard': { const race=rnd([...new Set(withRace.map(x=>x.race))]); c=rnd(fresh(withRace.filter(x=>x.race===race))); used.add(c.name);
      const others=shuffle(fresh(minions.filter(x=>x.race!==race))).slice(0,3); const cards=shuffle([c,...others]);
      return {...base,...quad(cards,c,['race']),q:`哪張是<b>${RACE[race]}</b>？`,options:cards.map(x=>x.name),answerIdx:cards.indexOf(c),fact:`${c.name} 是${RACE[race]}`}; }
    case 'set': c=rnd(fresh(CARDS.filter(x=>SET_NAME[x.set]))); used.add(c.name);
      { const o=pickOptions(SET_NAME[c.set], Object.values(SET_NAME));
        return {...base,kind:'card',q:'這張卡出自哪個<b>卡包</b>？',images:[{img:img(c),masks:['set']}],...o,fact:`${c.name} 出自《${SET_NAME[c.set]}》`}; }
    case 'setcard': { const sets=[...new Set(CARDS.map(x=>x.set).filter(s=>SET_NAME[s]))]; const set=rnd(sets);
      c=rnd(fresh(CARDS.filter(x=>x.set===set))); used.add(c.name);
      const others=shuffle(fresh(CARDS.filter(x=>x.set!==set))).slice(0,3); const cards=shuffle([c,...others]);
      return {...base,...quad(cards,c,['set']),q:`哪張出自《<b>${SET_NAME[set]}</b>》？`,options:cards.map(x=>x.name),answerIdx:cards.indexOf(c),fact:`${c.name} 出自《${SET_NAME[set]}》`}; }
    case 'art': c=rnd(fresh(CARDS)); used.add(c.name);
      { const o=pickOptions(c.name, CARDS.map(x=>x.name));
        return {...base,kind:'art',q:'看原畫猜<b>卡名</b>',images:[{img:img(c),masks:[],crop:true}],...o,fact:c.name}; }
    case 'artcard': c=rnd(fresh(CARDS)); used.add(c.name);
      { const others=shuffle(fresh(CARDS)).slice(0,3); const cards=shuffle([c,...others]);
        return {...base,kind:'quad',images:cards.map(x=>({img:img(x),masks:[],crop:true})),q:`哪張是「<b>${c.name}</b>」的原畫？`,options:['A（左上）','B（右上）','C（左下）','D（右下）'],answerIdx:cards.indexOf(c),fact:c.name}; }
    case 'effect': c=rnd(fresh(CARDS.filter(x=>(x.text||'').replace(/<[^>]+>/g,'').length>=6 && !(x.text||'').includes(x.name)))); used.add(c.name);
      { const o=pickOptions(c.name, CARDS.map(x=>x.name));
        return {...base,kind:'card',q:'看效果猜<b>卡名</b>',images:[{img:img(c),masks:['name']}],...o,fact:c.name}; }
    case 'nameeffect': c=rnd(fresh(CARDS.filter(x=>(x.text||'').length>=6))); used.add(c.name);
      { const clean=t=>(t||'').replace(/<[^>]+>/g,'').replace(/\$/g,'');
        const o=pickOptions(clean(c.text), CARDS.filter(x=>(x.text||'').length>=6).map(x=>clean(x.text)));
        return {...base,kind:'card',q:`「<b>${c.name}</b>」的效果是？`,images:[{img:img(c),masks:['text']}],...o,fact:clean(c.text)}; }
    case 'stats': c=rnd(fresh(minions)); used.add(c.name);
      { const correct=`${c.attack} / ${c.health}`;
        const pool=[]; for(let d=-2;d<=2;d++)for(let e=-2;e<=2;e++){ if(d||e) pool.push(`${Math.max(0,c.attack+d)} / ${Math.max(1,c.health+e)}`); }
        const o=pickOptions(correct, pool);
        return {...base,kind:'card',q:'這張卡的<b>身材</b>（攻 / 血）是？',images:[{img:img(c),masks:['atk','hp']}],...o,fact:`${c.name} ${correct}`}; }
    case 'statcard': c=rnd(fresh(minions)); used.add(c.name);
      { const others=shuffle(fresh(minions.filter(x=>!(x.cost===c.cost&&x.attack===c.attack&&x.health===c.health)))).slice(0,3);
        const cards=shuffle([c,...others]);
        return {...base,...quad(cards,c,['cost','atk','hp']),q:`哪張是 <b>${c.cost} 費 ${c.attack}/${c.health}</b>？`,options:cards.map(x=>x.name),answerIdx:cards.indexOf(c),fact:c.name}; }
    case 'cost': c=rnd(fresh(CARDS)); used.add(c.name);
      { const o=pickOptions(`${c.cost} 費`, [0,1,2,3,4,5,6,7,8,9,10].map(n=>`${n} 費`));
        return {...base,kind:'card',q:'這張卡要花幾顆<b>法力水晶</b>？',images:[{img:img(c),masks:['cost']}],...o,fact:`${c.name} ${c.cost} 費`}; }
    case 'odd': { const mode=rnd(['set','race']);
      if(mode==='race'){ const race=rnd([...new Set(withRace.map(x=>x.race))]);
        const same=shuffle(fresh(withRace.filter(x=>x.race===race))).slice(0,3);
        const diff=rnd(fresh(minions.filter(x=>x.race!==race))); const cards=shuffle([...same,diff]);
        return {...base,...quad(cards,diff,['race']),q:'哪張<b>不合群</b>（種族不同）？',options:cards.map(x=>x.name),answerIdx:cards.indexOf(diff),fact:`其他三張都是${RACE[race]}`}; }
      const sets=[...new Set(CARDS.map(x=>x.set).filter(s=>SET_NAME[s]))]; const set=rnd(sets);
      const same=shuffle(fresh(CARDS.filter(x=>x.set===set))).slice(0,3);
      const diff=rnd(fresh(CARDS.filter(x=>x.set!==set))); const cards=shuffle([...same,diff]);
      return {...base,...quad(cards,diff,['set']),q:'哪張<b>不合群</b>（卡包不同）？',options:cards.map(x=>x.name),answerIdx:cards.indexOf(diff),fact:`其他三張都出自《${SET_NAME[set]}》`}; }
  }
  return makeQuestion('trivia', used);
}
function buildDeck(types, count){
  const used=new Set(), deck=[]; let i=0;
  const order=shuffle(types);
  while(deck.length<count){ deck.push(makeQuestion(order[i%order.length], used)); i++; if(i>count*3) break; }
  return shuffle(deck);
}

// ---- 房間（記憶體）----
const rooms=new Map();
const CODE_CHARS='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode=()=>{ let s; do{ s=[...crypto.randomBytes(6)].map(b=>CODE_CHARS[b%CODE_CHARS.length]).join(''); }while(rooms.has(s)); return s; };
const now=()=>Date.now();
function publicRoom(room, me){
  const q=room.deck[room.currentIdx];
  const reveal = room.status==='revealed'||room.status==='finished';
  return { code:room.code, status:room.status, maxPlayers:MAX_PLAYERS, serverNow:now(),
    types:room.types, questionCount:room.questionCount, currentIdx:room.currentIdx, totalQuestions:room.deck.length||room.questionCount,
    me: me?{id:me.id,nickname:me.nickname,isHost:me.id===room.hostId}:null,
    players:[...room.players.values()].sort((a,b)=>b.score-a.score||a.joinedAt-b.joinedAt).map(p=>({
      id:p.id,nickname:p.nickname,isHost:p.id===room.hostId,isMe:me&&p.id===me.id,score:p.score,correctCount:p.correctCount,
      answeredCurrent: room.answers.has(`${room.currentIdx}:${p.id}`)})),
    question: (room.status==='playing'||room.status==='revealed')&&q?{
      idx:room.currentIdx,type:q.type,label:q.label,kind:q.kind,q:q.q,options:q.options,images:q.images||[],
      banner:q.type==='taiwan'?'台灣實況圈梗時間！':'看清楚這張卡！'}:null,
    questionStartedAt:room.questionStartedAt, revealEndsAt:room.revealEndsAt,
    myChoice: me&&room.answers.has(`${room.currentIdx}:${me.id}`)?room.answers.get(`${room.currentIdx}:${me.id}`).choice:null,
    reveal: reveal&&q?{answerIdx:q.answerIdx,fact:q.fact||'',
      results:[...room.players.values()].map(p=>{const a=room.answers.get(`${room.currentIdx}:${p.id}`);
        return {id:p.id,nickname:p.nickname,choice:a?a.choice:null,points:a?a.points:0,speed:a?a.speed:0,streak:a?a.streakBonus:0};})}:null };
}
function maybeAdvance(room){
  if(room.status==='playing'){
    const q=room.deck[room.currentIdx]; if(!q) return;
    const players=[...room.players.values()];
    const allAnswered=players.length&&players.every(p=>room.answers.has(`${room.currentIdx}:${p.id}`));
    const afk = now()-room.questionStartedAt>=AFK_MS && players.filter(p=>!room.answers.has(`${room.currentIdx}:${p.id}`)).every(p=>now()-p.lastSeen>=AFK_MS);
    if(allAnswered||afk) reveal(room);
  } else if(room.status==='revealed' && now()>=room.revealEndsAt){
    if(room.currentIdx+1>=room.deck.length){ room.status='finished'; }
    else { room.currentIdx++; room.status='playing'; room.questionStartedAt=now()+SYNC_MS; }
  }
}
function reveal(room){
  const q=room.deck[room.currentIdx];
  for(const p of room.players.values()){
    const a=room.answers.get(`${room.currentIdx}:${p.id}`);
    if(a && a.choice===q.answerIdx){
      const elapsed=Math.max(0,a.at-room.questionStartedAt);
      const speed = elapsed<=2500?50: elapsed>=25000?0: Math.round(50*Math.sqrt(1-(elapsed-2500)/22500));
      const streakBonus=Math.min(30,(p.streak||0)*10);
      a.speed=speed; a.streakBonus=streakBonus; a.points=100+speed+streakBonus;
      p.score+=a.points; p.correctCount++; p.streak=(p.streak||0)+1;
    } else { if(a){a.points=0;a.speed=0;a.streakBonus=0;} p.streak=0; }
  }
  room.status='revealed'; room.revealEndsAt=now()+REVEAL_MS;
}

// ---- HTTP API ----
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json'};
function send(res,obj,code=200){ res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify(obj)); }
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://x');
  if(url.pathname.startsWith('/api/')){
    let body={}; try{ const chunks=[]; for await(const ch of req)chunks.push(ch); body=JSON.parse(Buffer.concat(chunks).toString()||'{}'); }catch{}
    const room=rooms.get((body.code||'').toUpperCase());
    const me=room&&body.token?[...room.players.values()].find(p=>p.token===body.token):null;
    if(me) me.lastSeen=now();
    switch(url.pathname){
      case '/api/createRoom': {
        const code=newCode();
        const r={code,hostId:1,status:'lobby',types:TYPES,questionCount:10,deck:[],currentIdx:0,
          players:new Map(),answers:new Map(),questionStartedAt:0,revealEndsAt:0,createdAt:now(),nextId:2};
        const p={id:1,nickname:(body.nickname||'房主').slice(0,12),token:crypto.randomUUID(),resumeToken:crypto.randomUUID(),
          score:0,correctCount:0,streak:0,joinedAt:now(),lastSeen:now()};
        r.players.set(1,p); rooms.set(code,r);
        return send(res,{ok:true,code,playerId:1,token:p.token,resumeToken:p.resumeToken});
      }
      case '/api/joinRoom': {
        if(!room) return send(res,{ok:false,error:'找不到這個房間'});
        const nick=(body.nickname||'玩家').slice(0,12);
        const existing=[...room.players.values()].find(p=>p.nickname===nick);
        if(existing){
          if(body.resumeToken && body.resumeToken===existing.resumeToken)
            return send(res,{ok:true,code:room.code,playerId:existing.id,token:existing.token,resumeToken:existing.resumeToken,resumed:true});
          return send(res,{ok:false,error:'這個暱稱已在房間裡（換個暱稱，或用原本的裝置回來）'});
        }
        if(room.players.size>=MAX_PLAYERS) return send(res,{ok:false,error:`房間人數已滿（${MAX_PLAYERS}/${MAX_PLAYERS} 人）`});
        const p={id:room.nextId++,nickname:nick,token:crypto.randomUUID(),resumeToken:crypto.randomUUID(),
          score:0,correctCount:0,streak:0,joinedAt:now(),lastSeen:now()};
        room.players.set(p.id,p);
        return send(res,{ok:true,code:room.code,playerId:p.id,token:p.token,resumeToken:p.resumeToken});
      }
      case '/api/getRoom': {
        if(!room) return send(res,{found:false});
        maybeAdvance(room);
        return send(res,{found:true,...publicRoom(room,me)});
      }
      case '/api/updateSettings': {
        if(!room||!me||me.id!==room.hostId||room.status!=='lobby') return send(res,{ok:false,error:'只有房主能在大廳改設定'});
        if(Array.isArray(body.types)&&body.types.length) room.types=body.types.filter(t=>TYPES.includes(t));
        if(body.questionCount) room.questionCount=Math.min(100,Math.max(1,body.questionCount|0));
        return send(res,{ok:true});
      }
      case '/api/startGame': {
        if(!room||!me||me.id!==room.hostId) return send(res,{ok:false,error:'只有房主能開始'});
        for(const p of room.players.values()){p.score=0;p.correctCount=0;p.streak=0;}
        room.answers.clear(); room.deck=buildDeck(room.types,room.questionCount);
        room.currentIdx=0; room.status='playing'; room.questionStartedAt=now()+SYNC_MS;
        return send(res,{ok:true});
      }
      case '/api/submitAnswer': {
        if(!room||!me) return send(res,{ok:false,error:'不在房間裡'});
        if(room.status!=='playing'||body.questionIdx!==room.currentIdx) return send(res,{ok:false,error:'這題已結束'});
        if(now()<room.questionStartedAt) return send(res,{ok:false,error:'題目準備中'});
        const key=`${room.currentIdx}:${me.id}`;
        if(room.answers.has(key)) return send(res,{ok:false,error:'已作答'});
        room.answers.set(key,{choice:body.choiceIdx|0,at:now(),points:0,speed:0,streakBonus:0});
        maybeAdvance(room);
        return send(res,{ok:true});
      }
      case '/api/backToLobby': {
        if(!room||!me||me.id!==room.hostId) return send(res,{ok:false,error:'只有房主能回大廳'});
        room.status='lobby'; room.deck=[]; room.currentIdx=0; room.answers.clear();
        for(const p of room.players.values()){p.score=0;p.correctCount=0;p.streak=0;}
        return send(res,{ok:true});
      }
      case '/api/leaveRoom': {
        if(room&&me){ room.players.delete(me.id);
          if(room.players.size===0) rooms.delete(room.code);
          else if(room.hostId===me.id) room.hostId=[...room.players.values()].sort((a,b)=>a.joinedAt-b.joinedAt)[0].id;
          maybeAdvance(room); }
        return send(res,{ok:true});
      }
      default: return send(res,{ok:false,error:'unknown api'},404);
    }
  }
  const file = url.pathname==='/'?'index.html':url.pathname.slice(1);
  const fp=path.join(__dirname,'public',path.normalize(file));
  if(!fp.startsWith(path.join(__dirname,'public'))||!fs.existsSync(fp)){res.writeHead(404);return res.end('not found');}
  res.writeHead(200,{'Content-Type':MIME[path.extname(fp)]||'application/octet-stream'});
  fs.createReadStream(fp).pipe(res);
});
// 清理 3 天舊房
setInterval(()=>{ for(const [c,r] of rooms) if(now()-r.createdAt>3*864e5) rooms.delete(c); },3600e3);
loadCards().then(()=>server.listen(PORT,()=>console.log('listening',PORT,'cards',CARDS.length)));
