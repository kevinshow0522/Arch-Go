// 样稿里的切换和动效。页面内容在 PAGES 里（构建时放进来）。
{
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const app=$('#app'),state={picked:false,pick:'B'},still=matchMedia('(prefers-reduced-motion:reduce)');
let now=null;
// 图标动一次
const play=el=>{if(!el||el.classList.contains('play')||!$('.ic',el))return;el.classList.add('play');clearTimeout(el._t);el._t=setTimeout(()=>el.classList.remove('play'),950)};
// 凹槽和滑块：从原来的位置滑到新位置
const place=(el,to,from)=>{
  const set=b=>{if(el.classList.contains('thumb')){el.style.transform=`translateX(${b.x}px)`;el.style.width=b.w+'px'}else el.style.top=b.y+'px'};
  el.classList.toggle('off',!to);if(!to)return;
  if(from&&!still.matches){el.style.transition='none';set(from);el.getBoundingClientRect();el.style.transition=''}
  set(to);el._at=to};
const settle=(was={})=>{
  const nav=$('.it.on',app),pit=$('aside>.pit',app);
  if(pit){const b=nav&&{y:nav.offsetTop};place(pit,b,was.nav);const tab=$('.tab',app);tab.hidden=!nav;if(nav)place(tab,{y:nav.offsetTop+7},was.nav&&{y:was.nav.y+7})}
  const on=$('.slab button.on',app);if(on){const p=$('.pit',on.parentElement);$$('.slab>.pit',app).forEach(x=>x!==p&&x.classList.add('off'));if(p)place(p,{y:on.offsetTop},p.classList.contains('off')?null:p._at)}
  $$('.seg',app).forEach(s=>{const b=$('button.on',s);if(b)place($('.thumb',s),{x:b.offsetLeft,w:b.offsetWidth},was[s.dataset.keep])});
};
const ifs=()=>$$('[data-if]',app).forEach(e=>{const k=e.dataset.if;e.hidden=k[0]==='!'?state[k.slice(1)]:!state[k]});
const picked=()=>{$$('[data-hero]',app).forEach(x=>x.toggleAttribute('hidden',x.dataset.hero!==state.pick));const t=$('.hero [data-pick]',app);if(t)t.textContent=state.pick;
  if(!state.picked)return;
  $$('.it .call',app).forEach(c=>{if(c.parentElement.dataset.go==='ask')c.textContent=2});
  const pg=$$('.pegs>div:not(.bar)',app);if(pg.length){pg[4].className='d';$('.peg',pg[4]).className='peg key';$('.peg',pg[4]).innerHTML=TICK;pg[5].className='n';$('.peg',pg[5]).innerHTML='<u class="led"></u>';$('.pegs .bar s',app).style.width='71.5%'}};
const go=(id,quiet)=>{
  const p=PAGES.find(x=>x.id===id);if(!p)return;const before=now;now=p;
  const was={};const pit=$('aside>.pit',app);if(pit?._at&&!pit.classList.contains('off'))was.nav=pit._at;$$('.seg[data-keep]',app).forEach(s=>{was[s.dataset.keep]=$('.thumb',s)._at});
  $('#full').hidden=!p.full;$('#desk').hidden=!!p.full;
  if(p.full)$('#full').innerHTML=$('.win',app).outerHTML+p.full;
  else{
    const sameSide=before&&!before.full&&before.side.replace(/it on/g,'it ')===p.side.replace(/it on/g,'it ');
    if(!sameSide||!before)$('aside',app).innerHTML=p.side;else{const ons=p.side.match(/class="it[^"]*"/g).map(x=>x.includes('on"'));$$('.it',app).forEach((e,i)=>e.classList.toggle('on',ons[i]))}
    if(before&&!sameSide&&before.side.slice(0,300)!==p.side.slice(0,300))delete was.nav;
    $('.main',app).innerHTML=p.main;$('.chat',app).innerHTML=p.chat;$('.chat',app).hidden=!p.chat;$('.plate',app).classList.toggle('gpt',!!p.chat);
    $$('.slab button',app).forEach(b=>{const on=b.dataset.k===p.rail;if(on&&!b.classList.contains('on')&&before)play(b);b.classList.toggle('on',on)});
    const pl=$('.plate',app);pl.classList.remove('in');if(before){pl.getBoundingClientRect();pl.classList.add('in')}
  }
  ifs();picked();settle(was);$$('#list a').forEach(a=>a.classList.toggle('on',a.hash==='#'+id));if(!quiet)history.replaceState(null,'','#'+id)};
const done=(b,t)=>{b.innerHTML=TICK+`<span>${t}</span>`;b.classList.add('play');b.disabled=false;b.dataset.act='';setTimeout(()=>b.classList.remove('play'),900)};
app.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;play(b);
  const grp=b.closest('[data-group]');
  if(grp){$$('button',grp).forEach(x=>{const on=x===b;x.classList.toggle('on',on);x.classList.toggle('dip',on);x.classList.toggle('key',!on);const l=$('.led',x);if(l)l.hidden=!on})}
  if(b.classList.contains('tog')){const on=b.classList.toggle('on');b.setAttribute('aria-checked',on)}
  const seg=b.closest('.seg');
  if(seg&&!b.dataset.go){const t=$('.thumb',seg);$$('button',seg).forEach(x=>x.classList.toggle('on',x===b));place(t,{x:b.offsetLeft,w:b.offsetWidth});
    if(seg.classList.contains('seg3'))dir('ABC'[$$('button',seg).indexOf(b)])}
  const a=b.dataset.act||'';
  if(a==='import'){const m=$('.foot .go',app);m.disabled=false;$('[data-left]',app).textContent='都选好了'}
  if(a==='pick'){state.picked=true;state.pick=$('[data-pick]',app).textContent;done(b,'选好了');setTimeout(()=>go('home'),900)}
  if(a==='skip')b.closest('.iss').classList.toggle('done');
  if(a.startsWith('done:'))done(b,a.slice(5));
  if(b.dataset.go)go(b.dataset.go);
});
const dir=k=>{$$('[data-dir]',app).forEach(x=>{x.hidden=x.dataset.dir!==k});const art=$('.art',app);art.classList.remove('in');art.getBoundingClientRect();art.classList.add('in');$('[data-pick]',app).textContent=k;
  $$('.gs>div',app).forEach((g,i)=>{const[v,p,l]=DIR[k].v[i];$('b',g).textContent=v;$('s',g).style.width=p+'%';$('small',g).textContent=l})};
app.addEventListener('pointerover',e=>{const b=e.target.closest('button');if(b&&!b.contains(e.relatedTarget)&&e.pointerType!=='touch')play(b)});
$('#icons').addEventListener('pointerover',e=>{const b=e.target.closest('button');if(b&&!b.contains(e.relatedTarget))play(b)});
$('#icons').addEventListener('click',e=>play(e.target.closest('button')));
$('#all').addEventListener('click',()=>$$('#icons button').forEach((b,i)=>setTimeout(()=>play(b),i*55)));
const fit=()=>{const f=$('#fit'),z=Math.max(.56,Math.min(1,f.clientWidth/1440)),b=app.parentElement;app.style.transform=`scale(${z})`;b.style.width=1440*z+'px';b.style.height=900*z+'px'};
new ResizeObserver(fit).observe($('#fit'));fit();
addEventListener('hashchange',()=>go(location.hash.slice(1)||'home',1));
go(PAGES.some(p=>'#'+p.id===location.hash)?location.hash.slice(1):'home',1);
document.fonts?.ready.then(()=>settle());
}
