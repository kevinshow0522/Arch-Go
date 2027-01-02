// 窄通道：窗口能叫什么，带回来什么
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
import {gatherChanges, openChannel} from '../../src/app/channel.ts';
import type {Change} from '../../src/app/channel.ts';
import {LoginError} from '../../src/app/openai-auth.ts';
import {ApiError} from '../../src/core/errors.ts';
import {METHODS} from '../../src/core/service.ts';
import {aloneModules} from '../helpers.ts';
import {computer} from './computer.ts';

// 用户方法里，窗口特意用不了的
const KEPT_BACK = ['openRunToken', 'registerMaterial', 'setMaterialPages', 'listAllProjects',
  'startAlone', 'ensureLibrary', 'saveSetup', 'readSetup', 'saveComputed'];

test('界面能调用户方法；调 gpt. 开头的、openRunToken、名单外的本机方法，都被拒绝', async t => {
  const pc = await computer(t);
  const {project_id} = pc;
  assert.deepEqual((await pc.call('listProjects')).map((item: any) => item.name), ['测试项目']);
  const made = await pc.write('createProject', {name: '第二个', module_id: 'k-test', type_id: null});
  assert.equal((await pc.call('getProject', {project_id: made.project_id})).name, '第二个');

  await pc.write('authorizeWork', {project_id, step_ids: ['T1'], material_ids: [], waived: []});
  const {run_id} = await pc.write('startRun', {project_id, step_id: 'T1'});
  await pc.refused('call', 'openRunToken', {run_id}, 'forbidden');
  const before = pc.db.prepare('SELECT token_no FROM runs').all();
  for (const method of METHODS.values()) {
    if (method.who === 'user' && !KEPT_BACK.includes(method.name)) continue;
    await pc.refused('call', method.name, {run_id}, 'forbidden');
  }
  for (const method of ['没有的方法', 'createUser', 'renameUser', 'issueUserCredential', 'listUsers', 'recordRead', 'constructor', '__proto__', '']) {
    await pc.refused('call', method, {}, 'forbidden');
  }
  for (const method of ['listProjects', 'openSample', 'start', 'close', 'client', 'track', 'session', 'constructor', '__proto__', 'toString', '']) {
    await pc.refused('local', method, {}, 'forbidden');
  }
  for (const [kind, method] of [['别的', 'listProjects'], [undefined, 'getSettings'], ['call', ['listProjects']], ['local', {}], ['local', null]]) {
    const reply = await pc.channel.answer(true, kind, method, {});
    assert.deepEqual(reply.ok ? '做了' : reply.error.code, 'forbidden');
  }
  assert.deepEqual(pc.db.prepare('SELECT token_no FROM runs').all(), before);
});

test('每个用户方法都定过窗口能不能用；能写的，做成以后告诉窗口哪里变了', async t => {
  const pc = await computer(t);
  for (const method of METHODS.values()) {
    if (method.who !== 'user' || KEPT_BACK.includes(method.name)) continue;
    const reply = await pc.ask('call', method.name, {填错: true}); // 到了项目服务，才会说填的不对
    assert.ok(!reply.ok || method.input.safeParse({填错: true}).success, method.name);
    if (!reply.ok) assert.equal(reply.error.code, 'invalid', `新加的方法 ${method.name}：写进 channel.ts 的名单，或者写进这里的 KEPT_BACK`);
  }
  const {project_id} = pc;
  const member = pc.users.outsider;
  await sleep(250);
  pc.told.length = 0;
  await pc.write('setMember', {project_id, user_id: member, role: '只读'});
  assert.deepEqual(pc.told, [{project_id, what: '项目'}]);
  await pc.call('getProject', {project_id});
  await pc.refused('call', 'setMember', {request_id: randomUUID(), project_id, user_id: randomUUID(), role: '只读'}, 'not_found');
  await sleep(250);
  assert.equal(pc.told.length, 1, '只是看、没做成的，不用告诉');
});

test('返回值和报错里没有凭证、令牌、堆栈和本机绝对路径（选文件夹的结果除外）', async t => {
  const pc = await computer(t, {modules: aloneModules});
  const {project_id, screen, reader} = pc;
  // 每个本机方法都叫到，有做成的，也有做不成的
  const done = new Set<string>();
  const ask = (method: string, input: any = {}) => {
    done.add(method);
    return pc.ask('local', method, input);
  };
  const files = [pc.source('规划条件.pdf', '停车不少于 300 个'), pc.source('坏的.pdf', '坏'), pc.source('照片.png', ''), pc.source('图.dwg', '图')];
  await ask('getSettings');
  await ask('setUp', {name: '别人', notice_seen: true});
  await ask('saveSettings', {name: '周宁'});
  screen.files = files;
  const picked: any = await ask('chooseFiles', {what: '文件'});
  const preview: any = await ask('previewImport', {project_id, files: picked.value.files.map((file: any) => file.id)});
  assert.equal(preview.value.files.length, 4);
  const imported: any = await ask('runImport', {project_id, files: preview.value.files.map(({id}: any) => ({id}))});
  assert.deepEqual(imported.value.map((item: any) => item.result), ['已导入', '已导入', '已导入', '已导入']);
  await ask('previewImport', {project_id, files: pc.drop(...files, pc.folder, path.join(pc.outside, '没有的.pdf'), pc.outside)});
  await ask('previewImport', {project_id, files});
  await ask('previewImport', {project_id, files: ['不是位置']});
  await ask('runImport', {project_id, files: [{id: '没有的'}]});
  await ask('unfinishedImports');
  await ask('resumeImport', {project_id, go_on: true});
  await pc.allRead();
  const {files: [{material_id}]}: any = (await ask('readState', {project_id}) as any).value;
  const one = {project_id, material_id, version: 1};
  await ask('searchPages', {project_id, query: '停车'});
  await ask('readPages', {...one, from: 1, to: 2});
  await ask('pageImage', {...one, page: 1});
  await ask('openOriginal', one);
  screen.canOpen = false;
  await ask('openOriginal', one);
  for (const method of ['loginState', 'login', 'logout', 'folderState', 'bindFolder', 'readPages']) await ask(method, {project_id});
  await ask('bindFolder', {project_id, folder: path.join(pc.dir, '没有的文件夹')});
  await ask('bindFolder', {project_id, folder: await pc.pick(path.join(pc.dir, '也没有的'))});
  await ask('bindFolder', {project_id, folder: '不完整'});
  await ask('folderState', {project_id});

  // 单独做一件事，从开始到导出
  const thing: any = (await ask('openThing', {module_id: 'k-double'}) as any).value;
  const own = {project_id: thing.project_id};
  const put: any = await ask('previewImport', {...own, files: pc.drop(pc.source('数.txt', '3\n约4'), pc.source('坏数.txt', '报错带位置'))});
  const [good, bad]: any = (await ask('runImport', {...own, files: put.value.files.map(({id}: any) => ({id}))}) as any).value.map((item: any) => item.material);
  await ask('listThings');
  await ask('setThing', {...own, slots: {数: [bad]}});
  await ask('runThing', own);
  await ask('setThing', {...own, slots: {数: [good]}, answers: {约数: '算'}, shown: {数: [good]}});
  assert.deepEqual((await ask('runThing', own) as any).value, {version: 1});
  await ask('stopThing', own);
  await ask('readThing', own);
  screen.saveTo = path.join(pc.dir, '没有的文件夹', '导出.xlsx');
  await ask('exportThing', {...own, version: 1});
  screen.saveTo = path.join(pc.outside, '导出.xlsx');
  assert.deepEqual((await ask('exportThing', {...own, version: 1}) as any).value, {name: '导出.xlsx'});
  for (const method of ['listAlone', 'readComputed', 'readResult', 'getStepHistory']) await pc.ask('call', method, {...own, step_id: 'D1', version: 1});

  // 意外的错：原文里有位置、令牌和资料内容
  const strange = () => Object.assign(new TypeError(`读 ${pc.folder}/规划条件.pdf 出错 access-secret 报错里的原文`), {path: pc.folder});
  reader.render = async () => { throw strange(); };
  await pc.refused('local', 'pageImage', {...one, page: 1}, 'invalid');
  pc.account.login = async () => { throw strange(); };
  await pc.refused('local', 'login', {}, 'invalid');
  pc.account.login = async () => { throw new LoginError('no_plan'); };
  assert.equal((await pc.refused('local', 'login', {}, 'no_plan')).details, null);
  assert.ok(pc.logged.some(line => line.startsWith('pageImage ')), '意外的错要记下来');

  for (const method of ['listProjects', 'listModules', 'nothing']) await pc.ask('call', method, {});
  for (const method of ['getProject', 'listMaterials', 'getProgress', 'listActivity', 'listPeople', 'getMainline']) await pc.ask('call', method, {project_id});
  rmSync(pc.folder, {recursive: true});
  await ask('folderState', {project_id});
  await ask('openOriginal', one);
  await ask('previewImport', {project_id, files: pc.drop(...files)});
  const LOCAL = ['getSettings', 'setUp', 'saveSettings', 'chooseFolder', 'bindFolder', 'folderState', 'chooseFiles', 'previewImport', 'runImport',
    'unfinishedImports', 'resumeImport', 'readState', 'searchPages', 'readPages', 'pageImage', 'openOriginal', 'loginState', 'login', 'logout',
    'listThings', 'openThing', 'setThing', 'runThing', 'stopThing', 'readThing', 'exportThing'];
  assert.deepEqual(LOCAL.filter(method => !done.has(method)), ['chooseFolder']);

  const shown = pc.answers.join('\n');
  assert.equal(pc.tokens.length, 1);
  const inside = (text: string) => JSON.stringify(text).slice(1, -1); // 在 JSON 里的写法，Windows 的 \ 是两个
  for (const secret of [...pc.tokens, 'access-secret', pc.dir, tmpdir(), import.meta.dirname, 'node:', '    at ', '报错里的原文']) {
    assert.ok(!shown.includes(inside(secret)), `带出了 ${secret}`);
  }
  assert.doesNotMatch(shown, /\.(ts|js):\d+/);
  const local = pc.answers.filter(answer => !answer.includes('rel_path')).join('\n'); // listMaterials 里有哈希，别的都不该有
  assert.doesNotMatch(local, /[0-9a-f]{64}/);

  screen.folder = pc.folder;
  assert.deepEqual(await pc.local('chooseFolder'), {folder: pc.folder});
});

test('不是应用主窗口发来的请求，不理', async t => {
  const pc = await computer(t);
  const before = pc.db.prepare('SELECT count(*) AS n FROM projects').get()!.n;
  const input = {request_id: randomUUID(), name: '别处来的', module_id: 'k-test', type_id: null};
  const reply = await pc.channel.answer(false, 'call', 'createProject', input);
  assert.deepEqual(reply, {ok: false, error: {code: 'forbidden', message: '窗口里不能做这个操作。', details: null}});
  assert.equal((await pc.channel.answer(false, 'local', 'getSettings', {})).ok, false);
  assert.equal(pc.db.prepare('SELECT count(*) AS n FROM projects').get()!.n, before);
});

test('应用没有打开成功：问什么都说原因；开始关了：不再接新的', async t => {
  const pc = await computer(t);
  const broken = openChannel({host: () => { throw new ApiError('invalid', '项目库打不开。'); }, changed() {}, log: {note() {}, error() {}}});
  for (const [kind, method] of [['call', 'listProjects'], ['local', 'getSettings']]) {
    assert.deepEqual(await broken.answer(true, kind, method, {}), {ok: false, error: {code: 'invalid', message: '项目库打不开。', details: null}});
  }
  pc.channel.close();
  assert.match((await pc.refused('call', 'listProjects', {}, 'blocked')).message, /正在关闭/);
  assert.match((await pc.refused('local', 'getSettings', {}, 'blocked')).message, /正在关闭/);
});

test('变化：第一次马上告诉，接着的合在一起；停了以后不再说', async () => {
  const told: string[] = [];
  const changes = gatherChanges(({project_id, what}: Change) => { told.push(`${what} ${project_id}`); });
  changes.add({project_id: 'a', what: '资料'});
  assert.deepEqual(told, ['资料 a']);
  for (let i = 0; i < 300; i++) for (const project_id of ['a', 'b', null]) changes.add({project_id, what: '资料'});
  changes.add({project_id: 'a', what: '项目'});
  assert.equal(told.length, 1);
  await sleep(300);
  assert.deepEqual(told.slice(1), ['资料 a', '资料 b', '资料 null', '项目 a']);
  await sleep(300);
  changes.add({project_id: 'c', what: '登录'});
  assert.equal(told.at(-1), '登录 c', '隔了一会儿，又马上告诉');
  changes.add({project_id: 'd', what: '登录'});
  changes.stop();
  await sleep(300);
  assert.equal(told.at(-1), '登录 c');
});
