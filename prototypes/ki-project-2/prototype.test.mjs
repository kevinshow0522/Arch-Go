// Run the bundled state transitions in memory. No browser profile or project service is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext, runInContext} from 'node:vm';
import {randomUUID} from 'node:crypto';

const html = readFileSync(new URL('index.html',import.meta.url),'utf8');
const app = html.split('<script>')[1].split('</script>')[0];
function fixture() {
  const fields = new Map(), values = new Map(), noop = () => {};
  const context = createContext({
    crypto:{randomUUID}, innerWidth:1440, innerHeight:920,
    window:{addEventListener:noop, matchMedia:()=>({matches:false,addEventListener:noop})},
    document:{
      addEventListener:noop, querySelector:()=>null,
      getElementById:id=>fields.get(id)??null
    },
    localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}
  });
  fields.set('dialog',{addEventListener:noop});
  const read = script=>runInContext(script,context,{timeout:2500});
  // The UI is tested separately. Replace only the rendering and notification hooks.
  read(app.replace(/render\(\);\s*$/, '') +
    '\nrender=paintChat=toast=close=hideBar=open=()=>{}; warn=message=>{throw Error(message)}; mem().id="n";');
  return {read, fields};
}

test('demo catalog and navigation',()=>{
  const {read}=fixture();
  assert.equal(read('products.length'),6);
  assert.equal(read('chapters.length'),8);
  assert.equal(read('chapters.flatMap(c=>c.items).length'),50);
  assert.equal(read('new Set(packs.map(p=>p.id)).size'),24);
  assert.equal(read('tasks().every(t=>wp(t.w)&&t.refs.every(id=>T(id)))'),true);
  assert.equal(read('status(T("j"))'),'locked');
});

test('discussion keeps the original. Edit, undo and redo are scoped to the selected text',()=>{
  const {read}=fixture();
  const before=read('contentOf(currentT())');
  read('performRequest("整理成要点")');
  assert.equal(read('contentOf(currentT())'),before);
  assert.equal(read('modeNow()'),'talk');
  read('setMode("edit");ws.sel={id:"n",text:contentOf(T("n")).slice(0,8),original:contentOf(T("n")),start:0,end:8}; performRequest("改为：总图明确标出场地边界")');
  assert.equal(read('contentOf(T("n"))'),'总图明确标出场地边界'+before.slice(8));
  assert.equal(read('T("n").version'),1);
  read('historyMove(T("n"))');
  assert.equal(read('contentOf(T("n"))'),before);
  read('historyMove(T("n"),true)');
  assert.equal(read('isDirty(T("n"))'),true);
});

test('metric edits are staged. Wrong units are rejected',()=>{
  const {read}=fixture();
  read('ws.page="metric";pick={kind:"metric",id:"3",page:ws.page,project:P().id};setMode("edit");performRequest("改为420米")');
  assert.equal(read('chosen().value'),'360');
  read('performRequest("改为420席")');
  assert.equal(read('chosen().value'),'420');
  assert.equal(read('P().metrics[3][1]'),'360');
  assert.equal(read('chosen().changed'),true);
});

test('discard an operation against a changed text version',()=>{
  const {read}=fixture();
  read('setMode("run");performRequest("追加：核对入口");draftLocal(T("n"),"手动修改","人工编辑")');
  assert.throws(()=>read('findTarget(msgAt(0))'),/变化/);
  assert.equal(read('contentOf(T("n"))'),'手动修改');
});

test('execution needs a preview. Two tasks are linked, never duplicated',()=>{
  const {read,fields}=fixture();
  const before=read('tasks().length');
  read('setMode("run");performRequest("检查并拆分为两项后续任务")');
  assert.equal(read('tasks().length'),before);
  assert.throws(()=>read('planGo(0)'),/已变化或已处理/);
  read('planShow(0)');
  const rows=read('msgAt(0).plan.rows');
  assert.equal(rows.length,2);
  rows.forEach(({title,w,owner,goal},i)=>{
    for(const [name,value] of Object.entries({jobName:title,jobCode:w,jobOwner:owner,jobGoal:goal})){
      fields.set(name+i,{value});
    }
  });
  read('planGo(0)');
  assert.equal(read('tasks().length'),before+2);
  assert.equal(read('tasks()[1].refs[0]===tasks()[0].id'),true);
  assert.equal(read('tasks()[0].auth'),false);
  assert.equal(read('status(tasks()[1])'),'locked');
  assert.throws(()=>read('planGo(0)'),/已变化或已处理/);
  assert.equal(read('tasks().length'),before+2);
});

test('source change reaches downstream references and leaves an independent task alone',()=>{
  const {read}=fixture();
  const before=read('status(T("h"))');
  read('mark(impacted("d2"),"模拟版本变化")');
  assert.equal(read('status(T("g"))'),'recheck');
  assert.equal(read('status(T("n"))'),'recheck');
  assert.equal(read('status(T("h"))'),before);
});
