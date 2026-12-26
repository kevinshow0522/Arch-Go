// 在 Electron 主进程里跑一遍项目服务，证明桌面壳能直接加载仓库现有代码。
// 同一个文件分两层：Node 这层启动 Electron、限时 60 秒、清理临时目录；Electron 这层做检查。
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const require=createRequire(import.meta.url);
const REPORTED=2; // Electron 这层已经打印过失败原因
const fail=reason=>writeSync(2,`检查失败：${String(reason).replace(/\s+/g,' ')}\n`);

if(process.versions.electron)checkInElectron();
else runElectron();

function runElectron(){
 let dir;
 process.exitCode=1;
 try{
  dir=mkdtempSync(join(tmpdir(),'技术验证 '));
  // Linux 上以 root 运行（容器、部分自动检查机器）时，Electron 必须关掉沙箱才能启动。
  const flags=process.platform==='linux'?['--no-sandbox']:[];
  const run=spawnSync(require('electron'),[...flags,fileURLToPath(import.meta.url)],{
   stdio:'inherit',timeout:60_000,killSignal:'SIGKILL',env:{...process.env,KI_CHECK_DIR:dir}
  });
  if(run.error?.code==='ETIMEDOUT')fail('超过 60 秒没有跑完。');
  else if(run.error)fail(`Electron 启动不了：${run.error.message}`);
  else if(run.status===0)process.exitCode=0;
  else if(run.status!==REPORTED)fail(`Electron 异常退出（${run.signal??run.status}）。`);
 }catch(e){
  fail(e.message);
 }finally{
  if(dir)rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
}

function checkInElectron(){
 const {app}=require('electron');
 // 不能在顶层 await whenReady()：ESM 主进程要等本文件执行完才会 ready。
 app.whenReady().then(async()=>{
  let service;
  try{
   const {ProjectService}=await import('../../workflow/kigaga-workflow-v0.3/src/project-service.mjs');
   const db=join(process.env.KI_CHECK_DIR,'项目.db');
   service=new ProjectService(db,{});
   service.createProject({request_id:crypto.randomUUID(),name:'测试项目',summary:'技术验证'});
   service.close();
   service=new ProjectService(db,{});
   const name=service.findProjects({}).items[0]?.name;
   if(name!=='测试项目')throw new Error(`重开数据库后读回的项目名是“${name}”，应为“测试项目”。`);
   service.close();
   writeSync(1,`检查通过：Electron ${process.versions.electron}（Node ${process.versions.node}）能加载项目服务，建库、重开、读回正常。\n`);
   app.exit(0);
  }catch(e){
   fail(e.message);
   try{service?.close();}catch{}
   app.exit(REPORTED);
  }
 });
}
