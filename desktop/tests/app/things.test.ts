// 单独做一件事：开始、放资料、回答、算、停、看、导出。会算的是一件假的：翻一倍
import assert from 'node:assert/strict';
import {existsSync, readdirSync, rmSync} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import type {TestContext} from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
import {CATALOG} from '../../src/app/catalog.ts';
import type {HostOptions} from '../../src/app/host.ts';
import {BOARDS, loadModules} from '../../src/core/module-definition.ts';
import type {Json} from '../../src/core/errors.ts';
import {startCalculator} from '../../src/local/calculator.ts';
import type {Calculator} from '../../src/local/calculator.ts';
import {extractFile} from '../../src/local/extract/index.ts';
import {THINGS} from '../../src/things/index.ts';
import type {Thing} from '../../src/things/thing.ts';
import {double} from '../fixtures/things/double.ts';
import {aloneModules, fixtures, skillRoot} from '../helpers.ts';
import {until} from '../local/desk.ts';
import {computer} from './computer.ts';

const own = path.resolve(import.meta.dirname, '../../modules');
const ownModules = loadModules({moduleRoots: [own], skillRoots: [skillRoot]});

// 像页面那样：问题是在哪一个回答里看到的，就把那时放着的文件带回去
const shownIn = ({slots}: any) => Object.fromEntries(slots.map(({id, files}: any) =>
  [id, files.map(({material_id, version}: any) => ({material_id, version}))]));

async function alone(t: TestContext, options: Partial<HostOptions> = {}) {
  const pc = await computer(t, {modules: aloneModules, ...options});
  // 像用户那样把文件放进去：核对、导入，返回导成了哪几份资料的第几版
  async function bring(project_id: string, files: [name: string, content: string][], as?: '新版'): Promise<any[]> {
    const sub = `第 ${++times} 次`;
    const preview = await pc.local('previewImport', {project_id, files: pc.drop(...files.map(([name, content]) => pc.source(name, content, sub)))});
    const results = await pc.local('runImport', {project_id, files: preview.files.map(({id}: any) => as ? {id, as} : {id})});
    return results.map((item: any) => item.material);
  }
  let times = 0;
  const open = async (): Promise<string> => (await pc.local('openThing', {module_id: 'k-double'})).project_id;
  return {
    ...pc, bring, open,
    // 开始一件，放好一份数
    async ready(content: string, name = '数.txt'): Promise<string> {
      const project_id = await open();
      await pc.local('setThing', {project_id, slots: {数: await bring(project_id, [[name, content]])}});
      return project_id;
    },
    // 答问题。seen 是看到问题的那个回答，不写就是现在这样
    answer: async (project_id: string, answers: Record<string, string | null>, seen?: any) =>
      pc.local('setThing', {project_id, answers, shown: shownIn(seen ?? await pc.local('readThing', {project_id}))}),
    // 存了几版
    versions: () => Number(pc.db.prepare('SELECT count(*) AS n FROM result_versions').get()!.n),
  };
}

test('从头走到尾：开始、放文件、答问题、算、看、导出。不用建项目，也不用选文件夹', async t => {
  const pc = await alone(t);
  const made = await pc.local('openThing', {module_id: 'k-double'});
  const {project_id} = made;
  assert.deepEqual(made, {project_id, module_id: 'k-double', what: '翻一倍', gives: '每个数翻一倍是多少', name: '翻一倍', running: false,
    slots: double.slots.map(slot => ({...slot, files: []})), answers: {}, versions: [], run: null});
  const folder = path.join(pc.dataDir, '单独做的', project_id.slice(0, 8));
  assert.deepEqual(readdirSync(folder).sort(), ['工作文件', '成果输出', '项目资料'].sort());

  const [material] = await pc.bring(project_id, [['河湾小学.txt', '3\n约4\n']]);
  const put = await pc.local('setThing', {project_id, slots: {数: [material]}});
  assert.deepEqual(put.slots.map((slot: any) => slot.files), [[{...material, name: '河湾小学.txt', latest_version: 1}], []]);
  assert.equal(put.name, '河湾小学', '第一次放文件，名字用文件的');
  const [ask] = (await double.look({数: [{...material, name: '', path: path.join(folder, '项目资料', '河湾小学.txt')}], 备注: []}, {})).asks;
  assert.deepEqual([put.found, put.asks, put.problem], [{count: 2, about: 1}, [{...ask, answer: null, earlier: false}], null]);

  const answered = await pc.answer(project_id, {约数: '不算'}, put);
  assert.deepEqual([answered.asks[0].answer, answered.answers, answered.slots], ['不算', {约数: '不算'}, put.slots]);
  assert.deepEqual(await pc.local('runThing', {project_id}), {version: 1});

  const done = await pc.local('readThing', {project_id});
  assert.deepEqual(done.versions.map((item: any) => item.version), [1]);
  const {made_at, result, ...run} = done.run;
  assert.deepEqual(run, {version: 1, headline: '1 个数，翻倍后一共 6', engine: {name: '翻一倍', version: '1'},
    setup: {slots: {数: [material], 备注: []}, choices: [{id: '约数', question: '写着“约”的算不算？', value: '不算', label: '跳过'}]},
    view: {bars: [6]}, stale: []});
  assert.equal(made_at, done.versions[0].made_at);
  assert.equal(result.title, '1 个数，翻倍后一共 6', '标题就是一句话结论，做过的列表里用得上');
  assert.deepEqual(result.data.tables.结果.rows[0].cells, {原来: 3, 翻倍: 6});
  const [listed] = await pc.call('listAlone', {module_id: 'k-double'});
  assert.deepEqual([listed.name, listed.latest.title], ['河湾小学', '1 个数，翻倍后一共 6']);
  assert.equal((await pc.call('listProjects')).length, 1);

  const target = path.join(pc.outside, '导出.xlsx');
  pc.screen.saveTo = target;
  assert.deepEqual(await pc.local('exportThing', {project_id, version: 1}), {name: '导出.xlsx'});
  assert.deepEqual(pc.screen.suggested, ['翻一倍-河湾小学-第1版.xlsx']);
  assert.deepEqual(pc.screen.shown, [target], '在文件夹里指出来');
  const {pages} = await extractFile(target, '导出.xlsx');
  assert.deepEqual(pages.map(page => page.label), ['工作表 结果', '工作表 说明']);
  assert.equal(pages[0]!.text, '第1行\t原来\t翻倍\n第2行\t3.00\t6.00');
  const about = pages[1]!.text.split('\n').map(line => line.split('\t').slice(1));
  assert.deepEqual(about.filter(([what]) => what !== '什么时候算的'), [['项', '内容'], ['做的事', '翻一倍'], ['名字', '河湾小学'],
    ['结论', '1 个数，翻倍后一共 6'], ['用的资料', '要翻倍的数：河湾小学.txt（第 1 版）'],
    ['当时选的', '写着“约”的算不算？ 跳过'], ['怎么算的', '每个数乘 2'], ['要核对的', '写着“约”的没有算'], ['谁算的', '软件自己算的，没有用 GPT。算法：翻一倍，第 1 版']]);
  assert.match(about.find(([what]) => what === '什么时候算的')![1]!, /^\d{4}-\d\d-\d\d \d\d:\d\d，第 1 版$/);
});

test('认不准的没答完、要放的没放，不能开始算，说明缺哪一项', async t => {
  const pc = await alone(t);
  const project_id = await pc.open();
  const empty = await pc.refused('local', 'runThing', {project_id}, 'blocked');
  assert.match(empty.message, /还没有放：“要翻倍的数”/);
  assert.deepEqual(empty.details, {slots: ['数'], asks: []});
  const [note] = await pc.bring(project_id, [['备注.md', '甲']]);
  await pc.local('setThing', {project_id, slots: {备注: [note]}});
  await pc.refused('local', 'runThing', {project_id}, 'blocked');

  await pc.local('setThing', {project_id, slots: {数: await pc.bring(project_id, [['数.txt', '约4']])}});
  for (const answers of [{}, {约数: '随便'}, {约数: null}] as Record<string, string | null>[]) {
    const {asks} = await pc.answer(project_id, answers);
    assert.deepEqual([asks[0].answer, asks[0].earlier], [null, false], '不在选项里的不算答了');
    const open = await pc.refused('local', 'runThing', {project_id}, 'blocked');
    assert.match(open.message, /还没有选：“写着“约”的算不算？”/);
    assert.deepEqual(open.details, {slots: [], asks: ['约数']});
  }
  assert.equal(pc.versions(), 0);
  await pc.answer(project_id, {约数: '算'});
  await pc.local('runThing', {project_id});
  assert.equal(pc.versions(), 1);
});

test('放错了的说明原因，原来放的不动', async t => {
  const pc = await alone(t);
  const project_id = await pc.ready('3');
  const {slots} = await pc.local('readThing', {project_id});
  const [drawing] = await pc.bring(project_id, [['平面.dwg', '图']]);
  const wrong: any = await pc.ask('local', 'setThing', {project_id, slots: {数: [drawing]}});
  assert.deepEqual([wrong.error.code, wrong.error.message], ['invalid', '“平面.dwg”不能放在“要翻倍的数”这里。要放的是：一行一个数的文字文件。']);
  await pc.refused('local', 'setThing', {project_id, slots: {没有的: []}}, 'invalid');
  const other = await pc.bring(pc.project_id, [['别处的.txt', '5']]);
  await pc.refused('local', 'setThing', {project_id, slots: {数: other}}, 'not_found');
  await pc.refused('local', 'setThing', {project_id, slots: {数: [{...slots[0].files[0], version: 9}].map(({material_id, version}) => ({material_id, version}))}}, 'not_found');
  assert.deepEqual((await pc.local('readThing', {project_id})).slots, slots);
  const taken = await pc.local('setThing', {project_id, slots: {数: []}});
  assert.deepEqual([taken.slots[0].files, taken.found, taken.asks], [[], null, []]);
});

test('名字：第一次放文件时用文件的名字；改过名字的、已经放过的，不再换', async t => {
  const pc = await alone(t);
  const first = await pc.ready('1', '一层 平面.v2.txt');
  assert.equal((await pc.local('readThing', {project_id: first})).name, '一层 平面.v2');
  await pc.local('setThing', {project_id: first, slots: {数: await pc.bring(first, [['二层.txt', '2']])}});
  assert.equal((await pc.local('readThing', {project_id: first})).name, '一层 平面.v2');
  const second = await pc.open();
  await pc.write('renameAlone', {project_id: second, name: '自己起的'});
  await pc.local('setThing', {project_id: second, slots: {数: await pc.bring(second, [['三层.txt', '3']])}});
  assert.equal((await pc.local('readThing', {project_id: second})).name, '自己起的');
});

test('换一版再做：存成第 2 版，第 1 版照样能看、能导出；资料有了新版会说', async t => {
  const pc = await alone(t);
  const project_id = await pc.ready('3\n约4');
  await pc.answer(project_id, {约数: '算'});
  await pc.local('runThing', {project_id});
  const [renewed] = await pc.bring(project_id, [['数.txt', '10']], '新版');
  assert.equal(renewed.version, 2);
  const before = await pc.local('readThing', {project_id});
  assert.deepEqual(before.slots[0].files, [{...renewed, version: 1, name: '数.txt', latest_version: 2}], '放着的还是原来那版，要不要换由人定');
  assert.deepEqual(before.run.stale.map((item: any) => [item.name, item.version, item.current_version]), [['数.txt', 1, 2]]);
  await pc.local('setThing', {project_id, slots: {数: [renewed]}});
  assert.deepEqual(await pc.local('runThing', {project_id}), {version: 2});

  const [latest, first] = [await pc.local('readThing', {project_id}), await pc.local('readThing', {project_id, version: 1})];
  assert.deepEqual([latest.run.headline, first.run.headline], ['1 个数，翻倍后一共 20', '2 个数，翻倍后一共 14']);
  assert.deepEqual(latest.versions.map((item: any) => item.version), [2, 1], '新的在前');
  assert.deepEqual([first, latest].map(({run}) => [run.setup.choices.map((item: any) => item.label), run.setup.slots.数[0].version]), [[['照算'], 1], [[], 2]]);
  pc.screen.saveTo = path.join(pc.outside, '旧的.xlsx');
  await pc.local('exportThing', {project_id, version: 1});
  const {pages} = await extractFile(pc.screen.saveTo, '旧的.xlsx');
  assert.match(pages[0]!.text, /6\.00\n.*8\.00$/);
  assert.match(pages[1]!.text, /数\.txt（第 1 版）/);
  await pc.refused('local', 'readThing', {project_id, version: 3}, 'not_found');
  await pc.refused('local', 'exportThing', {project_id, version: 3}, 'not_found');
});

test('算到一半停下：没有半截结果，还能再算；正在算的时候不能改，连点两下只算一次', async t => {
  const pc = await alone(t);
  const project_id = await pc.ready('1');
  const [stuck] = await pc.bring(project_id, [['卡住.txt', '卡住']]);
  await pc.local('setThing', {project_id, slots: {数: [stuck]}});
  const running = pc.refused('local', 'runThing', {project_id}, 'blocked');
  assert.equal((await pc.local('readThing', {project_id})).running, true);
  assert.match((await pc.refused('local', 'runThing', {project_id}, 'busy')).message, /正在算/);
  await pc.refused('local', 'setThing', {project_id, answers: {约数: '算'}}, 'busy');
  await sleep(200); // 等它真的算起来
  await pc.local('stopThing', {project_id});
  assert.deepEqual((await running).details, {stopped: true});
  const stopped = await pc.local('readThing', {project_id});
  assert.deepEqual([stopped.running, stopped.run, stopped.slots[0].files.length, pc.versions()], [false, null, 1, 0]);
  await pc.local('stopThing', {project_id}); // 没有在算的，停也没有影响
  await pc.local('setThing', {project_id, slots: {数: await pc.bring(project_id, [['好的.txt', '2']])}});
  assert.deepEqual(await pc.local('runThing', {project_id}), {version: 1});
});

test('还在核对文件的时候停下，说的也是停下了，不说文件有问题', async t => {
  const pc = await alone(t);
  const project_id = await pc.ready('3');
  const open = fs.open;
  const mock = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    void pc.local('stopThing', {project_id});
    return open(...args);
  });
  const {details} = await pc.refused('local', 'runThing', {project_id}, 'blocked');
  mock.mock.restore();
  assert.deepEqual([details, pc.versions()], [{stopped: true}, 0]);
  assert.deepEqual(await pc.local('runThing', {project_id}), {version: 1});
});

test('算到一半关掉应用：重开后这件事还在，没有半截结果', async t => {
  const pc = await alone(t);
  const project_id = await pc.ready('卡住');
  await pc.answer(project_id, {约数: '算'});
  const cut = pc.refused('local', 'runThing', {project_id}, 'blocked');
  await sleep(200);
  const started = Date.now();
  await pc.restart();
  assert.ok(Date.now() - started < 5000, '不用等它算完');
  assert.match((await cut).message, /已经关了/);
  const again = await pc.local('readThing', {project_id});
  assert.deepEqual([again.name, again.running, again.run, again.answers], ['数', false, null, {约数: '算'}]);
  assert.equal(again.slots[0].files[0].name, '数.txt', '放好的、答过的都还在');
  assert.equal((await pc.call('listAlone'))[0].project_id, project_id);
  assert.equal(pc.versions(), 0);

  await pc.local('setThing', {project_id, slots: {数: await pc.bring(project_id, [['好的.txt', '约2']])}});
  await pc.answer(project_id, {约数: '算'});
  await pc.restart();
  const looked = await pc.local('setThing', {project_id}); // 什么都不改，就是再认一遍
  assert.deepEqual([looked.found, looked.asks[0].answer], [{count: 1, about: 1}, '算']);
  assert.deepEqual(await pc.local('runThing', {project_id}), {version: 1});
});

test('放进单独做的事里的资料也读文字；没读完就关了，重开接着读', async t => {
  const pc = await alone(t, {waitMs: 100});
  const {extracting} = pc.reader;
  pc.reader.extracting = () => new Promise(() => {}); // 一直读不完
  const project_id = await pc.ready('停车 300 个');
  const read = async () => (await pc.local('readState', {project_id})).files[0].state?.state ?? null;
  assert.equal(await read(), null);
  pc.reader.extracting = extracting;
  await pc.restart();
  for (let tries = 0; await read() === null; tries++) {
    assert.ok(tries < 200, '一直没有接着读');
    await sleep(10);
  }
  assert.equal((await pc.local('searchPages', {project_id, query: '停车'})).hits.length, 1);
});

// 计算的进程照旧，只是记下认了几遍、算了几遍，各收到了哪些回答；change 改算出来的，asking 改认出来的
function counted(change = (run: any) => run, asking = (looked: any) => looked) {
  const calculator = startCalculator({script: path.join(fixtures, 'things', 'child.ts')});
  const done: string[] = [];
  const given: Json[] = [];
  const count = (name: 'look' | 'run') => async (...args: Parameters<Calculator['look']>): Promise<any> => {
    done.push(name);
    given.push(args[2]);
    return name === 'run' ? change(await calculator.run(...args)) : asking(await calculator.look(...args));
  };
  return {done, given, calculator: {...calculator, look: count('look'), run: count('run')}};
}

test('认过的不再认；又换了文件，前一次认就不要了；认不下去的说明原因，文件照样放着', async t => {
  const {done, calculator} = counted();
  const pc = await alone(t, {calculator});
  const project_id = await pc.ready('约3');
  await pc.answer(project_id, {约数: '算'});
  await pc.local('setThing', {project_id});
  await pc.local('runThing', {project_id});
  assert.deepEqual(done, ['look', 'look', 'run']);

  const [stuck, good] = await pc.bring(project_id, [['慢.txt', '慢'], ['好.txt', '7']]);
  const first = pc.refused('local', 'setThing', {project_id, slots: {数: [stuck]}}, 'blocked');
  await until(() => done.length === 4);
  const second = await pc.local('setThing', {project_id, slots: {数: [good]}});
  assert.deepEqual((await first).details, {stopped: true});
  assert.deepEqual([second.slots[0].files[0].name, second.found.count], ['好.txt', 1]);

  const bad = await pc.local('setThing', {project_id, slots: {数: await pc.bring(project_id, [['坏.txt', '看不懂']])}});
  assert.deepEqual([bad.problem, bad.found, bad.asks, bad.slots[0].files[0].name], ['第 1 行看不懂，请改好再放进来。', null, [], '坏.txt']);
  assert.match((await pc.refused('local', 'runThing', {project_id}, 'invalid')).message, /^第 1 行看不懂/);
});

// ── 回答只对当时的那几份文件算数 ─────────────────────

const asked = ({asks}: any) => asks.map(({answer, earlier, suggested}: any) => [answer, earlier, suggested]);

test('给一份文件的回答不带到别的文件上：没问的不算选过，要问的重新问；换回来又算数', async t => {
  const {given, calculator} = counted();
  const pc = await alone(t, {calculator});
  const project_id = await pc.ready('约3', '一.txt');
  await pc.answer(project_id, {约数: '不算'});
  await pc.local('runThing', {project_id});
  const [first] = (await pc.local('readThing', {project_id})).slots[0].files.map(({material_id, version}: any) => ({material_id, version}));
  const [second, third] = await pc.bring(project_id, [['二.txt', '5'], ['三.txt', '约7']]);

  const clear = await pc.local('setThing', {project_id, slots: {数: [second]}});
  assert.deepEqual([clear.asks, clear.answers], [[], {}]);
  await pc.local('runThing', {project_id});
  assert.deepEqual(given.slice(-2), [{}, {}], '认的、算的都没收到上一份的回答');
  assert.deepEqual((await pc.local('readThing', {project_id})).run.setup, {slots: {数: [second], 备注: []}, choices: []});

  const again = await pc.local('setThing', {project_id, slots: {数: [third]}});
  assert.deepEqual([asked(again), again.answers], [[[null, true, '不算']], {}], '上次选的当成建议');
  assert.deepEqual((await pc.refused('local', 'runThing', {project_id}, 'blocked')).details, {slots: [], asks: ['约数']});
  assert.equal(pc.versions(), 2);
  await pc.answer(project_id, {约数: '算'});
  await pc.local('runThing', {project_id});
  assert.deepEqual(given.at(-1), {约数: '算'});

  const back = await pc.local('setThing', {project_id, slots: {数: [first]}});
  assert.deepEqual([asked(back), back.answers], [[['不算', false, '算']], {约数: '不算'}], '还是当时给这一份选的');
  const both = await pc.local('setThing', {project_id, slots: {数: [first, third]}});
  assert.deepEqual(asked(both), [[null, true, '算']], '多放一份也要重新问，建议的是最后选的那个');
  assert.deepEqual(asked(await pc.answer(project_id, {约数: '不算'}, both)), [['不算', false, '算']]);
  assert.deepEqual(asked(await pc.local('setThing', {project_id, slots: {数: [third, first]}})), [['不算', false, '算']], '次序换了还是那几份');
  const cleared = await pc.answer(project_id, {约数: null});
  assert.deepEqual([asked(cleared), cleared.answers], [[[null, true, '算']], {}], '去掉的是现在这个，以前的还能当建议');
});

test('新文件还在认的时候，点了旧文件的问题：回答记给旧文件，新文件的要自己答', async t => {
  const gate = Promise.withResolvers<void>();
  let slow = false;
  const {done, calculator} = counted(undefined, async looked => {
    if (slow) await gate.promise;
    return looked;
  });
  const pc = await alone(t, {calculator});
  const project_id = await pc.ready('约3', '旧图.txt');
  const seen = await pc.local('setThing', {project_id}); // 屏幕上还是旧图的问题
  const [fresh] = await pc.bring(project_id, [['新图.txt', '约7']]);
  slow = true;
  const swapped = pc.local('setThing', {project_id, slots: {数: [fresh]}});
  await until(() => done.length === 2);
  const clicked = pc.answer(project_id, {约数: '不算'}, seen);
  await until(() => String(pc.db.prepare('SELECT answers FROM alone_setups').get()!.answers).includes('不算'));
  gate.resolve();
  assert.deepEqual(asked(await swapped), [[null, false, '算']]);
  const after = await clicked;
  assert.deepEqual([after.slots[0].files[0].name, asked(after), after.answers], ['新图.txt', [[null, true, '不算']], {}]);
  assert.deepEqual(done, ['look', 'look'], '新图不用再认一遍');
  assert.deepEqual((await pc.refused('local', 'runThing', {project_id}, 'blocked')).details, {slots: [], asks: ['约数']});

  await pc.answer(project_id, {约数: '算'}, after);
  assert.deepEqual(asked(await pc.answer(project_id, {约数: null}, seen)), [['算', false, '算']], '去掉的是给旧图的，新图的还在');
  const back = await pc.local('setThing', {project_id, ...{slots: shownIn(seen)}});
  assert.deepEqual([asked(back), back.answers], [[[null, true, '算']], {}]);
  await pc.answer(project_id, {约数: '不算'}, back);
  assert.deepEqual((await pc.local('setThing', {project_id, slots: {数: [fresh]}})).answers, {约数: '算'}, '两份各记各的');
});

test('没说是看着哪几份文件答的，不收；原来答的不动', async t => {
  const pc = await alone(t);
  const project_id = await pc.ready('约3');
  await pc.answer(project_id, {约数: '不算'});
  for (const answers of [{约数: '算'}, {约数: null}]) await pc.refused('local', 'setThing', {project_id, answers}, 'invalid');
  await pc.refused('local', 'setThing', {project_id, answers: {约数: '算'}, shown: {数: ['数.txt']}}, 'invalid');
  assert.deepEqual((await pc.local('readThing', {project_id})).answers, {约数: '不算'});
  assert.deepEqual((await pc.answer(project_id, {约数: '算'}, {slots: []})).answers, {约数: '不算'}, '没带上它管的那一格，就不算给现在这份的');
});

test('算法拿掉以后不收回答，以前给各份文件答的都留着', async t => {
  const pc = await alone(t);
  const project_id = await pc.ready('约3', '一.txt');
  const first = await pc.answer(project_id, {约数: '不算'});
  await pc.local('setThing', {project_id, slots: {数: await pc.bring(project_id, [['二.txt', '约5']])}});
  const second = await pc.answer(project_id, {约数: '算'});
  await pc.restart({things: []});
  for (const answers of [{约数: '算'}, {约数: null}]) {
    await pc.refused('local', 'setThing', {project_id, answers, shown: shownIn(second)}, 'blocked');
  }
  assert.deepEqual((await pc.local('readThing', {project_id})).answers, {}, '没有人认，就说不上算不算数');
  await pc.restart();
  assert.deepEqual((await pc.local('readThing', {project_id})).answers, {约数: '算'});
  assert.deepEqual((await pc.local('setThing', {project_id, slots: shownIn(first)})).answers, {约数: '不算'});
});

test('问题和选项里的 ✔ 也换成 √ 再记；选项两头有空格的照样选得上', async t => {
  const value = ' ✔ 墙 ';
  const {given, calculator} = counted(undefined, looked => ({...looked,
    asks: [{id: '图层: ', question: '✔ 是哪个图层？', why: '', options: [{value, label: '☑ 墙'}, {value: '✔ 墙', label: '别的'}], suggested: null}]}));
  const pc = await alone(t, {calculator});
  const project_id = await pc.ready('3');
  const {asks} = await pc.answer(project_id, {'图层: ': value});
  assert.equal(asks[0].answer, value);
  await pc.local('runThing', {project_id});
  assert.deepEqual(given.at(-1), {'图层: ': value}, '算的时候收到的是原样的');
  assert.deepEqual((await pc.local('readThing', {project_id})).run.setup.choices,
    [{id: '图层: ', question: '√ 是哪个图层？', value: ' √ 墙 ', label: '√ 墙'}]);
  pc.screen.saveTo = path.join(pc.outside, '图层.xlsx');
  await pc.local('exportThing', {project_id, version: 1});
  assert.match((await extractFile(pc.screen.saveTo, '图层.xlsx')).pages[1]!.text, /当时选的\t√ 是哪个图层？ √ 墙\n/);
});

test('一个问题管哪几格由这件事说：管的没换就还算数，哪格都不管的一直算数，没说的管所有的格', async t => {
  const pc = await alone(t);
  const project_id = await pc.ready('约3');
  const [note, other] = await pc.bring(project_id, [['备注.txt', '甲'], ['另一份.txt', '约5']]);
  await pc.answer(project_id, {约数: '不算', 没问过的: '甲'});
  const answersWith = async (slots: Record<string, Json>) => (await pc.local('setThing', {project_id, slots})).answers;
  assert.deepEqual(await answersWith({备注: [note]}), {约数: '不算'}, '只管“数”这一格；不认识的管所有的格');
  assert.deepEqual(await answersWith({备注: []}), {约数: '不算', 没问过的: '甲'});

  const {about, ...silent} = double;
  await pc.restart({things: [silent]});
  assert.deepEqual((await pc.local('readThing', {project_id})).answers, {约数: '不算', 没问过的: '甲'}, '重开以后，还没认就分得清');
  assert.deepEqual(await answersWith({备注: [note]}), {});

  await pc.restart({things: [{...double, about: () => ['数', '写错的']}]});
  await pc.answer(project_id, {约数: '不算', 没问过的: '甲'});
  assert.deepEqual(await answersWith({备注: []}), {约数: '不算', 没问过的: '甲'}, '这是以前没放备注时答的');
  assert.deepEqual(await answersWith({备注: [other]}), {}, '说了一个没有的格，当成管所有的格');

  await pc.restart({things: [{...double, about: () => []}]});
  const kept = await pc.local('setThing', {project_id, slots: {数: [other]}});
  assert.deepEqual([asked(kept), kept.answers], [[['不算', false, '算']], {约数: '不算', 没问过的: '甲'}]);
  await pc.local('runThing', {project_id});
  assert.deepEqual((await pc.local('readThing', {project_id})).run.setup.choices.map((item: any) => item.id), ['约数'], '没问的不记');
});

test('新版应用少了一格：原来放在那里的不再算进去，也不记成依据', async t => {
  const pc = await alone(t);
  const project_id = await pc.ready('3');
  const [note] = await pc.bring(project_id, [['备注.txt', '甲']]);
  await pc.local('setThing', {project_id, slots: {备注: [note]}});
  await pc.local('runThing', {project_id});
  const names = async (version: number) => (await pc.call('readResult', {project_id, step_id: 'D1', version})).basis.map((item: any) => item.name);
  assert.deepEqual(await names(1), ['数.txt', '备注.txt']);
  await pc.restart({things: [{...double, slots: [double.slots[0]!]}]});
  await pc.local('runThing', {project_id});
  assert.deepEqual(await names(2), ['数.txt']);
  assert.deepEqual(Object.keys((await pc.local('readThing', {project_id})).run.setup.slots), ['数']);
  pc.screen.saveTo = path.join(pc.outside, '旧的.xlsx');
  await pc.local('exportThing', {project_id, version: 1});
  const about = (await extractFile(pc.screen.saveTo, '旧的.xlsx')).pages[1]!.text;
  assert.match(about, /用的资料\t要翻倍的数：数\.txt（第 1 版）\n.*用的资料\t备注\.txt（第 1 版）/, '那一格叫什么不知道了，只写文件');
});

test('同一格里一份资料只算一次：副本不重复算，两版不能一起放；放在两格里可以', async t => {
  const pc = await alone(t);
  const project_id = await pc.open();
  const copies = await pc.bring(project_id, [['数.txt', '3'], ['数 - 副本.txt', '3']]);
  assert.deepEqual(copies[0], copies[1], '内容一样，认成同一份');
  const put = await pc.local('setThing', {project_id, slots: {数: copies, 备注: copies}});
  assert.deepEqual(put.slots.map((slot: any) => slot.files.length), [1, 1]);
  await pc.local('runThing', {project_id});
  assert.equal((await pc.local('readThing', {project_id})).run.headline, '1 个数，翻倍后一共 6');

  const [renewed] = await pc.bring(project_id, [['数.txt', '10']], '新版');
  for (const files of [[copies[0], renewed], [renewed, copies[0], renewed]]) {
    const {error}: any = await pc.ask('local', 'setThing', {project_id, slots: {数: files}});
    assert.deepEqual([error.code, error.message], ['invalid', '“数.txt”的第 1 版和第 2 版不能一起放，请只留一版。']);
  }
  assert.deepEqual((await pc.local('readThing', {project_id})).slots, [{...put.slots[0], files: [{...put.slots[0].files[0], latest_version: 2}]},
    {...put.slots[1], files: [{...put.slots[1].files[0], latest_version: 2}]}]);
  await pc.local('setThing', {project_id, slots: {数: [renewed]}});
});

test('结论很长：看的时候、导出的表里都是全的，只有标题截短，末尾写 …', async t => {
  const headline = `${'甲'.repeat(97)}一共 1234567`;
  const pc = await alone(t, {calculator: counted(run => ({...run, headline})).calculator});
  const project_id = await pc.ready('3');
  await pc.local('runThing', {project_id});
  const {run} = await pc.local('readThing', {project_id});
  assert.deepEqual([run.headline, run.result.title], [headline, `${'甲'.repeat(97)}一共…`]);
  assert.equal((await pc.call('listAlone'))[0].latest.title, run.result.title);
  pc.screen.saveTo = path.join(pc.outside, '长的.xlsx');
  await pc.local('exportThing', {project_id, version: 1});
  assert.ok((await extractFile(pc.screen.saveTo, '长的.xlsx')).pages[1]!.text.includes(`结论\t${headline}\n`));
});

test('用户表格里抄来的 ✔ 换成 √，照样算得成；结论、表格、要画的图里都换', async t => {
  const pc = await alone(t, {calculator: counted(run => {
    const {cells} = run.result.data.tables.结果.rows[0];
    return {...run, headline: '✅ 齐了', view: {'✓ 甲': ['☑️', 3, null]}, result: {...run.result, questions: ['第 2 行写着 ✔'],
      data: {tables: {结果: {columns: ['原来', '翻倍', '✔'], rows: [{cells: {...cells, 原来: '✔️ 有', '✔': '✓✓'}}]}}}}};
  }).calculator});
  const project_id = await pc.ready('3');
  await pc.local('runThing', {project_id});
  const {run} = await pc.local('readThing', {project_id});
  assert.deepEqual([run.headline, run.view, run.result.title, run.result.questions], ['√ 齐了', {'√ 甲': ['√', 3, null]}, '√ 齐了', ['第 2 行写着 √']]);
  assert.deepEqual(run.result.data.tables.结果, {columns: ['原来', '翻倍', '√'], rows: [{cells: {原来: '√ 有', 翻倍: 6, '√': '√√'}}]});
});

test('放资料的文件夹建不了：说明原因，不留下一件空的', async t => {
  const pc = await alone(t);
  await fs.writeFile(path.join(pc.dataDir, '单独做的'), '占着');
  assert.match((await pc.refused('local', 'openThing', {module_id: 'k-double'}, 'blocked')).message, /文件夹建不了/);
  rmSync(path.join(pc.dataDir, '单独做的'));
  const record = await fs.readFile(path.join(pc.dataDir, 'folders.json'), 'utf8');
  await fs.writeFile(path.join(pc.dataDir, 'folders.json'), '坏了');
  await pc.refused('local', 'openThing', {module_id: 'k-double'}, 'invalid');
  assert.deepEqual(await pc.call('listAlone'), []);
  await fs.writeFile(path.join(pc.dataDir, 'folders.json'), record);
  await pc.open();
  assert.equal((await pc.call('listAlone')).length, 1);
});

test('几个改动一起来，一个都不丢', async t => {
  const pc = await alone(t);
  const project_id = await pc.open();
  const [numbers, note] = await pc.bring(project_id, [['数.txt', '约1'], ['备注.txt', '甲']]);
  await Promise.all([pc.ask('local', 'setThing', {project_id, slots: {数: [numbers]}}),
    pc.ask('local', 'setThing', {project_id, slots: {备注: [note]}}), pc.ask('local', 'setThing', {project_id, answers: {约数: '算'}, shown: {数: [numbers]}})]);
  const now = await pc.local('readThing', {project_id});
  assert.deepEqual([now.slots.map((slot: any) => slot.files.length), now.answers], [[1, 1], {约数: '算'}]);
});

test('算不成的说明原因，不存结果；放进去的文件被改过也说', async t => {
  const pc = await alone(t);
  const project_id = await pc.ready('没了');
  const look = await pc.local('readThing', {project_id});
  assert.equal(look.slots[0].files.length, 1);
  assert.match((await pc.refused('local', 'runThing', {project_id}, 'blocked')).message, /没有算成/);
  await pc.local('setThing', {project_id, slots: {数: await pc.bring(project_id, [['好.txt', '5']])}});
  const file = path.join(pc.dataDir, '单独做的', project_id.slice(0, 8), '项目资料', '好.txt');
  await fs.writeFile(file, '被改过');
  assert.match((await pc.refused('local', 'runThing', {project_id}, 'changed')).message, /被改过/);
  assert.equal(pc.versions(), 0);
});

test('导出：取消了什么都不做；目标正被 Excel 打开的说明原因；名字里不能用的字符换掉', async t => {
  const pc = await alone(t);
  const project_id = await pc.ready('3');
  await pc.local('runThing', {project_id});
  await pc.write('renameAlone', {project_id, name: '甲/乙: "丙"?'});
  assert.deepEqual(await pc.local('exportThing', {project_id, version: 1}), {name: null});
  assert.deepEqual(pc.screen.suggested, ['翻一倍-甲_乙_ _丙__-第1版.xlsx']);

  const target = path.join(pc.outside, '原来的.xlsx');
  await fs.writeFile(target, '原来的');
  pc.screen.saveTo = target;
  const rename = t.mock.method(fs, 'rename', async () => { throw Object.assign(new Error('占着'), {code: 'EBUSY'}); });
  const busy: any = await pc.ask('local', 'exportThing', {project_id, version: 1});
  rename.mock.restore();
  assert.deepEqual(busy.error.code, 'blocked');
  assert.match(busy.error.message, /可能正在 Excel 里打开着/);
  assert.equal(await fs.readFile(target, 'utf8'), '原来的');
  assert.deepEqual(pc.screen.shown, []);
  await pc.local('exportThing', {project_id, version: 1});
  assert.match((await extractFile(target, '原来的.xlsx')).pages[0]!.text, /3\.00\t6\.00/);
});

test('应用自己的文件夹没了：再打开时补上，结果还在，缺的文件说明白', async t => {
  const pc = await alone(t);
  const project_id = await pc.ready('3');
  await pc.local('runThing', {project_id});
  const folder = path.join(pc.dataDir, '单独做的', project_id.slice(0, 8));
  rmSync(folder, {recursive: true});
  assert.equal((await pc.local('readThing', {project_id})).run.headline, '1 个数，翻倍后一共 6');
  assert.ok(existsSync(path.join(folder, '项目资料')));
  assert.match((await pc.refused('local', 'runThing', {project_id}, 'not_found')).message, /重新导入/);
  const [back] = await pc.bring(project_id, [['数.txt', '3']]);
  assert.equal(back.version, 1);
  assert.deepEqual(await pc.local('runThing', {project_id}), {version: 2});
});

test('还没接入的、不能单独做的，开不了；项目和资料库不当成单独做的一件事', async t => {
  const pc = await alone(t);
  for (const module_id of ['没有', 'k-test', 'k-shelf']) {
    assert.match((await pc.refused('local', 'openThing', {module_id}, 'blocked')).message, /还没接入/);
  }
  for (const method of ['readThing', 'setThing', 'runThing', 'exportThing']) {
    await pc.refused('local', method, {project_id: pc.project_id, ...method === 'exportThing' ? {version: 1} : {}}, 'invalid');
    await pc.refused('local', method, {project_id: '没有', ...method === 'exportThing' ? {version: 1} : {}}, 'not_found');
  }
  assert.deepEqual(await pc.call('listAlone'), []);
  await pc.restart({things: []});
  await pc.refused('local', 'openThing', {module_id: 'k-double'}, 'blocked');
});

test('算法拿掉以后，以前算的还能看，只是不能再算、不能导出；GPT 做的事不在这里算', async t => {
  const pc = await alone(t);
  const project_id = await pc.ready('3');
  await pc.local('runThing', {project_id});
  const minutes = await pc.local('openThing', {module_id: 'k-minutes'});
  assert.deepEqual(minutes.slots, []);
  await pc.refused('local', 'runThing', {project_id: minutes.project_id}, 'blocked');
  await pc.restart({things: []});
  const old = await pc.local('readThing', {project_id});
  assert.deepEqual([old.slots, old.run.headline], [[], '1 个数，翻倍后一共 6']);
  await pc.refused('local', 'runThing', {project_id}, 'blocked');
  await pc.refused('local', 'exportThing', {project_id, version: 1}, 'blocked');
});

test('人改过的一版也能看，只是没有图；不能当成算出来的导出', async t => {
  const pc = await alone(t);
  const project_id = await pc.ready('3');
  await pc.local('runThing', {project_id});
  const {run} = await pc.local('readThing', {project_id});
  await pc.write('saveUserResult', {project_id, step_id: 'D1', expected_version: 1, origin: 'user', result: {...run.result, title: '人改过的'}});
  const edited = await pc.local('readThing', {project_id});
  assert.deepEqual([edited.run.version, edited.run.headline, edited.run.engine, edited.run.view], [2, '人改过的', null, null]);
  assert.match((await pc.refused('local', 'exportThing', {project_id, version: 2}, 'blocked')).message, /不是软件算出来的/);
  assert.deepEqual(await pc.local('runThing', {project_id}), {version: 3});
});

// about 说到的、却没有的格。问题的编号只有认了才知道，这里拿它写法里出现的每段文字去问一遍；
// 编号写在别处的（例如另外一张对照表），这样查不到，由那件事自己的测试来查
function missingSlots({about, slots}: Thing<any, any>): string[] {
  const words = [...String(about).matchAll(/(['"`])(.*?)\1/g)].map(([, , word]) => word!);
  const named = [...words, '没有这个问题'].flatMap(ask => about?.(ask) ?? []);
  return named.filter(id => !slots.some(slot => slot.id === id));
}

// ── 十个板块有什么 ──────────────────────────────────

test('十个板块照定稿的次序；有模块、会算的才算接入，不手写', async t => {
  assert.deepEqual(CATALOG.map(item => item.board), BOARDS);
  const names = (board: string) => CATALOG.find(item => item.board === board)!.things.map(item => item.name);
  assert.deepEqual(names('校审'), ['核对面积', '图纸目录', '批注汇总', '查引用', '查规范', '看造价', '碳排放', '两版对比', '对任务书']);
  assert.deepEqual(names('项目'), []);

  const areaCheck = {...double, module_id: 'area-check'};
  const modules = loadModules({moduleRoots: [own, path.join(fixtures, 'modules')], skillRoots: [skillRoot]});
  const pc = await computer(t, {modules, things: [areaCheck]});
  const boards = await pc.local('listThings');
  assert.deepEqual(boards.map((item: any) => [item.board, item.name]), CATALOG.map(({board, name}) => [board, name]));
  const all = boards.flatMap((item: any) => item.things);
  assert.equal(all.length, CATALOG.flatMap(item => item.things).length);
  assert.deepEqual(all.filter((item: any) => item.ready), [{name: '核对面积', icon: 'ruler', note: '图纸和任务书逐项比', module_id: 'area-check',
    ready: true, gives: '对不上的房间，差多少', by: '本机', slots: double.slots}]);
  const funds = all.find((item: any) => item.name === '资金测算');
  assert.deepEqual([funds.ready, funds.module_id, funds.slots], [false, 'city-funds', []], '有模块，还不会算');
  assert.deepEqual(await pc.local('listThings', {board: '校审'}), [boards.find((item: any) => item.board === '校审')]);
  await pc.refused('local', 'listThings', {board: '没有'}, 'invalid');
});

test('about 里写错的格查得出来', () => {
  assert.deepEqual(missingSlots(double), []);
  assert.deepEqual(missingSlots({...double, about: undefined}), []);
  assert.deepEqual(missingSlots({...double, about: ask => ask === '约数' ? ['数', '书'] : undefined}), ['书']);
  assert.deepEqual(missingSlots({...double, about: ask => ask.startsWith('房间:') ? ['备住'] : ['数']}).filter(id => id !== '数'), ['备住']);
});

test('目录、模块和会算的事对得上', () => {
  const modules = new Map(ownModules.list().map(item => [item.id, item]));
  for (const {board, things} of CATALOG) {
    for (const {name, module_id} of things) {
      if (module_id === null) continue;
      const module = modules.get(module_id);
      if (!module) continue; // 模块还没写，界面上是还没接入
      assert.deepEqual([module.name, module.alone], [name, true]);
      assert.ok(ownModules.resolve(module_id, null).chapters.every(chapter => chapter.board === board), name);
    }
  }
  const listed = CATALOG.flatMap(item => item.things).map(item => item.module_id);
  for (const thing of THINGS) {
    const {module_id, engine, slots} = thing;
    assert.deepEqual(missingSlots(thing), [], `${module_id} 的 about 说了没有的格`);
    assert.ok(listed.includes(module_id), module_id);
    assert.deepEqual(modules.get(module_id)?.engines, ['本机']);
    assert.ok(engine.name && engine.version);
    assert.ok(slots.some(slot => slot.required));
    for (const {extensions} of slots) assert.ok(extensions.every(ext => /^\.[a-z0-9]+$/.test(ext)));
  }
  assert.equal(new Set(THINGS.map(item => item.module_id)).size, THINGS.length);
});
