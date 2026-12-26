// For the disposable local probe and integration fixtures only.
import {randomUUID} from 'node:crypto';
export async function startProbeTask(call,task,executor='gpt',extra={}){
 const project_id=task.project_id,task_id=task.id;
 const auth=await call('kg_save_record',{request_id:randomUUID(),project_id,kind:'decision',title:'隔离诊断授权',
  status:'confirmed',source:'隔离诊断测试指令',content:JSON.stringify({purpose:'work_authorization',task_ids:[task_id],
   work_package:task.work_package,scope:'仅验证临时项目保存与重开',allowed_actions:['analyze','save_draft','complete'],input_refs:[],...extra})});
 const context=await call('kg_get_context',{project_id,task_id});
 const started=await call('kg_checkpoint_task',{request_id:randomUUID(),task_id,executor,authorization_record_id:auth.id,
  expected_state_version:context.task.state_version,expected_context_version:context.context_version,status:'in_progress',
  checkpoint:{summary:'开始临时验证',done:[],next:'验证保存',blockers:[],checks:[]}});
 return {executor,task_id,execution_id:started.execution.id,expected_state_version:started.state_version,expected_context_version:started.context_version};
}
