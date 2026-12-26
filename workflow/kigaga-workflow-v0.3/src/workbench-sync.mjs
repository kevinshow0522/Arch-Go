import {createHash} from 'node:crypto';
import {getProjectProgress} from './project-progress.mjs';

const digest=s=>createHash('sha256').update(s).digest('hex');
const excluded=/^(storage|connection|api_key|password|authorization|access_token|refresh_token|token|secret|db_path|object_key|execution_id|authorization_record_id|__proto__|constructor|prototype)$/i;
function portable(value,depth=0){
 if(depth>30)throw new Error('进度数据嵌套过深。');
 if(Array.isArray(value))return value.map(v=>portable(v,depth+1));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value)
  .filter(([key])=>!excluded.test(key)).map(([key,v])=>[key,portable(v,depth+1)]));
 if(typeof value!=='string')return value;
 return value.replace(/https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])[^\s"'<>]*/gi,'[本机链接]')
  .replace(/(?:[A-Za-z]:[\\/]|\\\\|(?<![\p{L}\p{N}_/:])\/(?!\/))[^\s"'<>，；]+/gu,'[本机路径]');
}

// Select only the fields used by the viewer. No material bodies, historical results,
// execution tokens, project directories, authorization text or binary attachments.
export function projection(store,project_id,source_id){
 return store.transaction(()=>{
  const {id,name,summary,context_version}=store.project(project_id);
  const progress=getProjectProgress(store,{project_id});
  const {mainline,metrics,method_version:recorded_method_version}=progress.project;
  const records=store.records(id).filter(r=>!['retired','rejected'].includes(r.status)&&
   (r.kind==='subproject'||r.kind==='note'&&r.title==='项目目录'))
   .map(({id,version,title,kind,content,status,subproject_id,updated_at})=>({id,version,title,kind,content,status,subproject_id,updated_at}));
  const snapshot=portable({method_version:progress.method_version,project:{id,name,summary,mainline,metrics,recorded_method_version},
   tasks:progress.workflow_tasks,records,handoffs:progress.handoffs,chapter_summaries:progress.chapter_summaries});
  if(snapshot.tasks.length>500||records.length>500||Buffer.byteLength(JSON.stringify(snapshot))>2*1024*1024)
   throw new Error('快照超过工作台单次限制（500 个任务、500 条记录、2 MiB），未发布。');
  return {source_id,project_id,source_version:context_version,source_updated_at:progress.updated_at,snapshot};
 },{readOnly:true});
}

export function workbenchSync(store,sourceId,{url=process.env.KIGAGA_WORKBENCH_URL,token=process.env.KIGAGA_WORKBENCH_TOKEN,fetchImpl=fetch}={}){
 const configured=!!url&&!!token;
 async function request(path,body){
  if(!configured)throw new Error('未配置私有工作台地址和服务授权，数据仅保存在本地。');
  const base=new URL(url);
  if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash||base.pathname!=='/')throw new Error('只允许配置私有工作台 HTTPS 根地址。');
  const response=await fetchImpl(new URL(path,base),{method:body?'POST':'GET',redirect:'error',cache:'no-store',
   signal:AbortSignal.timeout(20000),headers:{'OAI-Sites-Authorization':'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},
   ...(body?{body:JSON.stringify(body)}:{})});
  if(!response.headers.get('content-type')?.includes('application/json'))throw new Error('未取得工作台 JSON，请检查私有站点与授权。');
  const data=await response.json();
  if(!body&&response.status===404&&data.error==='尚未发布此项目')return null;
  if(!response.ok)throw new Error(response.status===409?'工作台版本冲突，请重新核对来源和云端版本。':'工作台请求失败，HTTP '+response.status);
  return data;
 }
 async function read(local){
  const key=digest(sourceId+'\0'+local.project_id).slice(0,32);
  const remote=await request('/api/projects/'+key);
  if(!remote)return null;
  const r=remote.publication;
  if(r?.source_key!==key||r.source_id!==sourceId||r.project_id!==local.project_id||!Number.isSafeInteger(r.revision)||
     r.content_hash!==digest(JSON.stringify(remote.snapshot)))throw new Error('工作台回读的来源、项目或内容不一致。');
  return r;
 }
 const matches=(remote,local)=>remote?.source_version===local.source_version&&remote.content_hash===digest(JSON.stringify(local.snapshot));
 async function status({project_id}){
  const local=projection(store,project_id,sourceId);
  const remote=configured?await read(local):null;
  return {configured,project_id,source_id:sourceId,context_version:local.source_version,publication_revision:configured?remote?.revision??0:null,
   published_source_version:remote?.source_version??null,synced:matches(remote,local),task_count:local.snapshot.tasks.length};
 }
 async function publish({project_id,expected_context_version,expected_publication_revision,request_id}){
  const local=projection(store,project_id,sourceId);
  if(local.source_version!==expected_context_version)throw new Error('本地版本已变化，请重新核对。');
  const current=await read(local);
  if((current?.revision??0)!==expected_publication_revision&&!matches(current,local))throw new Error('工作台版本冲突，请重新核对。');
  if(store.project(project_id).context_version!==expected_context_version)throw new Error('读取期间本地项目已更新，请重试。');
  const unchanged=matches(current,local);
  const receipt=unchanged?current:await request('/api/publication',{operation:'progress',arguments:{...local,expected_publication_revision,request_id}});
  const verified=unchanged?current:await read(local);
  if(!matches(verified,local)||verified.revision!==receipt.revision)throw new Error('发布后回读版本或内容不一致，请核对同步状态。');
  return {project_id,source_version:local.source_version,publication_revision:verified.revision,published_at:verified.published_at,
   already_applied:unchanged||!!receipt.idempotent,verified:true,synced:store.project(project_id).context_version===local.source_version};
 }
 return {configured,status,publish};
}
