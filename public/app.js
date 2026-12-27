const $=s=>document.querySelector(s);
const TYPES=[['race','猜種族'],['racecard','種族猜卡'],['set','猜卡包'],['setcard','卡包猜卡'],['art','看原畫猜卡'],['artcard','卡名猜原畫'],['effect','效果猜卡名'],['nameeffect','卡名猜效果'],['stats','看圖猜身材'],['statcard','費用身材猜卡'],['cost','猜費用'],['odd','哪張不合群'],['trivia','冷知識'],['taiwan','台灣實況圈梗']];
let session=null; try{session=JSON.parse(localStorage.getItem('hsmp.session')||'null')}catch{}
let room=null, clockOffset=0, lastKey='';
const api=async(name,body={})=>{const r=await fetch('/api/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return r.json()};
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function save(){try{localStorage.setItem('hsmp.session',JSON.stringify(session))}catch{}}
// canvas 像素遮罩（512x 卡圖座標比例，畫進像素不怕縮放漏出）
const MASK={cost:[.02,.01,.20,.15],atk:[.02,.83,.20,.16],hp:[.78,.83,.20,.16],race:[.28,.90,.44,.09],name:[.16,.055,.68,.09],text:[.14,.60,.72,.27],set:[.66,.50,.20,.14]};
function drawCard(cv,imgUrl,masks,crop,attempt=0){
  const ctx=cv.getContext('2d'); const im=new Image(); im.crossOrigin='anonymous';
  im.onload=()=>{ if(crop){cv.width=512;cv.height=384;ctx.drawImage(im,64,70,384,288,0,0,512,384);}
    else{cv.width=512;cv.height=512*im.height/im.width;ctx.drawImage(im,0,0,cv.width,cv.height);
      ctx.fillStyle='#18243b';ctx.strokeStyle='#ffd700';ctx.lineWidth=4;
      for(const m of masks||[]){const g=MASK[m];if(!g)continue;const[x,y,w,h]=g;
        ctx.fillRect(x*cv.width,y*cv.height,w*cv.width,h*cv.height);
        ctx.strokeRect(x*cv.width,y*cv.height,w*cv.width,h*cv.height);
        ctx.fillStyle='#ffd700';ctx.font=`bold ${Math.round(cv.height*.045)}px sans-serif`;ctx.textAlign='center';
        ctx.fillText('？',(x+w/2)*cv.width,(y+h/2)*cv.height+cv.height*.016);ctx.fillStyle='#18243b';}} };
  im.onerror=()=>{ if(attempt<3){ setTimeout(()=>drawCard(cv,imgUrl,masks,crop,attempt+1), 600*(attempt+1)); return; }
    cv.width=512;cv.height=640;ctx.fillStyle='#101a2e';ctx.fillRect(0,0,512,640);
    ctx.fillStyle='#f5eeda';ctx.font='28px sans-serif';ctx.textAlign='center';
    ctx.fillText('卡圖載入失敗',256,300);ctx.font='22px sans-serif';ctx.fillText('點這裡重試',256,345);
    cv.style.cursor='pointer'; cv.onclick=()=>{cv.onclick=null;cv.style.cursor='';drawCard(cv,imgUrl,masks,crop,0);}; };
  // 舊題目若帶外部卡圖 URL，改走同源代理
  const m=String(imgUrl).match(/\/([A-Za-z0-9_]+)\.png(?:\?.*)?$/);
  im.src=imgUrl.startsWith('/img/')?imgUrl:(m?'/img/'+m[1]+'.png':imgUrl);
}
function home(msg=''){
  $('#app').innerHTML=`<h1>爐石戰記猜卡遊戲多人版</h1>
  <p class="muted">開房拿 6 碼房號，朋友輸入房號＋暱稱加入；同一題同時作答，不限時、越快分越高。每房上限 20 人。</p>
  ${msg?`<p class="err">${esc(msg)}</p>`:''}
  <div class="card"><h2>開房</h2><div class="row"><input id="nick" class="grow" maxlength="12" placeholder="你的暱稱">
  <button id="create">建立房間</button></div></div>
  <div class="card"><h2>加入房間</h2><div class="row"><input id="code" maxlength="6" placeholder="房號" style="text-transform:uppercase">
  <input id="nick2" class="grow" maxlength="12" placeholder="你的暱稱"><button id="join">加入</button></div></div>`;
  $('#create').onclick=async()=>{const r=await api('createRoom',{nickname:$('#nick').value||'房主'});
    if(r.ok){session={code:r.code,token:r.token,resumeToken:r.resumeToken};save();poll();}else home(r.error)};
  $('#join').onclick=async()=>{const code=$('#code').value.trim().toUpperCase();
    const creds=JSON.parse(localStorage.getItem('hsmp.creds')||'{}');
    const r=await api('joinRoom',{code,nickname:$('#nick2').value||'玩家',resumeToken:creds[code]});
    if(r.ok){session={code:r.code,token:r.token,resumeToken:r.resumeToken};save();
      creds[code]=r.resumeToken;localStorage.setItem('hsmp.creds',JSON.stringify(creds));poll();}
    else home(r.error)};
}
function leaderboard(r){return `<table><tr><th>玩家</th><th>分數</th><th>答對</th><th></th></tr>${
  r.players.map(p=>`<tr><td>${esc(p.nickname)}${p.isHost?'（房主）':''}${p.isMe?'（你）':''}</td><td>${p.score}</td><td>${p.correctCount}</td>
  <td>${r.status==='playing'?(p.answeredCurrent?'已作答':'思考中…'):''}</td></tr>`).join('')}</table>`}
function render(r){
  const key=[r.status,r.currentIdx,r.players.length,r.myChoice,r.reveal?'R':''].join(':');
  if(key===lastKey && r.status!=='revealed') { const t=$('#timer'); if(t)t.textContent=timerText(r); return; }
  lastKey=key; const me=r.me, host=me&&me.isHost;
  let h=`<div class="row"><h1 class="grow">房號 ${r.code}</h1><span>${r.players.length}/20 人</span>
    <button class="ghost" id="copy">複製邀請</button><button class="ghost" id="leave">離開房間</button></div>`;
  if(r.status==='lobby'){
    h+=`<div class="card"><h2>大廳</h2>${leaderboard(r)}
    ${host?`<h3>題型</h3>${TYPES.map(([k,label])=>`<label class="type"><input type="checkbox" class="tt" value="${k}" ${r.types.includes(k)?'checked':''}> ${label}</label>`).join('')}
    <div class="row" style="margin-top:12px"><span>題數</span><select id="qc">${[5,10,20,30].map(n=>`<option ${r.questionCount===n?'selected':''}>${n}</option>`).join('')}</select>
    <button id="start">開始遊戲</button></div>`:'<p class="muted">等房主開始…</p>'}</div>`;
  } else if(r.status==='finished'){
    const win=r.players[0];
    h+=`<div class="card"><h2>🏆 冠軍：${esc(win?win.nickname:'')}</h2>${leaderboard(r)}
    ${host?'<button id="again">回大廳再來一局</button>':'<p class="muted">等房主回大廳…</p>'}</div>`;
  } else if(r.question){
    const q=r.question, revealed=r.status==='revealed';
    const imgs=q.images.length===4?`<div class="quad">${q.images.map((im,i)=>`<canvas class="cardimg" data-img="${i}"></canvas>`).join('')}</div>`
      :q.images.length?`<canvas class="cardimg" data-img="0"></canvas>`:'<div class="card">🧠</div>';
    h+=`<p class="banner">${esc(q.banner)}　第 ${r.currentIdx+1}/${r.totalQuestions} 題・${esc(q.label)}　<span id="timer"></span></p>
    <div class="play"><div class="left">${imgs}</div><div class="right">
    <h2>${q.q}</h2>
    ${q.options.map((o,i)=>{let cls='opt';if(r.myChoice===i)cls+=' picked';
      if(revealed&&r.reveal){if(i===r.reveal.answerIdx)cls+=' correct';else if(r.myChoice===i)cls+=' wrong';}
      return `<button class="${cls}" data-opt="${i}" ${r.myChoice!==null||revealed?'disabled':''}>${'ABCD'[i]}. ${esc(o)}</button>`}).join('')}
    ${revealed&&r.reveal?`<p>正解：<b>${esc(q.options[r.reveal.answerIdx])}</b><br><span class="muted">${esc(r.reveal.fact)}</span></p>
      <div class="bar"><i id="revealbar"></i></div><p class="muted" id="revealtext"></p>`:''}
    <div class="card">${leaderboard(r)}</div></div></div>`;
  }
  $('#app').innerHTML=h;
  document.querySelectorAll('canvas[data-img]').forEach(cv=>{const im=r.question.images[+cv.dataset.img];
    drawCard(cv,im.img, r.status==='revealed'?[]:im.masks, im.crop && r.status!=='revealed')});
  $('#copy').onclick=()=>navigator.clipboard&&navigator.clipboard.writeText(`爐石猜卡多人版 ${location.href} 房號 ${r.code}`);
  $('#leave').onclick=async()=>{if(confirm('確定離開房間？')){await api('leaveRoom',session);session=null;save();lastKey='';home();}};
  const st=$('#start'); if(st)st.onclick=async()=>{
    const types=[...document.querySelectorAll('.tt:checked')].map(x=>x.value);
    if(!types.length)return alert('至少選一種題型');
    await api('updateSettings',{...session,types,questionCount:+$('#qc').value});
    await api('startGame',session); lastKey=''; poll();};
  const ag=$('#again'); if(ag)ag.onclick=async()=>{await api('backToLobby',session);lastKey='';poll();};
  document.querySelectorAll('[data-opt]').forEach(b=>b.onclick=async()=>{
    const r2=await api('submitAnswer',{...session,questionIdx:r.currentIdx,choiceIdx:+b.dataset.opt});
    if(!r2.ok)alert(r2.error); lastKey=''; poll();});
  const t=$('#timer'); if(t)t.textContent=timerText(r);
}
function timerText(r){
  const nowS=Date.now()+clockOffset;
  if(r.status==='playing'){const d=r.questionStartedAt-nowS;
    return d>0?`同步準備中，${(d/1000).toFixed(1)} 秒後大家同時開始作答`:`已用 ${((nowS-r.questionStartedAt)/1000).toFixed(1)} 秒`;}
  if(r.status==='revealed'){const d=Math.max(0,r.revealEndsAt-nowS);
    const bar=$('#revealbar'); if(bar)bar.style.width=(d/100)+'%';
    const tx=$('#revealtext'); if(tx)tx.textContent=`${Math.ceil(d/1000)} 秒後自動進下一題`;
    return '';}
  return '';
}
async function poll(){
  if(!session){home();return;}
  try{ const r=await api('getRoom',session);
    if(!r.found){session=null;save();home('房間已不存在');return;}
    room=r; clockOffset=r.serverNow-Date.now(); render(r);
  }catch(e){ /* 斷線不踢人，沿用最後畫面 */ }
  const delay=!room?1500:room.status==='playing'?(room.myChoice!==null?600:1200)
    :room.status==='revealed'?(room.revealEndsAt-(Date.now()+clockOffset)<2500?400:1000)
    :room.status==='finished'?3000:1500;
  setTimeout(poll,delay);
}
setInterval(()=>{if(room){const t=$('#timer');if(t)t.textContent=timerText(room);}},100);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&session)poll()});
poll();
