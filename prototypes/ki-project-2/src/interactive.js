
function findTarget(m){
 const x=m.target?objectData(m.target.kind,m.target.id):null;
 if(!validReceipt(m)||m.target&&(!x||objectStamp(x)!==m.target.mark))throw Error('这条建议引用的内容已变化，请重新选中后再发指令。');
 return x
}
function applyPatch(m,x){
 if(m.applied||!m.patch||!['edit','run'].includes(m.mode)||m.mode!==modeNow()||findTarget(m)?.sig!==x.sig)throw Error('目标或操作模式已变化。');
 if(x.kind==='text'){
  const t=T(x.id);if(!editable(t)||currentT()?.id!==x.id||!m.patch.after.trim())throw Error('当前正文不可写。');
  draftLocal(t,m.patch.after,m.agent+' 本地演练',true);ws.page='paper';
 }else{
  objDraft(x,m.patch.after,m.agent);ws.page=x.kind;pick={kind:x.kind,id:x.id,project:P().id,page:ws.page}
 }
 m.applied=true;m.afterStamp=objectStamp(objectData(x.kind,x.id));
}
function modeBar(){
 return `<div class="intent" role="group" aria-label="AI 操作模式">${Object.entries(workModes).map(([k,[n,t]],i)=>`<button title="${t}" aria-pressed="${k===modeNow()}" class="${k===modeNow()?'active':''}" ${act('intent',k)}>${gi(['chat','edit','lines'][i])}${n}</button>`).join('')}</div>`
}
function chatIntro(){
 const x=chosen(),t=currentT(),mode=modeNow(),text=!!t&&ws.page==='paper',metric=x?.kind==='metric',doc=x?.kind==='doc',job=x?.kind==='job';
 let a=mode==='run'?['检查并拆分为两项后续任务','建立复核任务','新建任务：整理待补资料']:mode==='talk'?['下一步做什么？','本次修改会影响哪些任务？','列出依据与待补资料']:text?['把图面说明整理成要点','精简当前文字','扩写当前段落']:['新建任务：核对资料来源','帮我起草交接说明'];
 if(mode==='edit'){
 if(metric)a=[x.name==='阅览座席'?'改为 420 席':'改为 '+(Math.round((+String(x.value).replaceAll(',','')||10)*1.1)||11)+' '+x.unit,'检查修改影响'];
 else if(job)a=['追加：补充对照清单','改派给设计师'];
 else if(doc)a=['整理成要点','追加：待补最新版本出处'];
 else if(ws.sel)a=['精简选中文字','把选段整理成要点','扩写选段'];
 else if(!editable(t)&&P().example)a=['把阅览座席调整为420席','新建任务：复核资料来源'];
 }else if(mode==='talk'&&(metric||doc||job))a=['分析当前对象','查看影响范围','列出依据和缺项'];
 const heading={talk:'想先讨论什么？',edit:'直接修改暂存稿',run:'安排下一步工作'}[mode];
 const sub={talk:'只分析当前内容，不会改动工作台。',edit:'选中对象，说出改法。修改可以撤销，保存版本由你决定。',run:'先预览操作步骤与分工，确认后再建立任务。'}[mode];
 return `<div class="chatWelcome"><span class="sparkMark">${gi('auto')}</span><h3>${heading}</h3><p>${sub}</p><div class="askExamples">${a.map((q,i)=>`<button ${act('askNow',q)}>${gi(['lines','columns','draft'][i])}<span>${E(q)}</span>${ic('right','chev')}</button>`).join('')}</div></div>`
}
function effectReceipt(m,i){
 if(!m.patch&&!m.plan)return '';
 let body='';
 if(m.patch){
  const z=m.patch;
  body=`<b>${E(m.targetName)}</b><div class="diffOld pre">${E(cut(z.from,175))} ${E(z.unit)}</div><div class="diffNew pre">${E(cut(z.to,290))} ${E(z.unit)}</div>`;
  if(m.applied)body+=m.reverted?tag('已撤销'):m.afterStamp!==objectStamp(objectData(m.target.kind,m.target.id))?tag('内容已有后续变动'):`<div class="row">${tag('已应用至暂存','good')}${link('撤销本次','actUndo',i,'undo')}</div>`;
  else body+=btn('预览并执行','planShow',i,'eye','main sm')
 }else{
  body=`<b>执行计划</b><ol class="planRows"><li>核对目标和引用版本</li>${m.plan.rows.map(r=>`<li>${E(r.title)}</li>`).join('')}<li>写入工作包与交接记录</li></ol>`+(m.applied?`<div class="row">${tag('已创建 '+m.created.length+' 项','good')}${link('查看工作包','task',m.created[0])}</div>`:btn('预览执行计划','planShow',i,'eye','main sm'))
 }
 return `<div class="proposal opReceipt">${body}</div>`
}
function planShow(i){
 const m=msgAt(i);if(m.applied||m.mode!=='run'||modeNow()!=='run')return toast('请在执行模式核对本次计划。');
 const target=findTarget(m);planDraft=m.uid;
 const body=m.plan?`<p>当前对象为「${E(m.plan.subject)}」。以下任务只在本机创建，分别等待开工授权。</p>`+m.plan.rows.map((item,j)=>`<div class="quote space"><b>0${j+1}　${j?'依赖上一项':'新建工作包'}</b>${field('jobName'+j,'任务名称',item.title,'',0,65)}${select('jobCode'+j,'工作包',packs.map(w=>[w.id,w.id+'　'+titleOf(w.id)]),item.w)}${select('jobOwner'+j,'执行者',ownerNames.map(s=>[s,s]),item.owner)}${field('jobGoal'+j,'任务目标',item.goal,'',2)}</div>`).join('')+notice('创建后自动登记任务关系和交接记录。不会更改原有任务或代替负责人确认。','inset'):
 `<p>本轮操作仅修改「${E(m.patch.label)}」的暂存内容。</p><div class="quote pre space">${E(m.patch.before)}</div><div class="quote suggested pre space">${E(m.patch.after)}</div><h3>保存后可能影响的工作包</h3>${affected(target.refs)}`;
 open('执行前预览',body+actions(btn('取消','close'),btn(m.plan?'确认创建 '+m.plan.rows.length+' 项任务':'执行到暂存稿','planGo',i,'check','main')),'popup')
}
function planGo(i){
 const m=msgAt(i);if(m.uid!==planDraft||m.mode!=='run'||modeNow()!=='run'||m.applied)return warn('本次计划已变化或已处理。');
 const target=findTarget(m);
 if(m.plan){
  const created=[];for(let j=0;j<m.plan.rows.length;j++){
   if(!val('jobName'+j)||!val('jobGoal'+j)||!wp(val('jobCode'+j)))return warn('请补齐工作包名称与目标。');
   const source=j?created[j-1].id:m.plan.from;
   const t=createTask(uid(),val('jobCode'+j),val('jobName'+j),val('jobOwner'+j),val('jobGoal'+j),source?[source]:[],m.plan.docs.slice());
   t.product=product;t.feature=getPage();t.runId=m.uid;created.push(t)
  }
  if(tasks().some(t=>t.runId===m.uid))return warn('这份计划已执行。');
  P().tasks.unshift(...created);created.forEach(t=>event(t,'执行计划与交接',t.goal,'等待 '+t.owner+' 核对开工范围。'));m.created=created.map(t=>t.id);m.applied=true;persist()
 }else applyPatch(m,target);
 planDraft=null;storeDesk();close();if(narrow())ws.chat=false;render();toast(m.plan?'已建任务并登记交接，未自动开工':'已执行到暂存稿')
}
function undoReceipt(i){
 const m=msgAt(i),x=m?.target&&objectData(m.target.kind,m.target.id);
 if(!x||m.project!==P().id||m.reverted||!m.afterStamp||m.afterStamp!==objectStamp(x)||m.scope!==scopeKey())return toast('后续内容或版本已有改变，不能覆盖新的修改。');
 if(x.kind==='text'&&(!editable(T(x.id))||currentT()?.id!==x.id))return toast('当前任务状态已变化。');
 if(x.kind==='text'){const t=T(x.id);if(mem().drafts[keepId(t)]?.undo!==m.patch.before)return toast('请使用工作台的版本对照。');restoreText(t)}
 else{const record=mem().objects?.[x.sk];if(record?.undo?.at(-1)!==m.patch.before)return toast('请先核对较新的修改。');record.value=record.undo.pop()}
 m.reverted=true;storeDesk();render();toast('已撤销本次操作')
}
function restoreText(t){
 const k=keepId(t),data=mem().drafts[k];if(!data||!editable(t))return;
 const history=data.history?.slice()||[],prev=history.pop()??data.undo??draft(t)?.text??'';
 if(prev===(draft(t)?.text||'')&&!history.length)delete mem().drafts[k];
 else mem().drafts[k]={text:prev,undo:history.at(-1),history,when:stamp(t),by:'撤销后暂存'};
 ws.sel=null;storeDesk()
}
function openBar(el,type){
 const bar=$('pickBar');if(!el||dialog.open)return;
 const text=type==='text';
 menuTarget=el;
 const choicesBar=text?[['talk','提问','chat'],['short','精简','lines'],['expand','扩写','draft'],['points','分条','columns'],['edit','AI 修改','auto']]:
 type==='metric'?[['talk','分析','chat'],['manual','改数值','edit'],['impact','影响','columns'],['edit','AI 修改','auto']]:
 type==='doc'?[['talk','提问','chat'],['cite','引用','paperclip'],['impact','影响','columns'],['edit','AI 修改','auto']]:
 [['talk','分析','chat'],['assign','分派','flag'],['run','拆任务','lines'],['edit','AI 修改','auto']];
 bar.innerHTML=choicesBar.map(([key,label,icon])=>`<button ${act('floatCmd',key)}>${gi(icon)}${label}</button>`).join('')+iBtn('收起工具栏','close','hideBar');
 bar.hidden=false;positionBar()
}
function positionBar(){
 const bar=$('pickBar');if(bar.hidden||!menuTarget)return;
 if(!menuTarget.isConnected||dialog.open||narrow()&&ws.chat)return hideBar();
 let rect=menuTarget.getBoundingClientRect();
 if(rect.bottom<3||rect.top>innerHeight-6)return hideBar();
 const area=$('content').getBoundingClientRect(),size=bar.getBoundingClientRect(),width=innerWidth;
 let cx=rect.left+rect.width/2,y1=rect.top,y2=rect.bottom;
 if(menuTarget.id==='paperText'&&ws.sel){
  const mirror=document.createElement('div'),cs=getComputedStyle(menuTarget);
  mirror.style.cssText='position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;overflow-wrap:break-word;white-space:pre-wrap;box-sizing:border-box;z-index:-1;';
  for(const prop of ['font','letterSpacing','lineHeight','padding','textIndent','wordSpacing','fontFamily','fontSize','fontWeight'])mirror.style[prop]=cs[prop];
  mirror.style.width=menuTarget.clientWidth+'px';
  mirror.appendChild(document.createTextNode(menuTarget.value.slice(0,ws.sel.start)));
  const span=document.createElement('span');span.textContent=ws.sel.text;mirror.appendChild(span);document.body.appendChild(mirror);
  const first=span.getClientRects()[0];if(first){cx=rect.left+first.x+first.width/2;y1=rect.top+first.y-menuTarget.scrollTop;y2=y1+first.height}
  mirror.remove();
 }
 const l=Math.max(8,Math.min(area.right-size.width,Math.max(area.left,cx-size.width/2)),0);
 bar.style.left=Math.min(width-size.width-7,l)+'px';
 bar.style.top=(Math.max(6,Math.min(innerHeight-size.height-8,y1>size.height+16?y1-size.height-9:y2+9)))+'px'
}
function hideBar(){if($('pickBar'))$('pickBar').hidden=true;menuTarget=null}

