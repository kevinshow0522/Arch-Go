
function objectStamp(x){return JSON.stringify([x.sig,x.value])}
function docsStamp(r){return r.map(id=>[id,D(id)?.versions.length||0])}
function validReceipt(m){
 return m.project===P().id&&m.scope===scopeKey()&&m.baseRev===db.rev&&!stale()&&JSON.stringify(m.docStamp)===JSON.stringify(docsStamp(m.docStamp.map(a=>a[0])))
}
function actValue(x,raw){
 const v=raw.match(/(?:改成|改为|调到|调整为|调整至|设为|增加到|减少到|设置为|设成|调为)\s*[：:]?\s*([\d,]+(?:\.\d+)?)\s*(㎡|平方米|m|米|席|个|人|辆)?[。！!]?$/);
 if(!v)return {error:'请指定指标和新值，例如“改为 420 席”。'};
 if(!validValue(v[1],x.unit)||v[2]&&v[2].replace('平方米','㎡').replace('米','m')!==x.unit)return {error:'单位或精度不符。请按「'+x.unit+'」填写正数。'};
 if(Number(x.value.replaceAll(',',''))===Number(v[1].replaceAll(',','')))return {error:'新值与当前值相同。'};
 return {value:v[1]}
}
function textAction(str,q,selected=false){
 const parts=str.split(/[\n；。]+|，(?=[一-龥])/).map(s=>s.trim().replace(/^[0-9]+[.、]\s*/,'')).filter(Boolean);
 const app=q.match(/^(?:追加|补充|添加)(?:一句|一段)?\s*[：:]\s*([\s\S]+)/);
 const sub=q.match(/(?:将|把)?[“「'‘"]([^”」'’"]+)[”」'’"]\s*(?:改成|替换为|改为|换成)\s*[“「'‘"]([^”」'’"]+)[”」'’"]/);
 const to=q.match(/^(?:(?:将|把)(?:选中内容|选段|正文|摘要|任务目标|本段|目标))?(?:改成|替换为|改为|换成|调整为)\s*[：:]?\s*([\s\S]+)/);
 if(app)return {value:str+(str?'\n':'')+app[1]};
 if(sub)return str.includes(sub[1])?{value:str.replaceAll(sub[1],()=>sub[2])}:{error:'选中范围未找到指定原文。'};
 if(to)return {value:to[1]};
 if(/要点|分条|条目|列表/.test(q))return {value:parts.map((s,i)=>`${i+1}. ${s}`).join('\n')};
 if(/精简|缩短|简短|压缩/.test(q)){
  const condensed=parts.slice(0,2).map(s=>s.replace(/本次|需要|进行|能够|应当|当前|主要/g,'').replace('主图保留','主图示').replace('辅图表达','辅图示'));
  let value=condensed.join('，')+(selected?'':'。');
  if(value===str&&parts.length>1)value=parts[0]+(selected?'':'。');
  if(value===str)return {error:'此选段已经很短。可输入“改为：新文字”精确替换。'};
  return {value}
 }
 if(/扩写|展开说明/.test(q))return {value:str.replace(/[。；]$/,'')+'。'+(/滨水|步行|通行|路径|入口/.test(str)?'补充标出主要入口、步行衔接和需要现场复核的交叉位置。':'补充说明适用范围、依据出处以及下一轮需要核实的条件。')};
 if(/改写|润色/.test(q))return {value:parts.length>1?parts.map((s,i)=>(i?'同时，':'')+s+'。').join(''):'本轮重点是'+str.replace(/。$/,'')+'。'};
 return null;
}
function buildPlan(m,x,raw){
 const t=currentT(),specific=raw.match(/(?:新建|创建|新增|建立)(?:一项|一个)?(?:核对|复核)?(?:任务|工作包)\s*[：:，, ]\s*(.+)/);
 const name=x?.kind==='metric'?x.name+' '+x.value+' '+x.unit+(x.changed?'（暂存）':''):x?x.name:t?.title||getPage();
 const docs=x?.kind==='doc'?[x.id]:x?.kind==='metric'&&P().example&&D('d4')?['d4']:x?.kind==='job'?T(x.id).docs:t?.docs||[];
 const target=x?.kind==='job'?T(x.id):!x||x.kind==='text'?t:null;
 const from=target?.id||'';
 const title=specific?specific[1].slice(0,65):x?.kind==='job'?'核对「'+cut(name,42)+'」的依据':'复核'+cut(name,44)+'的影响';
 const more=/拆分|两项|两个|安排后续|检查并/.test(raw);
 m.plan={id:uid(),subject:name,from,docs,goal:raw,rows:[{title,w:x?.kind==='metric'?'W6.5':x?.kind==='doc'?'W1.1':target?.w||'W1.1',owner:'我',goal:specific?specific[1]:'核对「'+name+'」的范围、来源与版本，列出受影响的项目内容。'},...(more?[{title:'整理「'+cut(name,37)+'」交接清单',w:'W8.1',owner:'我',goal:'汇总前一项的检查结果、未决事项与后续分工。'}]:[])]};
 m.text='我整理了 '+m.plan.rows.length+' 个工作包。确认后建立任务并登记关联关系，暂不启动或发布。';
}
function performRequest(question){
 const raw=question.trim();if(!raw)return;
 const mode=modeNow(),p=P(),t=currentT(),c=thread(),picked=chosen();
 if(stale())return toast('其他窗口已有更新，请刷新页面后重新选择。');
 const bad=ws.sel&&(!t||ws.sel.original!==contentOf(t)||ws.sel.id!==t.id||ws.sel.page&&ws.sel.page!==ws.page);
 if(bad){resetFocus();paintChat();return toast('选区已变更，未扩大操作范围，请重新选择。')}
 let x=picked||((t&&ws.page==='paper')?objectData('text',t.id):null);
 const sel=ws.sel,before=x?.value||'',base=sel?.text||before;
 const m={ask:raw,mode,project:p.id,scope:scopeKey(),id:t?.id,agent:c.model,time:now(),uid:uid(),baseRev:db.rev,docStamp:docsStamp(c.refs),refs:c.refs.map(D).filter(Boolean).map(d=>d.name+' v'+d.versions.length),quote:sel?.text||'',stamp:stamp(t),name:t?.title||getPage()};
 const labels=p.metrics.map((r,i)=>[r[0],i]).filter(([v])=>v&&raw.includes(v));
 const metricIntent=/(?:调到|改成|改为|调整为|调整至|设为|增加到|减少到|设置为|设成|调为)\s*[\d,.]/.test(raw)&&labels.length;
 const isTask=/^(?:请|帮我|请帮我)?(?:新建|创建|拆分|新增任务|核对任务|复核任务|制定任务|安排后续|建立任务|建立复核|生成任务|检查并)|拆分(?:成|为)/.test(raw);
 const checked=/查看|检查|核对|哪些|影响|为什么|依据|分析|解释|建议|评估|待办|下一步|怎么|是否/.test(raw);
 let err='';
 if(metricIntent&&!sel&&!isTask){
  if(labels.length!==1)err='指标命中多行，请到指标表中明确选择一行。';
  else if(picked&&(picked.kind!=='metric'||+picked.id!==labels[0][1]))err='当前选中对象与指令不一致，请先取消选择或重新选中。';
  else x=objectData('metric',String(labels[0][1]));
 }
 if(x){m.target={kind:x.kind,id:x.id,mark:objectStamp(x),name:x.name};m.targetName=sel?'选段 · '+base.length+' 字':x.kind==='text'?x.name:x.name+' · v'+x.version}
 const assign=raw.match(/(?:转交给|改派给|交给|分配给|分派给|改派为)\s*(我|GPT|Claude|设计师|项目负责人)/i);
 const forbidden=/批准|替我确认|确认成果|确认方案|直接发布|自动发布|删除项目|删除任务|直接结案/.test(raw);
 const explain=()=>{
  if(/影响|依赖|下游/.test(raw)&&x)return x.refs.length?'按当前引用关系，有 '+x.refs.length+' 个相关任务。\\n'+x.refs.map(r=>r.w+' '+r.title+' · '+S[status(r)]).join('\\n'):'目前没有关联的下游任务。';
  if(/依据|缺什么|缺项|来源/.test(raw)){
   const sources=[x?.source,x?.kind==='metric'?'项目指标表 v'+p.metricV:t&&evidence(t),...m.refs].filter(Boolean);
   return (sources.length?'依据：'+sources.join('、'):'尚无已选依据。')+'\\n待补：'+(tasks().filter(r=>r.status==='wait').map(r=>r.reason).join('、')||'暂无登记项。')
  }
  if(/待办|进度|接下来/.test(raw))return '待处理 '+pending().length+' 项。\\n'+pending().map(r=>r.w+' '+r.title+' · '+S[status(r)]).join('\\n');
  if(x?.kind==='metric')return x.name+' 当前为 '+x.value+' '+x.unit+'。有 '+x.refs.length+' 个关联工作包。先核对控制值出处与相关面积口径，再决定是否变更。';
  if(x?.kind==='doc')return '「'+x.name+'」来自 '+x.source+'。\\n'+cut(x.value,180)+'\\n引用范围：'+x.refs.length+' 个相关工作包。';
  if(x?.kind==='job'){const a=T(x.id);return a.title+' · '+S[status(a)]+'，执行者为'+a.owner+'。'+(blockers(a).length?'先完成 '+blockers(a).map(r=>r.w).join('、')+'。':a.goal)}
  if(sel)return '选中内容：'+cut(base,130)+'\\n建议先保留空间对象和控制条件，再按动作拆成短句。';
  return t?'「'+t.title+'」当前'+S[status(t)]+'。'+(editable(t)?'可以编辑暂存稿，保存后再检查交接。':'请先检查授权和上游状态。'):'当前页面为「'+getPage()+'」。可选中工作包、指标或资料后询问。'
 };
 const say=s=>{m.text=s.replaceAll('\\n','\n')};
 if(err)m.text=err;
 else if(forbidden)m.text='确认成果、结案和发布由负责人在工作包中单独办理。本次没有执行。';
 else if(isTask){
  if(mode==='run')buildPlan(m,x,raw);
  else if(mode==='edit'){m.prefill=raw.split(/[：:]/).at(-1).slice(0,65);m.text='已拟好一份任务表单，提交前可以修改。';m.op='chatNewTask';m.action='打开任务草案'}
  else m.text='建议先核对依据和范围，再整理交接事项。切换到「执行」可预览分工并建立关联工作包。'
 }else if(assign||/改派|换人/.test(raw)){
   const a=x?.kind==='job'?T(x.id):t;
   if(!a||x&& !['job','text'].includes(x.kind))m.text='请先选择一个工作包。';
   else if(mode==='talk')m.text='当前执行者是'+a.owner+'。改派后要保留进度、下一步和接手说明。';
   else if(!canAdjust(a))m.text='任务处于锁定、已确认或有未保存修改的状态，请先核对任务。';
   else{m.text='改派需要填写交接理由和下一步，接手人重新确认开工范围。';m.op='handover';m.value=a.id;m.action='预览改派';m.owner=ownerNames.find(n=>n.toLowerCase()===assign?.[1].toLowerCase())}
 }else if(/交接|结案/.test(raw)&&t){
  m.text='交接建议\n已整理「'+t.title+'」'+(t.version?' v'+t.version:'')+'。\n依据：'+(evidence(t)||'尚未关联')+'。\n下一步：'+(down(t.id).map(a=>a.title).slice(0,2).join('、')||'交负责人复核')+'。';
  if(mode!=='talk'&&editable(t)&&t.version&&!isDirty(t)&&t.returned!==t.version){m.action='填写检查与交接';m.op='verify';m.value=t.id}
 }else if(!x){say(checked?explain():'请先选择要处理的文字、指标、任务或资料。')}
 else if(mode==='run'&&/复核|检查|核对/.test(raw)&&!metricIntent){
  say(explain());m.text+='\n如需创建任务，请使用“建立复核任务”。'
 }else{
   const result=x.kind==='metric'?(/改成|设为|改为|调整为|调到|调整至|增加到|减少到|设置为|设成|调为/.test(raw)?actValue(x,raw):null):textAction(base,raw,!!sel);
   if(!result){say(checked||mode==='talk'?explain():'本地演示可识别“整理成要点”“追加：…”“改为：…”或“新建任务：…”。本次没有修改。')}
   else if(result.error)m.text=result.error;
   else if(!result.value?.trim())m.text='没有可调整的文字。';
   else if(mode==='talk'){m.text='建议版本（讨论，不改动原稿）\n'+result.value+(x.unit?' '+x.unit:'')}
   else if(x.kind==='text'&&!editable(t)||x.kind==='job'&&!canAdjust(T(x.id)))m.text='当前对象不可直接修改，请先核对授权、未保存内容或确认状态。';
   else if(x.kind==='doc'&&p.example&&x.id==='d4')m.text='指标控制表由指标页统一维护，请切换至「指标表」操作。';
   else{
    const pre=x.value,after=sel?pre.slice(0,sel.start)+result.value+pre.slice(sel.end):result.value;
    if(after===pre)m.text='已与当前内容一致。';
    else if(after.length>({text:6000,job:500,doc:3000,metric:24})[x.kind])m.text='内容过长，请缩小编辑范围。';
    else{
      m.patch={before:pre,after,from:sel?.text||pre,to:result.value,unit:x.unit||'',label:x.name};
      if(mode==='edit'){try{applyPatch(m,x);m.text='已调整'+(sel?'选中文字':'暂存内容')+'。原版本未改动。'}catch(e){m.text=e.message;delete m.patch}}
      else m.text='先核对目标和版本，再更新暂存稿。不会自动保存或发布。';
    }
   }
 }
 c.messages.push(m);c.ask='';ws.sel=null;ws.side='thread';hideBar();storeDesk();
 if(m.applied){if(!ws.show&&m.target?.kind==='metric'&&tasks().length){ws.show=true;ws.page='metric';ws.side='thread';}if(narrow())ws.chat=false;render();const anchor=document.querySelector('[data-obj][aria-pressed=true]');if(anchor)anchor.scrollIntoView({block:'nearest'});toast('已更新暂存稿，可撤销')}else paintChat(true);
}

