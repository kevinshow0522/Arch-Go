// 同一条规则写在好几份文件里，改了一处漏了别处时，这里会报出来。
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';

const root=new URL('../../skills/',import.meta.url);
const read=path=>readFileSync(new URL(path,root),'utf8');
const refs='ki-archmain/references/';
// 修订记录是历史，允许保留旧说法。
const current=['ki-archmain','brief-and-metrics','site-study','case-study','concept-scheme','presentation-layout'].map(name=>name+'/SKILL.md')
 .concat(readdirSync(new URL(refs,root)).filter(name=>name.endsWith('.md')&&name!=='revision-history.md').map(name=>refs+name),refs+'execution-interfaces/ki-archmain.txt');

test('05.1 只写一种确认方式：用户在 W5.1 的对话里直接确认',()=>{
 for(const path of current)assert.doesNotMatch(read(path),/05\.1.{0,12}由概念方案段总控.{0,4}问/,path);
 assert.match(read('ki-archmain/SKILL.md'),/05\.1由用户在W5\.1的对话里直接确认/);
});

test('不再要求把成果同步到已移除的工作台界面',()=>{
 for(const path of current)assert.doesNotMatch(read(path),/同步到?(?: ?ki-arch ?)?工作台|导入工作台|工作台只读/,path);
});

test('主方法、方法目录和交接示例写同一个修订日期',()=>{
 const main=read('ki-archmain/SKILL.md'),date=main.match(/最近修订 (\d{4}-\d{2}-\d{2})/)?.[1];
 assert.ok(date);
 assert.equal(JSON.parse(read(refs+'framework-catalog.json')).method_revision,date);
 for(const path of ['ki-archmain/SKILL.md',refs+'work-package-execution.md'])
  for(const [,used] of read(path).matchAll(/"method_revision": "(\d{4}-\d{2}-\d{2})"/g))assert.equal(used,date,path);
});
