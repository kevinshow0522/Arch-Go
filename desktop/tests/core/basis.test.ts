import assert from 'node:assert/strict';
import test from 'node:test';
import type {TestContext} from 'node:test';
import type {Ref} from '../../src/core/basis.ts';
import type {ApiError} from '../../src/core/errors.ts';
import {bench, call, fact, moduleVariant, rejects, resultOf, seedConfirmation, seedResult, seenIn, send} from '../helpers.ts';
import type {Bench} from '../helpers.ts';

const changes = (value: {changes: any[]}) => value.changes.map(item => [item.kind, item.id, item.name, item.change]);
const changesIn = (error: ApiError) => changes(error.details as any);
const missing = (error: ApiError) => (error.details as {missing: {id: string}[]}).missing.map(item => item.id);
const stale = async (f: Bench, id: string) => (await f.step(id)).stale.map((item: any) => [item.reason, item.kind, item.id]);
const basisOf = (f: Bench, id: string): Ref[] => JSON.parse(String(f.db.prepare(`
  SELECT r.basis FROM result_versions r JOIN tasks t ON t.id = r.task_id
  WHERE t.step_id = ? ORDER BY r.version DESC LIMIT 1`).get(id)!.basis));

test('GPT 做到一半，用户导入别的资料：照样能存', async t => {
  const f = await bench(t);
  const used = await f.material('任务书.pdf', 'a');
  const {draft} = await f.round('T1', {material_ids: [used]});
  await f.material('别的.pdf', 'b');
  const facts = [fact({material_id: used, page: 1, grade: 'A'})];
  assert.deepEqual(await draft(resultOf('T1', {facts})), {version: 1});
});

test('GPT 做到一半，它引用的资料出了新版：存不进去，重读工作卡后能存', async t => {
  const f = await bench(t);
  const used = await f.material('任务书.pdf', 'a');
  const {draft, card} = await f.round('T1', {material_ids: [used]});
  const result = resultOf('T1', {facts: [fact({material_id: used, page: 1, grade: 'A'})]});
  await f.material('任务书.pdf', 'b');
  const error = await rejects(draft(result), 'changed');
  assert.deepEqual(changesIn(error), [['material', used, '任务书.pdf', '有新版']]);
  await rejects(draft(result), 'changed');

  const read = await card();
  assert.deepEqual(changes(read), [['material', used, '任务书.pdf', '有新版']]);
  assert.equal(read.changes[0].version, 2);
  await draft(result);
  assert.deepEqual(basisOf(f, 'T1').map(ref => [ref.id, ref.version, ref.digest]), [[used, 2, 'b'.repeat(64)]]);
  assert.deepEqual((await card()).changes, [], '读过就不再重复提示');
});

test('出了新版的资料没被引用：不受影响', async t => {
  const f = await bench(t);
  const used = await f.material('任务书.pdf', 'a');
  const other = await f.material('照片.jpg', 'b');
  const {draft, submit} = await f.round('T1', {material_ids: [used, other]});
  await f.material('照片.jpg', 'c');
  await draft(resultOf('T1', {facts: [fact({material_id: used, page: null, grade: 'B'})]}));
  assert.deepEqual(basisOf(f, 'T1').map(ref => ref.id), [used], '没引用到的资料不进依据');
  await submit();
  await f.material('照片.jpg', 'd');
  assert.equal((await f.step('T1')).state, '做完了');
  await f.material('任务书.pdf', 'e');
  assert.deepEqual(await stale(f, 'T1'), [['有新版', 'material', used]]);
});

test('做到一半加进授权的资料，重读工作卡后才能引用', async t => {
  const f = await bench(t);
  const {draft, card} = await f.round('T1');
  const added = await f.material('补充.pdf', 'a');
  await f.authorize('T1', {material_ids: [added]});
  const result = resultOf('T1', {facts: [fact({material_id: added, page: 2, grade: 'C'})]});
  assert.deepEqual(changesIn(await rejects(draft(result), 'changed')), [['material', added, '补充.pdf', '新增']]);
  await draft(resultOf('T1'));
  assert.deepEqual(changes(await card()), [['material', added, '补充.pdf', '新增']]);
  await draft(result);
});

test('上游做到一半被改：没引用它也存不进去；只改正文不影响只用结论的步骤', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  await f.deliver('T2');
  const {draft, card} = await f.round('T3');
  await f.deliver('T2', {narrative: '正文改了'});
  await draft(resultOf('T3'));
  await f.deliver('T2', {summary: '第二稿'});
  assert.deepEqual(changesIn(await rejects(draft(resultOf('T3')), 'changed')), [['conclusion', '甲.1', '甲.1', '有新版']]);
  const read = await card();
  assert.deepEqual(changes(read), [['conclusion', '甲.1', '甲.1', '有新版']]);
  assert.equal(read.upstream[0].content.summary, '第二稿');
  await draft(resultOf('T3'));
});

test('上游做到一半被退回：先说变了，重读后说缺什么；负责人写明跳过后能接着做', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  const {draft, submit, card} = await f.round('T2');
  await draft(resultOf('T2'));
  f.sendBack('T1');
  const gone = [['result', 'T1', '收集', '没有了']];
  assert.deepEqual(changesIn(await rejects(draft(resultOf('T2')), 'changed')), gone);
  assert.deepEqual(changesIn(await rejects(submit(), 'changed')), gone);

  const read = await card();
  assert.deepEqual(changes(read), gone);
  assert.deepEqual(read.upstream, []);
  assert.deepEqual(missing(await rejects(draft(resultOf('T2')), 'blocked')), ['T1']);
  assert.deepEqual(missing(await rejects(submit(), 'blocked')), ['T1']);

  await f.authorize('T2', {waived: ['T1']});
  await rejects(submit(), 'changed'); // 草稿的依据里还有它
  await draft(resultOf('T2'));
  await submit();
});

test('草稿存好后依据又变了：光重读工作卡不够，要重新存一次才能交回', async t => {
  const f = await bench(t);
  const used = await f.material('任务书.pdf', 'a');
  const {draft, submit, card} = await f.round('T1', {material_ids: [used]});
  const result = resultOf('T1', {facts: [fact({material_id: used, page: 1, grade: 'A'})]});
  await draft(result);
  await f.material('任务书.pdf', 'b');
  await rejects(submit(), 'changed');
  assert.deepEqual((await card()).draft.stale.map((item: any) => [item.reason, item.name, item.cited_at]),
    [['有新版', '任务书.pdf', ['facts[0]']]]);
  assert.deepEqual(changesIn(await rejects(submit(), 'changed')), [['material', used, '任务书.pdf', '有新版']]);
  await draft(result);
  await submit();
  assert.equal((await f.step('T1')).state, '做完了');
});

test('中途有人开做按需步骤，不拦住正在做的；它交回后，重读工作卡才算进依据', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  await f.deliver('T2');
  await f.deliver('T3');
  seedConfirmation(f.db, f.projectId, 'T3', '甲.2');
  const last = await f.round('T5');
  const optional = await f.round('T4', {client: f.member});
  await last.card();
  await last.draft(resultOf('T5'));
  await optional.draft(resultOf('T4'));
  await optional.submit();
  await rejects(last.draft(resultOf('T5')), 'changed'); // 没读过的不能记成依据，存了又马上要重看
  assert.deepEqual(changes(await last.card()), [['result', 'T4', '补充', '新增']]);
  await rejects(last.submit(), 'changed');
  await last.draft(resultOf('T5'));
  assert.deepEqual(basisOf(f, 'T5').map(ref => ref.kind), ['result', 'conclusion']);

  f.sendBack('T4');
  await rejects(last.draft(resultOf('T5')), 'changed');
  await last.card();
  assert.deepEqual(missing(await rejects(last.draft(resultOf('T5')), 'blocked')), ['T4']);
});

test('上游改了，用到它的步骤显示“需要重看”，并指出是哪一条', async t => {
  const f = await bench(t);
  const paper = await f.material('任务书.pdf', 'a');
  await f.deliver('T1');
  await f.deliver('T2');
  await f.deliver('T3', {facts: [fact({material_id: paper, page: 1, grade: 'A'}), fact({conclusion: '甲.1'})]});
  assert.equal((await f.step('T3')).state, '做完了');

  const {draft, submit} = await f.round('T2');
  await draft(resultOf('T2', {summary: '第二稿'}));
  assert.equal((await f.step('T3')).state, '做完了', '只存草稿不算');
  await submit();
  const third = await f.step('T3');
  assert.equal(third.state, '需要重看');
  assert.equal(third.stale.length, 1);
  assert.equal(third.stale[0].reason, '有新版');
  assert.equal(third.stale[0].id, '甲.1');
  assert.deepEqual(third.stale[0].cited_at, ['facts[1]']);
});

test('引用写在表格行里，也指得出是哪一行', async t => {
  const f = await bench(t);
  const paper = await f.material('任务书.pdf', 'a');
  const result = resultOf('T1', {facts: [fact({material_id: paper, page: 3, grade: 'A'})]});
  result.data.tables.清单.rows.push({cells: {名称: '椅子', 数量: null}, source: {material_id: paper, page: 1, grade: 'A'}, mark: '◐'});
  await f.save(f.owner, 'T1', result);
  await f.material('任务书.pdf', 'b');
  assert.deepEqual((await f.step('T1')).stale[0].cited_at, ['facts[0]', 'data.tables.清单.rows[1]']);
});

test('上游只改了正文、没改结论：只引用结论的步骤不受影响', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  await f.deliver('T2');
  await f.deliver('T3', {facts: [fact({conclusion: '甲.1'})]});
  await f.deliver('T2', {narrative: '正文改了'});
  assert.deepEqual([(await f.step('T3')).state, await stale(f, 'T3')], ['做完了', []]);
});

test('还用了上游的表：表改了、结论没改，也要重看', async t => {
  const f = await bench(t);
  f.changeDefinition(step => {
    step('T2').output.tables = {测算: ['项', '值']};
    step('T3').inputs.tables = ['测算'];
  });
  const second = (value: number) =>
    ({...resultOf('T2'), data: {tables: {测算: {columns: ['项', '值'], rows: [{cells: {项: '面积', 值: value}}]}}}});
  await f.deliver('T1');
  await f.save(f.owner, 'T2', second(1));
  await f.deliver('T3', {facts: [fact({step: 'T2'}), fact({conclusion: '甲.1'})]});
  assert.deepEqual(basisOf(f, 'T3').map(ref => ref.kind), ['result', 'conclusion']);
  await f.save(f.owner, 'T2', second(2), {expected_version: 1});
  const third = await f.step('T3');
  assert.deepEqual(third.stale.map((item: any) => [item.kind, item.id, item.cited_at]), [['result', 'T2', ['facts[0]']]]);
});

test('隔一层也会提示：T1 改了，T2 需要重看，T3 显示“上游要重看”', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  await f.deliver('T2');
  await f.deliver('T3');
  await f.deliver('T1', {narrative: '改了'});
  assert.deepEqual(await stale(f, 'T2'), [['有新版', 'result', 'T1']]);
  assert.deepEqual(await stale(f, 'T3'), [['上游要重看', 'conclusion', '甲.1']]);
  assert.deepEqual((await f.progress()).steps.map((item: any) => item.state), ['做完了', '需要重看', '需要重看', '还没做', '还没做']);
});

test('点“看过，不用改”后不再提示；再改一次又会提示', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  await f.deliver('T2');
  await f.deliver('T3');
  await f.deliver('T1', {narrative: '第二稿'});
  await rejects(f.acknowledge('T2', f.reader), 'forbidden');
  await f.acknowledge('T2', f.member);
  assert.deepEqual([await stale(f, 'T2'), await stale(f, 'T3')], [[], []]);
  assert.equal((await f.step('T2')).state, '做完了');
  await rejects(f.acknowledge('T2'), 'blocked');
  await f.deliver('T1', {narrative: '第三稿'});
  assert.deepEqual(await stale(f, 'T2'), [['有新版', 'result', 'T1']]);
  await f.acknowledge('T2');
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM basis_acks').get()!.n, 2);
});

test('“看过，不用改”只认看到的那一版：点之前又变了，要重新看', async t => {
  const f = await bench(t);
  const paper = await f.material('规划条件.pdf', 'a');
  await f.deliver('T1');
  await f.deliver('T2', {facts: [fact({material_id: paper, page: 1, grade: 'A'})]});
  await f.confirm(await f.request('P1'));
  await f.material('规划条件.pdf', 'b');
  const shown = (await f.step('T2')).stale;
  assert.deepEqual(shown, [{kind: 'material', id: paper, name: '规划条件.pdf', version: 1, current_version: 2,
    reason: '有新版', cited_at: ['facts[0]']}]);
  assert.deepEqual((await call(f.reader, 'readResult', {project_id: f.projectId, step_id: 'T2'})).stale, shown);

  // 点之前别人又改了资料和上游
  await f.material('规划条件.pdf', 'c');
  await f.deliver('T1', {narrative: '清单大改'});
  const now = (await f.step('T2')).stale;
  assert.deepEqual(now.map((item: any) => [item.id, item.version, item.current_version]), [['T1', 1, 2], [paper, 1, 3]]);
  const [upstream, material] = seenIn(now);
  for (const seen of [seenIn(shown), [], [material], [upstream, {...material, current_version: 2}], [upstream, material, {...upstream, id: 'T9'}]]) {
    assert.deepEqual((await rejects(f.acknowledge('T2', f.owner, seen), 'changed')).details, {stale: now});
  }
  await rejects(f.acknowledge('T2', f.owner, [{kind: 'material', id: paper}]), 'invalid');
  assert.equal(f.count('basis_acks'), 0);
  assert.equal((await f.step('T2')).state, '需要重看');
  await f.acknowledge('T2', f.owner, [material, upstream]);
  assert.equal((await f.step('T2')).state, '做完了');
});

test('点“看过，不用改”之前，这一步的成果换了新版：changed', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  await f.deliver('T2');
  await f.deliver('T1', {narrative: '第二稿'});
  const {stale: before} = await f.step('T2');
  const acknowledge = (version: number, seen = seenIn(before)) =>
    send(f.owner, 'acknowledgeChanges', {project_id: f.projectId, step_id: 'T2', version, note: '看过', seen});
  await f.deliver('T2', {summary: '别人改了'}); // 改错字不消掉提示，所以要重看的内容没变
  assert.deepEqual((await f.step('T2')).stale, before);
  const error = await rejects(acknowledge(1), 'changed');
  assert.match(error.message, /更新的一版/);
  assert.deepEqual(error.details, {version: 2, stale: before});
  assert.equal(f.count('basis_acks'), 0);
  await rejects(acknowledge(0), 'invalid');
  await acknowledge(2);

  // 只有草稿、还没交回时，认的是最新的草稿；交回过的，认交回的那一版，不管后面的新草稿
  await f.deliver('T1', {narrative: '第三稿'});
  const round = await f.round('T2');
  await round.draft(resultOf('T2'));
  await round.stop();
  await acknowledge(2, seenIn((await f.step('T2')).stale));
  assert.equal((await f.step('T2')).stale.length, 0);
});

test('上游去掉了用到的结论：显示现在没有，点掉别的变化时它还留着', async t => {
  const f = await bench(t);
  const paper = await f.material('规划条件.pdf', 'a');
  await f.deliver('T1');
  await f.deliver('T2');
  await f.deliver('T3', {facts: [fact({material_id: paper, page: 1, grade: 'A'})]});
  seedResult(f.db, f.projectId, 'T2');
  const shown = async () => (await f.step('T3')).stale.map((item: any) => [item.id, item.reason, item.current_version]);
  assert.deepEqual(await shown(), [['甲.1', '有新版', null]]);
  await rejects(f.acknowledge('T3'), 'blocked');
  await f.material('规划条件.pdf', 'b');
  await f.acknowledge('T3');
  assert.deepEqual(await shown(), [['甲.1', '有新版', null]]);
});

test('只有“有新版”能点掉；退回、撤回确认和上游要重看都留着', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  await f.deliver('T2');
  await f.deliver('T3');
  await f.deliver('T1', {narrative: '第二稿'});
  await rejects(f.acknowledge('T3'), 'blocked');
  assert.deepEqual(await stale(f, 'T3'), [['上游要重看', 'conclusion', '甲.1']]);
  seedConfirmation(f.db, f.projectId, 'T2', '甲.1', 'withdrawn');
  await rejects(f.acknowledge('T3'), 'blocked');
  assert.deepEqual(await stale(f, 'T3'), [['已撤回确认', 'conclusion', '甲.1']]);
  f.sendBack('T1');
  assert.deepEqual(await stale(f, 'T2'), [['上游已退回', 'result', 'T1']]);
  await rejects(f.acknowledge('T2'), 'blocked');
  await rejects(f.acknowledge('T5'), 'blocked');
});

test('结论已确认的步骤，只有负责人能点“看过，不用改”', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  await f.deliver('T2');
  seedConfirmation(f.db, f.projectId, 'T2', '甲.1');
  await f.deliver('T1', {narrative: '第二稿'});
  await rejects(f.acknowledge('T2', f.member), 'forbidden');
  await f.acknowledge('T2', f.owner);
  assert.deepEqual(await stale(f, 'T2'), []);
});

test('回答改了，引用这个回答的成果需要重看', async t => {
  const f = await bench(t);
  const {gpt, draft, submit} = await f.round('T1');
  const {question_id} = await send(gpt, 'gpt.ask_user', {question: '几层？', options: ['三层', '四层'], affects: '清单'});
  const result = resultOf('T1', {facts: [fact({question_id})]});
  const answer = (text: string) => send(f.member, 'answerQuestion', {question_id, answer: text});
  await answer('三层');
  await draft(result); // 这一轮里才回答的，不用重读工作卡
  await submit();
  assert.equal((await f.step('T1')).state, '做完了');
  await answer('三层');
  assert.equal((await f.step('T1')).state, '做完了', '内容一样不算变');
  await answer('四层');
  const first = await f.step('T1');
  assert.deepEqual([first.state, first.stale[0].kind, first.stale[0].name, first.stale[0].cited_at],
    ['需要重看', 'answer', '几层？', ['facts[0]']]);
});

test('读过的回答又改了：引用它的草稿存不进去，重读后能存；没引用就不受影响', async t => {
  const f = await bench(t);
  const {gpt, draft, submit, card} = await f.round('T1');
  const {question_id} = await send(gpt, 'gpt.ask_user', {question: '几层？', options: [], affects: '清单'});
  await send(f.member, 'answerQuestion', {question_id, answer: '三层'});
  assert.deepEqual(changes(await card()), [['answer', question_id, '几层？', '新增']]);
  await send(f.member, 'answerQuestion', {question_id, answer: '四层'});
  const result = resultOf('T1', {facts: [fact({question_id})]});
  await draft(resultOf('T1'));
  await rejects(draft(result), 'changed');
  assert.equal((await card()).questions[0].answer, '四层');
  await draft(result);
  await send(f.member, 'answerQuestion', {question_id, answer: '五层'});
  await rejects(submit(), 'changed');
});

test('重做一步时，工作卡说明上次的成果哪里过期了', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  await f.deliver('T2', {facts: [fact({step: 'T1'})]});
  await f.deliver('T1', {narrative: '第二稿'});
  const {card} = await f.round('T2');
  const read = await card();
  assert.deepEqual(read.changes, []);
  assert.equal(read.draft.version, 1);
  assert.deepEqual(read.draft.stale.map((item: any) => [item.id, item.reason, item.cited_at]), [['T1', '有新版', ['facts[0]']]]);
});

test('带下来的上级结论：工作卡里有内容，能引用，上级改了要重看', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  await f.deliver('T2');
  seedConfirmation(f.db, f.projectId, 'T2', '甲.1');
  const child = (await send(f.owner, 'createProject',
    {name: '下级', module_id: 'k-test', type_id: null, parent: {project_id: f.projectId, conclusions: ['甲.1']}})).project_id;
  await send(f.owner, 'authorizeWork', {project_id: child, step_ids: ['T1'], material_ids: [], waived: []});
  const {run_id} = await send(f.owner, 'startRun', {project_id: child, step_id: 'T1'});
  const gpt = f.service.connect((await call(f.owner, 'openRunToken', {run_id})).token);
  const card = await call(gpt, 'gpt.get_work_card');
  assert.deepEqual(card.upstream.map((item: any) => [item.kind, item.id, item.state, item.content.summary]),
    [['parent', '甲.1', '已确认', '第一稿']]);
  await send(gpt, 'gpt.save_draft', {result: resultOf('T1', {facts: [fact({conclusion: '甲.1'})]})});
  await send(gpt, 'gpt.submit_package', {answers: [{item: '有依据', ok: true, note: ''}]});

  seedConfirmation(f.db, f.projectId, 'T2', '甲.1', 'withdrawn');
  await f.deliver('T2', {summary: '第二稿'});
  const [first] = (await call(f.owner, 'getProgress', {project_id: child})).steps;
  assert.deepEqual(first.stale.map((item: any) => [item.kind, item.id, item.reason, item.cited_at]),
    [['parent', '甲.1', '有新版', ['facts[0]']]]);
});

test('用到隔了几步的上游的表：算进依据，能引用，表改了要重看', async t => {
  const f = await bench(t, {modules: moduleVariant(t, step => { step('T3').inputs.tables = ['清单']; })});
  await f.save(f.owner, 'T2', resultOf('T2'), {origin: 'external'});
  await f.authorize('T3');
  const start = () => send(f.owner, 'startRun', {project_id: f.projectId, step_id: 'T3'});
  assert.deepEqual((await rejects(start(), 'blocked')).details, {missing: [{id: 'T1', reason: '还没交回'}]});
  await f.authorize('T3', {waived: ['T1']});
  await send(f.owner, 'stopRun', {run_id: (await start()).run_id, reason: '停'});

  await f.deliver('T1');
  await f.acknowledge('T2'); // T2 登记时还没有 T1
  const {card, draft, submit} = await f.round('T3');
  const read = await card();
  assert.deepEqual(read.upstream.map((item: any) => [item.kind, item.id]), [['result', 'T1'], ['conclusion', '甲.1']]);
  assert.equal(read.upstream[0].content.data.tables.清单.rows.length, 1);
  await draft(resultOf('T3', {facts: [fact({step: 'T1'})]}));
  await submit();
  await f.deliver('T1', {narrative: '改了'});
  const third = await f.step('T3');
  assert.deepEqual(third.stale.map((item: any) => [item.reason, item.id, item.cited_at]),
    [['有新版', 'T1', ['facts[0]']], ['上游要重看', '甲.1', []]]);

  f.sendBack('T1');
  const missingNow = await rejects(f.save(f.owner, 'T3', resultOf('T3'), {expected_version: 1}), 'blocked');
  assert.deepEqual(missing(missingNow), ['T1']);
});

test('隔了几步的上游要重看时，用它的表的步骤不能开工', async t => {
  const f = await bench(t, {modules: moduleVariant(t, step => {
    step('T2').output = {tables: {测算: ['项']}};
    step('T3').inputs.conclusions = [];
    step('T5').inputs.tables = ['测算'];
  })});
  await f.deliver('T1');
  const second = {...resultOf('T2'), data: {tables: {测算: {columns: ['项'], rows: []}}}};
  await f.save(f.owner, 'T2', second);
  await f.deliver('T3');
  seedConfirmation(f.db, f.projectId, 'T3', '甲.2');
  await f.deliver('T1', {narrative: '改了'});
  await f.authorize('T5', {waived: ['T3']});
  const start = send(f.owner, 'startRun', {project_id: f.projectId, step_id: 'T5'});
  assert.deepEqual((await rejects(start, 'blocked')).details, {missing: [{id: 'T2', reason: '需要重看'}]});
});

test('没做的按需步骤产出的表，隔了几步也不挡、不记', async t => {
  const f = await bench(t, {modules: moduleVariant(t, step => {
    step('T1').required = false;
    step('T3').inputs.tables = ['清单'];
  })});
  await f.save(f.owner, 'T2', resultOf('T2'));
  const {draft} = await f.round('T3');
  await draft(resultOf('T3'));
  assert.deepEqual(basisOf(f, 'T3').map(ref => ref.kind), ['conclusion']);
});

test('这一轮里的回答又改了：交不回，原样再存也不行，重读工作卡后能存', async t => {
  const f = await bench(t);
  const {gpt, draft, submit, card} = await f.round('T1');
  const {question_id} = await send(gpt, 'gpt.ask_user', {question: '几层？', options: [], affects: '清单'});
  const result = resultOf('T1', {facts: [fact({question_id})]});
  const answer = (text: string) => send(f.member, 'answerQuestion', {question_id, answer: text});
  await answer('三层');
  await draft(result);
  await answer('四层');
  await rejects(submit(), 'changed');
  assert.deepEqual((await rejects(draft(result), 'changed')).details,
    {changes: [{kind: 'answer', id: question_id, name: '几层？', version: 2, change: '新增'}]});
  await card();
  await draft(result);
  await submit();
  assert.deepEqual(basisOf(f, 'T1').map(ref => ref.version), [2]);
});

test('用户改错字不会消掉“需要重看”；点过“看过”的不再提示；登记外部成果按现状算', async t => {
  const f = await bench(t);
  const paper = await f.material('任务书.pdf', 'a');
  await f.deliver('T1');
  const facts = [fact({material_id: paper, page: 1, grade: 'A'}), fact({step: 'T1'})];
  await f.deliver('T2', {facts});
  await f.deliver('T1', {narrative: '第二稿'});
  await f.material('任务书.pdf', 'b');
  const both = [['有新版', 'result', 'T1'], ['有新版', 'material', paper]];
  assert.deepEqual(await stale(f, 'T2'), both);
  const before = basisOf(f, 'T2');

  await f.deliver('T2', {facts, title: '改了错字'});
  assert.deepEqual(basisOf(f, 'T2'), before, '版本和摘要都是原来的');
  assert.deepEqual(await stale(f, 'T2'), both);
  await f.deliver('T2', {title: '连引用也删了'});
  assert.deepEqual(await stale(f, 'T2'), both);

  await f.acknowledge('T2');
  await f.deliver('T2', {facts, title: '看过以后再改'});
  assert.deepEqual(await stale(f, 'T2'), []);
  assert.deepEqual(basisOf(f, 'T2').map(ref => ref.version), [2, 2]);

  await f.deliver('T1', {narrative: '第三稿'});
  await f.save(f.owner, 'T2', resultOf('T2'), {origin: 'external', expected_version: 4});
  assert.deepEqual(await stale(f, 'T2'), []);
});

test('上游改过又撤回确认：用户改错字后，重新确认了仍要重看；GPT 重做一轮才消掉', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  await f.deliver('T2');
  await f.deliver('T3');
  await f.deliver('T2', {summary: '第二稿'});
  seedConfirmation(f.db, f.projectId, 'T2', '甲.1', 'withdrawn');
  assert.deepEqual(await stale(f, 'T3'), [['已撤回确认', 'conclusion', '甲.1']]);
  await f.deliver('T3', {title: '改了错字'});
  seedConfirmation(f.db, f.projectId, 'T2', '甲.1');
  assert.deepEqual(await stale(f, 'T3'), [['有新版', 'conclusion', '甲.1']]);
  const {draft, submit} = await f.round('T3');
  await draft(resultOf('T3'));
  await submit();
  assert.deepEqual(await stale(f, 'T3'), []);
});

// T2 已交回、需要重看；GPT 重做了一轮，存了草稿就停下
async function redoneHalfway(t: TestContext) {
  const f = await bench(t);
  await f.deliver('T1');
  await f.deliver('T2');
  await f.deliver('T1', {narrative: '第二稿'});
  const {draft, stop} = await f.round('T2');
  await draft(resultOf('T2', {summary: 'GPT 的草稿'}));
  await stop();
  const {version, latest_version} = await f.step('T2');
  assert.deepEqual([version, latest_version], [1, 2]);
  return f;
}

test('GPT 的新草稿没交回，用户改的是原来那版：需要重看还在', async t => {
  const f = await redoneHalfway(t);
  await f.save(f.owner, 'T2', resultOf('T2', {title: '改了错字'}), {expected_version: 2});
  assert.equal((await f.step('T2')).state, '需要重看');
  assert.deepEqual(await stale(f, 'T2'), [['有新版', 'result', 'T1']]);
});

test('用户照着 GPT 的草稿改：只有草稿引用过的资料出了新版，也要重看', async t => {
  const f = await bench(t);
  const paper = await f.material('规划条件.pdf', 'a');
  await f.deliver('T1');
  const {draft, stop} = await f.round('T1', {material_ids: [paper]});
  const drafted = resultOf('T1', {facts: [fact({material_id: paper, page: 1, grade: 'A'})]});
  await draft(drafted);
  await stop();
  await f.material('规划条件.pdf', 'b');
  await f.save(f.owner, 'T1', drafted, {expected_version: 2});
  assert.deepEqual([(await f.step('T1')).state, await stale(f, 'T1')], ['需要重看', [['有新版', 'material', paper]]]);
  await f.acknowledge('T1');
  await f.save(f.owner, 'T1', drafted, {expected_version: 3});
  assert.deepEqual(await stale(f, 'T1'), [], '点过的不再提示');
});

test('交回的那版和草稿都用过同一份旧资料：只提示一次，按交回的那版算', async t => {
  const f = await bench(t);
  const paper = await f.material('规划条件.pdf', 'a');
  const cited = resultOf('T1', {facts: [fact({material_id: paper, page: 1, grade: 'A'})]});
  await f.save(f.owner, 'T1', cited);
  await f.material('规划条件.pdf', 'b');
  const {draft, stop} = await f.round('T1', {material_ids: [paper]});
  await draft(cited);
  await stop();
  await f.material('规划条件.pdf', 'c');
  await f.save(f.owner, 'T1', cited, {expected_version: 2});
  assert.deepEqual((await f.step('T1')).stale.map((item: any) => [item.id, item.version, item.current_version]), [[paper, 1, 3]]);
});

test('有没交回的草稿时点过“看过，不用改”，再改错字也不会又提示', async t => {
  const f = await redoneHalfway(t);
  await f.acknowledge('T2');
  await f.save(f.owner, 'T2', resultOf('T2', {title: '改了错字'}), {expected_version: 2});
  assert.deepEqual([(await f.step('T2')).state, await stale(f, 'T2')], ['做完了', []]);
});
