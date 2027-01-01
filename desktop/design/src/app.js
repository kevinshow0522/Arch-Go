// 样稿里的切换和动效。页面内容在 PAGES 里（构建时放进来）。
{
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const app=$('#app'),root=document.documentElement,state={picked:false,pick:'B'};
let now=null;
// 用 Tab 键走动时才标出走到哪里；一点鼠标就收起来
addEventListener('keydown',e=>{if(e.key==='Tab')root.classList.add('tabbing')},true);addEventListener('pointerdown',()=>root.classList.remove('tabbing'),true);
// 图标动一次
const play=el=>{if(!el||el.classList.contains('play')||!$('.ic',el))return;el.classList.add('play');clearTimeout(el._t);el._t=setTimeout(()=>el.classList.remove('play'),950)};
const ifs=()=>$$('[data-if]',app).forEach(e=>{const k=e.dataset.if;e.hidden=k[0]==='!'?state[k.slice(1)]:!state[k]});
const picked=()=>{$$('[data-hero]',app).forEach(x=>x.toggleAttribute('hidden',x.dataset.hero!==state.pick));const t=$('.hero [data-pick]',app);if(t)t.textContent=state.pick;
  if(!state.picked)return;
  $$('.it .call',app).forEach(c=>{if(c.parentElement.dataset.go==='ask')c.textContent=2});
  const pg=$$('.pegs .peg',app).map(x=>x.parentElement);if(pg.length){pg[4].className='d';$('.peg',pg[4]).className='peg key';$('.peg',pg[4]).innerHTML=TICK;pg[5].className='n';$('.peg',pg[5]).className='peg key';$('.peg',pg[5]).innerHTML='<u class="led"></u>'}};
const fresh=n=>{n.classList?.add('fresh');return n};
const go=(id,quiet)=>{
  const p=PAGES.find(x=>x.id===id);if(!p)return;const before=now;now=p;
  $('#full').hidden=!p.full;$('#desk').hidden=!!p.full;
  if(p.full)$('#full').innerHTML=$('.win',app).outerHTML+p.full;
  else{
    const sameSide=before&&!before.full&&before.side.replace(/it on/g,'it ')===p.side.replace(/it on/g,'it ');
    if(!sameSide||!before)$('aside',app).innerHTML=p.side;else{const ons=p.side.match(/class="it[^"]*"/g).map(x=>x.includes('on"'));$$('.it',app).forEach((e,i)=>e.classList.toggle('on',ons[i]))}
    // 两页都有同一排切换时，这一排留在原地，只换下面的内容
    const main=$('.main',app),row=$('.seg[data-keep]',main),t=document.createElement('div');t.innerHTML=p.main;const row2=$('.seg[data-keep]',t);
    if(row&&row2){const ons=$$('button',row2).map(x=>x.classList.contains('on'));$$('button',row).forEach((x,i)=>x.classList.toggle('on',ons[i]));while(row.nextSibling)row.nextSibling.remove();while(row2.nextSibling)main.append(fresh(row2.nextSibling))}
    else main.replaceChildren(...[...t.childNodes].map(fresh));
    const c=$('.chat',app);if(before?.chat!==p.chat){c.innerHTML=p.chat;[...c.children].forEach(fresh)}c.hidden=!p.chat;$('.plate',app).classList.toggle('gpt',!!p.chat);
    $$('.slab button',app).forEach(b=>{const on=b.dataset.k===p.rail;if(on&&!b.classList.contains('on')&&before)play(b);b.classList.toggle('on',on)});
  }
  ifs();picked();$$('#list a').forEach(a=>a.classList.toggle('on',a.hash==='#'+id));if(!quiet)history.replaceState(null,'','#'+id)};
const done=(b,t)=>{b.innerHTML=TICK+`<span>${t}</span>`;b.classList.add('play');b.disabled=false;b.dataset.act='';setTimeout(()=>b.classList.remove('play'),900)};
app.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;play(b);
  const grp=b.closest('[data-group]');
  if(grp){$$('button',grp).forEach(x=>{const on=x===b;x.classList.toggle('on',on);x.classList.toggle('dip',on);x.classList.toggle('key',!on);const l=$('.led',x);if(l)l.hidden=!on})}
  if(b.classList.contains('tog')){const on=b.classList.toggle('on');b.setAttribute('aria-checked',on)}
  const seg=b.closest('.seg');
  if(seg&&!b.dataset.go){$$('button',seg).forEach(x=>x.classList.toggle('on',x===b));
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
// 界面铺满窗口：按高矮定大小，多出来的宽度给中间那张纸
const fit=()=>{const w=document.documentElement.clientWidth,h=innerHeight,z=Math.max(.56,Math.min(1.5,w/1440,h/900)),W=Math.max(1440,w/z),H=w/z<1440?900:Math.min(1100,Math.max(900,h/z)),b=app.parentElement;app.style.cssText=`transform:scale(${z});width:${W}px;height:${H}px`;b.style.cssText=`width:${W*z}px;height:${H*z}px`};
addEventListener('resize',fit);fit();
addEventListener('hashchange',()=>go(location.hash.slice(1)||'home',1));
go(PAGES.some(p=>'#'+p.id===location.hash)?location.hash.slice(1):'home',1);
}
