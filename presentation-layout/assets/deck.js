/* presentation-layout · 台面、放映、逐步出现、镜头、数字增长、打印。生成脚本把它整份嵌进展示文件。 */
(function(){
  var body=document.body, deck=document.getElementById('deck');
  var slots=[].slice.call(deck.querySelectorAll('.slot:not(.print-only)'));
  var dotsBox=document.getElementById('dots'), hint=document.getElementById('hint');
  var calm=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var cur=0, step=0, present=false, sleepT=0;

  function slideOf(slot){ return slot.querySelector('.slide'); }
  function nsteps(slot){ return parseInt(slot.getAttribute('data-steps')||'1',10); }
  function views(svg){ try{ return JSON.parse(svg.getAttribute('data-views')||'[]'); }catch(e){ return []; } }

  /* 标题顶满页宽（.fit）；太长时缩小到放得下（.fitw）。量一次，换成 cqw，之后随页面等比缩放。 */
  function fit(){
    deck.querySelectorAll('.fit').forEach(function(el){
      var slide=el.closest('.slide'); if(!slide||!slide.clientWidth) return;
      var pad=parseFloat(el.getAttribute('data-pad')||'2');
      el.style.width='max-content'; el.style.right='auto'; el.style.fontSize='10cqw';
      var w=el.getBoundingClientRect().width; if(!w) return;
      el.style.fontSize=(10*slide.clientWidth*(100-2*pad)/100/w).toFixed(3)+'cqw'; el.style.left=pad+'cqw';
    });
    /* data-w：标题最多占页宽的百分之几，超了就缩小（藏青的长体字带 scaleX，按实际宽度量） */
    deck.querySelectorAll('[data-w]').forEach(function(el){
      var slide=el.closest('.slide'); if(!slide||!slide.clientWidth) return;
      el.style.fontSize=''; var t=el.querySelector('.tall')||el;
      var w=t.getBoundingClientRect().width, max=slide.clientWidth*parseFloat(el.getAttribute('data-w'))/100;
      if(w>max){ var f=parseFloat(getComputedStyle(el).fontSize)*max/w; el.style.fontSize=(f/slide.clientWidth*100).toFixed(3)+'cqw'; }
    });
    deck.querySelectorAll('.fitw').forEach(function(el){
      var slide=el.closest('.slide'); if(!slide||!slide.clientWidth) return;
      var max=parseFloat(el.getAttribute('data-max')||'8'); el.style.fontSize=max+'cqw';
      if(el.scrollWidth>el.clientWidth+1){ el.style.fontSize=(max*el.clientWidth/el.scrollWidth).toFixed(3)+'cqw'; }
    });
  }

  /* 一页里的第 k 步：data-step 大于 k 的图层藏起来；有几个取景的，镜头移到第 k 个 */
  function setStep(slot,k,animate){
    var s=slideOf(slot), n=nsteps(slot);
    for(var i=0;i<10;i++) s.classList.remove('s'+i);
    s.classList.remove('s-all');
    if(k===null){ s.classList.add('s-all'); k=n-1; } else { s.classList.add('s'+k); }
    s.querySelectorAll('[data-step="'+k+'"]').forEach(function(g){
      g.classList.remove('enter'); if(animate&&!calm){ void g.getBBox; g.classList.add('enter'); }
    });
    s.querySelectorAll('svg[data-views]').forEach(function(svg){
      var v=views(svg); if(!v.length) return; camera(svg,v[Math.min(k,v.length-1)],animate);
    });
  }
  /* 钉在角上的图层（data-pin，指北针、比例尺）跟着镜头摆到同一个角；指北针保持大小，比例尺长度保持真实 */
  function pins(svg,v){
    var b=(svg.getAttribute('data-base')||'').split(/[\s,]+/).map(Number); if(b.length<4) return;
    svg.querySelectorAll('[data-pin]').forEach(function(g){
      var o=g.getAttribute('data-t0'); if(!o){ o=g.getAttribute('transform')||'translate(0,0)'; g.setAttribute('data-t0',o); }
      var m=o.match(/translate\(([-\d.]+)[ ,]+([-\d.]+)\)/); if(!m) return;
      var tx=+m[1], ty=+m[2], c=g.getAttribute('data-pin'), z=v[2]/b[2];
      var nx=c.indexOf('l')>=0? v[0]+(tx-b[0])*z : v[0]+v[2]-(b[0]+b[2]-tx)*z;
      var ny=c.indexOf('t')>=0? v[1]+(ty-b[1])*z : v[1]+v[3]-(b[1]+b[3]-ty)*z;
      var sc=/compass/.test(g.id)?' scale('+z.toFixed(4)+')':'';
      g.setAttribute('transform','translate('+nx.toFixed(2)+','+ny.toFixed(2)+')'+sc);
    });
  }
  function camera(svg,to,animate){
    var a=(svg.getAttribute('viewBox')||to).split(/[\s,]+/).map(Number), b=to.split(/[\s,]+/).map(Number);
    if(svg._raf) cancelAnimationFrame(svg._raf);
    if(!animate||calm){ svg.setAttribute('viewBox',to); pins(svg,b); return; }
    var t0=performance.now(), dur=900;
    function tick(t){
      var p=Math.min(1,(t-t0)/dur), e=p<.5?2*p*p:1-Math.pow(-2*p+2,2)/2;
      var v=a.map(function(x,i){ return x+(b[i]-x)*e; });
      svg.setAttribute('viewBox',v.map(function(x){ return x.toFixed(2); }).join(' ')); pins(svg,v);
      if(p<1) svg._raf=requestAnimationFrame(tick);
    }
    svg._raf=requestAnimationFrame(tick);
  }
  /* 大数字从 0 长到目标值，保留原来的千分位、小数和单位 */
  function count(slot){
    if(calm) return;
    slot.querySelectorAll('.cnt').forEach(function(el){
      var raw=el.getAttribute('data-raw')||el.textContent; el.setAttribute('data-raw',raw);
      var m=raw.match(/^([^\d]*)([\d,]*\.?\d+)(.*)$/); if(!m) return;
      var target=parseFloat(m[2].replace(/,/g,'')), dec=(m[2].split('.')[1]||'').length, comma=m[2].indexOf(',')>=0;
      var t0=performance.now(), dur=1200;
      function fmt(x){ var s=x.toFixed(dec); if(comma){ var p=s.split('.'); p[0]=p[0].replace(/\B(?=(\d{3})+(?!\d))/g,','); s=p.join('.'); } return m[1]+s+m[3]; }
      function tick(t){ var p=Math.min(1,(t-t0)/dur), e=1-Math.pow(1-p,3); el.textContent=fmt(target*e); if(p<1) requestAnimationFrame(tick); else el.textContent=raw; }
      requestAnimationFrame(tick);
    });
  }

  function show(i,k,fresh){
    i=Math.max(0,Math.min(slots.length-1,i));
    var changed=i!==cur||fresh;
    slots[cur].classList.remove('on','enter');
    cur=i; step=k<0?nsteps(slots[i])-1:k;
    var slot=slots[cur]; slot.classList.add('on');
    if(changed&&!calm){ slot.classList.remove('enter'); void slot.offsetWidth; slot.classList.add('enter'); }
    setStep(slot,step,true);
    if(changed) count(slot);
    [].forEach.call(dotsBox.children,function(d,j){ if(j===cur) d.setAttribute('aria-current','page'); else d.removeAttribute('aria-current'); });
    var n=nsteps(slot); hint.textContent=(cur+1)+' / '+slots.length+(n>1?'　取景 '+(step+1)+' / '+n:'');
    try{ history.replaceState(null,'','#'+slot.id); }catch(e){}
  }
  function next(){ if(step<nsteps(slots[cur])-1){ step++; setStep(slots[cur],step,true); hint.textContent=(cur+1)+' / '+slots.length+'　取景 '+(step+1)+' / '+nsteps(slots[cur]); } else if(cur<slots.length-1){ show(cur+1,0); } }
  function prev(){ if(step>0){ step--; setStep(slots[cur],step,true); } else if(cur>0){ show(cur-1,-1); } }
  function wake(){ body.classList.add('awake'); clearTimeout(sleepT); sleepT=setTimeout(function(){ body.classList.remove('awake'); },2200); }

  function startPresent(i){
    present=true; body.classList.add('present'); wake();
    if(document.documentElement.requestFullscreen&&!document.fullscreenElement){ document.documentElement.requestFullscreen().catch(function(){}); }
    show(i,0,true);
  }
  function stopPresent(){
    present=false; body.classList.remove('present','awake');
    slots.forEach(function(s){ s.classList.remove('on','enter'); setStep(s,null,false); });
    if(document.fullscreenElement&&document.exitFullscreen) document.exitFullscreen().catch(function(){});
    slots[cur].scrollIntoView({block:'center'});
  }
  function gotoPage(n){
    var i=slots.findIndex(function(s){ return s.id==='p'+n; }); if(i<0) return;
    if(present) show(i,0); else slots[i].scrollIntoView({behavior:calm?'auto':'smooth',block:'center'});
  }
  function tocIndex(){ var i=slots.findIndex(function(s){ return s.getAttribute('data-type')==='toc'; }); return i<0?0:i; }

  slots.forEach(function(s,i){
    var b=document.createElement('button'); b.type='button'; b.setAttribute('aria-label','第 '+(i+1)+' 页');
    b.addEventListener('click',function(e){ e.stopPropagation(); show(i,0); }); dotsBox.appendChild(b);
    setStep(s,null,false);
  });
  document.getElementById('play').addEventListener('click',function(){
    var h=(location.hash||'').slice(1), i=slots.findIndex(function(s){ return s.id===h; });
    startPresent(i<0?0:i);
  });
  document.getElementById('print').addEventListener('click',function(){ window.print(); });
  deck.addEventListener('click',function(e){
    var g=e.target.closest('[data-goto]'); if(g){ e.stopPropagation(); gotoPage(g.getAttribute('data-goto')); return; }
    if(!present) return;
    var x=e.clientX/window.innerWidth; if(x<0.3) prev(); else next();
  });
  document.addEventListener('keydown',function(e){
    if(e.altKey||e.ctrlKey||e.metaKey) return;
    var k=e.key;
    if(!present){ if(k==='f'||k==='F'){ startPresent(0); e.preventDefault(); } return; }
    wake();
    if(k==='ArrowRight'||k==='PageDown'||k===' '||k==='Enter'){ next(); e.preventDefault(); }
    else if(k==='ArrowLeft'||k==='PageUp'||k==='Backspace'){ prev(); e.preventDefault(); }
    else if(k==='Home'){ show(0,0); } else if(k==='End'){ show(slots.length-1,0); }
    else if(k==='t'||k==='T'){ show(tocIndex(),0); }
    else if(k==='Escape'||k==='o'||k==='O'){ stopPresent(); }
  });
  document.addEventListener('mousemove',function(){ if(present) wake(); });
  document.addEventListener('fullscreenchange',function(){ if(!document.fullscreenElement&&present){ /* 退出全屏仍留在放映，Esc 再按一次回台面 */ } });
  var tx=null;
  deck.addEventListener('touchstart',function(e){ tx=e.touches[0].clientX; },{passive:true});
  deck.addEventListener('touchend',function(e){ if(!present||tx===null) return; var dx=e.changedTouches[0].clientX-tx; if(Math.abs(dx)>40){ if(dx<0) next(); else prev(); } tx=null; });
  window.addEventListener('beforeprint',function(){ if(present) stopPresent(); });

  fit();
  if(document.fonts&&document.fonts.ready) document.fonts.ready.then(fit);
  window.addEventListener('load',fit);
  var h=(location.hash||'').slice(1); if(h&&document.getElementById(h)) document.getElementById(h).scrollIntoView({block:'center'});
})();
