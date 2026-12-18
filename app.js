{
const L='ABCDE',KEY='gx2-v2',BASE=25,P=[0,1,2,3,4];
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeImg=s=>typeof s==='string'&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)?s:'';
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const fresh=()=>({slots:[null,null,null,null,null],a:P.map(()=>[0,0,0,0,0]),b:[0,1,2].map(()=>({f:-1,s:-1})),c:P.map(()=>({w:-1,x:false})),order:null,draws:[],pend:[0,0,0,0,0],swap:null,wheel:[{l:'選項 1',w:1},{l:'選項 2',w:1},{l:'選項 3',w:1}]});
let S=fresh();          /* host game state */
let PR={};              /* profiles: id -> {name,gift,photo,at,manual} */
let VT={};              /* votes: id -> {v:{id:n},at} */
let LOCKED=false;       /* public status */
let ROLE='loading';     /* loading | host | player | none */
let MODE='db';          /* db | local */
let DB=null,ME=null;
let draft=null;         /* participant vote draft */
let dirty=false;
let KIOSK=false,PIN='',K={who:null,draft:{}};
try{const k=JSON.parse(sessionStorage.getItem('gx-kiosk')||'null');if(k){KIOSK=!!k.on;PIN=k.pin||''}}catch(e){}
const saveKiosk=()=>{try{sessionStorage.setItem('gx-kiosk',JSON.stringify({on:KIOSK,pin:PIN}))}catch(e){}};
const rnd=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;

/* ---------- toast / banner ---------- */
const banner=(html)=>{const b=$('banner');if(!html){b.hidden=true;return}b.innerHTML=html;b.hidden=false};
let toastT;const toast=t=>{let e=$('toast');if(!e){e=document.createElement('div');e.id='toast';e.style.cssText='position:fixed;left:50%;bottom:calc(96px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:60;background:#0b281e;border:1.5px solid #e6b450;color:#fbf6ec;padding:10px 16px;border-radius:14px;font-weight:700;max-width:90vw;text-align:center';document.body.appendChild(e)}e.textContent=t;e.hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>e.hidden=true,3200)};

/* ---------- storage: one write at a time per doc ---------- */
const q={};
function put(path,val){
  if(MODE==='local'){saveLocal();return Promise.resolve()}
  const s=q[path]||(q[path]={busy:false,next:undefined});
  s.next=JSON.parse(JSON.stringify(val));
  if(s.busy)return;
  const run=()=>{if(s.next===undefined){s.busy=false;return}const v=s.next;s.next=undefined;s.busy=true;
    DB.doc(path).set(v).then(run,err=>{s.busy=false;toast('儲存失敗：請確認主持人已用「可編輯」權限邀請你');console.warn(err)})};
  run();
}
const saveLocal=()=>{try{localStorage.setItem(KEY,JSON.stringify({S,PR,VT,LOCKED}))}catch(e){}};
let hostT;const saveHost=()=>{clearTimeout(hostT);hostT=setTimeout(()=>{if(MODE==='local')saveLocal();else put('host/state',S)},250)};
const profT={},EDIT={};const saveProfile=id=>{EDIT['p'+id]=Date.now();clearTimeout(profT[id]);profT[id]=setTimeout(()=>{if(MODE==='local')saveLocal();else put('profiles/'+id,PR[id])},500)};
const voteT={};const saveVote=id=>{EDIT['v'+id]=Date.now();clearTimeout(voteT[id]);voteT[id]=setTimeout(()=>{if(MODE==='local')saveLocal();else put('votes/'+id,VT[id])},400)};

/* ---------- roster ---------- */
const sid=p=>S.slots[p];
const prof=p=>PR[sid(p)]||null;
const nm=p=>((prof(p)?.name)||'').trim()||('玩家 '+L[p]);
const giftOf=p=>((prof(p)?.gift)||'').trim();
const gl=o=>nm(o)+' 的禮物'+(giftOf(o)?'（'+giftOf(o)+'）':'');
const photoOf=p=>safeImg(prof(p)?.photo);
const avHtml=(src,name,c='')=>src?`<img class="av ${c}" src="${src}" alt="">`:`<span class="av ${c}" aria-hidden="true">${esc(String(name).replace('玩家 ','').charAt(0)||'?')}</span>`;
const av=(p,c='')=>avHtml(photoOf(p),nm(p),c);
const pname=id=>((PR[id]?.name)||'').trim()||'未命名';
const avId=(id,c='')=>avHtml(safeImg(PR[id]?.photo),pname(id),c);
const byJoin=()=>Object.keys(PR).sort((a,b)=>(PR[a].at||0)-(PR[b].at||0));
function fillSlots(){
  if(ROLE!=='host'||!PR_loaded)return;
  let ch=false;
  S.slots=S.slots.map(x=>{if(x&&!PR[x]){ch=true;return null}return x});
  const used=new Set(S.slots.filter(Boolean)),free=byJoin().filter(id=>!used.has(id));
  S.slots=S.slots.map(x=>{if(x)return x;const n=free.shift();if(n){ch=true;return n}return null});
  if(ch)saveHost();
}
let PR_loaded=false;

/* ---------- scores ---------- */
const outs=r=>S.a[r].reduce((x,y)=>x+y,0);
const pA=p=>S.a.reduce((t,r,i)=>t+(outs(i)===2&&!r[p]?2:0),0);
const pB=p=>S.b.reduce((t,r)=>t+(r.f===p?5:r.s===p?3:0),0);
const pC=p=>S.c.reduce((t,r)=>t+(r.w===p?(r.x?5:2):0),0);
const tot=p=>pA(p)+pB(p)+pC(p);
const spent=p=>S.draws.reduce((t,d)=>t+(d.inv[p]||0),0);
const left=p=>Math.max(0,tot(p)-spent(p));
const remaining=()=>P.filter(p=>!S.draws.some(d=>d.w===p));

/* votes by slot */
const vote=(v,o)=>{const x=VT[sid(v)]?.v?.[sid(o)];return typeof x==='number'&&x>0?Math.min(100,x):0};
const vsum=v=>P.reduce((t,o)=>t+(o===v?0:vote(v,o)),0);
const gscore=o=>P.reduce((t,v)=>t+(v===o?0:vote(v,o)),0);
const vtext=s=>s===100?'分配完成':s<100?'還剩 '+(100-s)+' 分':'超過 '+(s-100)+' 分';

/* ---------- images ---------- */
const imgs={};
const img=src=>{if(!imgs[src]){const i=new Image();i.onload=()=>wheels.forEach(w=>w.draw());i.src=src;imgs[src]=i}return imgs[src]};
function readPhoto(file,cb){
  const url=URL.createObjectURL(file),im=new Image();
  im.onload=()=>{const s=Math.min(im.naturalWidth,im.naturalHeight),c=document.createElement('canvas');c.width=c.height=160;
    c.getContext('2d').drawImage(im,(im.naturalWidth-s)/2,(im.naturalHeight-s)/2,s,s,0,0,160,160);
    URL.revokeObjectURL(url);cb(c.toDataURL('image/jpeg',.74))};
  im.onerror=()=>{URL.revokeObjectURL(url);toast('無法讀取這張照片')};
  im.src=url;
}

/* ---------- wheel ---------- */
const COLS=[['#c62b3d','#fff'],['#1f6b45','#fff'],['#e6b450','#2a1d05'],['#f4ecdc','#7a1422'],['#8e1b2c','#fff'],['#2f8a5a','#fff']];
const wheels=[];
function Wheel(cv){
  let rot=0,segs=[],busy=false;
  const hub=(x,R)=>{x.beginPath();x.arc(R,R,R*.13,0,Math.PI*2);x.fillStyle='#e6b450';x.fill();x.lineWidth=3;x.strokeStyle='#7a1422';x.stroke();
    x.beginPath();for(let k=0;k<10;k++){const r=k%2?R*.04:R*.09,t=-Math.PI/2+k*Math.PI/5;x.lineTo(R+Math.cos(t)*r,R+Math.sin(t)*r)}x.closePath();x.fillStyle='#c62b3d';x.fill()};
  const draw=()=>{
    const w=cv.clientWidth;if(!w)return;
    const d=window.devicePixelRatio||1;cv.width=cv.height=Math.round(w*d);
    const x=cv.getContext('2d');x.setTransform(d,0,0,d,0,0);
    const R=w/2,tot=segs.reduce((a,s)=>a+s.w,0);
    x.clearRect(0,0,w,w);
    if(!segs.length||!tot){x.beginPath();x.arc(R,R,R-2,0,Math.PI*2);x.fillStyle='#14422f';x.fill();x.fillStyle='#bcd3c6';x.font='700 16px sans-serif';x.textAlign='center';x.fillText('沒有選項',R,R+R*.35);hub(x,R);return}
    let a=-Math.PI/2;
    segs.forEach((s,i)=>{
      const ang=s.w/tot*Math.PI*2,c=segs.length===1?COLS[0]:COLS[(segs.length%COLS.length===1&&i===segs.length-1)?2:i%COLS.length];
      x.beginPath();x.moveTo(R,R);x.arc(R,R,R-2,a,a+ang);x.closePath();x.fillStyle=c[0];x.fill();
      if(segs.length>1){x.strokeStyle='rgba(230,180,80,.9)';x.lineWidth=2;x.stroke()}
      const mid=a+ang/2;
      x.save();x.translate(R,R);x.rotate(mid);
      if(s.img&&ang>.42){const im=img(s.img);if(im.complete&&im.naturalWidth){const r=Math.min(R*.1,ang*R*.2),cx=R*.33;x.save();x.beginPath();x.arc(cx,0,r,0,Math.PI*2);x.clip();x.rotate(-mid);const sx=cx*Math.cos(mid),sy=cx*Math.sin(mid);x.drawImage(im,sx-r,sy-r,r*2,r*2);x.restore();x.beginPath();x.arc(cx,0,r,0,Math.PI*2);x.strokeStyle='#e6b450';x.lineWidth=2;x.stroke()}}
      if(ang>.12){const fs=Math.max(12,Math.min(R*.1,ang*R*.36));x.font=`800 ${fs}px -apple-system,"PingFang TC","Noto Sans TC",sans-serif`;x.fillStyle=c[1];x.textAlign='right';x.textBaseline='middle';
        let t=s.l;const mw=R*.46;while(t.length>1&&x.measureText(t).width>mw)t=t.slice(0,-1);if(t!==s.l)t=t.slice(0,-1)+'…';x.fillText(t,R*.9,0)}
      x.restore();a+=ang;
    });
    for(let k=0;k<24;k++){const t=k/24*Math.PI*2;x.beginPath();x.arc(R+Math.cos(t)*(R-7),R+Math.sin(t)*(R-7),2.4,0,Math.PI*2);x.fillStyle=k%2?'#fff3c4':'#e6b450';x.fill()}
    hub(x,R);
  };
  const pick=()=>{const tot=segs.reduce((a,s)=>a+s.w,0);let r=rnd()*tot;for(let i=0;i<segs.length;i++){r-=segs[i].w;if(r<0)return i}return segs.length-1};
  const spin=done=>{
    if(busy||!segs.length)return;busy=true;
    const i=pick(),tot=segs.reduce((a,s)=>a+s.w,0);let acc=0,s0=0,e0=0;
    segs.forEach((s,k)=>{const sp=s.w/tot*360;if(k===i){s0=acc;e0=acc+sp}acc+=sp});
    const th=s0+(e0-s0)*(.12+.76*rnd()),cur=((rot%360)+360)%360,delta=((-th-cur)%360+720)%360;
    const dur=reduce?600:5600;rot+=(reduce?360:360*7)+delta;
    cv.style.transition=`transform ${dur}ms cubic-bezier(.12,.7,.08,1)`;cv.style.transform=`rotate(${rot}deg)`;
    setTimeout(()=>{busy=false;done(segs[i],i)},dur+120);
  };
  const o={set(s){segs=s.filter(z=>z.w>0);draw()},draw,spin,get busy(){return busy}};
  wheels.push(o);return o;
}
const wheelRO=new ResizeObserver(()=>wheels.forEach(w=>w.draw()));

/* ---------- modal ---------- */
const modal=(html,btns)=>{$('mbox').innerHTML=html+`<div class="mbtns">${btns.map((b,i)=>`<button class="btn ${b.c||''}" data-mb="${i}" type="button">${esc(b.t)}</button>`).join('')}</div>`;$('modal').hidden=false;
  $('mbox').onclick=e=>{const b=e.target.closest('[data-mb]');if(!b)return;$('modal').hidden=true;btns[+b.dataset.mb].f?.()};$('mbox').querySelector('[data-mb]')?.focus()};

/* ================= HOST: players ================= */
function rPlayers(){
  fillSlots();
  const all=byJoin();
  $('pl').innerHTML=P.map(p=>{const id=sid(p),pr=PR[id];
    const sel=`<select id="slot-${p}" data-slot="${p}" aria-label="第 ${p+1} 位玩家"><option value="">（空位）</option>${all.map(k=>`<option value="${esc(k)}" ${k===id?'selected':''}>${esc(pname(k))}${k===ME?'（我）':PR[k].manual?'（代填）':''}</option>`).join('')}</select>`;
    if(!pr)return `<div class="card pc"><span class="av xl" aria-hidden="true">${L[p]}</span><span class="src">第 ${p+1} 位 · 等待加入</span>${sel}</div>`;
    const editable=MODE==='local'||pr.manual||id===ME;
    return `<div class="card pc">${av(p,'xl')}
      <span class="src">第 ${p+1} 位 · ${id===ME?'主持人':pr.manual?'代填':'參與者自己填寫'}</span>
      ${editable?`<div class="pbtns"><label class="btn sm">拍照<input type="file" accept="image/*" capture="user" data-ph="${esc(id)}" hidden></label><label class="btn sm ghost">相簿<input type="file" accept="image/*" data-ph="${esc(id)}" hidden></label></div>
      <label class="fl">名字<input id="pn-${esc(id)}" data-pn="${esc(id)}" value="${esc(pr.name)}" maxlength="12" autocomplete="off"></label>
      <label class="fl">禮物<input id="pg-${esc(id)}" data-pg="${esc(id)}" value="${esc(pr.gift)}" maxlength="24" placeholder="例如：香氛蠟燭" autocomplete="off"></label>`
      :`<b>${esc(nm(p))}</b><span class="note">${esc(giftOf(p)||'還沒填禮物')}</span>`}
      ${sel}</div>`}).join('');
  const rest=all.filter(id=>!S.slots.includes(id));
  $('extra').innerHTML=rest.length?`<div class="extra"><p class="note">也有加入、但目前沒排進 5 個位置的人（可在上方選單替換）：</p><ul>${rest.map(id=>`<li>${avId(id,'s')}${esc(pname(id))}</li>`).join('')}</ul></div>`:'';
  $('addMe').hidden=!(MODE==='db'&&ME&&!PR[ME]);
}

/* ================= HOST: games ================= */
function rGames(){
  const rk=[...P].sort((a,b)=>tot(b)-tot(a)||a-b);
  $('lb').innerHTML=rk.map((p,i)=>`<div class="lbc ${i===0&&tot(p)>0?'top':''}"><span class="rk">${i+1}</span>${av(p,'lg')}<div style="min-width:0"><div class="nm">${esc(nm(p))}</div><small>A ${pA(p)} · B ${pB(p)} · C ${pC(p)}</small></div><span class="tt">${tot(p)}</span></div>`).join('');
  $('ga').innerHTML=S.a.map((r,ri)=>{const o=outs(ri);return `<div class="round"><div class="rh"><b>第 ${ri+1} 回合</b><span>出題：${esc(nm(ri))}</span><span class="badge ${o===2?'ok':''}">${o===2?'完成':'已標記出局 '+o+'/2'}</span></div>
    <div class="chips">${P.map(p=>`<button type="button" class="chip ${r[p]?'out':''}" data-a="${ri}-${p}" aria-pressed="${!!r[p]}">${av(p,'s')}<span>${esc(nm(p))}</span><em>${r[p]?'出局':o===2?'+2':''}</em></button>`).join('')}</div></div>`}).join('');
  const opt=(v,ex)=>`<option value="-1">—</option>`+P.filter(p=>p!==ex).map(p=>`<option value="${p}" ${v===p?'selected':''}>${esc(nm(p))}</option>`).join('');
  $('gb').innerHTML=S.b.map((r,ri)=>`<div class="round"><div class="rh"><b>第 ${ri+1} 回合</b></div><div class="bsel">
    <label>冠軍（5 分）<select id="gbf-${ri}" data-b="${ri}-f">${opt(r.f)}</select></label>
    <label>亞軍（3 分）<select id="gbs-${ri}" data-b="${ri}-s">${opt(r.s)}</select></label></div></div>`).join('');
  $('gc').innerHTML=S.c.map((r,ri)=>`<div class="round"><div class="rh"><b>第 ${ri+1} 回合</b><span>出題：${esc(nm(ri))}</span></div><div class="bsel">
    <label>得分者<select id="gcw-${ri}" data-c="${ri}">${opt(r.w,ri)}</select></label>
    <label class="ck"><input type="checkbox" id="gcx-${ri}" data-cx="${ri}" ${r.x?'checked':''}>精準猜中（5 分）</label></div></div>`).join('');
}

/* ================= HOST: votes ================= */
function rVotes(){
  $('vt').innerHTML=P.map(v=>{const id=sid(v);
    if(!id)return `<div class="card"><div class="ch"><span class="av s">${L[v]}</span><b>第 ${v+1} 位（空位）</b></div></div>`;
    const s=vsum(v),editable=MODE==='local'||PR[id]?.manual||id===ME,has=!!VT[id];
    return `<div class="card"><div class="ch">${av(v,'s')}<b>${esc(nm(v))} 的投票</b><span id="vr-${v}" class="badge ${s===100?'ok':s>100?'bad':''}">${!editable&&!has?'尚未投票':vtext(s)}</span></div>
    ${P.filter(o=>o!==v&&sid(o)).map(o=>editable
      ?`<label class="vrow"><span>${esc(gl(o))}</span><input id="v-${esc(id)}-${o}" type="number" inputmode="numeric" min="0" max="100" data-hv="${v}-${o}" value="${vote(v,o)||''}" placeholder="0"></label>`
      :`<div class="vrow"><span>${esc(gl(o))}</span><b style="text-align:center">${vote(v,o)}</b></div>`).join('')}
    ${!editable?`<p class="note" style="margin:6px 0 0">由 ${esc(nm(v))} 在自己的裝置上投票</p>`:''}</div>`}).join('');
  rVres();
}
function rVres(){
  const filled=P.every(p=>sid(p));
  const ok=filled&&P.every(v=>vsum(v)===100);
  const ord=[...P].sort((a,b)=>gscore(a)-gscore(b)||a-b);
  const show=S.order||ord;
  $('vres').innerHTML=`<ol class="olist">${show.map((o,i)=>`<li><span class="no">第 ${i+1} 抽</span>${av(o,'s')}<span class="gn">${esc(gl(o))}</span><span class="sc">${gscore(o)} 分</span></li>`).join('')}</ol>
    ${S.order?`<p class="note">抽籤順序已確定，參與者已無法再修改投票。${S.draws.length?'抽籤已開始。':''}</p><div class="mbtns" style="justify-content:flex-start"><a class="btn gold" href="#draw">前往抽籤</a><button class="btn ghost" id="unlock" type="button">重新開放投票</button></div>`
      :`<p class="note">${!filled?'5 個位置都要有玩家。':ok?'五個人都投完了，同分時依玩家順序排列。':'每個人都要剛好分配 100 分，才能確定順序。'}</p><button class="btn gold" id="lockOrder" type="button" ${ok?'':'disabled'}>確定抽籤順序並結束投票</button>`}`;
}

/* ================= HOST: draw ================= */
function finalMap(){
  const m={};S.draws.forEach(d=>m[d.o]=d.w);
  if(S.swap&&S.order){const q=S.swap.q,last=S.order[4],qd=S.draws.find(d=>d.w===q);if(qd){m[qd.o]=last;m[last]=q}}
  return m;
}
let dW=null,fW=null;
function drawState(){
  const k=S.draws.length;
  if(S.swap||k===5)return{mode:'done'};
  const o=S.order[k],pool=remaining().filter(p=>p!==o);
  if(!pool.length)return{mode:'swap',o};
  return{mode:'draw',o,pool,k};
}
function rDraw(){
  const box=$('dr');
  if(!S.order){box.innerHTML=`<div class="card empty"><h3 style="font-size:24px;margin-bottom:8px">還沒有抽籤順序</h3><p class="note">請先完成第三關投票並確定順序。</p><a class="btn gold" href="#votes">前往投票</a></div>`;dW=null;return}
  const st=drawState(),fm=finalMap();
  const prog=`<div class="prog">${S.order.map((o,i)=>{const done=fm[o]!==undefined,now=st.mode!=='done'&&i===S.draws.length;
    return `<div class="pg ${now?'now':''} ${done?'done':''}">${av(o,'s')}<span>${i+1}. ${esc(nm(o))} 的禮物</span>${done?`<b>→ ${esc(nm(fm[o]))}</b>`:''}</div>`}).join('')}</div>`;
  const tools=`<div class="tools">${S.draws.length?'<button class="btn ghost sm" id="undo" type="button">復原上一筆</button>':''}</div>`;
  if(st.mode==='done'){
    box.innerHTML=prog+`<div class="card"><h3 style="font-size:clamp(24px,4vw,32px);margin-bottom:14px">聖誕快樂！大家的禮物</h3><div class="res">${P.map(r=>{const o=+Object.keys(fm).find(k=>fm[k]===r);return `<div class="rc">${av(r,'lg')}<div><b>${esc(nm(r))}</b><small>獲得 ${esc(gl(o))}</small></div></div>`}).join('')}</div>${S.swap?'<p class="note" style="margin-top:12px">本場有進行交換轉盤。</p>':''}</div>`+tools;
    dW=null;return;
  }
  let side;
  if(st.mode==='swap'){
    side=`<div class="card"><div class="now-h">${av(st.o,'lg')}<div><h3>交換轉盤</h3><p>只剩 ${esc(nm(st.o))} 還沒拿到禮物，但最後一份是他自己的。</p></div></div>
      <p>已抽到禮物的 4 個人以相同比例上轉盤。轉中的人把手上的禮物交給 ${esc(nm(st.o))}，自己拿走 ${esc(gl(st.o))}。</p></div>`;
  }else{
    const tw=st.pool.reduce((t,p)=>t+BASE+(S.pend[p]||0),0);
    side=`<div class="card"><div class="now-h">${av(st.o,'lg')}<div><h3>第 ${st.k+1} 抽：${esc(nm(st.o))} 的禮物</h3><p>${esc(giftOf(st.o)||'（未填禮物名稱）')} · ${esc(nm(st.o))} 不參加這一抽</p></div></div>
      <div>${st.pool.map(p=>`<div class="ir">${av(p,'s')}<div class="in"><b>${esc(nm(p))}</b><small>可用積分 ${left(p)}</small></div>
        <div class="step"><button type="button" data-st="${p}" data-d="-1" aria-label="減少">−</button><input id="iv-${p}" data-iv="${p}" type="number" inputmode="numeric" min="0" max="${left(p)}" value="${S.pend[p]||0}" aria-label="${esc(nm(p))} 投入積分"><button type="button" data-st="${p}" data-d="1" aria-label="增加">+</button></div>
        <span class="pct" id="pc-${p}">${Math.round((BASE+(S.pend[p]||0))/tw*100)}%</span></div>`).join('')}</div></div>`;
  }
  box.innerHTML=prog+`<div class="drawgrid"><div><div class="wheel"><canvas id="dwc"></canvas></div><div class="spinrow"><button class="btn gold" id="spinD" type="button">${st.mode==='swap'?'轉動交換轉盤':'轉動轉盤'}</button></div></div><div>${side}${tools}</div></div>`;
  wheels.length=0;dW=Wheel($('dwc'));if(fW)wheels.push(fW);
  wheelRO.observe($('dwc'));setDrawSegs();
}
function setDrawSegs(){
  if(!dW)return;const st=drawState();
  if(st.mode==='swap'){dW.set(S.draws.map(d=>({l:nm(d.w),w:1,img:photoOf(d.w),p:d.w})));return}
  if(st.mode==='draw')dW.set(st.pool.map(p=>({l:nm(p),w:BASE+(S.pend[p]||0),img:photoOf(p),p})));
}
function updPct(){
  const st=drawState();if(st.mode!=='draw')return;
  const tw=st.pool.reduce((t,p)=>t+BASE+(S.pend[p]||0),0);
  st.pool.forEach(p=>{const e=$('pc-'+p);if(e)e.textContent=Math.round((BASE+(S.pend[p]||0))/tw*100)+'%'});
  setDrawSegs();
}
function spinDraw(){
  const st=drawState();if(!dW||dW.busy)return;
  $('spinD').disabled=true;
  dW.spin(seg=>{
    if(st.mode==='swap'){const g=S.draws.find(d=>d.w===seg.p).o;
      modal(`${av(seg.p,'xl')}<h3>${esc(nm(seg.p))}</h3><p>把 ${esc(gl(g))} 交給 ${esc(nm(st.o))}，自己拿走 ${esc(gl(st.o))}</p>`,[{t:'確認',c:'gold',f:()=>{S.swap={q:seg.p};saveHost();render()}}]);
    }else{
      modal(`${av(seg.p,'xl')}<h3>${esc(nm(seg.p))} 抽中了！</h3><p>獲得 ${esc(gl(st.o))}</p>`,[{t:'確認',c:'gold',f:()=>{const inv=[0,0,0,0,0];st.pool.forEach(p=>inv[p]=Math.min(S.pend[p]||0,left(p)));S.draws.push({o:st.o,inv,w:seg.p});S.pend=[0,0,0,0,0];saveHost();render()}}]);
    }
  });
}

/* ================= HOST: free wheel ================= */
function rWheel(){
  const tw=S.wheel.reduce((t,w)=>t+(+w.w>0?+w.w:0),0)||1;
  $('wl').innerHTML=S.wheel.map((w,i)=>`<div class="wr"><input id="wl-${i}" data-wl="${i}" value="${esc(w.l)}" maxlength="16" aria-label="選項名稱"><input id="ww-${i}" data-ww="${i}" type="number" inputmode="decimal" min="0" value="${esc(w.w)}" aria-label="比例"><button type="button" data-wd="${i}" aria-label="刪除">×</button><span class="p" id="wp-${i}">${Math.round((+w.w>0?+w.w:0)/tw*1000)/10}%</span></div>`).join('');
  if(!fW){fW=Wheel($('fw'));wheelRO.observe($('fw'))}
  setFree();
}
const setFree=()=>{fW&&fW.set(S.wheel.map(w=>({l:w.l||'—',w:+w.w>0?+w.w:0,img:safeImg(w.img)})))};
function updFreePct(){const tw=S.wheel.reduce((t,w)=>t+(+w.w>0?+w.w:0),0)||1;S.wheel.forEach((w,i)=>{const e=$('wp-'+i);if(e)e.textContent=Math.round((+w.w>0?+w.w:0)/tw*1000)/10+'%'});setFree()}

/* ================= PARTICIPANT ================= */
function myProfile(){if(!PR[ME])PR[ME]={name:'',gift:'',photo:'',at:Date.now()};return PR[ME]}
function rMe(){
  const pr=PR[ME]||{name:'',gift:'',photo:''};
  $('mecard').innerHTML=`${avHtml(safeImg(pr.photo),pr.name||'我','xl')}
    <div class="pbtns"><label class="btn">拍照<input type="file" accept="image/*" capture="user" data-myph="1" hidden></label><label class="btn ghost">從相簿選<input type="file" accept="image/*" data-myph="1" hidden></label></div>
    <label class="fl">我的名字<input id="my-name" data-my="name" value="${esc(pr.name)}" maxlength="12" autocomplete="off" placeholder="大家怎麼稱呼你"></label>
    <label class="fl">我帶來的禮物<input id="my-gift" data-my="gift" value="${esc(pr.gift)}" maxlength="24" autocomplete="off" placeholder="例如：香氛蠟燭"></label>
    <div class="sync" id="mysync">${PR[ME]?'已同步給主持人':'填寫後會自動同步給主持人'}</div>`;
}
const others=()=>byJoin().filter(id=>id!==ME);
function rMyVote(){
  if(!PR[ME]){$('myv').innerHTML=`<p>請先到「我的資料」填寫名字和禮物，再回來投票。</p><a class="btn gold" href="#me">填寫我的資料</a>`;return}
  const ids=others();
  if(!draft)draft=Object.assign({},VT[ME]?.v||{});
  const sum=ids.reduce((t,id)=>t+(draft[id]||0),0);
  const sent=VT[ME]&&ids.every(id=>(VT[ME].v[id]||0)===(draft[id]||0));
  $('myv').innerHTML=(LOCKED?`<p class="badge bad" style="display:inline-block;margin:0 0 12px">投票已結束</p>`:'')+
    (ids.length?ids.map(id=>`<label class="vrow">${avId(id,'s')}<span>${esc(pname(id))} 的禮物${PR[id].gift?.trim()?'（'+esc(PR[id].gift.trim())+'）':''}</span><input id="mv-${esc(id)}" type="number" inputmode="numeric" min="0" max="100" data-mv="${esc(id)}" value="${draft[id]||''}" placeholder="0" ${LOCKED?'disabled':''}></label>`).join('')
      :'<p class="note">其他人還沒加入，等大家填完資料後就會出現在這裡。</p>')+
    `<div class="ft"><span id="mvsum" class="badge ${sum===100?'ok':sum>100?'bad':''}">${vtext(sum)}</span><span class="note" id="mvst">${sent?'已送出，主持人看得到':VT[ME]?'有修改尚未送出':''}</span><button class="btn gold" id="sendVote" type="button" ${LOCKED||sum!==100||!ids.length?'disabled':''}>送出投票</button></div>`;
}
function updMyVote(){
  const ids=others(),sum=ids.reduce((t,id)=>t+(draft[id]||0),0),b=$('mvsum');
  if(b){b.textContent=vtext(sum);b.className='badge '+(sum===100?'ok':sum>100?'bad':'')}
  const st=$('mvst');if(st)st.textContent=VT[ME]?'有修改尚未送出':'';
  const sb=$('sendVote');if(sb)sb.disabled=LOCKED||sum!==100;
}


/* ================= KIOSK (pass the device) ================= */
const slotOf=id=>S.slots.indexOf(id);
function rTurn(){
  const box=$('turnbox');
  if(K.who===null){
    box.innerHTML=`<p style="margin:0 0 14px;font-size:18px;font-weight:700">輪到誰了？點選你自己</p><div class="who">${P.map(p=>{const id=sid(p);
      if(!id)return `<button type="button" class="whob new" data-kpick="new-${p}"><span class="av xl" aria-hidden="true">+</span><b>新玩家加入</b><span class="note">第 ${p+1} 位</span></button>`;
      const done=!!VT[id];
      return `<button type="button" class="whob" data-kpick="${p}">${av(p,'xl')}<b>${esc(nm(p))}</b><span class="badge ${done?'ok':''}">${done?'已投票':'尚未投票'}</span></button>`}).join('')}</div>`;
    return;
  }
  const p=K.who,id=sid(p),pr=PR[id]||{};
  const tg=P.filter(o=>o!==p&&sid(o));
  const sum=tg.reduce((t,o)=>t+(K.draft[o]||0),0);
  const canVote=tg.length===4&&!LOCKED;
  box.innerHTML=`<div class="kgrid">
    <div class="card me">${av(p,'xl')}
      <div class="pbtns"><label class="btn">拍照<input type="file" accept="image/*" capture="user" data-kph="1" hidden></label><label class="btn ghost">從相簿選<input type="file" accept="image/*" data-kph="1" hidden></label></div>
      <label class="fl">我的名字<input id="k-name" data-kn="1" value="${esc(pr.name)}" maxlength="12" autocomplete="off"></label>
      <label class="fl">我帶來的禮物<input id="k-gift" data-kg="1" value="${esc(pr.gift)}" maxlength="24" autocomplete="off" placeholder="例如：香氛蠟燭"></label>
    </div>
    <div class="card myv" style="max-width:none">
      <h3 style="font-size:22px;color:var(--gold);margin-bottom:6px">我的投票</h3>
      ${LOCKED?'<p class="badge bad" style="display:inline-block">投票已結束</p>'
       :tg.length<4?'<p class="note">其他人還沒全部加入，先填好資料，等大家都加入後再回來投票。</p>'
       :`<p class="note" style="margin-top:0">把 100 分分給別人的禮物，送出後其他人看不到。${VT[id]?'你之前已經投過；這次填滿 100 分會取代舊的投票，不填則保留原本的。':''}</p>
        ${tg.map(o=>`<label class="vrow">${av(o,'s')}<span>${esc(gl(o))}</span><input id="kv-${o}" type="number" inputmode="numeric" min="0" max="100" data-kv="${o}" value="${K.draft[o]||''}" placeholder="0"></label>`).join('')}
        <div class="ft"><span id="kvsum" class="badge ${sum===100?'ok':sum>100?'bad':''}">${vtext(sum)}</span></div>`}
    </div></div>
    <div class="kfoot"><button class="btn ghost" id="kCancel" type="button">返回</button><button class="btn gold" id="kDone" type="button">完成並交給下一位</button></div>`;
}
function kDone(){
  const p=K.who,id=sid(p);if(id==null)return;
  const tg=P.filter(o=>o!==p&&sid(o)),sum=tg.reduce((t,o)=>t+(K.draft[o]||0),0);
  if(tg.length===4&&!LOCKED&&sum!==0&&sum!==100){toast('投票要剛好 100 分，或全部留空');return}
  if(sum===100&&!LOCKED){const v={};tg.forEach(o=>{if(K.draft[o])v[sid(o)]=K.draft[o]});VT[id]={v,at:Date.now()};saveVote(id)}
  K={who:null,draft:{}};
  modal('<h3>完成了！</h3><p>請把裝置交給下一位。</p>',[{t:'下一位',c:'gold',f:()=>{scrollTo({top:0});rTurn()}}]);
  rTurn();
}
function kioskOn(){
  modal('<h3>開啟參與者模式</h3><p>設定一組離開密碼，避免其他人回到主持畫面（可留空）。</p><input id="pinIn" type="password" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="例如 1225" style="margin-bottom:16px;text-align:center">',
    [{t:'取消',c:'ghost'},{t:'開啟',c:'gold',f:()=>{PIN=($('pinIn')?.value||'').trim();KIOSK=true;K={who:null,draft:{}};saveKiosk();location.hash='turn';route()}}]);
  setTimeout(()=>$('pinIn')?.focus(),50);
}
function kioskOff(){
  const go=()=>{KIOSK=false;PIN='';K={who:null,draft:{}};saveKiosk();location.hash='players';route()};
  if(!PIN){go();return}
  modal('<h3>主持人返回</h3><p>請輸入離開密碼</p><input id="pinOut" type="password" inputmode="numeric" maxlength="8" autocomplete="off" style="margin-bottom:16px;text-align:center">',
    [{t:'取消',c:'ghost'},{t:'確認',c:'gold',f:()=>{if(($('pinOut')?.value||'').trim()===PIN)go();else toast('密碼不正確')}}]);
  setTimeout(()=>$('pinOut')?.focus(),50);
}

/* ================= routing ================= */
const TABS={kiosk:['rules','turn'],host:['rules','players','games','votes','draw','wheel'],player:['rules','me','myvote'],none:['rules'],loading:['rules']};
const role=()=>ROLE==='host'&&KIOSK?'kiosk':ROLE;
const cur=()=>{const t=location.hash.slice(1),ok=TABS[role()]||['rules'];return ok.includes(t)?t:(role()==='kiosk'?'turn':'rules')};
function render(){
  const a=document.activeElement;
  if(a&&a.closest&&a.closest('main')&&/INPUT|SELECT|TEXTAREA/.test(a.tagName)&&a.type!=='file'){dirty=true;return}
  dirty=false;
  const t=cur();
  if(t==='players')rPlayers();else if(t==='games')rGames();else if(t==='votes')rVotes();else if(t==='draw')rDraw();else if(t==='wheel')rWheel();
  else if(t==='turn')rTurn();else if(t==='me')rMe();else if(t==='myvote')rMyVote();
}
document.addEventListener('focusout',()=>setTimeout(()=>{if(dirty)render()},60));
function route(){
  const ae=document.activeElement;if(ae&&ae!==document.body&&ae.blur)ae.blur();
  const t=cur();
  document.querySelectorAll('nav a').forEach(a=>{const r=a.dataset.role;a.hidden=!!r&&r!==role();a.getAttribute('href')==='#'+t?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current')});
  document.querySelectorAll('main>section').forEach(s=>s.hidden=s.id!=='t-'+t);
  dirty=false;render();
  wheels.forEach(w=>w.draw());
}
addEventListener('hashchange',()=>{route();scrollTo({top:0})});

/* ================= events ================= */
const clampInt=(v,lo,hi)=>{v=parseInt(v,10);if(isNaN(v))v=0;return Math.max(lo,Math.min(hi,v))};
document.addEventListener('input',e=>{
  const d=e.target.dataset,v=e.target.value;
  if(d.pn!==undefined&&PR[d.pn]){PR[d.pn].name=v;saveProfile(d.pn)}
  else if(d.pg!==undefined&&PR[d.pg]){PR[d.pg].gift=v;saveProfile(d.pg)}
  else if(d.hv){const[a,b]=d.hv.split('-').map(Number),id=sid(a),to=sid(b);if(!id||!to)return;VT[id]=VT[id]||{v:{},at:Date.now()};VT[id].v=Object.assign({},VT[id].v,{[to]:clampInt(v,0,100)});VT[id].at=Date.now();const s=vsum(a),bd=$('vr-'+a);if(bd){bd.textContent=vtext(s);bd.className='badge '+(s===100?'ok':s>100?'bad':'')}rVres();saveVote(id)}
  else if(d.iv!==undefined){const p=+d.iv;S.pend[p]=clampInt(v,0,left(p));updPct();saveHost()}
  else if(d.wl!==undefined){S.wheel[+d.wl].l=v;setFree();saveHost()}
  else if(d.ww!==undefined){const n=parseFloat(v);S.wheel[+d.ww].w=isNaN(n)||n<0?0:n;updFreePct();saveHost()}
  else if(d.my){const pr=myProfile();pr[d.my]=v;$('mysync').textContent='同步中…';saveProfile(ME);clearTimeout(profT.ui);profT.ui=setTimeout(()=>{const s=$('mysync');if(s)s.textContent='已同步給主持人'},1400)}
  else if(d.mv!==undefined){draft[d.mv]=clampInt(v,0,100);updMyVote()}
  else if(d.kn||d.kg){const id=sid(K.who);if(!id||!PR[id])return;PR[id][d.kn?'name':'gift']=v;saveProfile(id)}
  else if(d.kv!==undefined){K.draft[+d.kv]=clampInt(v,0,100);const tg=P.filter(o=>o!==K.who&&sid(o)),sm=tg.reduce((t,o)=>t+(K.draft[o]||0),0),b=$('kvsum');if(b){b.textContent=vtext(sm);b.className='badge '+(sm===100?'ok':sm>100?'bad':'')}}
});
document.addEventListener('change',e=>{
  const d=e.target.dataset,f=e.target.files&&e.target.files[0];
  if(d.ph!==undefined&&f){const id=d.ph;readPhoto(f,src=>{if(!PR[id])return;PR[id].photo=src;saveProfile(id);render()});e.target.value=''}
  else if(d.kph&&f){const id=sid(K.who);readPhoto(f,src=>{if(!PR[id])return;PR[id].photo=src;saveProfile(id);rTurn()});e.target.value=''}
  else if(d.myph&&f){readPhoto(f,src=>{myProfile().photo=src;saveProfile(ME);rMe()});e.target.value=''}
  else if(d.slot!==undefined){const p=+d.slot,id=e.target.value||null;const other=S.slots.indexOf(id);if(id&&other>=0&&other!==p)S.slots[other]=S.slots[p];S.slots[p]=id;saveHost();e.target.blur();rPlayers()}
  else if(d.b){const[r,k]=d.b.split('-');const v=+e.target.value;S.b[+r][k]=v;const ok=k==='f'?'s':'f';if(v>=0&&S.b[+r][ok]===v)S.b[+r][ok]=-1;saveHost();e.target.blur();rGames()}
  else if(d.c!==undefined){S.c[+d.c].w=+e.target.value;saveHost();e.target.blur();rGames()}
  else if(d.cx!==undefined){S.c[+d.cx].x=e.target.checked;saveHost();e.target.blur();rGames()}
  else if(d.iv!==undefined){e.target.value=S.pend[+d.iv]}
});
const setLock=v=>{LOCKED=v;if(MODE==='local')saveLocal();else put('public/status',{locked:v})};
document.addEventListener('click',e=>{
  const t=e.target.closest('button,[data-a]');if(!t)return;const d=t.dataset;
  if(d.a){const[r,p]=d.a.split('-').map(Number);if(!S.a[r][p]&&outs(r)>=2)return;S.a[r][p]=S.a[r][p]?0:1;saveHost();rGames()}
  else if(d.st!==undefined){const p=+d.st;S.pend[p]=clampInt((S.pend[p]||0)+ +d.d,0,left(p));const i=$('iv-'+p);if(i)i.value=S.pend[p];updPct();saveHost()}
  else if(d.wd!==undefined){S.wheel.splice(+d.wd,1);saveHost();rWheel()}
  else if(t.id==='lockOrder'){S.order=[...P].sort((a,b)=>gscore(a)-gscore(b)||a-b);S.draws=[];S.swap=null;S.pend=[0,0,0,0,0];saveHost();setLock(true);rVres()}
  else if(t.id==='unlock'){const go=()=>{S.order=null;S.draws=[];S.swap=null;S.pend=[0,0,0,0,0];saveHost();setLock(false);rVres()};S.draws.length?modal('<h3>重新開放投票？</h3><p>已抽出的結果會全部清除，投入的積分也會退回。</p>',[{t:'取消',c:'ghost'},{t:'重新開放',f:go}]):go()}
  else if(t.id==='spinD'){spinDraw()}
  else if(t.id==='undo'){modal('<h3>復原上一筆？</h3><p>上一次的抽籤結果會被取消，積分退回。</p>',[{t:'取消',c:'ghost'},{t:'復原',f:()=>{if(S.swap)S.swap=null;else{const x=S.draws.pop();if(x)S.pend=x.inv.slice()}saveHost();render()}}])}
  else if(t.id==='spinW'){if(!fW||fW.busy)return;if(!S.wheel.some(w=>+w.w>0))return;t.disabled=true;fW.spin(seg=>{t.disabled=false;modal(`${seg.img?`<img class="av xl" src="${seg.img}" alt="">`:''}<h3>${esc(seg.l)}</h3><p>轉盤結果</p>`,[{t:'好',c:'gold'}])})}
  else if(t.id==='wAdd'){S.wheel.push({l:'選項 '+(S.wheel.length+1),w:1});saveHost();rWheel()}
  else if(t.id==='wPl'){S.wheel=P.filter(p=>sid(p)).map(p=>({l:nm(p),w:1,img:photoOf(p)}));saveHost();rWheel()}
  else if(t.id==='wEq'){S.wheel.forEach(w=>w.w=1);saveHost();rWheel()}
  else if(t.id==='addMe'){PR[ME]={name:'主持人',gift:'',photo:'',at:Date.now()};saveProfile(ME);rPlayers()}
  else if(t.id==='addManual'){const id='m'+Date.now().toString(36);PR[id]={name:'代填玩家',gift:'',photo:'',at:Date.now(),manual:true};saveProfile(id);fillSlots();rPlayers()}
  else if(t.id==='resetAll'){modal('<h3>清除遊戲紀錄？</h3><p>遊戲分數、抽籤順序與抽籤結果會清除，玩家資料和投票會保留。</p>',[{t:'取消',c:'ghost'},{t:'清除',f:()=>{const keep={slots:S.slots,wheel:S.wheel};S=Object.assign(fresh(),keep);saveHost();setLock(false);render()}}])}
  else if(t.id==='sendVote'){const ids=others(),v={};ids.forEach(id=>{if(draft[id])v[id]=draft[id]});VT[ME]={v,at:Date.now()};saveVote(ME);toast('投票已送出');setTimeout(rMyVote,450)}
  else if(t.id==='goLocal'){startLocal()}
  else if(t.id==='kioskOn'||t.id==='kioskOn2'){kioskOn()}
  else if(t.id==='kioskOff'){kioskOff()}
  else if(d.kpick!==undefined){let p;if(String(d.kpick).startsWith('new-')){p=+d.kpick.slice(4);const id='m'+Date.now().toString(36);PR[id]={name:'',gift:'',photo:'',at:Date.now(),manual:true};S.slots[p]=id;saveProfile(id);saveHost()}else p=+d.kpick;K={who:p,draft:{}};scrollTo({top:0});rTurn();setTimeout(()=>{const n=$('k-name');if(n&&!n.value)n.focus()},50)}
  else if(t.id==='kCancel'){K={who:null,draft:{}};rTurn()}
  else if(t.id==='kDone'){kDone()}
});
addEventListener('keydown',e=>{if(e.key==='Enter'&&(e.target.id==='pinIn'||e.target.id==='pinOut')){$('mbox').querySelector('.btn.gold')?.click();return}if(e.key==='Escape'&&!$('modal').hidden&&!/抽中|交給/.test($('mbox').textContent))$('modal').hidden=true});

/* ================= boot ================= */
function startLocal(){
  MODE='local';ROLE='host';banner('');
  try{const x=JSON.parse(localStorage.getItem(KEY));if(x){S=Object.assign(fresh(),x.S||{});PR=x.PR||{};VT=x.VT||{};LOCKED=!!x.LOCKED}}catch(e){}
  if(!Object.keys(PR).length){P.forEach(i=>PR['L'+i]={name:'玩家 '+L[i],gift:'',photo:'',at:i,manual:true});saveLocal()}
  PR_loaded=true;fillSlots();
  if(location.hash.slice(1)==='me'||location.hash.slice(1)==='myvote')location.hash='players';
  route();
}
const docs=snap=>(snap.docs||[]).map(d=>[d.id??d.ref?.id,typeof d.data==='function'?d.data():{}]);
async function startDb(){
  const cl=window.claude;
  let timer=setTimeout(()=>{if(ROLE==='loading'){ROLE='none';noAccess();route()}},12000);
  let db=null,user=null;
  try{[db,user]=await Promise.all([cl.use('db'),cl.use('user')])}catch(e){}
  clearTimeout(timer);
  if(!db||!user){ROLE='none';noAccess();route();return}
  DB=db;
  let owner=false;try{owner=!!(await user.isOwner());ME=await user.id()}catch(e){}
  if(!ME){ROLE='none';noAccess();route();return}
  ROLE=owner?'host':'player';
  banner('');
  if(ROLE==='host'){
    try{const s=await db.doc('host/state').get();if(s.exists)S=Object.assign(fresh(),s.data())}catch(e){}
    db.collection('profiles').onSnapshot(snap=>{const n={};docs(snap).forEach(([id,v])=>{if(id)n[id]=Object.assign({name:'',gift:'',photo:'',at:0},v)});
      for(const k in PR){if(Date.now()-(EDIT['p'+k]||0)<4000)n[k]=PR[k]}PR=n;PR_loaded=!snap.metadata?.fromCache;fillSlots();render()},e=>console.warn(e));
    db.collection('votes').onSnapshot(snap=>{const n={};docs(snap).forEach(([id,v])=>{if(id)n[id]={v:Object.assign({},v.v||{}),at:v.at||0}});for(const k in VT)if(Date.now()-(EDIT['v'+k]||0)<4000)n[k]=VT[k];VT=n;render()},e=>console.warn(e));
  }else{
    db.collection('profiles').onSnapshot(snap=>{const n={};docs(snap).forEach(([id,v])=>{if(id)n[id]=Object.assign({name:'',gift:'',photo:'',at:0},v)});if(PR[ME]&&Date.now()-(EDIT['p'+ME]||0)<4000)n[ME]=PR[ME];PR=n;render()},e=>console.warn(e));
    try{const s=await db.doc('votes/'+ME).get();if(s.exists){const v=s.data();VT[ME]={v:Object.assign({},v.v||{}),at:v.at||0}}}catch(e){}
    if(!location.hash||location.hash==='#rules')location.hash='me';
  }
  db.doc('public/status').onSnapshot(s=>{LOCKED=!!(s.exists&&s.data().locked);if(cur()==='myvote')rMyVote()},()=>{});
  route();
}
function noAccess(){
  banner(`無法連線到共享資料。請確認你已登入 Claude，並由主持人以「可編輯」權限邀請你打開這個頁面。<br><button class="btn gold" id="goLocal" type="button">改用這台裝置單機主持</button>`);
}

/* ================= music (public-domain carols, synthesized) ================= */
const SONGS=[
  {bpm:150,n:'E4 1,E4 1,E4 2,E4 1,E4 1,E4 2,E4 1,G4 1,C4 1.5,D4 .5,E4 4,F4 1,F4 1,F4 1.5,F4 .5,F4 1,E4 1,E4 1,E4 .5,E4 .5,E4 1,D4 1,D4 1,E4 1,D4 2,G4 2,E4 1,E4 1,E4 2,E4 1,E4 1,E4 2,E4 1,G4 1,C4 1.5,D4 .5,E4 4,F4 1,F4 1,F4 1.5,F4 .5,F4 1,E4 1,E4 1,E4 .5,E4 .5,G4 1,G4 1,F4 1,D4 1,C4 4'},
  {bpm:132,n:'D4 1,G4 1,G4 .5,A4 .5,G4 .5,F#4 .5,E4 1,C4 1,E4 1,A4 1,A4 .5,B4 .5,A4 .5,G4 .5,F#4 1,D4 1,D4 1,B4 1,B4 .5,C5 .5,B4 .5,A4 .5,G4 1,E4 1,D4 .5,D4 .5,E4 1,A4 1,F#4 1,G4 3'},
  {bpm:126,n:'G4 1.5,F4 .5,E4 1,D4 1,C4 1,D4 1,E4 1,C4 1,D4 .5,E4 .5,F4 .5,D4 .5,E4 1.5,D4 .5,C4 1,B3 1,C4 2,G4 1.5,F4 .5,E4 1,D4 1,C4 1,D4 1,E4 1,C4 1,D4 .5,E4 .5,F4 .5,D4 .5,E4 1.5,D4 .5,C4 1,B3 1,C4 2,D4 1.5,E4 .5,F4 1,D4 1,E4 1.5,F4 .5,G4 1,D4 1,E4 .5,F#4 .5,G4 1,A4 .5,B4 .5,C5 1,B4 1,A4 1,G4 2,G4 1.5,F4 .5,E4 1,D4 1,C4 1,D4 1,E4 1,C4 1,A4 .5,A4 .5,A4 .5,A4 .5,G4 1.5,F4 .5,E4 1,D4 1,C4 2'},
  {bpm:88,n:'G4 1.5,A4 .5,G4 1,E4 3,G4 1.5,A4 .5,G4 1,E4 3,D5 2,D5 1,B4 3,C5 2,C5 1,G4 3,A4 2,A4 1,C5 1.5,B4 .5,A4 1,G4 1.5,A4 .5,G4 1,E4 3,A4 2,A4 1,C5 1.5,B4 .5,A4 1,G4 1.5,A4 .5,G4 1,E4 3,D5 2,D5 1,F5 1.5,D5 .5,B4 1,C5 3,E5 3,C5 1,G4 1,E4 1,G4 1.5,F4 .5,D4 1,C4 3'}
].map(s=>({bpm:s.bpm,n:s.n.split(',').map(x=>{const[a,b]=x.trim().split(' ');return[a,+b]})}));
const midi=n=>{const m=n.match(/^([A-G])(#?)(\d)$/);return 12*(+m[3]+1)+{C:0,D:2,E:4,F:5,G:7,A:9,B:11}[m[1]]+(m[2]?1:0)};
let AC=null,master=null,playing=false,song=0,idx=0,nextT=0,sched=null;
function note(f,t,dur){
  const o1=AC.createOscillator(),o2=AC.createOscillator(),g=AC.createGain(),g2=AC.createGain();
  o1.type='sine';o2.type='triangle';o1.frequency.value=f;o2.frequency.value=f*2;
  g2.gain.value=.18;o2.connect(g2).connect(g);o1.connect(g);g.connect(master);
  const len=Math.max(.6,dur*1.8);
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.32,t+.01);g.gain.exponentialRampToValueAtTime(.001,t+len);
  o1.start(t);o2.start(t);o1.stop(t+len+.05);o2.stop(t+len+.05);
}
function tickMusic(){
  while(nextT<AC.currentTime+.25){
    const s=SONGS[song],[n,b]=s.n[idx],beat=60/s.bpm;
    const f=440*Math.pow(2,(midi(n)-69)/12);note(f,nextT,b*beat);
    if(idx%4===0)note(f/4,nextT,b*beat*1.2);
    nextT+=b*beat;idx++;
    if(idx>=s.n.length){idx=0;song=(song+1)%SONGS.length;nextT+=beat*2}
  }
}
function toggleMusic(){
  const b=$('music');
  try{
    if(!AC){AC=new (window.AudioContext||window.webkitAudioContext)();master=AC.createGain();master.gain.value=.35;master.connect(AC.destination)}
    if(playing){playing=false;clearInterval(sched);AC.suspend();b.setAttribute('aria-pressed','false');b.setAttribute('aria-label','播放聖誕音樂');return}
    AC.resume().then(()=>{playing=true;nextT=AC.currentTime+.1;sched=setInterval(tickMusic,60);b.setAttribute('aria-pressed','true');b.setAttribute('aria-label','暫停聖誕音樂')}).catch(()=>toast('這個瀏覽器不允許播放音樂'));
  }catch(e){toast('這個瀏覽器不允許播放音樂')}
}
$('music').addEventListener('click',toggleMusic);

/* ================= snow ================= */
(()=>{if(reduce)return;const c=$('snow'),x=c.getContext('2d');let W,H,f=[];
  const size=()=>{const d=Math.min(2,window.devicePixelRatio||1);W=innerWidth;H=innerHeight;c.width=W*d;c.height=H*d;x.setTransform(d,0,0,d,0,0);const n=Math.round(Math.min(90,W*H/14000));f=Array.from({length:n},()=>({x:Math.random()*W,y:Math.random()*H,r:1+Math.random()*2.6,s:.3+Math.random()*.9,o:Math.random()*6.28}))};
  size();addEventListener('resize',size);
  const tick=()=>{if(!document.hidden){x.clearRect(0,0,W,H);x.fillStyle='rgba(255,255,255,.75)';for(const p of f){p.y+=p.s;p.o+=.01;p.x+=Math.sin(p.o)*.35;if(p.y>H+4){p.y=-4;p.x=Math.random()*W}x.beginPath();x.arc(p.x,p.y,p.r,0,6.283);x.fill()}}requestAnimationFrame(tick)};
  tick();})();

/* hot reload: keep participant's unsent vote draft */
const hot=window.claude?.hot;
hot?.snapshot?.(()=>({draft,K}));
const boot=d=>{if(d&&d.draft)draft=d.draft;if(d&&d.K&&KIOSK)K=d.K;route();
  if(window.claude&&typeof window.claude.use==='function')startDb();
  else startLocal()};
hot?.ready?hot.ready(boot):boot(hot?.data??{});
}
