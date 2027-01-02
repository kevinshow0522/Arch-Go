// 本机方法：第一次打开、导入、看资料、关应用
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
import type {Extraction} from '../../src/local/extract/index.ts';
import {openSettings} from '../../src/app/settings.ts';
import {openUnfinished} from '../../src/local/unfinished.ts';
import {send, stillOpen, tempDir, throws} from '../helpers.ts';
import {hash, readContent, until} from '../local/desk.ts';
import {computer} from './computer.ts';

test('第一次打开：写了名字、看过说明才能用别的；设置只记三样', async t => {
  const pc = await computer(t, {ready: false});
  const {project_id} = pc;
  assert.deepEqual(await pc.local('getSettings'), {ready: false, name: '赵甲'}, '以前写过的名字先填上');
  assert.equal((await pc.local('loginState')).status, '已登录');
  for (const method of ['readState', 'folderState', 'chooseFiles', 'chooseFolder', 'saveSettings']) {
    assert.match((await pc.refused('local', method, {project_id, name: '赵甲'}, 'blocked')).message, /先写下你的名字/);
  }
  await pc.refused('call', 'listProjects', {}, 'blocked');
  assert.match((await pc.refused('local', 'setUp', {name: '赵甲', notice_seen: false}, 'invalid')).message, /先看过.*OpenAI/);
  await pc.refused('local', 'setUp', {name: '赵甲'}, 'invalid');
  await pc.refused('local', 'setUp', {name: '  ', notice_seen: true}, 'invalid');
  assert.match((await pc.refused('local', 'setUp', {name: '赵'.repeat(41), notice_seen: true}, 'invalid')).message, /40 个字/);
  assert.equal(existsSync(path.join(pc.dataDir, 'settings.json')), false);

  const people = pc.service.listUsers().length;
  await Promise.all([pc.local('setUp', {name: '赵甲', notice_seen: true}), pc.local('setUp', {name: '赵甲', notice_seen: true})]);
  assert.deepEqual(await pc.local('getSettings'), {ready: true, name: '赵甲'});
  assert.equal((await pc.call('listProjects')).length, 1, '设置丢了，还是原来的人，看得到原来的项目');
  assert.equal(pc.service.listUsers().length, people);
  assert.deepEqual(JSON.parse(readFileSync(path.join(pc.dataDir, 'settings.json'), 'utf8')), {user_id: pc.users.owner, notice_seen: true, window: null});
});

test('改名字：还是同一个人；名字是空的不行', async t => {
  const pc = await computer(t);
  await pc.local('saveSettings', {name: '周宁'});
  assert.deepEqual(await pc.local('getSettings'), {ready: true, name: '周宁'});
  assert.deepEqual(pc.service.listUsers()[0], {id: pc.users.owner, name: '周宁'});
  assert.ok(pc.told.some(({what}) => what === '项目'));
  await pc.refused('local', 'saveSettings', {name: ' '}, 'invalid');
  await pc.refused('local', 'saveSettings', {name: '周宁', user_id: pc.users.member}, 'invalid');
});

test('设置没有、坏了才当没有；一时读不出来的，不当没有，也不拿空的盖掉', async t => {
  const {dir} = tempDir(t);
  const file = path.join(dir, 'settings.json');
  const EMPTY = {user_id: null, notice_seen: false, window: null};
  const saved = {user_id: '甲', notice_seen: true, window: {width: 1000, height: 700}};
  assert.deepEqual(openSettings(dir).read(), EMPTY);
  for (const bad of ['', '{', '[]', '{"user_id": 3, "notice_seen": true, "window": null}']) {
    writeFileSync(file, bad);
    assert.deepEqual(openSettings(dir).read(), EMPTY);
  }
  const settings = openSettings(dir);
  settings.write(saved);
  assert.deepEqual(openSettings(dir).read(), saved);

  // 一直读不出来：用文件夹占着这个名字来代替
  const aside = path.join(dir, '挪开的');
  const block = () => {
    renameSync(file, aside);
    mkdirSync(file);
  };
  const free = () => {
    rmdirSync(file);
    renameSync(aside, file);
  };
  block();
  const locked = openSettings(dir);
  assert.match(throws(() => locked.read(), 'invalid').message, /设置现在读不出来/);
  throws(() => locked.write({window: null}), 'invalid');
  assert.match(throws(() => settings.write({notice_seen: false}), 'invalid').message, /没有存下来/);
  assert.deepEqual(settings.read(), saved, '以前读到的还能用，没存下的不算');
  assert.ok(!readdirSync(dir).some(name => name.endsWith('.tmp')));
  free();
  locked.write({window: {width: 1200, height: 800}});
  assert.deepEqual(openSettings(dir).read(), {...saved, window: {width: 1200, height: 800}});

  // 过一会儿就好了：等得到
  block();
  const later = spawn(process.execPath, ['-e', `setTimeout(() => {fs.rmdirSync(${JSON.stringify(file)}); fs.renameSync(${JSON.stringify(aside)}, ${JSON.stringify(file)})}, 50)`]);
  const gone = once(later, 'exit');
  await once(later, 'spawn');
  assert.equal(openSettings(dir).read().user_id, '甲');
  await gone;
});

test('导入：选文件、看核对表、再导入；同名的要先选；核对表旧了要重来', async t => {
  const pc = await computer(t);
  const {project_id, screen} = pc;
  screen.files = [pc.source('说明.docx', '甲', '甲方'), pc.source('规划条件.pdf', '条件', '甲方')];
  const {files: picked} = await pc.local('chooseFiles', {what: '文件'});
  assert.deepEqual(picked.map((file: any) => file.name), ['说明.docx', '规划条件.pdf']);
  const first = await pc.local('previewImport', {project_id, files: picked.map((file: any) => file.id)});
  assert.deepEqual(first.files.map((file: any) => [file.name, file.kind, file.from, 'path' in file]),
    [['说明.docx', '新的', '甲方', false], ['规划条件.pdf', '新的', '甲方', false]]);
  const results = await pc.local('runImport', {project_id, files: first.files.map(({id}: any) => ({id}))});
  const materials = (await pc.call('listMaterials', {project_id})).map(({material_id, version}: any) => ({material_id, version}));
  assert.deepEqual(results, first.files.map(({id, name}: any, i: number) => ({id, name, result: '已导入', reason: null, material: materials[i]})));

  const second = await pc.local('previewImport', {project_id, files: pc.drop(pc.source('说明.docx', '乙', '乙方'))});
  const [{id, kind, other_name}] = second.files;
  assert.equal(kind, '同名');
  assert.deepEqual((await pc.refused('local', 'runImport', {project_id, files: [{id}]}, 'invalid')).details, {id});
  assert.match((await pc.refused('local', 'runImport', {project_id, files: [{id: first.files[0].id}]}, 'changed')).message, /重新选/);
  const [done] = await pc.local('runImport', {project_id, files: [{id, as: '另一份'}]});
  assert.deepEqual([done.name, done.result], [other_name, '已导入']);
  assert.deepEqual(pc.files(), ['规划条件.pdf', '说明.docx', '说明（乙方）.docx'].sort());
});

test('一批正在导入时核对另一批：两个文件夹里各有一份“说明.docx”，不会悄悄合成一份的两版', async t => {
  const pc = await computer(t);
  const {project_id} = pc;
  const many = Array.from({length: 60}, (_, i) => pc.source(`${i}.txt`, `内容 ${i}`, '甲方'));
  const first = await pc.local('previewImport', {project_id, files: pc.drop(...many, pc.source('说明.docx', '甲方的', '甲方'))});
  const running = pc.local('runImport', {project_id, files: first.files.map(({id}: any) => ({id}))});
  const {files: [{id, kind}]} = await pc.local('previewImport', {project_id, files: pc.drop(pc.source('说明.docx', '乙方的', '乙方'))});
  assert.equal(kind, '新的', '这时甲方的还没有登记');
  const [result] = await pc.local('runImport', {project_id, files: [{id}]});
  assert.ok((await running).every((item: any) => item.result === '已导入'));
  assert.deepEqual([result.name, result.result], ['说明.docx', '没导入']);
  assert.match(result.reason, /又有了同名的“说明\.docx”。请重新选/);
  const materials = (await pc.call('listMaterials', {project_id})).filter((item: any) => item.name.startsWith('说明'));
  assert.deepEqual(materials.map((item: any) => [item.name, item.version]), [['说明.docx', 1]]);
});

test('“已有”里有 repair 的能再导入：丢了的补回来，后缀写错的按新的再读', async t => {
  const pc = await computer(t);
  const {project_id} = pc;
  const lost = pc.source('规划条件.pdf', '条件');
  const wrong = pc.source('说明.dwg', '改过后缀的');
  await pc.bring(lost, wrong);
  await pc.allRead();
  const {files: none} = await pc.local('previewImport', {project_id, files: pc.drop(lost)});
  assert.deepEqual([none[0].kind, none[0].repair], ['已有', null]);

  rmSync(path.join(pc.materials, '规划条件.pdf'));
  const {files} = await pc.local('previewImport', {project_id, files: pc.drop(lost, pc.source('说明.pdf', '改过后缀的'))});
  assert.deepEqual(files.map((file: any) => file.kind), ['已有', '已有']);
  assert.match(files[0].repair, /补回来/);
  assert.match(files[1].repair, /再读一次/);
  const results = await pc.local('runImport', {project_id, files: [{id: files[0].id, as: '另一份'}, {id: files[1].id}]});
  assert.deepEqual(results.map((item: any) => item.result), ['已有', '已有']);
  assert.ok(existsSync(path.join(pc.materials, '规划条件.pdf')));
  const state = await pc.allRead();
  assert.deepEqual(state.files.map((file: any) => file.state.state), ['已读', '已读']);
});

test('项目文件夹不在：说明原因，不能导入，不建新文件夹；接上以后没读的接着读', async t => {
  const pc = await computer(t);
  const {project_id, folder} = pc;
  const file = pc.source('规划条件.pdf', '条件');
  assert.deepEqual(await pc.local('folderState', {project_id}), {usable: true, reason: null});
  const {files: [{id}]} = await pc.local('previewImport', {project_id, files: pc.drop(file)});
  const away = `${folder}-拔掉了`;
  renameSync(folder, away);

  const state = await pc.local('folderState', {project_id});
  assert.equal(state.usable, false);
  assert.match(state.reason, /移动硬盘/);
  await pc.refused('local', 'previewImport', {project_id, files: pc.drop(file)}, 'not_found');
  await pc.refused('local', 'runImport', {project_id, files: [{id}]}, 'not_found');
  await pc.refused('local', 'bindFolder', {project_id, folder: await pc.pick(folder)}, 'not_found');
  assert.equal(existsSync(folder), false);

  // 别处已经登记、这台电脑还没读的一份
  writeFileSync(path.join(away, '项目资料', '规划条件.pdf'), '条件');
  await send(pc.owner, 'registerMaterial', {project_id, name: '规划条件.pdf', rel_path: '项目资料/规划条件.pdf', sha256: hash('条件'), size: 6});
  renameSync(away, folder);
  await pc.local('folderState', {project_id});
  assert.equal((await pc.allRead()).files[0].state.state, '已读');
});

test('换项目文件夹：不在项目里的不行；换好以后没读的接着读', async t => {
  const pc = await computer(t);
  const made = await pc.write('createProject', {name: '第二个', module_id: 'k-test', type_id: null});
  assert.match((await pc.local('folderState', {project_id: made.project_id})).reason, /还没有选/);
  await pc.refused('local', 'bindFolder', {project_id: made.project_id, folder: await pc.pick(pc.folder)}, 'blocked');
  const folder = path.join(pc.dir, '第二个项目');
  mkdirSync(folder);
  await pc.refused('local', 'bindFolder', {project_id: '没有的', folder: await pc.pick(folder)}, 'not_found');
  await pc.refused('local', 'folderState', {project_id: '没有的'}, 'not_found');
  assert.deepEqual(readdirSync(folder), []);
  await pc.local('bindFolder', {project_id: made.project_id, folder});
  assert.deepEqual(await pc.local('folderState', {project_id: made.project_id}), {usable: true, reason: null});
});

test('只认用户真的选过、拖过的：编出来的位置和文件夹都不行', async t => {
  const pc = await computer(t);
  const {project_id, screen} = pc;
  const secret = pc.source('没有选过.txt', '不该看到的');
  screen.files = [pc.source('选过的.txt', '选过的')];
  const {files: [{id}]} = await pc.local('chooseFiles', {what: '文件'});
  for (const file of [secret, pc.outside, screen.files[0]!, '\\\\别的电脑\\共享\\a.txt', '没有选过.txt', '选中-99', '拖入-1']) {
    assert.match((await pc.refused('local', 'previewImport', {project_id, files: [id, file]}, 'invalid')).message, /重新选一次/);
  }
  // 拖进来的不是本机上的文件，就没有位置
  for (const [odd, place] of [['空的', ''], ['半截', 'a.txt'], ['不是字', 3], [4, secret]] as [any, any][]) {
    pc.host.dropped(odd, place);
    await pc.refused('local', 'previewImport', {project_id, files: [String(odd)]}, 'invalid');
  }
  assert.equal((await pc.local('previewImport', {project_id, files: [id, ...pc.drop(secret)]})).files.length, 2);

  const made = await pc.write('createProject', {name: '第二个', module_id: 'k-test', type_id: null});
  const folder = path.join(pc.dir, '没有选过的文件夹');
  mkdirSync(folder);
  await pc.pick(pc.outside);
  for (const place of [folder, `${pc.outside}/../没有选过的文件夹`, '\\\\别的电脑\\共享']) {
    assert.match((await pc.refused('local', 'bindFolder', {project_id: made.project_id, folder: place}, 'invalid')).message, /选一次/);
  }
  assert.deepEqual(readdirSync(folder), []);
  await pc.local('bindFolder', {project_id: made.project_id, folder: await pc.pick(folder)});
  assert.equal(readdirSync(folder).length, 3);
});

test('读的进度、搜索和按页看：用资料编号和第几版，没搜到的说明原因', async t => {
  const pc = await computer(t);
  const {project_id, reader} = pc;
  const hold = Promise.withResolvers<void>();
  const slow = async (file: string, name: string): Promise<Extraction> => {
    if (name === '慢的.txt') await hold.promise;
    return readContent(file, name);
  };
  reader.extracting = slow;
  await pc.bring(pc.source('规划条件.pdf', '用地面积\f公共停车不少于 300 个'), pc.source('照片.png', ''), pc.source('图.dwg', '停车'),
    pc.source('慢的.txt', '停车费'));
  await until(() => reader.read.includes('慢的.txt'));
  const midway = await pc.local('readState', {project_id});
  assert.deepEqual([midway.waiting, midway.current, midway.stopped], [1, '慢的.txt', null]);
  assert.deepEqual(midway.files.map((file: any) => file.state?.state ?? null), ['已读', '扫描件', '未读', null]);

  const found = await pc.local('searchPages', {project_id, query: '停车'});
  const [{material_id, ...hit}] = found.hits;
  assert.deepEqual(hit, {version: 1, name: '规划条件.pdf', page: 2, label: '第 2 页', snippet: '公共停车不少于 300 个', marks: [[2, 4]]});
  assert.deepEqual(found.not_searched.map((file: any) => [file.name, file.reason]),
    [['照片.png', '是图片，搜不到文字'], ['图.dwg', '应用不会读这种文件'], ['慢的.txt', '还没有读完']]);
  hold.resolve();
  await pc.allRead();
  const again = await pc.local('searchPages', {project_id, query: '停车'});
  assert.deepEqual(again.hits.map((item: any) => item.name), ['规划条件.pdf', '慢的.txt']);
  assert.deepEqual((await pc.local('searchPages', {project_id, query: '停车', material_ids: [material_id]})).hits.length, 1);

  const shown = await pc.local('readPages', {project_id, material_id, version: 1, from: 1, to: 5});
  assert.deepEqual(shown, {material_id, version: 1, name: '规划条件.pdf', state: {state: '已读', unit: '页', count: 2, reason: null}, pages: [
    {n: 1, label: '第 1 页', text: '用地面积', scanned: false, start: 1, end: 4, length: 4},
    {n: 2, label: '第 2 页', text: '公共停车不少于 300 个', scanned: false, start: 1, end: 13, length: 13}]});
  await pc.refused('local', 'readPages', {project_id, material_id, version: 2, from: 1, to: 1}, 'not_found');
  await pc.refused('local', 'readPages', {project_id, material_id, version: 1, from: 0, to: 1}, 'invalid');
});

test('很长的一页：分几次给，接起来和原来一样', async t => {
  const pc = await computer(t);
  const {project_id} = pc;
  const long = Array.from({length: 45_000}, (_, i) => `第${i}行\n`).join('');
  await pc.bring(pc.source('大表.xlsx', `${long}\f后一页`));
  const {files: [{material_id}]} = await pc.allRead();
  let text = '';
  const pages = new Set<number>();
  for (let [from, start] = [1, 1]; ;) {
    const given = await pc.local('readPages', {project_id, material_id, version: 1, from, to: 2, start});
    assert.ok(JSON.stringify(given).length < 500_000);
    for (const page of given.pages) {
      pages.add(page.n);
      text += page.text;
    }
    const last = given.pages.at(-1);
    if (last.n === 2 && last.end === last.length) break;
    [from, start] = last.end < last.length ? [last.n, last.end + 1] : [last.n + 1, 1];
  }
  assert.equal(text, `${long}后一页`);
  assert.deepEqual([...pages], [1, 2]);
});

test('页面图和打开原文：先核对内容；可能会运行的文件不直接打开', async t => {
  const pc = await computer(t);
  const {project_id, screen, reader} = pc;
  await pc.bring(pc.source('规划条件.pdf', '条件'), pc.source('规划条件.pdf.exe', '程序'), pc.source('说明.html', '网页'));
  const {files} = await pc.allRead();
  const [pdf, exe, html] = files.map(({material_id}: any) => ({project_id, material_id, version: 1}));
  const {image, width} = await pc.local('pageImage', {...pdf, page: 3});
  assert.equal(Buffer.from(image.replace('data:image/png;base64,', ''), 'base64').toString(), '规划条件.pdf 3');
  assert.equal(width, 10);

  const at = (name: string) => path.join(pc.materials, name);
  assert.deepEqual(await pc.local('openOriginal', pdf), {opened: true});
  assert.deepEqual([await pc.local('openOriginal', exe), await pc.local('openOriginal', html)], [{opened: false}, {opened: false}]);
  assert.deepEqual([screen.opened, screen.shown], [[at('规划条件.pdf')], [at('规划条件.pdf.exe'), at('说明.html')]]);
  screen.canOpen = false;
  assert.match((await pc.refused('local', 'openOriginal', pdf, 'invalid')).message, /没有能打开它的程序/);

  const render = reader.render;
  reader.render = async (...input) => {
    writeFileSync(at('规划条件.pdf'), '中途换掉了');
    return render(...input);
  };
  await pc.refused('local', 'pageImage', {...pdf, page: 1}, 'changed');
  await pc.refused('local', 'openOriginal', pdf, 'changed');
  rmSync(at('规划条件.pdf'));
  await pc.refused('local', 'openOriginal', pdf, 'not_found');
  assert.equal(screen.opened.length, 1);
});

test('关应用：等正在做的导入和页面图，再按顺序关', async t => {
  const order: string[] = [];
  const pc = await computer(t);
  const {project_id, reader, account} = pc;
  await pc.bring(pc.source('规划条件.pdf', '条件'));
  const {files: [{material_id}]} = await pc.allRead();
  const hold = Promise.withResolvers<void>();
  const render = reader.render;
  reader.render = async (...input) => {
    await hold.promise;
    order.push('页面图好了');
    return render(...input);
  };
  const open = () => stillOpen(pc.dataDir).some(file => file.includes('text.db'));
  reader.close = async () => { order.push(open() ? '文字库还开着' : '读文件的程序'); };
  account.close = async () => { order.push(pc.db.isOpen && serviceOpen() ? '项目服务还开着' : '登录'); };
  const serviceOpen = () => {
    try {
      pc.service.listUsers();
      return true;
    } catch {
      return false;
    }
  };
  const image = pc.ask('local', 'pageImage', {project_id, material_id, version: 1, page: 1});
  const gpt = pc.host.track(hold.promise.then(() => { order.push('GPT 读完了'); }));
  const closing = pc.host.close();
  await sleep(50);
  assert.deepEqual(order, []);
  hold.resolve();
  await closing;
  assert.equal((await image).ok, true);
  await gpt;
  assert.deepEqual(order.slice(0, 2).sort(), ['GPT 读完了', '页面图好了']);
  assert.deepEqual(order.slice(2), ['读文件的程序', '登录']);
});

test('手上那份太大，过了时限还没导完，后面还排着一批：照样关掉；重开后放进去的那份不动，接着导，一份不少也不重复', async t => {
  const pc = await computer(t, {waitMs: 1});
  const {project_id} = pc;
  const names = ['很大的.txt', '第二份.txt', '第三份.txt'];
  const {files} = await pc.local('previewImport', {project_id, files: pc.drop(...names.map((name, i) => pc.source(name, i ? name : '字'.repeat(20_000_000))))});
  const cut = pc.ask('local', 'runImport', {project_id, files: files.map(({id}: any) => ({id}))});
  const {files: later} = await pc.local('previewImport', {project_id, files: pc.drop(pc.source('后一批.txt', '后一批'))});
  const queued = pc.ask('local', 'runImport', {project_id, files: later.map(({id}: any) => ({id}))});
  await until(() => pc.files()!.length > 0);
  await pc.host.close();
  assert.ok(pc.logged.some(line => /还有 4 份没有导完/.test(line)), pc.logged.join('\n'));
  await queued;
  const reply = await cut; // 真的应用这时已经退出了，这里等它停下来
  assert.ok(reply.ok && reply.value.every((item: any) => item.result === '没导入'));
  assert.deepEqual(pc.files(), ['很大的.txt'], '放进去了，没有来得及登记');

  await pc.restart();
  assert.deepEqual(await pc.local('unfinishedImports'), [{project_id, files: 4, names}]);
  await until(() => pc.logged.some(line => /有 1 份放进了“项目资料”，还没有登记/.test(line)));
  assert.deepEqual([pc.files(), await pc.call('listMaterials', {project_id})], [['很大的.txt'], []]);
  const results = await pc.local('resumeImport', {project_id, go_on: true});
  assert.deepEqual(results.map(({material, ...item}: any) => ({...item, version: material.version})),
    [...names, '后一批.txt'].map(name => ({name, result: '已导入', reason: null, version: 1})));
  assert.deepEqual(pc.files(), [...names, '后一批.txt'].sort());
  assert.deepEqual((await pc.call('listMaterials', {project_id})).map((item: any) => item.version), [1, 1, 1, 1]);
  assert.deepEqual(await pc.local('unfinishedImports'), []);
  assert.ok(pc.told.some(change => change.project_id === project_id && change.what === '资料'));
});

test('上次没导完，这次项目文件夹不在：接着导时说明原因，清单还在；插上以后先清掉复制到一半的；也可以不导了，放进去的留着', async t => {
  const pc = await computer(t);
  const {project_id, folder, dataDir} = pc;
  const source = pc.source('规划条件.pdf', '条件');
  const {size, mtimeMs: modified} = statSync(source);
  await pc.local('unfinishedImports'); // 等第一次打开的看过文件夹，不然下面放的清单它也会去读
  const batch = openUnfinished(dataDir, () => {}).start(project_id, [{path: source, size, modified, existing: null, as: '新的'}], {});
  for (const name of ['导入中-1-00000000-0000-0000-0000-000000000000.tmp', '规划条件.pdf']) {
    batch.copying(0, {rel_path: `项目资料/${name}`, sha256: hash('条件'), name: '规划条件.pdf', version: 0});
    writeFileSync(path.join(pc.materials, name), '条件');
  }
  const away = `${folder}-拔掉了`;
  renameSync(folder, away);
  await pc.restart();
  const list = [{project_id, files: 1, names: ['规划条件.pdf']}];
  assert.match((await pc.refused('local', 'resumeImport', {project_id, go_on: true}, 'not_found')).message, /移动硬盘/);
  assert.deepEqual(await pc.local('unfinishedImports'), list);
  renameSync(away, folder);
  await pc.local('folderState', {project_id});
  await until(() => pc.logged.some(line => /有 1 份放进了“项目资料”，还没有登记/.test(line))); // 清完才记
  assert.deepEqual([await pc.local('unfinishedImports'), pc.files()], [list, ['规划条件.pdf']]);

  renameSync(folder, away);
  assert.deepEqual(await pc.local('resumeImport', {project_id, go_on: false}), []);
  renameSync(away, folder);
  await pc.restart();
  await until(() => readdirSync(path.join(dataDir, 'importing')).length === 0);
  assert.deepEqual([await pc.local('unfinishedImports'), pc.files()], [[], ['规划条件.pdf']]);
});

test('没导完的清单坏了、读不出来：应用照样打开，不等它，日志里说一声', async t => {
  const pc = await computer(t);
  await pc.local('unfinishedImports'); // 等第一次打开的看过文件夹，不然下面放的清单它也会去读
  const folder = path.join(pc.dataDir, 'importing');
  mkdirSync(folder, {recursive: true});
  for (const [i, head] of ['{}', 'null', '{"project_id":"甲","versions":{},"items":{}}'].entries()) writeFileSync(path.join(folder, `${i}.jsonl`), head);
  mkdirSync(path.join(folder, '占着.jsonl'));
  await pc.restart();
  assert.equal((await pc.local('getSettings')).ready, true);
  assert.ok(!pc.logged.some(line => /清单/.test(line)), '还在等读不出来的那份，应用已经能用了');
  assert.deepEqual(await pc.local('unfinishedImports'), []);
  for (const said of [/有 3 份没导完的清单坏了/, /有 1 份没导完的清单现在读不出来/]) {
    assert.equal(pc.logged.filter(line => said.test(line)).length, 1);
  }
});

test('关应用：登录和选文件的窗口不等；太久的不等；有一步出错也接着关', async t => {
  const pc = await computer(t, {waitMs: 100});
  const closed: string[] = [];
  pc.account.login = () => new Promise(() => {});
  void pc.ask('local', 'login');
  const started = Date.now();
  pc.reader.close = async () => {
    closed.push('读文件的程序');
    throw new Error('关不掉');
  };
  pc.account.close = () => {
    closed.push('登录');
    return new Promise(() => {}); // 一直没有好
  };
  void pc.host.track(new Promise(() => {}));
  await pc.host.close();
  assert.ok(Date.now() - started < 2000);
  assert.deepEqual(closed, ['读文件的程序', '登录']);
  assert.throws(() => pc.service.listUsers());
  assert.ok(pc.logged.some(line => line.startsWith('关读文件的程序时出错')));
});
