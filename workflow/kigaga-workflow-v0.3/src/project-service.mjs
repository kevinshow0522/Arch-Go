import {randomUUID,createHash} from 'node:crypto';
import {z} from 'zod';
import {WorkflowStore} from './workflow-store.mjs';
import {workflowInputs as schema} from './workflow-contracts.mjs';
import {METHOD_VERSION,assertMethodVersion} from './method-version.mjs';
import {canonicalActor,recordBody,workPackage,taskConfirmed,currentMainline,matchesMainline} from './workflow-records.mjs';
import {briefTask} from './context.mjs';
import {getProjectProgress} from './project-progress.mjs';
import {readMethodCatalog} from '../scripts/method-catalog.mjs';

const packages=new Map(readMethodCatalog().framework.work_packages.map(p=>[p.id,p]));
const active=r=>!['retired','rejected'].includes(r.status);
const reference=r=>['note','mainline','handoff'].includes(r.kind);
const isAuth=r=>r.kind==='decision'&&recordBody(r).purpose==='work_authorization';
const group=p=>[0,1,1,2,2,3,4,5,5][Number(p?.[1])];
const required=p=>({2:['02.7'],3:['02.7','03.8',p==='W5.1'?'04.7':'05.1'],4:['05.9']})[group(p)]??[];
const id=z.string().uuid();
const authorization=z.object({
 purpose:z.literal('work_authorization'),task_ids:z.array(id).min(1).max(40),work_package:z.string(),
 scope:z.string().trim().min(1),allowed_actions:z.array(z.enum(['analyze','save_draft','complete'])).min(1),
 input_refs:z.array(z.object({id,version:z.number().int().positive()})).max(40),
 subproject_id:id.nullable().optional(),entry_mode:z.literal('existing_basis').optional(),
 entry_reason:z.string().trim().min(1).optional(),required_summary_items:z.array(z.string().regex(/^0[1-8]\.\d+$/)).optional(),
 draft_only:z.boolean().optional(),allow_pending_inputs:z.array(z.string()).optional()
});
function checkVersions(t,a,p){
 if(t.state_version!==a.expected_state_version||p.context_version!==a.expected_context_version)
  throw new Error(`任务或项目上下文版本已变化。state_version=${t.state_version}, context_version=${p.context_version}，请核对后重试。`);
}
function checkPackage(pkg,old){
 const p=packages.get(pkg);
 if(!p||p.retired&&old!==pkg)throw new Error('请明确有效工作包 work_package。'+(p?.merged_into?'请改用 '+p.merged_into:''));
}
const withoutRefs=({upstream_record_refs,...rest})=>JSON.stringify(rest);

// All MCP entry points share this policy. WorkflowStore owns the SQLite transactions,
// including the original task/record formats used by migration and offline readers.
export class ProjectService extends WorkflowStore {
 records(pid){
  return this.db.prepare('SELECT payload FROM workflow_records WHERE project_id=? ORDER BY rowid DESC').all(pid).map(r=>JSON.parse(r.payload));
 }
 prepareTask(raw){
  assertMethodVersion(raw.method_version);
  const a=schema.prepareTask.parse(raw);
  const tagged=workPackage({tags:a.tags});
  if(tagged&&a.work_package&&tagged!==a.work_package)throw new Error('工作包与标签不一致。');
  a.work_package??=tagged;
  checkPackage(a.work_package);
  a.executor??=canonicalActor(a.tags.find(s=>/^执行[:：]/.test(s))?.slice(3));
  if(!a.executor)throw new Error('新任务必须指定执行者 executor。');
  return super.prepareTask({...a,method_version:METHOD_VERSION});
 }
 markAccepted(raw){
  return this.transaction(()=>{
   const t=this.getTask(raw.task_id);
   if(t.status==='prepared'){
    t.status='message_accepted';t.accepted_at=new Date().toISOString();t.state_version++;
    this.putTask(t);this.bump(t.project_id);
   }
   return t;
  });
 }
 writeRecord(a){
  if(isAuth(a)){
   const b=authorization.parse(recordBody(a));
   if(!['confirmed','retired','rejected'].includes(a.status)||!a.source?.trim())throw new Error('开工授权需要真实用户来源和确认状态。');
   if(b.entry_mode&&(!b.entry_reason||!b.required_summary_items)||!b.entry_mode&&b.required_summary_items)
    throw new Error('沿用已有依据需要 entry_mode、entry_reason 和 required_summary_items。');
   if(!b.draft_only&&b.allow_pending_inputs?.length)throw new Error('待确认输入仅限条件性草稿。');
   for(const taskId of b.task_ids){
    const task=this.scoped(a.project_id,taskId,'tasks');
    checkPackage(b.work_package,workPackage(task));
    if(a.subproject_id&&a.subproject_id!==(b.subproject_id===undefined?task.subproject_id:b.subproject_id))throw new Error('授权子项目不一致。');
   }
   if(b.subproject_id)this.scope(a.project_id,b.subproject_id);
   if(a.status==='confirmed')for(const ref of b.input_refs){
    const r=this.scoped(a.project_id,ref.id);
    if(!active(r)||r.version!==ref.version)throw new Error('授权输入版本无效，请先核对实际输入。');
   }
  }
  if(a.record_id&&isAuth(a)!==isAuth(this.scoped(a.project_id,a.record_id)))throw new Error('开工授权不能改作成果确认。');
  return super.writeRecord(a);
 }
 authorizationFor(t,recordId){
  const r=this.scoped(t.project_id,recordId),b=recordBody(r);
  if(!isAuth(r)||r.status!=='confirmed'||!r.source||!authorization.safeParse(b).success||
   !b.task_ids.includes(t.id)||b.work_package!==workPackage(t)||r.subproject_id&&r.subproject_id!==t.subproject_id||
   b.subproject_id!==undefined&&b.subproject_id!==t.subproject_id)throw new Error('开工授权与任务、工作包或章节不匹配。');
  return r;
 }
 bindTaskContext(raw){
  assertMethodVersion(raw.method_version);
  const a=schema.bindTaskContext.parse(raw);
  return this.once(a,()=>{
   const t=this.getTask(a.task_id),p=this.project(t.project_id);
   checkVersions(t,a,p);
   if(!a.authorization_record_id)throw new Error('补绑需要开工授权。');
   if(t.execution?.id!==a.execution_id)throw new Error('需要当前 execution_id。');
   if(t.status==='cancelled')throw new Error('已取消任务不能补绑。');
   if(t.execution&&workPackage(t)!==a.work_package)throw new Error('改工作包前请先交接停手。');
   checkPackage(a.work_package,workPackage(t));
   this.assertExecutor(t,a.executor,true);
   const previous={work_package:workPackage(t),record_refs:t.record_refs,subproject_id:t.subproject_id,method_version:t.method_version??null,at:new Date().toISOString()};
   t.work_package=a.work_package;
   if(a.subproject_id!==undefined)t.subproject_id=a.subproject_id;
   this.scope(p.id,t.subproject_id);
   const auth=this.authorizationFor(t,a.authorization_record_id),body=recordBody(auth);
   if(previous.subproject_id!==t.subproject_id&&body.subproject_id!==t.subproject_id)throw new Error('授权未明确目标子项目。');
   const inputs=body.input_refs.map(ref=>this.resolveEvidence(p.id,ref));
   if(a.record_ids)t.record_refs=a.record_ids.map(id=>{
    const r=this.scoped(p.id,id);
    if(!active(r)||!inputs.some(ref=>ref.id===id&&ref.version===r.version))throw new Error('补绑输入须列在授权 input_refs 中且版本有效。');
    return {id,version:r.version};
   });
   t.tags=(t.tags??[]).filter(s=>!/^包[:：]/.test(s));
   t.binding_history=[...(t.binding_history??[]),{...previous,authorization_record_id:auth.id}];
   if(t.execution)Object.assign(t.execution,{authorization_record_id:auth.id,authorization_version:auth.version});
   if(t.result){t.review_required=true;t.status='needs_review';t.review_reasons.push('任务绑定已改变，请复核原成果。');this.invalidate(p.id,v=>v.dependencies.some(d=>d.task_id===t.id),'上游任务绑定改变');}
   else if(t.status==='in_progress'&&!t.execution)t.status='prepared';
   t.state_version++;this.putTask(t);
   return {...briefTask(t),record_refs:t.record_refs,context_version:this.bump(p.id)};
  });
 }
 // Resolve live dependencies and confirmations again inside each write transaction.
 assess(t,auth,progress=getProjectProgress(this,{project_id:t.project_id})){
  const b=recordBody(auth),pkg=workPackage(t),blockers=[];
  const requiredItems=b.entry_mode==='existing_basis'?b.required_summary_items:required(pkg);
  const pending=id=>b.draft_only&&b.allow_pending_inputs?.includes(id);
  const summaries=progress.chapter_summaries;
  const accepted=s=>s.status==='已确认'&&active(this.scoped(t.project_id,s.record_id));
  for(const item of requiredItems){
   if(!summaries.some(s=>s.item===item&&accepted(s))&&!pending(item))blockers.push('缺少已确认上游章末 '+item);
  }
  for(const d of t.dependencies){
   const u=this.getTask(d.task_id);
   const cross=group(workPackage(u))!==group(pkg);
   const chapter='0'+workPackage(u)?.[1];
   const confirmed=summaries.some(s=>s.chapter===chapter&&s.item!=='05.1'&&s.subproject_id===u.subproject_id&&accepted(s));
   if(d.revision!==u.revision)blockers.push('上游成果版本已变化，请复核刷新 '+u.id);
   if(cross&&pending(u.id))continue;
   if(u.status!=='completed'||u.result_scope?.draft_only)blockers.push('上游任务未正式结案 '+u.id);
   else if(cross&&!confirmed&&!progress.workflow_tasks.find(x=>x.id===u.id)?.confirmed)blockers.push('跨段上游未确认 '+u.id);
  }
  const inputs=b.input_refs.map(ref=>this.resolveEvidence(t.project_id,ref));
  for(const ref of [...t.record_refs,...inputs]){
   const r=this.scoped(t.project_id,ref.id);
   if(!reference(r)&&(!active(r)||r.version!==ref.version))blockers.push('输入记录已变化，请刷新依据或更新授权 '+r.id);
  }
  for(const m of t.materials)if(this.scoped(t.project_id,m.id,'materials').version!==m.version)blockers.push('资料版本已变化，请刷新依据 '+m.id);
  if(t.review_reasons.length)blockers.push('请先复核并明确处理变更。');
  if(t.status==='cancelled')blockers.push('任务已取消。');
  if(!b.allowed_actions.includes('analyze'))blockers.push('没有分析授权。');
  return {blockers,requiredItems,summaries,body:b};
 }
 readiness(t,progress=getProjectProgress(this,{project_id:t.project_id})){
  const candidate=t.execution?.authorization_record_id??this.records(t.project_id).find(r=>isAuth(r)&&r.status==='confirmed'&&recordBody(r).task_ids?.includes(t.id)&&recordBody(r).work_package===workPackage(t))?.id;
  let blockers=[],body,requiredItems=required(workPackage(t));
  if(!candidate)blockers.push('缺少开工授权 authorization_record_id。');
  else try{
   const auth=this.authorizationFor(t,candidate);
   ({blockers,body,requiredItems}=this.assess(t,auth,progress));
   if(t.execution&&auth.version!==t.execution.authorization_version)blockers.push('执行轮次的授权已变化。');
  }catch(e){blockers.push(e.message);}
  const ready=!blockers.length,running=ready&&!!t.execution&&t.status==='in_progress';
  const completion_blockers=[];
  if(running){
   if(!t.result)completion_blockers.push('请先保存实际成果。');
   if(t.review_required)completion_blockers.push('需复核并重新保存成果。');
   if(body.draft_only||t.result_scope?.draft_only||!body.allowed_actions.includes('complete'))completion_blockers.push('条件性讨论稿或未获结案授权。');
   if(t.result&&!completion_blockers.length)try{this.assertResultEvidence(t,t.result,{body,requiredItems,summaries:progress.chapter_summaries,blockers});}catch(e){completion_blockers.push(e.message);}
  }
  return {can_start:ready&&!t.execution,can_save_draft:running&&body.allowed_actions.includes('save_draft'),
   can_complete:running&&!completion_blockers.length,completion_blockers,
   blockers,authorization_record_id:candidate??null,required_summary_items:requiredItems};
 }
 beforeCheckpoint(t,a){
  if(t.execution?.id!==a.execution_id)throw new Error('必须使用本轮 execution_id，不可重复开工或跨任务续接。');
  if(!a.executor)throw new Error('必须明确执行者。');
  if(['prepared','message_accepted'].includes(a.status))throw new Error('续接不能重置为准备状态。');
  if(a.status!=='in_progress'&&a.status!=='completed'){
   if(!t.execution&&a.status==='cancelled'&&!['completed','cancelled'].includes(t.status))return;
   if(!t.execution)throw new Error('任务尚未开工。');
   return; // A revoked authorization must not prevent a safe handoff.
  }
  if(!workPackage(t)||!t.executor)throw new Error('请先用 kg_bind_task_context 绑定工作包和执行者。');
  if(a.status==='completed'&&(!t.execution||t.status!=='in_progress'))throw new Error('仅执行中的任务可以结案。');
  const authId=a.authorization_record_id??t.execution?.authorization_record_id;
  if(!authId)throw new Error('开工须提供 authorization_record_id。');
  const auth=this.authorizationFor(t,authId);
  if(t.execution&&!a.authorization_record_id&&auth.version!==t.execution.authorization_version)throw new Error('授权已变化，请核对后更新授权。');
  if(t.review_reasons.length&&t.result)t.review_required=true;
  if(a.acknowledge_changes)t.review_reasons=[];
  const assessment=this.assess(t,auth),{blockers,body}=assessment;
  if(blockers.length)throw new Error(blockers.join('；'));
  if(a.status==='completed'){
   if(a.authorization_record_id&&a.authorization_record_id!==t.execution.authorization_record_id)throw new Error('更换开工授权需要先续接。');
   if(!body.allowed_actions.includes('complete')||body.draft_only||t.result_scope?.draft_only)throw new Error('条件性讨论稿或未获结案授权，不能完成。');
   if(t.review_required)throw new Error('依据变更后需实际复核并重新保存成果。');
   if(t.result&&!t.result.narrative.trim()&&!t.result.facts.length&&!t.result.actions.length)throw new Error('结案需要实际成果内容。');
   if(t.result)this.assertResultEvidence(t,t.result,assessment);
  }
  t.execution??={id:randomUUID(),started_at:new Date().toISOString(),executor:t.executor};
  Object.assign(t.execution,{authorization_record_id:auth.id,authorization_version:auth.version});
 }
 assertResultEvidence(t,result,assessment){
  const {body,requiredItems,summaries,blockers}=assessment??this.assess(t,this.authorizationFor(t,t.execution.authorization_record_id));
  if(blockers.length)throw new Error(blockers.join('；'));
  const pkg=workPackage(t);
  if(/^W[567]\./.test(pkg)){
   const preview=pkg.startsWith('W7.')&&body.draft_only&&body.entry_mode==='existing_basis'&&body.input_refs.length;
   const main=currentMainline(this.records(t.project_id));
   if(!preview&&(!main||!matchesMainline(result.mainline_ref,main)))throw new Error('成果须注明当前主线卡 mainline_ref。');
  }
  const ids=result.upstream_record_ids??t.record_refs.map(r=>r.id);
  for(const id of ids)this.scoped(t.project_id,id);
  if(/^W[56]\./.test(pkg)){
   if(!requiredItems.length&&!summaries.some(s=>ids.includes(s.record_id)&&s.status==='已确认'))throw new Error('05／06 需引用实际已确认的上游章末。');
   const missing=requiredItems.filter(item=>{
    const found=summaries.filter(s=>s.item===item);
    const pending=body.draft_only&&body.allow_pending_inputs?.includes(item);
    return !(pending&&!found.length)&&!found.some(s=>ids.includes(s.record_id)&&(s.status==='已确认'||pending));
   });
   if(missing.length)throw new Error('缺少有效上游章末引用 '+missing.join('、'));
  }
 }
 saveResult(raw){
  assertMethodVersion(raw.method_version);
  const a=schema.saveResult.parse(raw);
  const key=createHash('sha256').update(JSON.stringify(a)).digest('hex');
  return this.transaction(()=>{
   const t=this.getTask(a.task_id),p=this.project(t.project_id);
   if(t.last_save?.key===key)return {...t,already_applied:true,file_export:t.last_save.file_export};
   checkVersions(t,a,p);
   if(!t.execution||t.execution.id!==a.execution_id||t.status!=='in_progress')throw new Error('仅可在开工后用当前 execution_id 保存。');
   this.assertExecutor(t,a.executor,true);
   const auth=this.authorizationFor(t,t.execution.authorization_record_id),b=recordBody(auth);
   if(auth.version!==t.execution.authorization_version||!b.allowed_actions.includes('save_draft'))throw new Error('保存授权无效或已变更。');
   if(t.revision!==a.expected_revision)throw new Error('成果版本已变化。');
   const warning='条件性讨论稿，不能作为正式定向或交付。';
   if(!b.draft_only&&a.result.assumptions.includes(warning))throw new Error('请正式复核后再提交讨论稿。');
   if(b.draft_only&&!a.result.assumptions.includes(warning))a.result.assumptions.push(warning);
   const saved=super.saveResult(a);
   saved.result_scope={draft_only:!!b.draft_only,authorization_record_id:auth.id,authorization_version:auth.version,execution_id:t.execution.id};
   saved.review_required=false;
   delete saved.confirmed_basis_revision;
   if(a.review_note&&t.result&&withoutRefs(t.result)===withoutRefs(saved.result)&&JSON.stringify(t.result.upstream_record_refs)!==JSON.stringify(saved.result.upstream_record_refs)&&this.records(p.id).some(r=>taskConfirmed(t,r)))
    saved.confirmed_basis_revision=t.confirmed_basis_revision??t.revision;
   saved.last_save={key,revision:saved.revision,review_note:a.review_note};
   saved.result_audit={...t.result_audit,[saved.revision]:{...saved.result_scope,review_note:a.review_note}};
   this.putTask(saved);
   return saved;
  });
 }
 exportResult(args){
  return this.transaction(()=>{
   const receipt=super.exportResult(args);
   const current=this.getTask(args.task_id);
   if(current.last_save?.revision===receipt.revision){
    current.last_save.file_export=receipt;
    this.putTask(current);
   }
   return receipt;
  });
 }
 saveAndExport(a){
  const task=this.saveResult(a);
  if(!this.projectFiles||task.already_applied)return task;
  // The SQLite result remains committed even when the selected disk is unavailable.
  return this.transaction(()=>{
   const current=this.getTask(task.id);
   if(current.last_save?.key!==task.last_save.key)throw new Error('成果已保存，但新版本已产生，请核对文件导出。');
   try{task.file_export=this.exportResult({project_id:task.project_id,task_id:task.id});}
   catch(error){
    task.file_export={saved:false,error:error.message,record_saved:true};
    current.last_save.file_export=task.file_export;this.putTask(current);
   }
   return task;
  });
 }
}
