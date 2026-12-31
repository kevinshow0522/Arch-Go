
const deskOff=()=>{ws.show=false;ws.page='paper';ws.side='thread';ws.sel=null};
function sizeDesk(){
 const mw=innerWidth<1220?Math.min(410,innerWidth-720):Math.min(545,Math.max(315,innerWidth-900));
 const width=Math.min(mw,Math.max(314,Number(memory.panelWidth)||Math.round(innerWidth*.255)));
 document.documentElement.style.setProperty('--chatW',Math.max(315,width)+'px');
 document.body.classList.toggle('withChat',ws.chat);
 document.body.classList.toggle('chatSmall',ws.chat&&narrow());
 document.body.classList.toggle('deskMode',ws.show);
 $('chatVeil').hidden=!ws.chat||!narrow();
 $('copilot').hidden=!ws.chat;
 if(ws.chat&&narrow()){expanded=false;foldState()}
 document.querySelector('main').inert=ws.chat&&narrow();
 $('rail').inert=ws.chat&&narrow();
}
function showChat(opened){
 ws.chat=opened;expanded=false;foldState();sizeDesk();paintChat(true);if(opened)$('ask').focus({preventScroll:true})
}
function adoptable(m,t){
 return m&&m.mode==='edit'&&modeNow()==='edit'&&m.proposal&&!m.applied&&t&&m.id===t.id&&m.project===P().id&&m.scope===scopeKey()&&m.stamp===stamp(t)&&editable(t)&&m.before===contentOf(t)&&!stale();
}
function differences(m,i){
 ws.diff=i;ws.page='proposal';if(narrow())ws.chat=false;render();window.scrollTo(0,0);
}
function compareInPlace(){
 const i=ws.diff,m=msgAt(i);if(!m?.proposal)return paper(currentT());const ok=adoptable(m,currentT());
 return `<section class="card pad"><h3>修改对照</h3><p>${E(m.name)}　/　${E(m.agent)} 模板建议</p><div class="half space"><div class="quote"><b>原内容</b><div class="pre space">${E(m.original||'空白稿')}</div></div><div class="quote suggested"><b>建议内容</b><div class="pre space">${E(m.proposal)}</div></div></div>
 ${notice(ok?'采纳只更新中央编辑区，可以撤销。保存版本和交接仍由你决定。':'当前内容、版本或权限已变化，不能直接应用旧建议。请按最新内容重新提问。',ok?'inset':'notice')}
 ${actions(btn('暂不修改','wsPage','paper'),ok?btn('采纳到编辑区','chatApply',i,'check','main'):'')}</section>`
}
function handleStudio(op,id,e){
 const p=P(),t=currentT();
 if(op==='desk')return gotoDesk(id);
 if(op==='wsPick')return chooseWork();
 if(op==='openDesk')return gotoDesk(id);
 if(op==='wsPage'){ws.page=id;ws.index=0;render();return}
 if(op==='wsVersion'){ws.index=Number(id);render();return}
 if(op==='chatShow'||op==='chatClose'){showChat(op==='chatShow'&&!ws.chat);return}
 if(op==='chatMenu'){ws.side=ws.side===id?'thread':id;paintChat(ws.side==='thread');return}
 if(op==='chatAdd'){
   if(ws.page==='proposal'){ws.page='paper';render()}
   const c=chats();if(c.list[0].messages.length||c.list[0].ask)c.list.unshift({messages:[],model:thread().model,ask:'',refs:[]});c.current=0;ws.sel=null;ws.side='thread';storeDesk();paintChat();$('ask').focus();return
 }
 if(op==='chatModel'){thread().model=id;ws.side='thread';storeDesk();paintChat(true);return}
 if(op==='useThread'){if(ws.page==='proposal'){ws.page='paper';render()}chats().current=+id;ws.sel=null;ws.side='thread';storeDesk();paintChat(true);return}
 if(op==='attachRef'){
   const c=thread();c.refs=c.refs.includes(id)?c.refs.filter(x=>x!==id):[...c.refs,id];storeDesk();paintChat();return
 }
 if(op==='askNow'||op==='sendMsg')return exchange(op==='askNow'?id:val('ask'));
 if(op==='chatCopy'){navigator.clipboard?.writeText(msgAt(id).proposal).then(()=>toast('已复制候选稿')).catch(()=>toast('请选中文字后复制'));return}
 if(op==='chatDiff')return differences(msgAt(id),id);
 if(op==='chatApply'){
  const m=msgAt(id);if(!adoptable(m,t))return warn('当前目标已变化，请重新对照。');
  draftLocal(t,m.after,m.agent+' 模板建议 · 人工采纳');m.applied=true;storeDesk();ws.page='paper';ws.sel=null;
  close();if(narrow())ws.chat=false;render();toast('已采纳至暂存稿，可撤销');return
 }
 if(op==='chatCta'){
  const m=msgAt(id);
  if(!m.mode||m.mode==='talk'||m.mode!==modeNow()||!validReceipt(m))return toast('请切回原操作模式，并按当前内容重新核对。');
  if(m.target){try{findTarget(m)}catch(error){return toast(error.message)}}
  if(m.op==='handover'){
   const q=T(m.value);if(!canAdjust(q))return toast('任务状态已变，请重新选择。');submitInfo(q,'assign');if(m.owner&&m.owner!==q.owner)$('newowner').value=m.owner;return
  }
  if(m.op==='editValue'){
   if(m.metricV!==p.metricV)return toast('指标表已变更，请按当前版本重新提出。');
   mainEdit('metricEdit');$('mn'+m.row).value=m.value;$('mn'+m.row).focus();$('mn'+m.row).select();return
  }
  if(m.op==='chatNewTask'){
   newTask(t?.w||'',m.prefill||'');$('goal').value=m.ask;
   if(t)dialog.querySelectorAll('input[name=deps]').forEach(box=>{box.checked=box.value===t.id});return
  }
  if(m.op==='chatReview'){pickProduct('Review');feature=0;render();return}
  if(m.op==='verify'&&(!t||stamp(t)!==m.stamp||isDirty(t)||!editable(t)))return toast('任务已变化，需按当前版本重新准备交接。');
  if(m.op==='wsPick')return chooseWork();
  if(m.op==='verify'){submitInfo(t,'verify');$('next').value=down(t.id).map(d=>d.title).join('、')||'交负责人复核。';return}
  if(['docs','task','metricEdit','pending'].includes(m.op))return handle(m.op,m.value||'')
 }
 if(!t)return;
 if(op==='saveWorkspace')return previewSave(t);
 if(op==='wsSaveOk')return saveWork(t);
 if(op==='wsVerify'){
  if(isDirty(t))return toast('请先保存新版再提交检查。');
  if(editable(t)&&t.version&&t.returned!==t.version)submitInfo(t,'verify');return
 }
 if(op==='deskExport'){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff',p.name+'\n'+t.w+' '+t.title+'\n'+(isDirty(t)?'本地暂存稿':'v'+t.version+' '+S[status(t)])+'\n\n'+contentOf(t)+'\n\n依据　'+evidence(t)],{type:'text/plain;charset=utf-8'}));
  a.download='KI_'+t.w+'_'+(isDirty(t)?'暂存':'v'+t.version)+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);return
 }
 if(op==='wsUndo'){historyMove(t,false);return}
 if(op==='unselect'){ws.sel=null;showSelection();return}
 if(op==='quoteSel'){
  if(!ws.sel){$('paperText')?.focus();toast('请先在正文选中一段文字。');return}
  showChat(true);return
 }
}
const studioActions=new Set('desk wsPick openDesk wsPage wsVersion chatShow chatClose chatMenu chatAdd chatModel useThread attachRef askNow sendMsg chatCopy chatDiff chatApply chatCta saveWorkspace wsSaveOk wsVerify deskExport wsUndo unselect quoteSel'.split(' '));
document.addEventListener('input',e=>{
 const v=e.target;
 if(v.id==='paperText'){
  const t=currentT();if(!editable(t))return;
  draftLocal(t,v.value,'人工编辑',false);hideBar();ws.sel=null;showSelection();
  const b=document.querySelector('.boundObj small');if(b)b.textContent=isDirty(t)?'暂存':'v'+t.version;
 }
 if(v.id==='ask'){
  thread().ask=v.value;storeDesk();document.querySelector('.sendMsg').disabled=!v.value.trim();
  v.style.height='auto';v.style.height=Math.min(135,v.scrollHeight+1)+'px';
 }
 if(v.id==='wsFind')$('wsPick').querySelectorAll('button').forEach(n=>n.hidden=!n.textContent.toLowerCase().includes(v.value.toLowerCase()));
});
document.addEventListener('select',e=>{
 const target=e.target,t=currentT();if(target.id!=='paperText'||!editable(t))return;
 const start=target.selectionStart,end=target.selectionEnd;
 if(end>start){ws.sel={start,end,text:target.value.slice(start,end),original:target.value,id:t.id,page:ws.page};showSelection();openBar(target,'text')}
});
document.addEventListener('keydown',e=>{
 if(dialog.open)return;
 if(e.key==='Escape'&&ws.chat&&!expanded){if(ws.side!=='thread'){ws.side='thread';paintChat(true)}else showChat(false)}
 if(e.target.id==='ask'&&e.key==='Enter'&&!e.isComposing&&!e.shiftKey){e.preventDefault();exchange(e.target.value)}
 if(e.target.id==='paperText'&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();previewSave(currentT())}
 if(e.target.id==='splitHandle'&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();memory.panelWidth=$('copilot').offsetWidth+(e.key==='ArrowLeft'?18:-18);sizeDesk();storeDesk()}
});
document.addEventListener('pointerdown',e=>{
 const el=e.target;if(el.id!=='splitHandle'||narrow())return;
 el.setPointerCapture(e.pointerId);document.body.classList.add('resizeChat');
 el.onpointermove=ev=>{memory.panelWidth=innerWidth-ev.clientX-11;sizeDesk()};
 el.onlostpointercapture=()=>{el.onpointermove=null;document.body.classList.remove('resizeChat');memory.panelWidth=$('copilot').offsetWidth;storeDesk()}
});
window.addEventListener('resize',()=>{foldState();sizeDesk()});

