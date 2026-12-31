
const gi=k=>glyph('ws'+k),iBtn=(name,key,op,id='')=>`<button type="button" class="iconbtn" ${act(op,id)} title="${E(name)}" aria-label="${E(name)}">${gi(key)}</button>`;
let deskKey=key+'-edits-1',memory={};
try{memory=JSON.parse(localStorage.getItem(deskKey))||{}}catch{}
const ws={show:true,chat:innerWidth>=1050,page:'paper',side:'thread',index:0,sel:null,expanded:false,old:null};
const narrow=()=>innerWidth<1050;
const mem=()=>memory[P().id]??=( {drafts:{},threads:{},id:''} );
function storeDesk(){try{localStorage.setItem(deskKey,JSON.stringify(memory))}catch{toast('当前暂存仅在本页面有效，请及时导出。')}}
function editable(t){return t&&t.auth&&!t.approved&&['work','review'].includes(status(t))&&!blockers(t).length}
function currentT(){
 if(!ws.show)return null;
 return T(mem().id)||tasks().find(editable)||pending()[0]||tasks()[0];
}
const stamp=t=>t?[t.id,t.version,t.approved,t.status,t.owner,evidence(t),t.refs.map(r=>T(r).approved)].join('~'):'';
const keepId=t=>t.id+'/'+t.version;
const contentOf=t=>mem().drafts[keepId(t)]?.text??draft(t)?.text??'';
const isDirty=t=>!!t&&contentOf(t)!==(draft(t)?.text||'');
function draftLocal(t,value,origin,step=true){
 const old=mem().drafts[keepId(t)],prior=contentOf(t);
 if(prior===value)return;
 const history=old?.history?.slice()||(old?.undo!=null?[old.undo]:[]);
 if(step||!old||old.by!=='人工编辑'||Date.now()-(old.edited||0)>900)history.push(prior);
 mem().drafts[keepId(t)]={text:value,by:origin,when:stamp(t),undo:history.at(-1),history:history.slice(-18),redo:[],edited:Date.now()};
 storeDesk();updateEditBar(t);
}
function updateEditBar(t){
 if(!$('saveWorkspace'))return;
 const dirty=isDirty(t);
 $('saveWorkspace').disabled=!dirty||!contentOf(t).trim();
 $('deskState').textContent=dirty?'已暂存，未保存新版':t.version?'当前 v'+t.version:'等待起草';
 $('wsUndo').disabled=mem().drafts[keepId(t)]?.undo==null;
 if($('wsRedo'))$('wsRedo').disabled=!mem().drafts[keepId(t)]?.redo?.length;
 if($('proceed'))$('proceed').disabled=dirty;
}
function gotoDesk(id='',section='paper'){
 close();ws.side='thread';ws.show=true;ws.page=section;ws.sel=null;ws.index=0;
 if(id&&T(id))mem().id=id;else if(!T(mem().id))mem().id=currentT()?.id||'';
 if(narrow())ws.chat=false;
 expanded=false;storeDesk();render();window.scrollTo(0,0)
}
function chooseWork(){
 const sorted=tasks().slice().sort((a,b)=>Number(!!editable(b))-Number(!!editable(a)));
 open('打开工作包',`<p class="bspace">可编辑任务排在前面，切换时会保留本地暂存。</p><input type="search" id="wsFind" placeholder="搜索名称或工作包编号"><div id="wsPick" class="space">${sorted.map(t=>`<button class="item" ${act('openDesk',t.id)}>${code(t.w)}<span class="flex1 cut">${E(t.title)}</span>${isDirty(t)?tag('暂存'):''}${pill(t)}</button>`).join('')}</div>`+actions(btn('新建工作包','new','','add','main')),'popup')
}
function sourcePane(t){
 return `<section class="card pad"><h3>本次任务</h3><p class="pre smgap">${E(t.goal)}</p><h3 class="space">上游依据</h3>${t.refs.length?t.refs.map(id=>{const r=T(id);return `<div class="quote space"><div class="row wrap"><b>${r.w}　${E(r.title)} · v${r.version}</b>${link('打开此包','openDesk',id)}</div><p class="pre smgap">${E(draft(r)?.text||'尚无成果')}</p></div>`}).join(''):empty('本包没有前置任务')}
 <div class="row space"><h3>引用资料</h3>${link('项目资料','docs')}</div>${t.docs.map(id=>docrow(D(id))).join('')||'<p class="smgap">本包没有直接引用的资料。</p>'}</section>`
}
function versionPane(t){
 const list=t.drafts.slice();if(isDirty(t))list.unshift({v:0,text:contentOf(t),by:'本机暂存',time:'本次编辑'});const other=list[Math.min(ws.index+1,list.length-1)],first=list[0];
 const one=d=>`<div class="quote"><div class="row wrap"><b>${d.v?'v'+d.v:'暂存稿'}</b>${d.v?tag(d.v===t.approved?'已确认':'已保存'):tag('未提交','hot')}</div><p class="desc">${E(d.by)}　${E(d.time)}</p><p class="pre space">${E(d.text)}</p></div>`;
 return `<section class="card pad"><h3>版本对照</h3>${!list.length?empty('保存第一份草稿后即可对照版本'):list.length===1?`<p class="bspace smgap">目前只有一个版本。编辑后可与暂存稿比较。</p>${one(first)}`:`<div class="space bspace">${chips(list.slice(1).map((v,i)=>[i,'对照 v'+v.v]),ws.index,'wsVersion')}</div><div class="half">${one(other)}${one(first)}</div>`}</section>`
}
function paper(t){
 const write=editable(t),s=status(t),text=contentOf(t);
 const cta=write?(t.version&&t.returned!==t.version?`<button ${act('wsVerify',t.id)} class="btn sm" id="proceed">${gi('check')}检查与交接</button>`:''):btn(({decide:'查看并确认',locked:'查看上游',ready:'查看并授权',wait:'补充依据',recheck:'处理变更',done:'查看记录'})[s]||'管理任务','task',t.id,'right','sm');
 const feature=P().example&&['n','i','j','l','m','q'].includes(t.id);
 return `<section class="card sheet"><div class="sheetHead row wrap"><div class="flex"><b>${write?'编辑成果':'查看成果'}</b>${tag(t.version?'v'+t.version:'未出稿')}</div><div class="flex">${write?`<button id="wsUndo" class="iconbtn" ${act('wsUndo')} aria-label="撤销最近编辑" title="撤销最近编辑">${gi('undo')}</button><button id="wsRedo" class="iconbtn" ${act('wsRedo')} aria-label="重做" title="重做">${gi('undo')}</button>${iBtn('引用选中段落到对话','select','quoteSel')}`:''}${iBtn('下载当前内容','download','deskExport')}</div></div>
 ${feature?`<div class="deskArt">${art(P().direction||hero)}<small>${P().direction||hero}　${choices[P().direction||hero][0]} · 概念示意</small></div>`:''}
 <div class="pageCopy"><div class="row wrap"><span class="paperLabel">${feature?'图面说明':'成果正文'}</span>${write?`<button class="link quickFloat" ${act('jumpPicked')}>${gi('auto')} AI 工具</button>`:tag('只读')}</div>
 ${write?`<textarea id="paperText" maxlength="6000" aria-label="成果正文" placeholder="从这里开始写。也可以让右侧助手先拟一稿。">${E(text)}</textarea>`:`<div class="readPaper pre">${E(text||'该工作包目前为“'+S[s]+'”，暂时没有可编辑的成果。')}</div>`}
 ${isDirty(t)&&!write?notice('本版有暂存修改。暂存内容未成为正式成果。'):''}
 <div class="row wrap paperFoot"><span id="deskState" class="note">${write?'':E('状态 · '+S[s])}</span><div class="flex wrap">${cta}${write?`<button id="saveWorkspace" class="btn main sm" ${act('saveWorkspace')}>${gi('save')}保存为 v${t.version+1}</button>`:''}</div></div></div></section>`
}
function deskView(){
 const t=currentT();if(!t)return pt('工作台','选择已有成果，或从本轮目标开始。',taskNew())+`<section class="card">${empty('当前项目尚未建立工作包。',btn('从目录选择','tab',2,'folder'))}</section>`;
 const d=t.refs.map(id=>T(id)).filter(Boolean);
 return `<div class="deskTitle row wrap"><div class="flex1"><div class="flex wrap">${code(t.w)}${pill(t)}${who(t.owner)}</div><button class="deskChoose" title="切换工作包" ${act('wsPick')}><h1>${E(t.title)}</h1>${ic('down')}</button></div>
 <div class="flex">${btn('管理工作包','task',t.id,'task','sm')}${iBtn('新建工作包','plus','new')}</div></div>
 <div class="row deskToolbar wrap">${chips([['paper','工作画布'],['metric','指标表'],['job','任务'],['doc','项目资料'],['sources','引用依据'],['versions','版本对照']],ws.page,'wsPage')}${link('试用说明','tourOps','','')}</div>
 <div class="flow">${oi[ws.page]?objectBody():ws.page==='proposal'?compareInPlace():ws.page==='paper'?paper(t):ws.page==='sources'?sourcePane(t):versionPane(t)}
 <section class="card pad taskHint"><div class="row"><h3>任务要求</h3>${link('查看交接','tasklog',t.id)}</div><p class="smgap pre">${E(t.goal)}</p>
 <div class="smgap flex wrap">${d.map(r=>link(E(r.w+' '+r.title+' v'+r.version),'openDesk',r.id)).join('')}${t.docs.map(i=>link(E(D(i).name),'doc',i)).join('')}</div></section></div>`;
}
function previewSave(t){
 if(!editable(t)||!isDirty(t)||!contentOf(t).trim())return toast('暂无可保存的修改。');
 const m=mem().drafts[keepId(t)];
 if(stale()||m.when!==stamp(t))return toast('引用版本或任务状态已变，请先对照当前版本。');
 const refs=down(t.id).filter(x=>x.auth||x.version);
 ws.save={id:t.id,project:P().id,stamp:stamp(t),text:m.text};
 open('保存新版本',`<b>${E(t.title)}　v${t.version} → v${t.version+1}</b><div class="quote pre space">${E(m.text)}</div><h3>待复核的下游任务　${refs.length}</h3>${refs.length?affected(refs):'<p>没有已启动的关联任务需要复核。</p>'}${notice('保留旧稿。保存后进入待检查，不会自动确认、结案或发布。','inset')}${actions(btn('继续编辑','close'),btn('保存为 v'+(t.version+1),'wsSaveOk',t.id,'check','main'))}`,'popup')
}
function saveWork(t){
 if(!t||stale()||!editable(t)||ws.save?.project!==P().id||ws.save?.id!==t.id||ws.save?.stamp!==stamp(t)||contentOf(t)!==ws.save.text)return warn('内容或任务版本已变化，请重新打开后核对。');
 const m=mem().drafts[keepId(t)],k=keepId(t);addDraft(t,m.text,m.by);delete mem().drafts[k];ws.save=null;storeDesk();ws.page='paper';ws.sel=null;done('已保存 v'+t.version+'，等待检查');
}

