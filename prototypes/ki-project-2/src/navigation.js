
Object.assign(icons,{
 house:'M3 9L12 2l9 7v11a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
 gear:'M9.5 2h5l.5 2.4 2.1 1.1 2.4-.7L22 9l-1.9 1.7v2.6L22 15l-2.5 4.2-2.4-.7-2.1 1.1-.5 2.4h-5L9 19.6l-2.1-1.1-2.4.7L2 15l1.9-1.7v-2.6L2 9l2.5-4.2 2.4.7L9 4.4z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
 pane:'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM9 4v16',
 books:'M4 4v16M9 4v16M14 5l5 15M4 8h5',
 controls:'M3 6h4m5 0h9M3 18h9m5 0h4M7 6a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M12 18a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
 chain:'M8 11l8-5m-8 7 8 5M8 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 mid:'M6 5A9 9 0 1 0 12 3M12 7v5l4 2M12 2v2m4-1 1 2m2 0 1 2m1 2v2',
 archive:'M3 4h18v5H3zM5 9v11h14V9M10 13h4'
});
tabs.push(['box','成果展示']);
const observerSize=window.matchMedia('(max-width:1099px)');
const tinyScreen={get matches(){return observerSize.matches||(innerWidth<1220&&ws.chat)},addEventListener(...args){observerSize.addEventListener(...args)}};
let compact=false,expanded=false;
try{compact=localStorage.getItem('kp2-sidebar')==='1'}catch{}
function foldState(){
 const isOpen=tinyScreen.matches?expanded:!compact;
 document.body.classList.toggle('menuHidden',!isOpen);
 document.body.classList.toggle('floatMenu',isOpen&&tinyScreen.matches);
 $('drawer').inert=!isOpen;
 $('veil').hidden=!(tinyScreen.matches&&isOpen);
 document.querySelectorAll('[data-op="fold"]').forEach(b=>{b.setAttribute('aria-expanded',String(isOpen));b.title=isOpen?'收起功能菜单':'展开功能菜单'});
}
tinyScreen.addEventListener('change',()=>{expanded=false;foldState()});
function docsTree(q=''){
 const visible=P().docs.filter(d=>(d.name+' '+d.versions.at(-1).source).toLowerCase().includes(q.toLowerCase()));
 $('tree').innerHTML=visible.map(d=>`<button class="treeRow" ${act('doc',d.id)}>${ic('file')}<span class="cut">${E(d.name)}</span><small>v${d.versions.length}</small></button>`).join('')||`<div class="desc" style="padding:9px 14px">${q?'未找到匹配资料':'还没有资料'}</div>`;
}
function menuItem(l,icn,o,id='',n='',on=false){
 if(ws.show&&product==='Project'&&o!=='desk')on=false;
 return `<button ${act(o,id)} class="sideItem ${on?'selected':''}" ${on?'aria-current="page"':''}>${glyph(icn)}<span class="flex1">${l}</span>${n!==''?`<span class="badgeCount">${n}</span>`:''}</button>`
}
function sidebar(){
 const p=P(),left=$('drawer'),offset=left.scrollTop;
 const count=s=>tasks().filter(t=>status(t)===s).length;
 const project=E(p.name);
 const [name,desc]=products.find(r=>r[0]===product);
 $('tabs').innerHTML=products.map(([k,zh])=>`<button class="railBtn ${product===k?'on':''}" aria-label="KI ${k} · ${zh}" title="KI ${k} · ${zh}" ${act('product',k)} aria-pressed="${product===k}" aria-controls="drawer"><span class="pict">${glyph(k)}</span></button>`).join('');
 $('gear').innerHTML=ic('gear');

 document.title='KI '+name+' 2.0 · '+(ws.show?'工作台':getPage());
 left.setAttribute('aria-label','KI '+name+' 功能菜单');
 left.innerHTML=`<div class="menuHead row"><span class="brand">KI ${name} <i>2.0</i></span>${tool('收起功能菜单','fold','pane')}</div>`+(product==='Project'?`
 <button class="whoami" ${act('projects')} aria-label="切换项目"><span class="projectFace">${ic('plan')}</span><span class="flex1"><b class="cut">${project}</b><small class="cut">${p.example?'示例项目':'本地演练'} · ${depths[p.depth]}</small></span>${ic('down')}</button>
 <div class="sideBlock"><div class="sideLabel">项目空间</div>
  ${menuItem('工作台','wsworkspace','desk','','',ws.show)}
 ${menuItem('项目总览','controls','tab',0,'',tab===0)}
 ${menuItem('工作包','task','tab',1,tasks().length,tab===1&&!['work','todo','recheck'].includes(filter))}
 ${menuItem('项目目录','folder','tab',2,'',tab===2)}
 ${menuItem('主线与指标','metric','tab',3,'',tab===3)}</div>
 <div class="sideBlock"><div class="sideLabel">工作状态</div>
 ${menuItem('等我处理','bell','statusNav','todo',pending().length,tab===1&&filter==='todo')}
 ${menuItem('进行中','mid','statusNav','work',count('work'),tab===1&&filter==='work')}
 ${menuItem('待复核','eye','statusNav','recheck',count('recheck'),tab===1&&filter==='recheck')}</div>
 <div class="sideBlock"><div class="sideLabel">记录与成果</div>
 ${menuItem('交接记录','history','tab',4,'',tab===4)}
 ${menuItem('成果展示','archive','tab',5,tasks().filter(t=>t.approved).length,tab===5)}</div>
 <div class="sideBlock lib"><div class="sideLabel row"><button ${act('docs')}>项目资料　${p.docs.length}</button>${tool('登记资料','doc','add')}</div>
 <div class="sideSearch">${ic('search')}<input id="sideQ" placeholder="搜索资料" aria-label="搜索资料"></div><div class="tree" id="tree"></div></div>`:sectionMenu());
 if(product==='Project')docsTree();left.scrollTop=offset;
 $('crumb').innerHTML=`<div class="flex" style="overflow:hidden">${tool('切换侧边栏','fold','pane')}<button class="selectbox" ${act('projects')} aria-label="选择项目"><span class="cut">${project}</span>${ic('down')}</button><span class="divider"></span><b class="where">${ws.show?'工作台':getPage()}</b>${tag(p.example?'示例项目':'本地演练','demo')}</div><div class="meta"><button class="chatSwitch" ${act("chatShow")} title="展开或收起 AI 对话" aria-label="展开或收起 AI 对话">${gi('chat')}<span>AI 对话</span></button><span class="sync">${ic('check')} ${local?'仅保存在本机':'仅本次会话'}</span><span class="divider"></span>${tool('搜索全部工作包与资料','search','search')}${tool('等我处理','pending','bell')}${tool('切换深浅色','theme',db.theme==='dark'?'sun':'moon')}<button title="原型设置" class="avatar own" ${act('settings')}>我</button></div>`;
 foldState();
}
function gallery(){
 const approved=tasks().filter(t=>t.approved===t.version&&t.approved&&status(t)==='done');
 return pt('成果展示','只列出当前有效的确认版本。选择要查看或导出的成果，所有操作都在本地完成。',btn('查看交接记录','tab',4,'history'))+`<div class="gallery">${approved.map(t=>`<section class="card pad"><div class="row">${code(t.w)}${tag('已确认 · v'+t.approved,'good')}</div>${P().example&&t.w==='W5.1'&&t.choice?`<div class="miniart space">${art(t.choice)}</div>`:''}<h3 class="space">${E(t.title)}</h3><p class="prose smgap">${E(cut(draft(t).text,92))}</p><div class="row space">${link('查看详情','task',t.id)}${btn('导出本版','delivery',t.id,'export','sm')}</div></section>`).join('')||`<section class="card">${empty('当前还没有用户确认的成果。')}</section>`}</div>`
}
function render(){
 hideBar();
 document.documentElement.classList.toggle('dark',db.theme==='dark');
 if(currentT())mem().id=currentT().id;sidebar();sizeDesk();$('content').innerHTML=ws.show?deskView():product!=='Project'?areaView():[home,worklist,directory,metrics,historyView,gallery][tab]();
 if(currentT())updateEditBar(currentT());paintChat(true);
}
document.addEventListener('input',e=>{if(e.target.id==='sideQ')docsTree(val('sideQ'))});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&expanded&&!dialog.open){expanded=false;foldState()}});
document.addEventListener('click',e=>{
 const b=e.target.closest('button[data-op]');if(!b)return;
 if(b.dataset.op==='product'){
   e.stopImmediatePropagation();pickProduct(b.dataset.id);window.scrollTo(0,0);return;
 }
 if(b.dataset.op==='fold'){
  e.stopImmediatePropagation();if(tinyScreen.matches)expanded=!expanded;else{compact=!compact;try{localStorage.setItem('kp2-sidebar',compact?'1':'0')}catch{}}
  foldState();return;
 }
 if(expanded){expanded=false;foldState()}
 if(b.dataset.op==='statusNav'){e.stopImmediatePropagation();deskOff();tab=1;filter=b.dataset.id;stage=-1;render();window.scrollTo(0,0)}
},true);

