// 本機煙霧測試：需先啟動 wrangler dev（預設 http://localhost:8787），再 node scripts/smoke-test.js
const B = process.env.BASE || 'http://localhost:8787';
const api = async (n, b={}) => (await fetch(B+'/api/'+n,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)})).json();
const sleep = ms => new Promise(r=>setTimeout(r,ms));
(async()=>{
  const a = await api('createRoom',{nickname:'房主'}); console.log('create',a.code);
  const b = await api('joinRoom',{code:a.code,nickname:'朋友'}); console.log('join',b.ok);
  await api('updateSettings',{code:a.code,token:a.token,types:['cost','taiwan'],questionCount:2});
  await api('startGame',{code:a.code,token:a.token});
  let r = await api('getRoom',{code:a.code,token:a.token});
  console.log('q1',r.question.label,r.question.q,'answerLeaked',JSON.stringify(r).includes('answerIdx')&&!r.reveal);
  const early = await api('submitAnswer',{code:a.code,token:a.token,questionIdx:0,choiceIdx:0});
  console.log('earlyAnswerRejected',!early.ok,early.error||'');
  await sleep(2200);
  await api('submitAnswer',{code:a.code,token:a.token,questionIdx:0,choiceIdx:0});
  await api('submitAnswer',{code:a.code,token:b.token,questionIdx:0,choiceIdx:1});
  r = await api('getRoom',{code:a.code,token:a.token});
  console.log('revealed',r.status,'scores',r.players.map(p=>p.nickname+':'+p.score).join(' '));
  console.log('smoke ok');
})();
