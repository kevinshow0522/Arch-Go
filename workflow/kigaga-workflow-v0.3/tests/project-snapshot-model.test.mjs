import test from 'node:test';
import assert from 'node:assert/strict';
import {projectSnapshot} from './fixtures/project-snapshot.mjs';
import {createProjectSnapshotModel} from '../src/project-snapshot-model.mjs';
import {readMethodCatalog} from '../scripts/method-catalog.mjs';

const method = readMethodCatalog().framework;
const read = snapshot => createProjectSnapshotModel(snapshot, method);

test('项目目录保留实际编号、转交和章末，仅主条目计成果', () => {
  const model = read(projectSnapshot());
  assert.equal(model.catalogVersion, 2);
  assert.equal(model.coreTotal, 7);
  assert.equal(model.coreResults, 2);
  assert.equal(model.itemStates['03.4'], 'confirmed');
  assert.equal(model.itemStates['03.6'], 'related');
  assert.equal(model.itemCredit['03.6'], false);
  assert.equal(model.items['03.6'].end, true);
  const school = model.tasks.find(t => t.id === 'school');
  assert.deepEqual([school.primary, school.executor, school.from], ['03.5', 'Claude', 'GPT']);
  assert.equal(model.itemStates['09.1'], 'active');
  assert.equal(model.items['09.1'].counted, false);
});

test('确认、问题编号和回复严格对应成果版本', () => {
  const s = projectSnapshot();
  const task = s.tasks.find(t => t.id === 'traffic');
  const current = () => read(s).tasks.find(t => t.id === task.id);
  assert.equal(current().confirmed, true);
  assert.deepEqual(current().questions, ['仍待决定的后勤时段']);
  task.result.questions = ['E01-Q1：是否保留东侧入口？', 'E02-Q1：是否保留南侧入口？'];
  task.checkpoint.done = ['已回复 E01-Q1（第1版）：保留东侧入口'];
  assert.deepEqual(current().questions, [task.result.questions[1]]);
  task.revision = 2;
  task.checkpoint.done.push('你已确认：第1版（决定decision-118）');
  assert.deepEqual(current().questions, task.result.questions);
  assert.equal(current().confirmed, false);
});

test('外部资料需要核读，缺少的上游要求不冒充任务', () => {
  const s = projectSnapshot();
  s.tasks.find(t => t.id === 'external').checkpoint.checks = [];
  s.records[0].content = s.records[0].content.replace('01.3｜本轮决策关系｜补齐｜M01.3\n', '');
  const model = read(s);
  assert.equal(model.itemStates['03.1'], 'external-unread');
  assert.equal(model.coreResults, 1);
  assert.equal(model.coreTotal, 7);
  assert.ok(model.backfill.some(b => b.method === 'M01.3'));
  assert.equal(model.tasks.length, s.tasks.length);
});

test('跨项目隔离、条目范围和子项目深度独立', () => {
  const s = projectSnapshot();
  s.records.push({id:'sub-c',project_id:s.project.id,kind:'subproject',title:'入口深化',content:'服务深度：c\n只深化入口',status:'active',version:1});
  s.tasks = [{...s.tasks[1],id:'range',subproject_id:'sub-c',tags:['条目:03.4-03.6','执行:GPT']},
    {...s.tasks[0],id:'other',project_id:'another-project'}];
  const model = read(s);
  assert.equal(model.tasks.length, 1);
  assert.equal(model.serviceDepth, 'b');
  assert.equal(model.tasks[0].scopeDepth, 'c');
  assert.deepEqual(model.tasks[0].topics, ['03.4','03.5','03.6']);
});

test('没有目录时不生成完整清单，合并简版只计一项', () => {
  const s = projectSnapshot();
  s.tasks = [];
  s.project.summary = '服务深度：b；进入：a';
  s.records[0].content = '## 04 案例研究\n04.7｜案例与设计借鉴简版｜核心简版｜章末｜M04.1 M04.7';
  assert.equal(read(s).coreTotal, 1);
  assert.deepEqual(Object.keys(read(s).items), ['04.7']);
  s.records = [];
  assert.equal(read(s).hasCatalog, false);
  assert.equal(read(s).coreTotal, 0);
});
