
const oi={metric:['指标表','columns'],job:['任务','task'],doc:['项目资料','attach']};
const workModes={talk:['讨论','只分析，不修改'],edit:['编辑','直接改暂存稿，可撤销'],run:['执行','先预览步骤，再确认执行']};
let pick=null,menuTarget=null,planDraft=null;
const modeNow=()=>thread().mode||'talk';
function setMode(mode){
 const c=thread();c.mode=mode;ws.side='thread';storeDesk();paintChat(true)
}
function resetFocus(){pick=null;ws.sel=null;hideBar()}
function objectData(kind,id){
 const p=P();let d,x;
 if(kind==='metric'){
  if(!p.metrics[id])return null;
  const [name,value,unit]=p.metrics[id];
  x={name,value,unit,version:p.metricV,refs:p.example&&D('d4')?impacted('d4'):[],caption:'指标',icon:'columns'};
 }else if(kind==='job'){
  d=T(id);if(!d)return null;
  x={name:d.title,value:d.goal,version:d.version,caption:d.w,icon:'draft',refs:down(id),owner:d.owner,s:status(d)};
 }else if(kind==='doc'){
  d=D(id);if(!d)return null;
  x={name:d.name,value:d.versions.at(-1).text,caption:'资料',icon:'attach',version:d.versions.length,source:d.versions.at(-1).source,refs:impacted(id)};
 }else if(kind==='text'){
  d=T(id);if(!d)return null;
  x={name:d.title,value:contentOf(d),caption:'正文',icon:'draft',version:d.version,refs:down(d.id)};
 }else return null;
 const sk=`${kind}/${id}/${x.version}`,sig=JSON.stringify([p.id,kind,id,x.version,x.name,x.value,x.unit,x.owner,x.s,x.source,d?.w?stamp(d):null,x.refs.map(r=>[r.id,r.version,r.approved,r.status])]);
 const entry=mem().objects?.[sk];
 return {...x,kind,id,sk,sig,project:p.id,raw:x.value,value:entry?.value??x.value,changed:!!entry&&entry.value!==x.value,obsolete:!!entry&&entry.sig!==sig}
}
function chosen(){
 if(!pick||pick.project!==P().id||!ws.show||ws.page!==pick.page)return null;
 return objectData(pick.kind,pick.id)
}
function objName(x){return x.kind==='text'?(ws.sel?'选段':'正文'):x.name}
function objId(kind,id){return kind+'_'+id}
function objBtn(x){
 return `data-obj="${E(objId(x.kind,x.id))}" data-kind="${x.kind}" data-target="${E(x.id)}" aria-pressed="${!!(pick&&pick.id===x.id&&pick.kind===x.kind)}"`
}
function objDraft(x,v,by){
 if(x.obsolete||!v.trim())throw Error('请重新核对当前版本。');
 if(x.kind==='job'&&!canAdjust(T(x.id)))throw Error('此任务已锁定，请先按工作流处理。');
 if(x.kind==='metric'&&!validValue(v,x.unit))throw Error('请输入与原指标单位一致的正数。');
 if(x.kind==='doc'&&x.id==='d4'&&P().example)throw Error('这份资料与指标表同步，请从指标表调整。');
 if(v.length>(x.kind==='job'?500:3000))throw Error('修改内容过长，请缩小操作范围。');
 const entries=mem().objects??={},old=entries[x.sk];if(v===x.value)return;
 entries[x.sk]={value:v,by,sig:x.sig,undo:[...(old?.undo||[]),x.value].slice(-15)};storeDesk()
}
function undoObj(x){
 const entry=mem().objects?.[x.sk];if(!entry||!entry.undo?.length)return toast('没有可撤销的修改');
 entry.value=entry.undo.pop();if(!entry.undo.length&&entry.value===x.raw)delete mem().objects[x.sk];storeDesk();render();toast('已撤销，原版保留')
}
function canAdjust(t){return t&&!t.approved&&['ready','work','wait','review'].includes(status(t))&&!isDirty(t)}
const validValue=(value,unit)=>/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,3})?$/.test(value)&&Number(value.replaceAll(',',''))>0&&(!['席','个','人','辆'].includes(unit)||Number.isInteger(Number(value.replaceAll(',',''))));
function objectBody(){
 const p=P(),k=ws.page,x=chosen();
 const list=k==='metric'?p.metrics.map((_,i)=>objectData(k,String(i))):k==='job'?[...tasks()].sort((a,b)=>Number(b.id===currentT()?.id)-Number(a.id===currentT()?.id)).map(t=>objectData(k,t.id)):p.docs.map(d=>objectData(k,d.id));
 const cta=k==='metric'?btn('修订整表','metricEdit','','edit','sm'):k==='job'?btn('新建工作包','new','','add','sm'):btn('登记资料','doc','','add','sm');
 let html='';
 if(k==='metric'){
 html=`<div class="metricGrid"><div class="metricHead"><span>控制指标</span><span>当前值</span><span>单位</span><span>状态</span></div>`+list.map(a=>`<button class="metricLine" ${objBtn(a)}><b>${E(a.name)}</b><span class="val">${E(a.value)}${a.changed?`<del>${E(a.raw)}</del>`:''}</span><span>${E(a.unit)}</span><span>${a.changed?tag('暂存','hot'):tag('v'+a.version)}</span></button>`).join('')+`</div>`;
 }else html=list.map(a=>`<button class="pickRow" ${objBtn(a)}>${k==='job'?code(a.caption):gi('attach')}<div class="flex1"><b class="cut">${E(a.name)}</b><p class="cut note">${E(a.value)}</p></div>${a.changed?tag('暂存','hot'):k==='job'?pill(T(a.id)):tag('v'+a.version)}${gi('point')}</button>${x?.id===a.id?objectDetail(x,true):''}`).join('');
 return `<section class="card objCard"><div class="row wrap"><h3>${oi[k][0]}　<small>${list.length} 项</small></h3>${cta}</div><p class="note smgap">选择${k==='metric'?'一行指标':k==='job'?'一个工作包':'一份资料'}，在浮动栏操作，或让右侧助手处理选中内容。</p>${list.length?html:empty('尚无记录。可从右上方开始添加。')}</section>${x&&k==='metric'?objectDetail(x):''}`
}
function objectDetail(x,inline=false){
 const editing=x.kind==='metric'||x.kind==='doc'&&!(P().example&&x.id==='d4')||x.kind==='job'&&canAdjust(T(x.id));
 return `<section class="card pad objDetail ${inline?'inlineDetail':''}"><div class="row wrap"><h3>${E(x.name)}</h3>${x.changed?tag('暂存，未写入','hot'):tag('v'+x.version)}</div><p class="note smgap">${x.kind==='metric'?'计量单位　'+E(x.unit):x.kind==='job'?'执行者　'+E(x.owner):'来源　'+E(x.source)}</p>
 ${x.kind!=='metric'?`<p class="pre space">${E(x.value)}</p>`:''}
 ${x.changed?`<div class="inset space pre">原值　${E(x.raw)}</div>`:''}
 <div class="actions">${editing?btn('手动编辑','objManual','','edit','sm'):''}${x.changed?btn('撤销','objUndo','','undo','sm')+btn('预览变更','objPreview','','eye','sm main'):''}
 ${x.kind==='job'?btn('管理任务','task',x.id,'task','sm'):x.kind==='doc'?btn('版本记录','doc',x.id,'history','sm'):''}
 ${btn('查看影响','objImpact','','branch','sm')}</div></section>`
}
function impactView(x){
 return open('影响范围',`<h3>${E(x.name)}</h3><p class="bspace">${x.kind==='metric'?'按当前指标表的引用关系显示，保存前可再核对。':'依据现有引用关系汇总。'}</p>`+affected(x.refs)+actions(btn('返回','close')),'popup')
}
function manual(x){
 open('编辑'+(x.kind==='metric'?'指标':x.kind==='job'?'任务目标':'资料摘要'),`<b>${E(x.name)}</b>${field('manualVal',x.kind==='metric'?'新值（'+E(x.unit)+'）':'内容',x.value,'',x.kind==='metric'?0:5,x.kind==='metric'?24:x.kind==='job'?500:3000)}<p class="note space">只改暂存内容。预览并确认后才更新项目。</p>`+actions(btn('取消','close'),btn('暂存修改','objManualOk','','check','main')),'popup');
 $('manualVal').focus();$('manualVal').select()
}
function previewObject(x){
 if(!x?.changed||x.obsolete)return toast('没有有效修改，或版本已变化。');
 if(x.kind==='metric'){
  mainEdit('metricEdit');$('mn'+x.id).value=x.value;

  $('reason').value='';$('reason').placeholder='请填写调整依据，再预览受影响的工作包。';
  $('mn'+x.id).focus();return
 }
 if(x.kind==='doc'){docPanel(x.id);$('text').value=x.value;$('source').value='';$('source').placeholder='补充修订来源与日期';return}
 if(!canAdjust(T(x.id)))return toast('请先处理任务的锁定或未保存内容');
 open('预览任务变更',`<b>${E(x.name)}</b><div class="quote space pre">原目标　${E(x.raw)}</div><div class="quote suggested space pre">新目标　${E(x.value)}</div>${field('why','调整说明','','记录变更理由')}<h3>受影响的下游工作包</h3>${affected(x.refs)}${notice('已授权的任务需要重新核对工作范围，现有成果保留。')}${actions(btn('返回','close'),btn('确认变更','jobCommit','','check','main'))}`)
}
function objectPicked(el){
 const x=objectData(el.dataset.kind,el.dataset.target);
 if(!x)return;ws.sel=null;pick={kind:x.kind,id:x.id,page:ws.page,project:P().id};
 ws.side='thread';$('content').innerHTML=deskView();paintChat(false);
 const row=document.querySelector(`[data-obj="${objId(x.kind,x.id)}"]`);if(row){row.focus({preventScroll:true});openBar(row,x.kind)}
}

