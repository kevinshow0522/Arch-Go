import assert from 'node:assert/strict';
import test from 'node:test';
import {bench, call, fact, moduleVariant, rejects, resultOf, send} from '../helpers.ts';
import type {Bench} from '../helpers.ts';
import type {Client} from '../../src/core/service.ts';

const questions = (f: Bench, client: Client = f.reader) => call(client, 'listQuestions', {project_id: f.projectId});
const history = (f: Bench, step_id: string, client: Client = f.reader) =>
  call(client, 'getStepHistory', {project_id: f.projectId, step_id});
const activity = (f: Bench, limit = 50, client: Client = f.reader) => call(client, 'listActivity', {project_id: f.projectId, limit});
const authorization = (f: Bench, step_id: string, client: Client = f.reader) =>
  call(client, 'getAuthorization', {project_id: f.projectId, step_id});

// 每做一件事就过一分钟，先后才分得清
const later = (f: Bench) => { f.clock.now = new Date(f.clock.now.getTime() + 60_000); };
const lines = (entries: any[]) => entries.map(({by_name, kind, text, version}) => [by_name, kind, text, version]);

test('答过的问题还查得到答案、谁答的、改过几次', async t => {
  const f = await bench(t);
  const round = await f.round('T1');
  const ask = async (question: string) => (await send(round.gpt, 'gpt.ask_user', {question, options: ['两层', '三层'], affects: '清单'})).question_id;
  const first = await ask('做几层？');
  const second = await ask('要不要地下室？');
  const asked = {step_id: 'T1', options: ['两层', '三层'], affects: '清单', asked_at: f.at(0).toISOString()};
  const unanswered = {...asked, question_id: second, question: '要不要地下室？',
    answer: null, answered_by_name: null, answered_at: null, earlier: []};
  f.clock.now = f.at(1);
  await send(f.member, 'answerQuestion', {question_id: first, answer: '两层'});
  f.clock.now = f.at(2);
  await send(f.owner, 'answerQuestion', {question_id: first, answer: '三层'});
  f.clock.now = f.at(3);
  await send(f.member, 'answerQuestion', {question_id: first, answer: '四层'});
  const answered = {...asked, question_id: first, question: '做几层？',
    answer: '四层', answered_by_name: '钱乙', answered_at: f.at(3).toISOString(),
    earlier: [{answer: '两层', by_name: '钱乙', at: f.at(1).toISOString()}, {answer: '三层', by_name: '赵甲', at: f.at(2).toISOString()}]};
  assert.deepEqual(await questions(f), [answered, unanswered]);

  // 这一步用户自己交了，没答的就不用再答；答过的一直在
  await round.stop();
  assert.equal((await questions(f)).length, 2);
  await f.deliver('T1');
  assert.deepEqual(await questions(f), [answered]);
  assert.deepEqual((await f.progress()).todo, []);
});

test('GPT 做的一轮：开工、续接点、提问、不一致、草稿、交回，都在步骤经过里，带人名', async t => {
  const f = await bench(t);
  const round = await f.round('T1', {client: f.member});
  later(f);
  await send(round.gpt, 'gpt.save_progress', {done: ['看完资料', '列了提纲'], next: '填清单', blockers: ['缺面积']});
  later(f);
  const {question_id} = await send(round.gpt, 'gpt.ask_user', {question: '做几层？', options: [], affects: '清单'});
  later(f);
  await send(f.owner, 'answerQuestion', {question_id, answer: '两层'});
  later(f);
  await send(f.owner, 'answerQuestion', {question_id, answer: '三层'});
  later(f);
  await send(round.gpt, 'gpt.report_deviation', {what: '没有数量', why: '资料里没写'});
  later(f);
  await round.draft(resultOf('T1'));
  later(f);
  await round.submit();
  const entries = await history(f, 'T1');
  assert.deepEqual(lines(entries), [
    ['钱乙', '开工', '开始做这一步', null],
    ['钱乙', '续接点', '做完了：看完资料、列了提纲；接下来：填清单；卡住的：缺面积', null],
    ['钱乙', '提问', 'GPT 问：做几层？', null],
    ['赵甲', '回答', '回答“做几层？”：两层', null],
    ['赵甲', '回答', '把“做几层？”的回答改为：三层', null],
    ['钱乙', '和方法不一致', '没有数量；原因：资料里没写', null],
    ['钱乙', '存草稿', 'GPT 存了第 1 版草稿', 1],
    ['钱乙', '交回', 'GPT 交回了第 1 版', 1],
  ]);
  assert.deepEqual(entries.map((item: any) => item.at), entries.map((_: unknown, index: number) => f.at(index).toISOString()));
  assert.deepEqual(await history(f, 'T2'), []);
});

test('人做的事也都在：自己改、外部已有、看过不用改、复核、退回、停下', async t => {
  const f = await bench(t);
  await f.save(f.member, 'T1', resultOf('T1'), {origin: 'external'});
  await f.save(f.member, 'T2', resultOf('T2'));
  later(f);
  await f.deliver('T2');
  later(f);
  const paper = await f.material('规划条件.pdf', 'a');
  await f.deliver('T1', {facts: [fact({material_id: paper, page: 1, grade: 'A'})]});
  await f.material('规划条件.pdf', 'b');
  await f.acknowledge('T1'); // 资料变了
  await f.acknowledge('T2', f.member); // 上游变了
  later(f);
  await (await f.review('P1')).save([{severity: '必须改', text: '补面积', step_id: 'T2'}, {severity: '提醒', text: '整体可以', step_id: null}]);
  later(f);
  await (await f.review('P1')).save();
  later(f);
  await send(f.owner, 'returnConfirmation', {confirmation_id: await f.request('P1'), reason: '缺面积', step_ids: ['T2']});
  later(f);
  const round = await f.round('T2', {client: f.member});
  later(f);
  await round.stop();
  later(f);
  await f.round('T2', {client: f.member});
  later(f);
  await send(f.owner, 'releaseTask', {project_id: f.projectId, step_id: 'T2'});
  assert.deepEqual(lines(await history(f, 'T1')), [
    ['钱乙', '用户修改', '登记了外部已有的成果，是第 1 版', 1],
    ['赵甲', '用户修改', '交了第 2 版（自己写的或改的）', 2],
    ['赵甲', '看过不用改', '用到的内容变了，看过觉得不用改：看过', 2],
  ]);
  assert.deepEqual(lines(await history(f, 'T2')), [
    ['钱乙', '用户修改', '交了第 1 版（自己写的或改的）', 1],
    ['赵甲', '用户修改', '交了第 2 版（自己写的或改的）', 2],
    ['钱乙', '看过不用改', '用到的内容变了，看过觉得不用改：看过', 2],
    ['钱乙', '复核', 'GPT 复核的意见：必须改：补面积；提醒：整体可以', 2],
    ['钱乙', '复核', 'GPT 复核过，这一步没有意见', 2],
    ['赵甲', '退回', '退回了这一步：缺面积', 2],
    ['钱乙', '开工', '开始做这一步', null],
    ['钱乙', '停下', '停下了：停', null],
    ['钱乙', '开工', '开始做这一步', null],
    ['赵甲', '停下', '停下了钱乙做的这一轮：负责人收回', null],
  ]);
});

test('一张卡上有好几步：退回和复核只写在相关的那一步', async t => {
  const f = await bench(t, {modules: moduleVariant(t, (_, definition) => {
    definition.confirm_points = [{id: 'P1', title: '一起确认', conclusions: ['甲.1', '甲.2']}, definition.confirm_points[2]];
  })});
  const result = (step: string) => {
    const made = resultOf(step);
    for (const item of Object.values<any>(made.conclusions ?? {})) delete item.mainline;
    return made;
  };
  for (const step of ['T1', 'T2', 'T3']) await f.save(f.owner, step, result(step));
  await (await f.review('P1')).save([{severity: '建议改', text: '写短一点', step_id: 'T3'}]);
  await send(f.owner, 'returnConfirmation', {confirmation_id: await f.request('P1'), reason: '太长', step_ids: ['T3']});
  assert.deepEqual(lines(await history(f, 'T2')).slice(1), [['钱乙', '复核', 'GPT 复核过，这一步没有意见', 1]]);
  assert.deepEqual(lines(await history(f, 'T3')).slice(1), [
    ['钱乙', '复核', 'GPT 复核的意见：建议改：写短一点', 1],
    ['赵甲', '退回', '退回了这一步：太长', 1],
  ]);
});

test('太久没动静的一轮：过期就算停下，后来有人接手，写法和时间都不变', async t => {
  const f = await bench(t);
  await f.round('T1', {client: f.member});
  f.clock.now = f.at(14);
  assert.deepEqual((await history(f, 'T1')).map((item: any) => item.kind), ['开工']);
  f.clock.now = f.at(60);
  const before = await history(f, 'T1');
  assert.deepEqual(before.at(-1), {at: f.at(15).toISOString(), by_name: '钱乙', kind: '停下', text: '有一段时间没有动静，自动停下了', version: null});
  f.clock.now = f.at(90);
  await f.round('T1');
  const after = await history(f, 'T1');
  assert.deepEqual(after.slice(0, 2), before);
  assert.deepEqual(after.slice(2).map((item: any) => [item.at, item.by_name, item.kind]), [[f.at(90).toISOString(), '赵甲', '开工']]);
});

test('被改为只读、移出项目而停下：写明是谁停的，不写成本人停的', async t => {
  const f = await bench(t);
  const setMember = (role: string | null) => send(f.owner, 'setMember', {project_id: f.projectId, user_id: f.users.member, role});
  for (const role of ['只读', '成员', null]) {
    if (role !== '成员') await f.round('T1', {client: f.member});
    await setMember(role);
  }
  assert.deepEqual(lines(await history(f, 'T1')).filter(line => line[1] === '停下'), [
    ['赵甲', '停下', '停下了钱乙做的这一轮：改为只读', null],
    ['赵甲', '停下', '停下了钱乙做的这一轮：移出项目', null],
  ]);
});

test('同一刻的几件事：回答、存草稿都在交回前面', async t => {
  const f = await bench(t);
  const round = await f.round('T1');
  const {question_id} = await send(round.gpt, 'gpt.ask_user', {question: '做几层？', options: [], affects: '清单'});
  await send(f.owner, 'answerQuestion', {question_id, answer: '两层'});
  await round.draft(resultOf('T1'));
  await round.submit();
  assert.deepEqual((await history(f, 'T1')).map((item: any) => item.kind), ['开工', '提问', '回答', '存草稿', '交回']);
});

test('版本 4 存的复核没有写是哪几步：那时还没有成果的步骤，不写复核过', async t => {
  const f = await bench(t, {modules: moduleVariant(t, (step, definition) => {
    step('T4').concludes = ['乙.0'];
    definition.confirm_points[2].conclusions.push('乙.0');
  })});
  await f.save(f.owner, 'T5', resultOf('T5'), {origin: 'external'});
  const run = 'old-run';
  f.db.prepare(`INSERT INTO runs (id, project_id, point_id, kind, basis, user_id, started_at, ended_at)
    VALUES (?, ?, 'P3', 'review', '{}', ?, ?, ?)`).run(run, f.projectId, f.users.member, f.at(1).toISOString(), f.at(1).toISOString());
  f.db.prepare("INSERT INTO run_notes VALUES ('old-note', ?, NULL, 'review', ?, ?, ?)")
    .run(run, JSON.stringify({fingerprint: '旧', items: []}), f.users.member, f.at(1).toISOString());
  f.clock.now = f.at(2);
  await f.save(f.owner, 'T4', {...resultOf('T4'), conclusions: {'乙.0': {summary: '补充'}}}, {origin: 'external'});
  assert.deepEqual((await history(f, 'T5')).map((item: any) => item.kind), ['用户修改', '复核']);
  assert.deepEqual((await history(f, 'T4')).map((item: any) => item.kind), ['用户修改']);
});

test('停下的原因写成“已交回”，也还是停下', async t => {
  const f = await bench(t);
  const round = await f.round('T1');
  await send(f.owner, 'stopRun', {run_id: round.run_id, reason: '已交回'});
  assert.deepEqual((await history(f, 'T1')).map((item: any) => item.kind), ['开工', '停下']);
});

test('写明不做的步骤，经过里有是谁、为什么', async t => {
  const f = await bench(t);
  await send(f.owner, 'dropStep', {project_id: f.projectId, step_id: 'T4', reason: '甲方说不用做'});
  assert.deepEqual(lines(await history(f, 'T4')), [['赵甲', '这一步不做了', '不做这一步了：甲方说不用做', null]]);
});

test('现在的授权：能用哪些资料、跳过了什么、谁点的', async t => {
  const f = await bench(t);
  assert.equal(await authorization(f, 'T3'), null);
  const paper = await f.material('规划条件.pdf', 'a');
  await f.authorize('T3', {waived: ['T2']});
  f.clock.now = f.at(5);
  await send(f.member, 'authorizeWork', {project_id: f.projectId, step_ids: ['T2', 'T3'], material_ids: [paper], waived: []});
  const now = {material_ids: [paper], by_name: '钱乙', at: f.at(5).toISOString()};
  assert.deepEqual(await authorization(f, 'T2'), {...now, waived: []});
  f.clock.now = f.at(6);
  await f.authorize('T3', {waived: ['T2']});
  assert.deepEqual(await authorization(f, 'T3'), {material_ids: [], waived: ['T2'], by_name: '赵甲', at: f.at(6).toISOString()});
  assert.deepEqual(await authorization(f, 'T2'), {...now, waived: []});
  await rejects(authorization(f, '没有'), 'not_found');
  await rejects(history(f, '没有'), 'not_found');
});

test('加成员、改角色、标“不给 GPT 看”，都记下是谁对谁做的', async t => {
  const f = await bench(t);
  const {projectId: project_id, users} = f;
  const setMember = (user_id: string, role: string | null) => send(f.owner, 'setMember', {project_id, user_id, role});
  const hide = (client: Client, hidden: boolean) => send(client, 'setMaterialHidden', {project_id, material_id: paper, hidden});
  const paper = await f.material('规划条件.pdf', 'a');
  assert.deepEqual(lines(await activity(f)).map(line => line.slice(0, 3)), [
    ['赵甲', '加成员', '把孙丙加进项目，角色是只读'],
    ['赵甲', '加成员', '把钱乙加进项目，角色是成员'],
  ]);
  f.clock.now = f.at(1);
  await setMember(users.outsider, '只读');
  await setMember(users.outsider, '只读'); // 没有变化，不记
  await setMember(users.outsider, '成员');
  await setMember(users.outsider, null);
  await hide(f.member, false); // 本来就没标，不记
  await hide(f.member, true);
  await hide(f.member, true);
  await hide(f.owner, true); // 从成员标的变成负责人标的，要记
  await hide(f.owner, true);
  await hide(f.owner, false);
  const at = f.at(1).toISOString();
  const latest = await activity(f, 6);
  assert.deepEqual(latest, [
    {at, by_name: '赵甲', kind: '给 GPT 看', text: '取消了「规划条件.pdf」的“不给 GPT 看”'},
    {at, by_name: '赵甲', kind: '不给 GPT 看', text: '把「规划条件.pdf」标为“不给 GPT 看”'},
    {at, by_name: '钱乙', kind: '不给 GPT 看', text: '把「规划条件.pdf」标为“不给 GPT 看”'},
    {at, by_name: '赵甲', kind: '移出成员', text: '把李丁移出项目'},
    {at, by_name: '赵甲', kind: '改角色', text: '把李丁的角色从只读改为成员'},
    {at, by_name: '赵甲', kind: '加成员', text: '把李丁加进项目，角色是只读'},
  ]);
  assert.equal((await activity(f)).length, 8);
  await rejects(activity(f, 0), 'invalid');

  // 别的项目的动态不在里面
  const other = (await send(f.owner, 'createProject', {name: '隔壁', module_id: 'k-test', type_id: null})).project_id;
  assert.deepEqual(await call(f.owner, 'listActivity', {project_id: other, limit: 5}), []);
});

test('只读成员看得到；不在项目里的人得到 not_found；写出来的话里没有编号', async t => {
  const f = await bench(t);
  const paper = await f.material('规划条件.pdf', 'a');
  await f.hide(paper);
  const round = await f.round('T1', {material_ids: [paper]});
  await send(round.gpt, 'gpt.ask_user', {question: '做几层？', options: [], affects: '清单'});
  for (const read of [
    (client: Client) => questions(f, client), (client: Client) => history(f, 'T1', client),
    (client: Client) => activity(f, 9, client), (client: Client) => authorization(f, 'T1', client),
  ]) {
    const seen = await read(f.reader);
    assert.ok(seen);
    assert.deepEqual(seen, await read(f.owner));
    for (const id of Object.values(f.users)) assert.ok(!JSON.stringify(seen).includes(id));
    await rejects(read(f.outsider), 'not_found');
  }
  for (const {text} of [...await history(f, 'T1'), ...await activity(f)]) {
    assert.match(text.replaceAll('GPT', '').replaceAll('规划条件.pdf', ''), /^[^A-Za-z]+$/);
  }
});

test('应用里的人只给负责人看，只有编号和名字，用来加成员', async t => {
  const f = await bench(t);
  const {projectId: project_id, users} = f;
  assert.deepEqual(await call(f.owner, 'listPeople', {project_id}), [
    {user_id: users.owner, name: '赵甲'}, {user_id: users.member, name: '钱乙'},
    {user_id: users.reader, name: '孙丙'}, {user_id: users.outsider, name: '李丁'},
  ]);
  for (const client of [f.member, f.reader]) await rejects(call(client, 'listPeople', {project_id}), 'forbidden');
  await rejects(call(f.outsider, 'listPeople', {project_id}), 'not_found');
});
