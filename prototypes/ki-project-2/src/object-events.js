
function historyMove(t,forward=false){
 const old=mem().drafts[keepId(t)];if(!old||!editable(t))return;
 const hist=(old.history??(old.undo!=null?[old.undo]:[])).slice(),redo=(old.redo??[]).slice();
 if(!(forward?redo:hist).length)return;
 const value=forward?redo.pop():hist.pop();(forward?hist:redo).push(old.text);
 mem().drafts[keepId(t)]={text:value,history:hist,redo,undo:hist.at(-1),by:forward?'重做':'撤销后暂存',when:stamp(t)};
 resetFocus();storeDesk();render()
}
function objectEvent(op,id){
 const x=chosen();
 if(op==='hideBar')return hideBar();
 if(op==='targetClear'){resetFocus();return render()}
 if(op==='intent'){setMode(id);return}
 if(op==='wsRedo')return historyMove(currentT(),true);
 if(op==='floatCmd'){
  hideBar();
  if(id==='manual')return manual(x);
  if(id==='assign')return canAdjust(T(x.id))?submitInfo(T(x.id),'assign'):taskPanel(x.id);
  if(id==='impact')return impactView(x);
  if(id==='cite'){const c=thread();if(!c.refs.includes(x.id))c.refs.push(x.id);storeDesk();showChat(true);return}
  if(id==='run'){setMode('run');showChat(true);return performRequest('检查并拆分为两项后续任务')}
  if(['short','expand','points'].includes(id)){setMode('edit');showChat(true);return performRequest(({short:'精简选段',expand:'扩写选段',points:'整理成要点'})[id])}
  setMode(id);showChat(true);return
 }
 if(op==='objManual')return manual(x);
 if(op==='objManualOk'){
  objDraft(x,val('manualVal'),'人工编辑');close();render();toast('已修改暂存内容');return
 }
 if(op==='objUndo')return undoObj(x);
 if(op==='objImpact')return impactView(x);
 if(op==='objPreview')return previewObject(x);
 if(op==='jobCommit'){
  if(!x||x.kind!=='job'||!x.changed||x.obsolete||!canAdjust(T(x.id)))return warn('任务状态已变化。');
  if(!val('why'))return warn('请填写调整原因。');
  const t=T(x.id);const prev=t.goal;t.goal=x.value;
  if(t.auth){t.auth=false;t.status='ready'}
  mark(down(t.id).filter(t=>t.auth||t.version),t.title+' 目标调整');
  event(t,'任务目标变更',prev+' → '+x.value+'。'+val('why'),'确认开工授权。');delete mem().objects[x.sk];storeDesk();return done('已记录任务变更')
 }
 if(op==='actUndo')return undoReceipt(id);
 if(op==='planShow')return planShow(id);
 if(op==='planGo')return planGo(id);
 if(op==='jumpPicked'){if(ws.page==='paper'&&$('paperText'))openBar($('paperText'),'text');else if(x)openBar(document.querySelector('[aria-pressed="true"][data-obj]'),x.kind);return}
 if(op==='tourOps'){
  open('从选中对象开始',`<p>工作台使用本地规则演练。模型切换仅用于体验界面，内容不会外发。</p>
  <h3>01　直接修改文字</h3><p>在正文中拖选一句，点「分条」或「精简」。也可点「AI 修改」，输入「改为：新的说明」。编辑只进入可撤销的暂存稿。</p>
  <h3>02　修改指标</h3><p>打开指标表，点阅览座席。选择编辑模式，输入「改为420席」。先检查暂存值，再点预览变更。</p>
  <h3>03　执行任务</h3><p>打开任务，选一行，点「拆任务」。预览任务名称、依赖和分工，确认后创建。任务不会自动开工。</p>
  <h3>04　核对资料</h3><p>选择资料，查看影响或引用到对话。编辑时可输入「追加：需要补充现场记录」。修订版本前需填写来源。</p>
  ${actions(btn('返回工作台','close','','check','main'))}`,'popup');return
 }
}
const ops=new Set('hideBar targetClear intent wsRedo floatCmd objManual objManualOk objUndo objImpact objPreview jobCommit actUndo planShow planGo jumpPicked tourOps'.split(' '));
document.addEventListener('click',e=>{
 const el=e.target.closest('[data-obj]');
 if(el){e.stopImmediatePropagation();objectPicked(el);return}
 const op=e.target.closest('[data-op]')?.dataset.op;
 if(op&&op!=='hideBar'&&op!=='floatCmd')hideBar();
 if(['tab','product','feature','stage','wsPage','openDesk','desk','switch','useThread','chatAdd','doReset','statusNav'].includes(op))resetFocus();
},true);
document.addEventListener('pointerdown',e=>{
 if(e.target.closest('#pickBar')){e.preventDefault();return}
 if(!e.target.closest('#paperText'))hideBar()
},true);
document.addEventListener('mouseup',e=>{
 const area=$('paperText');if(!area||e.target!==area||!editable(currentT()))return;
 if(area.selectionEnd===area.selectionStart){ws.sel=null;showSelection()}
 openBar(area,'text')
});
document.addEventListener('keydown',e=>{
 if(dialog.open)return;
 if(e.key==='Escape'&&!$('pickBar').hidden){e.stopImmediatePropagation();e.preventDefault();hideBar();return}
 if(e.target.id==='paperText'&&e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();objectEvent('floatCmd','edit');return}
 if(e.target.id==='paperText'&&(e.metaKey||e.ctrlKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();historyMove(currentT(),e.shiftKey||e.key.toLowerCase()==='y')}
},true);
window.addEventListener('scroll',positionBar,true);window.addEventListener('resize',positionBar);

