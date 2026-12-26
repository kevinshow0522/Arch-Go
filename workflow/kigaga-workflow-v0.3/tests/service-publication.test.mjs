import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createWorkbenchServer} from '../src/server.mjs';
import {startProbeTask} from '../scripts/probe-task.mjs';
import {publicationService} from '../../sites/ki-workbench/lib/publication-service.mjs';
import {readProject} from '../../sites/ki-workbench/lib/publication.mjs';
import {createProjectSnapshotModel} from '../src/project-snapshot-model.mjs';
import {readMethodCatalog} from '../scripts/method-catalog.mjs';

test('MCP 保存、导出、发布、回读和断线重试使用同一版本，快照只读',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'ki-roundtrip-')),sql=new DatabaseSync(':memory:');
 const migrations=new URL('../../sites/ki-workbench/drizzle/',import.meta.url);
 for(const f of readdirSync(migrations).filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync(new URL(f,migrations),'utf8'));
 const db={prepare(text){const stmt=sql.prepare(text);return {bind(...values){return {first:()=>stmt.get(...values),all:()=>({results:stmt.all(...values)})};}};}};
 let posts=0,loseResponse=true,remote;
 async function fetchImpl(url,options){
  assert.equal(url.origin,'https://ki.invalid');
  const r=new Request(url,options);
  assert.equal(r.headers.get('OAI-Sites-Authorization'),'Bearer temporary-test');
  if(r.method==='POST'){
   posts++;assert.equal(url.pathname,'/api/publication');
   const result=await publicationService(r,db);
   assert.equal(result.status,200);
   if(loseResponse){loseResponse=false;throw new Error('模拟回执丢失');}
   return result;
  }
  assert.match(url.pathname,/^\/api\/projects\/[a-f0-9]{32}$/);
  try{remote=await readProject(db,url.pathname.split('/').at(-1));return Response.json(remote);}
  catch(e){return Response.json({error:e.message},{status:e.status});}
 }
 const {store,server}=createWorkbenchServer({dbPath:join(dir,'db'),projectsRoot:dir,
  workbench:{url:'https://ki.invalid',token:'temporary-test',fetchImpl}});
 const client=new Client({name:'roundtrip',version:'1'}),[a,b]=InMemoryTransport.createLinkedPair();
 t.after(async()=>{await client.close();await server.close();store.close();sql.close();rmSync(dir,{recursive:true,force:true});});
 await server.connect(a);await client.connect(b);
 async function call(name,args={}){
  const r=await client.callTool({name,arguments:args});
  if(r.isError)throw new Error(r.content[0].text);
  return r.structuredContent;
 }
 const project_id=(await call('kg_create_project',{name:'隔离联调',request_id:randomUUID()})).project.id;
 const material=(await call('kg_add_material',{project_id,request_id:randomUUID(),title:'底稿',content:'不公开的原文'})).materials[0];
 const task=(await call('kg_prepare_task',{project_id,request_id:randomUUID(),material_ids:[material.id],instruction:'确认目标',output:'目标',work_package:'W1.1',tags:['条目:01.1'],executor:'gpt'})).task;
 const args={...await startProbeTask(call,task),expected_revision:0,result:{title:'目标',narrative:'保留入口',actions:[],facts:[],assumptions:[],questions:[]}};
 const saved=await call('kg_save_result',args);
 assert.ok(saved.file_export.saved);
 const handoff=await call('kg_save_record',{request_id:randomUUID(),project_id,kind:'handoff',title:'交接',status:'active',
  content:JSON.stringify({task_ids:[task.id],from:'gpt',to:'any',execution_id:args.execution_id,work_package:'W1.1',done:'交接目标',files:['成果输出/目标.md']})});
 await call('kg_checkpoint_task',{task_id:task.id,executor:'gpt',execution_id:args.execution_id,request_id:randomUUID(),
  expected_state_version:saved.task.state_version,expected_context_version:handoff.context_version,handoff_record_id:handoff.id,
  status:'completed',checkpoint:{summary:'已核查',checks:['合格'],next:'提交',done:[],blockers:[]}});
 const retry=await call('kg_save_result',args);
 assert.ok(retry.already_applied);assert.deepEqual(retry.file_export,saved.file_export);
 assert.equal(store.getTask(task.id).history.length,1);
 const status=()=>call('kg_get_workbench_sync',{project_id});
 const first=await status();assert.equal(first.publication_revision,0);
 const publish={project_id,expected_context_version:first.context_version,expected_publication_revision:0,request_id:randomUUID()};
 await assert.rejects(call('kg_sync_workbench',publish),/回执丢失/);
 assert.ok((await call('kg_sync_workbench',publish)).already_applied);
 assert.equal(posts,1);
 assert.equal(remote.snapshot.tasks[0].status,'completed');assert.equal(remote.snapshot.tasks[0].confirmed,false);
 assert.equal(remote.snapshot.handoffs[0].done,'交接目标');
 assert.deepEqual(remote.snapshot.handoffs[0].files,['成果输出/目标.md']);
 assert.deepEqual((await call('kg_get_task',{task_id:task.id})).file_export,saved.file_export);
 assert.doesNotMatch(JSON.stringify(remote.snapshot),/不公开的原文|temporary-test|执行授权|work_authorization|execution_id|ki-roundtrip-/);
 assert.equal(store.project(project_id).context_version,first.context_version);
 const approval=await call('kg_save_record',{project_id,request_id:randomUUID(),kind:'decision',title:'用户确认',source:'隔离测试',status:'confirmed',
  content:JSON.stringify({task_id:task.id,revision:1,item:'01.1'})});
 await assert.rejects(call('kg_sync_workbench',publish),/本地版本/);
 const next={...publish,request_id:randomUUID(),expected_context_version:approval.context_version};
 await assert.rejects(call('kg_sync_workbench',next),/冲突/);
 const second=await call('kg_sync_workbench',{...next,expected_publication_revision:1});
 assert.ok(second.synced&&second.verified);assert.equal(second.publication_revision,2);
 assert.equal((await status()).synced,true);
 assert.equal(remote.snapshot.tasks[0].confirmed,true);
 assert.equal(createProjectSnapshotModel(remote.snapshot,readMethodCatalog().framework).tasks[0].confirmed,true);
 assert.equal(posts,2);
});
