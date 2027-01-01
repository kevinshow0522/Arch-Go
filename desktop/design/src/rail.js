// 左边图标栏：按住拖动换位置，拖到栏外移走，底下的加号里能加回来。“项目”和设置不能移走。
{
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const app=$('#app'),desk=$('#desk'),box=$('.ords'),first=[...box.children],calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
const name=b=>b.getAttribute('aria-label'),btns=()=>$$('button',box).filter(b=>!b.hidden),keep=b=>b.dataset.k==='project';
const zoom=()=>app.getBoundingClientRect().width/app.offsetWidth,at=e=>{const r=app.getBoundingClientRect(),z=zoom();return[(e.clientX-r.left)/z,(e.clientY-r.top)/z]};
// 空出来的组不留空隙
const tidy=()=>{let last=null;for(const x of box.children){if(x.matches('button')){if(!x.hidden)last=x}else{x.hidden=!last||!last.matches('button');if(!x.hidden)last=x}}if(last&&!last.matches('button'))last.hidden=true};
// 位置变了以后，其他图标滑过去
const slide=f=>{const old=new Map([...box.children].map(x=>[x,x.hidden?null:x.getBoundingClientRect().top]));f();tidy();if(calm)return;const z=zoom();for(const[x,t]of old){x.getAnimations().forEach(a=>a.cancel());if(t===null||x.hidden||x.classList.contains('hold'))continue;const d=(t-x.getBoundingClientRect().top)/z;if(Math.abs(d)>.5)x.animate([{transform:`translateY(${d}px)`},{transform:'none'}],{duration:190,easing:'cubic-bezier(.25,.8,.3,1)'})}};
// 排好以后该在的高度，不受正在滑动的影响
const mid=o=>{const s=box.parentElement;return s.parentElement.offsetTop+s.offsetTop+o.offsetTop+o.offsetHeight/2};
// 弹出的小板和移走后的提示
const shut=()=>$$('.pp',desk).forEach(x=>x.remove());
const pop=(top,html)=>{shut();$('.toast',desk)?.remove();const p=document.createElement('div');p.className='pp';p.innerHTML=html;desk.append(p);p.style.top=Math.max(14,Math.min(top,desk.clientHeight-p.offsetHeight-14))+'px';return p};
const say=(t,undo)=>{$('.toast',desk)?.remove();const p=document.createElement('div');p.className='toast';p.innerHTML=`<span>${t}</span>${undo?'<button>撤回</button>':''}`;desk.append(p);if(undo)$('button',p).onclick=()=>{undo();p.remove()};setTimeout(()=>p.remove(),undo?7000:2600)};
const drop=b=>{if(keep(b)){say('“项目管理”要留着，所有项目都从这里进。');return}const next=b.nextSibling;slide(()=>{b.hidden=true});if(b.classList.contains('on'))$('button[data-k=project]',box).click();say(`${name(b)}移走了，做过的都还在。`,()=>slide(()=>{b.hidden=false;box.insertBefore(b,next)}))};
const back=b=>slide(()=>{const i=first.indexOf(b);let p=null;for(let j=i-1;j>=0;j--)if(!first[j].matches('button')||!first[j].hidden){p=first[j];break}b.hidden=false;p?p.after(b):box.prepend(b)});
const step=(b,d)=>{const l=btns(),i=l.indexOf(b),t=l[i+d];if(t)slide(()=>d<0?t.before(b):t.after(b))};
// 拖
let d=null,moved=false;
box.addEventListener('pointerdown',e=>{const b=e.target.closest('button');if(!b||e.button)return;shut();moved=false;d={b,x:e.clientX,y:e.clientY}});
addEventListener('pointermove',e=>{if(!d)return;const b=d.b;
  if(!d.f){if(Math.hypot(e.clientX-d.x,e.clientY-d.y)<6)return;moved=true;const r=b.getBoundingClientRect(),[x,y]=at({clientX:r.left,clientY:r.top}),[px,py]=at({clientX:d.x,clientY:d.y});d.dx=px-x;d.dy=py-y;d.next=b.nextSibling;
    d.f=document.createElement('div');d.f.className='float'+(b.classList.contains('on')?' on':'');d.f.innerHTML=b.innerHTML+`<b>${name(b)}</b>`;desk.append(d.f);b.classList.add('hold');document.documentElement.classList.add('dragging')}
  const[px,py]=at(e),x=px-d.dx,y=py-d.dy,out=x>74;d.f.style.left=x+'px';d.f.style.top=y+'px';
  if(out!==d.out){d.out=out;d.f.classList.toggle('out',out&&!keep(b));$('b',d.f).textContent=out?(keep(b)?'这个要留着':'松手移走'):name(b);if(!keep(b))slide(()=>{b.hidden=out})}
  if(!out){const c=y+23,me=[...box.children].indexOf(b);let to=null;for(const o of box.children){if(o===b||o.hidden)continue;const m=mid(o),k=[...box.children].indexOf(o),lag=o.matches('button')?20:10;if(c<m+(k>me?-lag:lag)){to=o;break}}
    let n=b.nextSibling;while(n&&n.hidden)n=n.nextSibling;if(to!==n)slide(()=>box.insertBefore(b,to))}});
const end=()=>{if(!d)return;const{b,f,out,next}=d;d=null;document.documentElement.classList.remove('dragging');if(!f)return;
  const land=()=>{f.remove();b.classList.remove('hold')};
  if(out&&!keep(b)){b.hidden=false;box.insertBefore(b,next);b.classList.remove('hold');f.classList.add('bye');setTimeout(()=>f.remove(),170);b.hidden=true;tidy();moved=false;if(b.classList.contains('on'))$('button[data-k=project]',box).click();say(`${name(b)}移走了，做过的都还在。`,()=>slide(()=>{b.hidden=false}));return}
  if(calm)return land();const r=b.getBoundingClientRect(),[x,y]=at({clientX:r.left,clientY:r.top});f.animate([{left:f.style.left,top:f.style.top},{left:x+'px',top:y+'px'}],{duration:150,easing:'ease-out'}).onfinish=land};
addEventListener('pointerup',end);addEventListener('pointercancel',end);
// 拖完那一下不算点
document.addEventListener('click',e=>{if(moved&&e.target.closest('.ords')){moved=false;e.stopPropagation();e.preventDefault()}else if(!e.target.closest('.pp,.plus'))shut()},true);
// 加号：加回来
$('.plus').addEventListener('click',e=>{e.stopPropagation();if($('.pp.add',desk))return shut();const off=first.filter(b=>b.matches('button')&&b.hidden);
  const p=pop(9999,`<p>${off.length?'移走的板块':'十个板块都在左边了'}</p>${off.map(b=>`<button data-k="${b.dataset.k}">${$('.ic',b).outerHTML}${name(b)}<em>加回来</em></button>`).join('')}<small>按住图标上下拖，换位置。<br>拖到栏外面，就移走了。</small><button class="reset">恢复原来的样子</button>`);p.classList.add('add');
  p.onclick=x=>{const b=x.target.closest('button');if(!b)return;if(b.classList.contains('reset'))slide(()=>first.forEach(n=>{n.hidden=false;box.append(n)}));else back(first.find(n=>n.dataset?.k===b.dataset.k));shut()}});
// 右键和键盘也能做同样的事
box.addEventListener('contextmenu',e=>{const b=e.target.closest('button');if(!b)return;e.preventDefault();const r=b.getBoundingClientRect(),l=btns(),i=l.indexOf(b),p=pop(at({clientX:0,clientY:r.top})[1]-6,`<p>${name(b)}</p><button data-a="-1"${i?'':' disabled'}>往上挪</button><button data-a="1"${i<l.length-1?'':' disabled'}>往下挪</button><button data-a="0"${keep(b)?' disabled':''}>从左边移走</button>`);p.onclick=x=>{const a=x.target.closest('button')?.dataset.a;if(a===undefined)return;shut();+a?step(b,+a):drop(b)}});
box.addEventListener('keydown',e=>{const b=e.target.closest('button');if(!b)return;if(e.altKey&&/^Arrow(Up|Down)$/.test(e.key)){e.preventDefault();step(b,e.key==='ArrowUp'?-1:1);b.focus()}if(e.key==='Delete')drop(b)});
addEventListener('keydown',e=>{if(e.key==='Escape')shut()});
}
