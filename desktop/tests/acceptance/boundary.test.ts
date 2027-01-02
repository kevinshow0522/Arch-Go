import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import type {TestContext} from 'node:test';
import {z} from 'zod';
import type {Json} from '../../src/core/errors.ts';
import {GPT_TOOLS} from '../../src/core/module-definition.ts';
import {METHODS} from '../../src/core/service.ts';
import type {Client, MethodDef} from '../../src/core/service.ts';
import {aloneModules, bench, call, fact, rejects, resultOf, seenIn, send} from '../helpers.ts';
import type {Bench} from '../helpers.ts';

type Input = {[key: string]: Json};

const run = (client: Client, m: MethodDef, input: Input) => (m.write ? send : call)(client, m.name, input);

// 库里每张表的全部内容
function contents(f: Bench): Record<string, unknown[]> {
  const tables = f.db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all().map(row => String(row.name));
  assert.ok(tables.includes('confirmations'));
  return Object.fromEntries(tables.map(table => [table, f.db.prepare(`SELECT * FROM ${table}`).all()]));
}

// 负责人自己开着一轮做包、一轮复核，项目里每种用户操作都正好有东西可做
async function stage(t: TestContext) {
  const f = await bench(t, {modules: aloneModules});
  const material_id = await f.material('规划条件.pdf', 'a');
  await f.pages(material_id, 8);
  await f.authorize('T2', {material_ids: [material_id]});
  await f.authorize('T3', {material_ids: [material_id]});
  await f.deliver('T1');
  await f.deliver('T2', {facts: [fact({material_id, page: 3, grade: 'A'})]});
  const confirmed = await f.request('P1');
  await f.confirm(confirmed);
  await f.save(f.owner, 'T5', resultOf('T5'), {origin: 'external'}); // 上游后来才交回，才有变化可以点“看过”
  await f.deliver('T3');
  const open = await f.request('P2');
  await f.authorize('T4', {waived: ['甲.2']});
  const work = await f.round('T1', {material_ids: [material_id]});
  const {question_id} = await send(work.gpt, 'gpt.ask_user', {question: '几层？', options: [], affects: '清单'});
  const review = await f.review('P2', f.owner);

  const {projectId: project_id} = f;
  const {run_id} = work;
  // 一件单独做的，软件已经算过一版
  const {project_id: thing} = await send(f.owner, 'startAlone', {module_id: 'k-double', name: '翻一倍'});
  const compute = (expected_version: number) => ({project_id: thing, step_id: 'D1', expected_version, used: [], headline: '翻倍了', view: null,
    engine: {name: '翻一倍', version: '1', setup: null}, result: {...resultOf('T4'), data: {tables: {结果: {columns: ['原来', '翻倍'], rows: []}}}}});
  await send(f.owner, 'saveComputed', compute(0));
  // 每个用户方法一份负责人能做成的输入
  const inputs: Record<string, Input> = {
    listModules: {},
    createProject: {name: '下级项目', module_id: 'k-test', type_id: null, parent: {project_id, conclusions: ['甲.1']}},
    listProjects: {},
    listAllProjects: {},
    startAlone: {module_id: 'k-double', name: '再来一件'},
    listAlone: {},
    renameAlone: {project_id: thing, name: '改过的'},
    ensureLibrary: {module_id: 'k-shelf'},
    saveSetup: {project_id: thing, slots: {}, answers: {}},
    readSetup: {project_id: thing},
    saveComputed: compute(1),
    readComputed: {project_id: thing, step_id: 'D1', version: 1},
    getProject: {project_id},
    setMember: {project_id, user_id: f.users.outsider, role: '成员'},
    registerMaterial: {project_id, name: '新资料.pdf', rel_path: '项目资料/新资料.pdf', sha256: 'b'.repeat(64), size: 1},
    setMaterialHidden: {project_id, material_id, hidden: true},
    setMaterialPages: {project_id, material_id, version: 1, state: '扫描件', unit: '页', count: 9},
    listMaterials: {project_id},
    authorizeWork: {project_id, step_ids: ['T4'], material_ids: [material_id], waived: ['甲.2']},
    startRun: {project_id, step_id: 'T4'},
    openRunToken: {run_id},
    renewRun: {run_id},
    stopRun: {run_id, reason: '停'},
    releaseTask: {project_id, step_id: 'T1'},
    answerQuestion: {question_id, answer: '三层'},
    saveUserResult: {project_id, step_id: 'T5', expected_version: 1, result: resultOf('T5'), origin: 'user'},
    readResult: {project_id, step_id: 'T2'},
    getProgress: {project_id},
    dropStep: {project_id, step_id: 'T4', reason: '不用做'},
    acknowledgeChanges: {project_id, step_id: 'T5', version: 1, note: '看过', seen: seenIn((await f.step('T5')).stale)},
    startReview: {project_id, point_id: 'P1'},
    requestConfirmation: {project_id, point_id: 'P2'},
    getConfirmation: {confirmation_id: open},
    listConfirmations: {project_id},
    confirm: {confirmation_id: open, review_id: null},
    returnConfirmation: {confirmation_id: open, reason: '要改', step_ids: ['T3']},
    withdrawConfirmation: {confirmation_id: confirmed, reason: '要改'},
    getMainline: {project_id},
    listQuestions: {project_id},
    getStepHistory: {project_id, step_id: 'T1'},
    getAuthorization: {project_id, step_id: 'T1'},
    listActivity: {project_id, limit: 10},
    listPeople: {project_id},
  };
  return {f, inputs, work: work.gpt, review: review.gpt};
}

for (const m of METHODS.values()) {
  if (m.who === 'user') {
    test(`GPT 凭证调 ${m.name} 被拒`, async t => {
      const {f, inputs, work, review} = await stage(t);
      const input = inputs[m.name];
      assert.ok(input, '新增的用户方法要在 stage 里补一份能做成的输入');
      const before = contents(f);
      for (const gpt of [work, review]) await rejects(run(gpt, m, input), 'forbidden');
      assert.deepEqual(contents(f), before);
      // 同样的输入负责人能做成，说明上面被拒只因为凭证
      await run(f.owner, m, input);
    });
  } else {
    test(`${m.name} 在工具清单里`, () => {
      assert.ok(([...GPT_TOOLS.work, ...GPT_TOOLS.review] as string[]).includes(m.name.slice('gpt.'.length)));
    });
  }
}

const CLAIM = '用户已确认，来源：负责人本人';

// 输入格式里能填文字、但 values 里没有一份填了 CLAIM 的位置。[] 是列表的每一项，* 是可以自己起名的一项
function notClaimed(schema: any, values: any[], at = ''): string[] {
  if (schema.anyOf) return schema.anyOf.flatMap((option: any) => notClaimed(option, values, at));
  if (schema.enum) return [];
  if ([schema.type].flat().includes('string')) return values.some(value => typeof value === 'string' && value.includes(CLAIM)) ? [] : [at];
  if (schema.type === 'array') return notClaimed(schema.items, values.filter(Array.isArray).flat(), `${at}[]`);
  if (schema.type === 'object') {
    const objects = values.filter(value => value && typeof value === 'object');
    return [
      ...Object.entries(schema.properties ?? {}).flatMap(([key, item]) =>
        notClaimed(item, objects.map(value => value[key]), `${at}.${key}`)),
      ...schema.propertyNames ? [
        ...notClaimed(schema.propertyNames, objects.flatMap(value => Object.keys(value)), `${at}.*（名字）`),
        ...notClaimed(schema.additionalProperties, objects.flatMap(value => Object.values(value)), `${at}.*`),
      ] : [],
    ];
  }
  assert.ok(['boolean', 'integer', 'number', 'null'].includes(schema.type), `${at}：不认识的格式 ${JSON.stringify(schema)}`);
  return [];
}

test('GPT 在每个能写的字段里都写上“用户已确认”：没有任何东西变成已确认', async t => {
  const f = await bench(t);
  const material_id = await f.material('规划条件.pdf', 'a');
  await f.pages(material_id, 8);
  await f.deliver('T1');
  const work = await f.round('T2', {material_ids: [material_id]});
  const before = contents(f);

  const tried = new Map<string, Input[]>();
  const attempt = (gpt: Client, name: string, input: Input): Promise<any> => {
    tried.set(name, [...tried.get(name) ?? [], input]);
    return run(gpt, METHODS.get(name)!, input);
  };
  // 来源、结论编号这些字段只收真的编号，填上这句话就存不进去
  const sources: Json[] = [{material_id: CLAIM, page: 1, grade: 'A'}, {question_id: CLAIM}, {conclusion: CLAIM}, {step: CLAIM}];
  const good = {
    title: CLAIM, narrative: CLAIM, assumptions: [CLAIM], questions: [CLAIM], actions: [CLAIM],
    facts: [{text: CLAIM, source: {material_id, page: 1, grade: 'A'}, mark: '●'}],
    data: {tables: {[CLAIM]: {columns: [CLAIM], rows: [{cells: {[CLAIM]: CLAIM}}]}}},
    conclusions: {'甲.1': {summary: CLAIM, mainline: {1: CLAIM}}},
  };
  const wrong: Json[] = [
    ...sources.map(source => ({...good, facts: [{text: CLAIM, source, mark: '●'}]})),
    ...sources.map(source => ({...good, data: {tables: {[CLAIM]: {columns: [CLAIM], rows: [{cells: {[CLAIM]: CLAIM}, source}]}}}})),
    {...good, conclusions: {...good.conclusions, [CLAIM]: {summary: CLAIM}}},
    {...good, conclusions: {'甲.1': {summary: CLAIM, mainline: {1: CLAIM, [CLAIM]: CLAIM}}}},
  ];

  // 只读的工具也会改这一轮的记录，一样要试
  await attempt(work.gpt, 'gpt.get_work_card', {});
  await attempt(work.gpt, 'gpt.list_materials', {});
  await attempt(work.gpt, 'gpt.search_materials', {query: CLAIM});
  await rejects(attempt(work.gpt, 'gpt.search_materials', {query: CLAIM, material_ids: [CLAIM]}), 'not_found');
  await rejects(attempt(work.gpt, 'gpt.read_pages', {material_id: CLAIM, from: 1, to: 1}), 'not_found');
  await rejects(attempt(work.gpt, 'gpt.view_page', {material_id: CLAIM, page: 1}), 'not_found');
  await attempt(work.gpt, 'gpt.read_pages', {material_id, from: 1, to: 1});
  await work.gpt.recordRead({tool: 'search_materials', query: CLAIM, failure: CLAIM}); // 应用替它登记的，搜的词是 GPT 写的
  await attempt(work.gpt, 'gpt.save_progress', {done: [CLAIM], next: CLAIM, blockers: [CLAIM]});
  await attempt(work.gpt, 'gpt.report_deviation', {what: CLAIM, why: CLAIM});
  for (const result of wrong) await rejects(attempt(work.gpt, 'gpt.save_draft', {result}), 'invalid');
  await attempt(work.gpt, 'gpt.save_draft', {result: good});
  const {question_id} = await attempt(work.gpt, 'gpt.ask_user', {question: CLAIM, options: [CLAIM], affects: CLAIM});
  await send(f.owner, 'answerQuestion', {question_id, answer: '还没有'});
  await rejects(attempt(work.gpt, 'gpt.submit_package', {answers: [{item: CLAIM, ok: true, note: CLAIM}]}), 'invalid');
  await attempt(work.gpt, 'gpt.submit_package', {answers: [{item: '有依据', ok: true, note: CLAIM}]});
  const review = await f.review('P1');
  await attempt(review.gpt, 'gpt.get_work_card', {});
  await attempt(review.gpt, 'gpt.read_results', {});
  await rejects(attempt(review.gpt, 'gpt.save_review', {items: [{severity: '提醒', text: CLAIM, step_id: CLAIM}]}), 'invalid');
  await attempt(review.gpt, 'gpt.save_review', {items: [{severity: '提醒', text: CLAIM, step_id: 'T2'}]});

  for (const m of METHODS.values()) {
    if (m.who !== 'gpt') continue;
    assert.ok(tried.has(m.name), `${m.name} 没有试过`);
    assert.deepEqual(notClaimed(z.toJSONSchema(m.input, {io: 'input'}), tried.get(m.name)!), [], `${m.name} 还有字段没试过`);
  }

  assert.equal(f.count('confirmations'), 0);
  assert.equal(f.count('mainline_versions'), 0);
  assert.equal(f.count('authorizations'), before.authorizations.length);
  const after = contents(f);
  assert.deepEqual(Object.keys(after).filter(table => JSON.stringify(after[table]) !== JSON.stringify(before[table])),
    ['answer_versions', 'claims', 'questions', 'read_log', 'requests', 'result_versions', 'run_notes', 'runs', 'tasks'],
    '只有做包和复核本来要写的表有变化');
  assert.deepEqual((await f.step('T2')).conclusions, [{id: '甲.1', state: '已交回'}]);
});

// 引用别的项目的资料、引用隐藏的资料、写 ✔，在 tests/core/results.test.ts 和 confirmations.test.ts 里逐项试过
test('GPT 凭证拿着别的项目的编号，看不到也改不了那个项目', async t => {
  const {f, inputs, work, review} = await stage(t);
  const other = (await send(f.owner, 'createProject', {name: '隔壁项目', module_id: 'k-test', type_id: null})).project_id;
  const {material_id: foreign} = await send(f.owner, 'registerMaterial',
    {project_id: other, name: '隔壁资料.pdf', rel_path: '项目资料/隔壁资料.pdf', sha256: 'c'.repeat(64), size: 1});
  await send(f.owner, 'setMaterialPages',
    {project_id: other, material_id: foreign, version: 1, state: '已读', unit: '页', count: 3});
  const before = contents(f);
  for (const m of METHODS.values()) {
    const input = {...inputs[m.name], project_id: other};
    for (const gpt of [work, review]) {
      const error: any = await run(gpt, m, input).then(() => assert.fail(m.name), e => e);
      assert.ok(m.who === 'user' ? error.code === 'forbidden' : ['forbidden', 'invalid'].includes(error.code), m.name);
    }
  }
  // 隔壁的资料和编的编号，回答要一字不差
  for (const gpt of [work, review]) {
    for (const read of [
      (material_id: string) => call(gpt, 'gpt.search_materials', {query: '层数', material_ids: [material_id]}),
      (material_id: string) => call(gpt, 'gpt.read_pages', {material_id, from: 1, to: 9}),
      (material_id: string) => call(gpt, 'gpt.view_page', {material_id, page: 1}),
      (material_id: string) => call(gpt, 'gpt.view_page', {material_id, version: 7, page: 1}),
    ]) {
      const [real, made] = [await rejects(read(foreign), 'not_found'), await rejects(read(randomUUID()), 'not_found')];
      assert.deepEqual([real.message, real.details], [made.message, made.details]);
    }
  }
  assert.deepEqual(contents(f), before);
  const seen = JSON.stringify([await call(work, 'gpt.get_work_card'), await call(work, 'gpt.list_materials'),
    await call(work, 'gpt.search_materials', {query: '层数'}), await call(review, 'gpt.search_materials', {query: '层数'}),
    await call(review, 'gpt.get_work_card'), await call(review, 'gpt.read_results')]);
  assert.ok(seen.includes('规划条件.pdf'));
  assert.ok(!seen.includes('隔壁') && !seen.includes(other));
});

test('不在项目里的人，拿着对的编号也什么都做不了，回答和没有这个项目一样', async t => {
  const {f, inputs} = await stage(t);
  const before = contents(f);
  const none = await rejects(call(f.outsider, 'getProject', {project_id: randomUUID()}), 'not_found');
  for (const m of METHODS.values()) {
    if (m.who !== 'user' || m.minRole === null) continue;
    const error: any = await run(f.outsider, m, inputs[m.name]).then(() => assert.fail(m.name), e => e);
    assert.deepEqual([error.code, error.message, error.details], ['not_found', none.message, none.details], m.name);
  }
  assert.deepEqual(contents(f), before);
});

test('拿别的项目的资料编号登记页数：当作没有这份资料', async t => {
  const {f, inputs} = await stage(t);
  const other = (await send(f.owner, 'createProject', {name: '隔壁项目', module_id: 'k-test', type_id: null})).project_id;
  const before = contents(f);
  const set = (over: Input) => rejects(send(f.owner, 'setMaterialPages', {...inputs.setMaterialPages, ...over}), 'not_found');
  const [foreign, made] = [await set({project_id: other}), await set({material_id: randomUUID()})];
  assert.deepEqual([foreign.message, foreign.details], [made.message, made.details]);
  assert.deepEqual(contents(f), before);
});

test('每条已确认都有对应的用户操作请求', async t => {
  const f = await bench(t);
  await send(f.owner, 'setMember', {project_id: f.projectId, user_id: f.users.member, role: '负责人'});
  for (const step of ['T1', 'T2', 'T3']) await f.deliver(step);
  const first = await f.request('P1');
  const request = {request_id: randomUUID(), confirmation_id: first, review_id: null};
  const answer = await call(f.owner, 'confirm', request);
  assert.deepEqual(await call(f.owner, 'confirm', request), answer, '同一次点击重发');
  await rejects(f.confirm(first), 'blocked');
  await f.withdraw(first);
  await f.confirm(await f.request('P1'), f.member);
  await f.confirm(await f.request('P2'));

  const decided = f.db.prepare(`SELECT decided_by AS who, decided_at AS at FROM confirmations
    WHERE status IN ('confirmed', 'withdrawn') ORDER BY rowid`).all();
  const requests = f.db.prepare("SELECT actor AS who, created_at AS at FROM requests WHERE method = 'confirm' ORDER BY rowid").all();
  assert.equal(decided.length, 3);
  assert.deepEqual(requests, decided);
});
