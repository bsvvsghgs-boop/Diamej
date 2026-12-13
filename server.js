const http=require('http'),fs=require('fs'),path=require('path');
const {WebSocketServer}=require('ws');
const PORT=process.env.PORT||3000;
const PUB=path.join(__dirname,'public');
const MIME={'.html':'text/html; charset=utf-8','.json':'application/json','.png':'image/png'};
const LEVELS={
 easy:{pool:300,rate:15,every:14000,send:.4,mult:.85,minOdds:0,look:0},
 medium:{pool:600,rate:25,every:9000,send:.55,mult:1,minOdds:.3,look:8},
 hard:{pool:1000,rate:40,every:6000,send:.7,mult:1.1,minOdds:.45,look:10}
};

const server=http.createServer((req,res)=>{
 let f=req.url.split('?')[0];if(f==='/')f='/index.html';
 const p=path.join(PUB,path.normalize(f));
 if(!p.startsWith(PUB)){res.writeHead(403);return res.end()}
 fs.readFile(p,(e,d)=>{
  if(e){res.writeHead(404);return res.end('404')}
  res.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});res.end(d);
 });
});
const wss=new WebSocketServer({server});

// ---------- holat ----------
const MAP={names:[],c:{}};
const ROOMS=10,MAXP=7;
const newState=lv=>({owner:{},gar:{},players:{},ai:null,aiSold:0,level:lv||'medium',over:null});
const rooms=Array.from({length:ROOMS},()=>newState());
let S=rooms[0],RID=0;
const use=i=>{RID=i;S=rooms[i]};
function fresh(){S=rooms[RID]=newState(S.level)}

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const hash=n=>{let h=0;for(const c of n)h=(h*31+c.charCodeAt(0))>>>0;return h};
const price=n=>1500+(hash(n)%9)*650;
const g=n=>S.gar[n]??(S.gar[n]=220+(n.length%7)*120);
const ctl=n=>S.owner[n]||n;
const terr=c=>MAP.names.filter(n=>ctl(n)===c);
const player=c=>Object.values(S.players).find(p=>p.country===c);
const def=n=>{const p=player(ctl(n));return g(n)+(p?p.soldiers*.15:0)};
const label=c=>{const p=player(c);return p?p.name:(S.ai&&S.ai.country===c?'AI':'mustaqil davlat')};
function dist(a,b){
 const [la1,lo1]=MAP.c[a],[la2,lo2]=MAP.c[b],r=Math.PI/180;
 const x=Math.sin((la2-la1)*r/2)**2+Math.cos(la1*r)*Math.cos(la2*r)*Math.sin((lo2-lo1)*r/2)**2;
 return 12742*Math.asin(Math.sqrt(x));
}

const bc=o=>{const m=JSON.stringify(o);wss.clients.forEach(c=>c.readyState===1&&c.room===RID&&c.send(m))};
const roomList=()=>rooms.map((r,i)=>({id:i,n:Object.keys(r.players).length,max:MAXP,level:r.level,over:!!r.over}));
const lobby=()=>{const m=JSON.stringify({t:'rooms',list:roomList()});wss.clients.forEach(c=>c.readyState===1&&c.room==null&&c.send(m))};
const to=(ws,o)=>ws.readyState===1&&ws.send(JSON.stringify(o));
const say=(ws,m)=>to(ws,{t:'log',m});
const snap=()=>({t:'state',owner:S.owner,gar:S.gar,players:S.players,
 ai:S.ai?{country:S.ai.country,sold:Math.round(S.aiSold)}:null,level:S.level,over:S.over});

function deadCheck(){for(const p of Object.values(S.players))p.dead=terr(p.country).length===0}
function checkOver(){
 if(S.over||!S.ai)return;
 const ps=Object.values(S.players);if(!ps.length)return;
 const w=ps.find(p=>terr(p.country).length>=40);
 if(w)S.over='🏆 '+w.name+' g‘alaba qozondi!';
 else if(terr(S.ai.country).length===0)S.over='🏆 AI yo‘q qilindi! Hamma g‘alaba qozondi!';
 else if(ps.every(p=>p.dead))S.over='😵 AI g‘alaba qozondi!';
}
function sync(){deadCheck();checkOver();bc(snap());lobby()}
function capture(n,who,troops){S.owner[n]=who;S.gar[n]=Math.round(troops)}

// ---------- xabarlar ----------
wss.on('connection',ws=>{
 ws.alive=true;ws.on('pong',()=>ws.alive=true);
 ws.room=null;to(ws,{t:'rooms',list:roomList()});
 ws.on('message',raw=>{
  let m;try{m=JSON.parse(raw)}catch(e){return}
  if(m.t==='map'){
   if(!MAP.names.length&&Array.isArray(m.list))
    m.list.forEach(x=>{if(typeof x.n==='string'&&x.n.length<80&&isFinite(x.lat)&&isFinite(x.lng)){MAP.names.push(x.n);MAP.c[x.n]=[+x.lat,+x.lng]}});
   return;
  }
  if(m.t==='enter'){const i=+m.room;if(Number.isInteger(i)&&i>=0&&i<ROOMS){ws.room=i;ws.name=null;use(i);to(ws,snap())}return}
  if(m.t==='lobby'){ws.room=null;ws.name=null;to(ws,{t:'rooms',list:roomList()});return}
  if(ws.room==null)return;
  use(ws.room);
  const p=ws.name&&S.players[ws.name];
  switch(m.t){
  case 'join':{
   const name=String(m.name||'').trim().slice(0,16);
   if(!name)return to(ws,{t:'err',m:'Ism kiriting'});
   if(S.players[name]){ws.name=name;return to(ws,snap())}
   const c=m.country;
   if(!MAP.names.includes(c))return to(ws,{t:'err',m:'Davlat topilmadi'});
   if(S.owner[c]||(S.ai&&S.ai.country===c))return to(ws,{t:'err',m:'Bu davlat band!'});
   if(Object.keys(S.players).length>=MAXP)return to(ws,{t:'err',m:'Server to‘la ('+MAXP+' kishi)'});
   S.players[name]={name,country:c,money:5000,soldiers:1000,dead:false,last:0};
   S.owner[c]=c;S.gar[c]=600;ws.name=name;
   if(!S.ai){
    let pool=['United States of America','Russia','China','Brazil','India'].filter(x=>MAP.names.includes(x)&&!S.owner[x]);
    if(!pool.length)pool=MAP.names.filter(x=>!S.owner[x]);
    const a=pool[Math.random()*pool.length|0];
    S.ai={country:a};S.owner[a]=a;S.gar[a]=700;S.aiSold=LEVELS[S.level].pool;
   }
   bc({t:'log',m:'👋 '+name+' ('+c+') o‘yinga qo‘shildi'});sync();break}
  case 'buy':{
   if(!p||p.dead||S.over)return;
   const n=m.n;
   if(!MAP.names.includes(n)||S.owner[n])return say(ws,'Faqat mustaqil davlatni sotib olish mumkin!');
   let cost=price(n);
   if(m.dip){if(Math.random()<.4)return say(ws,n+' muzokaraga rozi bo‘lmadi.');cost=Math.round(cost*1.15)}
   if(p.money<cost)return say(ws,'Pul yetarli emas! Kerak: '+cost);
   p.money-=cost;capture(n,p.country,100);
   bc({t:'log',m:'🏳️ '+p.name+' '+n+' ni sotib oldi'});sync();break}
  case 'attack':{
   if(!p||p.dead||S.over)return;
   const n=m.n;
   if(!MAP.names.includes(n))return;
   if(ctl(n)===p.country)return say(ws,'Bu hudud seniki!');
   if(Date.now()-p.last<2500)return say(ws,'Biroz kuting...');
   if(p.soldiers<100)return say(ws,'Kamida 100 askar kerak!');
   p.last=Date.now();
   const send=Math.max(100,Math.floor(p.soldiers/2)),d=def(n),ch=clamp(send/(send+d),.1,.9),from=ctl(n);
   p.soldiers-=send;bc({t:'flash',n});
   if(Math.random()<ch){capture(n,p.country,send*.5);bc({t:'log',m:'⚔️ '+p.name+' '+n+' ni oldi ('+label(from)+'dan)'})}
   else{S.gar[n]=Math.max(50,Math.round(g(n)-send*.3));bc({t:'log',m:'🛡️ '+p.name+' '+n+' ga hujumda yutqazdi'})}
   sync();break}
  case 'train':
   if(!p||p.dead||S.over)return;
   if(p.money<500)return say(ws,'Pul yetarli emas!');
   p.money-=500;p.soldiers+=50;sync();break;
  case 'level':
   if(LEVELS[m.v]){S.level=m.v;bc({t:'log',m:'🤖 AI qiyinligi o‘zgardi'});sync()}break;
  case 'newgame':
   if(S.over){fresh();bc(snap());lobby()}break;
  }
 });
});

// ---------- daromad va AI ----------
function tick(){
 if(!S.ai||S.over)return;
 S.aiSold+=LEVELS[S.level].rate+terr(S.ai.country).length*5;
 for(const p of Object.values(S.players)){
  if(p.dead)continue;
  const k=terr(p.country).length;p.money+=k*50;p.soldiers+=k*5;
 }
 sync();
}
setInterval(()=>{for(let i=0;i<ROOMS;i++){use(i);tick()}},5000);

function aiTurn(){
 if(!S.ai||S.over)return;
 const c=LEVELS[S.level],ac=S.ai.country,mine=terr(ac);
 if(!mine.length||!Object.values(S.players).some(p=>!p.dead))return;
 const send=Math.floor(S.aiSold*c.send);
 if(send<100)return;
 const cand=MAP.names.filter(n=>ctl(n)!==ac);
 let t;
 if(!c.look)t=cand[Math.random()*cand.length|0];
 else{
  const near=cand.map(n=>({n,d:Math.min(...mine.map(m=>dist(n,m)))}))
   .sort((a,b)=>a.d-b.d).slice(0,c.look)
   .map(x=>({n:x.n,s:def(x.n)-(c.look>=10&&player(ctl(x.n))?60:0)}))
   .sort((a,b)=>a.s-b.s);
  t=near[0].n;
 }
 const ch=clamp(send/(send+def(t))*c.mult,.05,.9);
 if(ch<c.minOdds)return;
 S.aiSold-=send;bc({t:'flash',n:t});
 const vp=player(ctl(t));
 if(Math.random()<ch){capture(t,ac,send*.5);bc({t:'log',m:'🔴 AI '+t+' ni oldi'+(vp?' ('+vp.name+'dan!)':'')})}
 else{S.gar[t]=Math.max(50,Math.round(g(t)-send*.3));if(vp)bc({t:'log',m:'🛡️ '+t+' AI hujumini qaytardi!'})}
 sync();
}
rooms.forEach((_,i)=>(function loop(){setTimeout(()=>{try{use(i);aiTurn()}catch(e){console.error(e)}loop()},LEVELS[rooms[i].level].every)})());

setInterval(()=>wss.clients.forEach(ws=>{if(!ws.alive)return ws.terminate();ws.alive=false;ws.ping()}),25000);
server.listen(PORT,()=>console.log('Server: http://localhost:'+PORT));
