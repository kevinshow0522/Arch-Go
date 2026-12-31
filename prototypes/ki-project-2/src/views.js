
const art=k=>`<img src="${images[k]}" style="display:block;width:100%;height:100%;object-fit:contain" alt="${choices[k][0]}建筑轴测示意">`;
const chips=(arr,selected,op)=>`<div class="chips">${arr.map(([id,l])=>`<button class="chip ${id==selected?'on':''}" ${act(op,id)}>${l}</button>`).join('')}</div>`;
const pt=(s,d,right='')=>`<div class="row pageTitle"><div><h1>${s}</h1><p class="subtitle">${d}</p></div>${right}</div>`;
function trow(t){
 const sub=t.status==='recheck'?t.reasons[0]:t.status==='wait'?t.reason:status(t)==='locked'?'等待 '+blockers(t).map(x=>x.w).join(' / '):t.goal;
 return `<button class="trow" ${act('openDesk',t.id)}><div class="flex">${code(t.w)}<div class="flex1"><b class="entryTitle cut">${E(t.title)}</b><div class="desc cut">${E(sub)}</div></div></div>${who(t.owner)}${pill(t)}${ic('right','chev')}</button>`;
}
function request(t){
 const s=status(t),type={decide:['branch','确认'],ready:['task','授权'],wait:['upload','补充资料'],review:['check','检查草稿'],recheck:['undo','复核变更']}[s]||['layer','查看'];
 const name=s==='decide'&&t.w==='W5.1'?'选择概念方向':s==='decide'?'确认'+t.title:s==='ready'?'授权启动'+t.title:s==='wait'?'补充'+(t.w==='W4.2'?'案例平面资料':'任务资料'):type[1]+' · '+t.title;
 return `<button class="request" ${act(s==='decide'?'decide':'task',t.id)}><span class="symbol s_${s}">${ic(type[0])}</span><div class="flex1"><b class="entryTitle cut">${E(name)}</b><div class="desc cut">${E(t.w)}　${E(t.owner)}　/　${E(t.version?'v'+t.version:'未出稿')}</div></div>${ic('right','chev')}</button>`;
}
const requests=(list=pending())=>list.length?`<div class="rows">${list.map(request).join('')}</div>`:empty('当前没有需要处理的事项');
function events(list){
 return list.length?`<div class="timeline">${list.map(l=>`<div class="event"><div class="row"><b class="entryTitle">${E(l.name)} ${l.v?' · v'+l.v:''}</b><small class="rtime">${E(l.time)}</small></div><div class="flex wrap">${l.id?link(E(T(l.id).w+' '+T(l.id).title),'task',l.id,''):''}<small>${E(l.actor)}</small></div><p>${E(l.text)}</p>${l.next?`<div class="desc">下一步　${E(l.next)}</div>`:''}</div>`).join('')}</div>`:empty('还没有相关记录');
}
const taskNew=()=>btn('新建工作包','new','','add','main');
function home(){
 const p=P(),ts=tasks(),todo=pending(),main=todo[0],active=ts.filter(t=>status(t)!=='done').sort((a,b)=>['decide','work','review','recheck','wait','ready','locked'].indexOf(status(a))-['decide','work','review','recheck','wait','ready','locked'].indexOf(status(b)));
 const a=main?btn(status(main)==='decide'?(main.w==='W5.1'?'选择概念方向':'确认成果'):status(main)==='recheck'?'查看变更':'处理待办',status(main)==='decide'?'decide':'task',main.id,'arr','main'):'';
 const actionTask=active.find(t=>status(t)==='work');
 return `<section class="card hero"><div class="heroTop"><div class="heroText"><div class="flex wrap"><span class="kicker">${E(p.example?'KI  /  001':'KI  /  '+String(db.projects.indexOf(p)+1).padStart(3,'0'))}</span><span class="divider"></span>${tag(depths[p.depth],'hot')}<button class="link" title="更改当前工作阶段" ${act("phase")}>${stages[p.stage]===depths[p.depth]?("第 "+(p.stage+1)+" 段"):stages[p.stage]}${ic("down")}</button>${p.direction?tag("已选 "+p.direction,"good"):""}</div>
 <h1>${E(p.name)}</h1><p>${E(p.goal)}</p><div class="flex wrap">${a|| (actionTask?btn('继续当前任务','task',actionTask.id,'arr','main'):'')}${btn('新建工作包','new','','add',a||actionTask?'':'main')}</div></div>
 ${p.example?`<div class="art">${art(hero)}</div><div class="heroToggle">${Object.keys(choices).map(k=>`<button title="预览${choices[k][0]}" class="${hero===k?'on':''}" ${act('art',k)}>${k}　${choices[k][0]}</button>`).join('')}</div>`:`<div class="art">${blankArt}</div>`}</div>
 <div class="stages">${stages.map((s,i)=>{const all=ts.filter(t=>stg(t.w)===i),n=all.filter(t=>t.status==='done').length,complete=all.length&&all.every(t=>status(t)==='done');return `<button class="step ${p.stage===i?'now':complete?'past':''}" ${act('stage',i)} title="查看${s}工作包"><div class="row"><span class="flex"><span class="circle">${complete?ic('check'):'0'+(i+1)}</span><span class="stageLong">${s}</span><span class="stageShort">${shorts[i]}</span></span><span class="counter">${all.length?n+' / '+all.length:'未安排'}</span></div><div class="meter"><span style="width:${100*n/(all.length||1)}%"></span></div></button>`}).join('')}</div></section>
 <div class="dashboard"><div class="flow"><section class="card">${head('当前工作',active.length,link('全部工作包','tab',1))}${active.length?`<div class="rows">${active.slice(0,5).map(trow).join('')}</div>`:empty(ts.length?'所有工作包都已完成':'先选择第一个工作包',taskNew())}</section>
 <section class="card">${head('最近交接','',link('全部记录','tab',4))}${events(p.logs.filter(l=>l.name.includes('交接')||l.name.includes('确认')).slice(0,3))}</section></div>
 <div class="flow pending"><section class="card">${head('等我处理',todo.length,link('查看全部','pending'),true)}${requests(todo.slice(0,3))}</section><section class="card">${head('本轮依据',p.docs.length,link('管理资料','docs'))}${p.docs.length?`<div class="rows">${p.docs.slice(0,4).map(docrow).join('')}</div>`:empty('还没有登记依据',btn('新增资料','doc','','add','sm'))}</section></div></div>`;
}
function worklist(){
 const list=tasks().filter(t=>(stage<0||stg(t.w)===stage)&&(filter==='all'||(filter==='todo'?need(t):filter==='active'?status(t)!=='done':status(t)===filter)));
 return pt('工作包','按阶段分派任务，点击任一工作包查看依据、成果和交接。',taskNew())+`<section class="card"><div class="row toolbar">${chips([['all','全部'],['active','待推进'],['todo','等我处理'],['done','已完成'],...(['work','recheck','wait'].includes(filter)?[[filter,S[filter]]]:[])],filter,'filter')}<select id="stagefilter" aria-label="筛选工作阶段">${opts([[-1,'全部阶段'],...stages.map((s,i)=>[i,s])],stage)}</select></div>${list.length?stages.map((n,i)=>{const rows=list.filter(t=>stg(t.w)===i);return rows.length?`<div class="row group"><span>0${i+1}　${n}</span><span class="n">${rows.length}</span></div><div class="rows">${rows.map(trow).join('')}</div>`:''}).join(''):empty('当前筛选下没有工作包',btn('查看全部','tab',1,'layer','sm'))}</section>`;
}
function directory(){
 const p=P();
 return pt('项目目录','KI 1.30　 /　8 章 · 50 项　 /　按'+depths[p.depth]+'深度标注，点条目可发起工作包。',btn('管理资料','docs','','folder'))+`<section class="card">${chapters.map(ch=>{
 const linked=tasks().filter(t=>wp(t.w).chapter===ch.id);
 return `<details class="chapter" ${[1,3,5,6,7][p.stage]===Number(ch.id)?'open':''}><summary><span class="countback">${ch.id}</span><span class="flex1">${ch.name}</span><small>${linked.length} 包　${ch.items.length} 项</small>${ic('right','chev')}</summary><div class="rows">${ch.items.map(x=>{
 const ww=packs.filter(w=>w.items.includes(x.id)), r=x.req[p.depth];
 return `<button class="item" ${act('topic',x.id)}><span class="topicCode">${x.id}</span><div class="flex1"><b>${x.title}</b><div class="desc topicq">${E(x.q)}</div></div><small class="topicq">${ww.map(i=>i.id).join(' / ')}</small>${tag(({core:'核心',opt:'按需',keep:'沿用',skip:'暂缓'})[r]||'按需',r==='core'?'hot':'')}${ic('right','chev')}</button>`
 }).join('')}</div></details>`}).join('')}</section>`;
}
function docrow(d){return `<button class="docrow" ${act('doc',d.id)}>${ic('file')}<div class="flex1"><b class="cut">${E(d.name)}</b><small class="cut">${E(d.versions.at(-1).source)}</small></div>${tag('v'+d.versions.length)}${ic('right','chev')}</button>`}
function metrics(){
 const p=P(),labels=['机会与范围','设计任务','场地启示','案例借鉴','设计思路','核心矛盾','回应策略','选定方向','范围限制','指标复核','待核事项'];
 return pt('主线与指标','主线记录正式取舍。05.1 确认推演方向，05.9 再确认最终方案。',btn('管理资料','docs','','folder'))+`<div class="cols"><section class="card">${head('设计主线卡','',btn('修订主线','main','','edit','sm'))}<div class="pad" style="padding-top:0">${tag('v0.'+p.mainV,'hot')}${p.direction?notice('05.1 已选 '+p.direction+' · '+E(choices[p.direction]?.[0]||p.direction)+'，尚未正式定向。','inset'):''}${labels.map((n,i)=>`<div class="fact"><span>${n}</span><div>${E(p.main[i]||'—')}</div></div>`).join('')}</div></section>
 <div class="flow"><section class="card">${head('指标表　v'+p.metricV,'',btn('修订指标','metricEdit','','edit','sm'))}<div class="pad" style="padding-top:0">${p.metrics.length?`<div class="grid3" style="grid-template-columns:1fr 1fr">${p.metrics.map(m=>`<div class="inset"><span class="note">${E(m[0])}</span><div class="metric">${E(m[1])} <small>${E(m[2])}</small></div></div>`).join('')}</div>`:empty('暂无指标')}<p class="note space">${p.example?'示例控制值，仅用于界面演练。':'录入的控制值由项目负责人核对。'}</p></div></section>
 <section class="card">${head('已确认的成果',tasks().filter(t=>t.approved).length)}<div class="rows">${tasks().filter(t=>t.approved).map(t=>`<button class="item" ${act('task',t.id)}>${code(t.w)}<span class="flex1">${E(t.title)}</span><small>v${t.approved}</small>${ic('right','chev')}</button>`).join('')||empty('还没有确认成果')}</div></section></div></div>`;
}
function historyView(){
 const logs=P().logs.filter(l=>logFilter==='全部'||l.name.includes(logFilter));
 return pt('交接记录','检查、交接、用户确认和导出分别记录。',btn('导出交接单','export','','export'))+`<section class="card"><div class="toolbar row">${chips(['全部','交接','确认','变更','草稿'].map(s=>[s,s]),logFilter,'logfilter')}<small>${logs.length} 条记录</small></div>${events(logs)}</section>`;
}

