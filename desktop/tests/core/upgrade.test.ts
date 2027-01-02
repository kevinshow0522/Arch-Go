import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs, {copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import type {TestContext} from 'node:test';
import {pathToFileURL} from 'node:url';
import {openDatabase} from '../../src/core/database.ts';
import {openService} from '../../src/core/service.ts';
import type {Client} from '../../src/core/service.ts';
import {aloneModules, bench, call, fact, fixtures, rejects, resultOf, send, tempDir, testModules, throws} from '../helpers.ts';

// 第 1 步结束时的库，用当时的服务真实操作后导出的，以后不改
const V4 = readFileSync(path.join(fixtures, 'v4.sql'), 'utf8');
const TABLES = [...V4.matchAll(/^CREATE TABLE (\w+)/gm)].map(match => match[1]);

const hash = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const pragma = (db: DatabaseSync, name: string) => db.prepare(`PRAGMA ${name}`).get()![name];
const schema = (db: DatabaseSync) => db.prepare('SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name').all();
const isBackup = (name: string) => name.includes('升级前');

// 原来有的表和列，按加进去的先后。升级后多出来的列不在里面
function contents(db: DatabaseSync, columns: Record<string, string[]>): Record<string, unknown[]> {
  return Object.fromEntries(TABLES.map(table => [table, db.prepare(`SELECT ${columns[table].join(', ')} FROM ${table} ORDER BY rowid`).all()]));
}

function columnsOf(db: DatabaseSync): Record<string, string[]> {
  return Object.fromEntries(TABLES.map(table =>
    [table, db.prepare('SELECT name FROM pragma_table_info(?)').all(table).map(row => String(row.name))]));
}

function makeV4(file: string, {mode = 'wal', sql = ''} = {}): string {
  mkdirSync(path.dirname(file), {recursive: true});
  const db = new DatabaseSync(file);
  db.exec(`${V4}; PRAGMA journal_mode=${mode}; ${sql}`);
  db.close();
  return file;
}

function readOnly<T>(file: string, read: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(file, {readOnly: true});
  try {
    return read(db);
  } finally {
    db.close();
  }
}

function place(t: TestContext) {
  const {dir, closers} = tempDir(t);
  const folder = path.join(dir, '河边 小学');
  const file = path.join(folder, 'project.db');
  return {
    dir, folder, file, closers,
    files: () => readdirSync(folder).sort(),
    backups: () => readdirSync(folder).filter(isBackup).map(name => path.join(folder, name)),
    open() {
      const db = openDatabase(file);
      closers.push({close: () => db.isOpen && db.close()});
      return db;
    },
  };
}

for (const mode of ['wal', 'delete']) {
  test(`版本 4 的库打开后变成 7，数据一条不少，旁边多一份“升级前”备份（${mode}）`, t => {
    const p = place(t);
    makeV4(p.file, {mode});
    const {columns, before, oldSchema} = readOnly(p.file, db =>
      ({columns: columnsOf(db), before: contents(db, columnsOf(db)), oldSchema: schema(db)}));
    assert.deepEqual(TABLES.filter(table => !before[table].length), [], '每张表都要有内容，才看得出丢没丢');

    const db = p.open();
    assert.equal(pragma(db, 'user_version'), 7);
    assert.deepEqual(contents(db, columns), before);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(pragma(db, 'integrity_check'), 'ok');

    const [backup, ...others] = p.backups();
    assert.deepEqual(others, []);
    assert.deepEqual(p.files(), ['project.db', 'project.db-shm', 'project.db-wal', path.basename(backup)].sort(), '不留下没写完的');
    assert.match(path.basename(backup), /^project\.升级前-v4-\d{4}-\d{2}-\d{2}-\d{6}\.db$/);
    readOnly(backup, old => {
      assert.deepEqual([pragma(old, 'user_version'), pragma(old, 'application_id')], [4, pragma(db, 'application_id')]);
      assert.deepEqual(contents(old, columns), before);
      assert.deepEqual(schema(old), oldSchema);
    });
    db.close();
    p.open().close();
    assert.equal(p.backups().length, 1, '已经是 7 了，再打开不再备份');
  });
}

test('升级出来的库和新建的库，结构一模一样', t => {
  const p = place(t);
  makeV4(p.file);
  const fresh = openDatabase(path.join(p.dir, '新建', 'project.db'));
  p.closers.push(fresh);
  const upgraded = p.open();
  assert.deepEqual(schema(upgraded), schema(fresh));
  for (const name of ['user_version', 'application_id']) assert.equal(pragma(upgraded, name), pragma(fresh, name));
  assert.deepEqual(readdirSync(path.join(p.dir, '新建')).filter(isBackup), [], '新建的库不用备份');
});

// 每一版比前一版多的东西，去掉就是前一版的库
const UNDO: [version: number, sql: string][] = [
  [7, `DROP TABLE alone_setups; DROP TABLE computed_views; DROP INDEX one_library_each;
    ALTER TABLE projects DROP COLUMN use; ALTER TABLE result_versions DROP COLUMN computed_by`],
  [6, 'ALTER TABLE read_log DROP COLUMN failure'],
];
function goBack(db: DatabaseSync, to: number): void {
  for (const [version, sql] of UNDO) if (version > to) db.exec(sql);
  db.exec(`PRAGMA user_version = ${to}`);
}

test('版本 5 的库升到 7：读过的记录都在，照旧写“读了”；旁边有备份', async t => {
  const f = await bench(t);
  const paper = await f.material('规划条件.pdf', 'a');
  await f.pages(paper, 8);
  const round = await f.round('T1', {material_ids: [paper]});
  await round.gpt.recordRead({tool: 'read_pages', material_id: paper, version: 1, from: 1, to: 8, failure: null});
  await round.gpt.recordRead({tool: 'search_materials', query: '停车', failure: null});
  const wanted = schema(f.db);
  f.service.close();
  goBack(f.db, 5);
  const rows = (db: DatabaseSync) => db.prepare('SELECT * FROM read_log').all().map(row => ({...row}));
  const before = rows(f.db);
  assert.equal(before.length, 2);
  f.db.close();

  const history = await call(f.connect(f.open(), 'reader'), 'getStepHistory', {project_id: f.projectId, step_id: 'T1'});
  assert.deepEqual(history.filter((item: any) => item.kind === '读资料').map((item: any) => item.text), ['读了 规划条件.pdf 第 1–8 页', '搜了“停车”']);
  readOnly(f.dbPath, db => {
    assert.equal(pragma(db, 'user_version'), 7);
    assert.deepEqual(rows(db), before.map(row => ({...row, failure: null})));
    assert.deepEqual(schema(db), wanted, '和新建的库一样');
  });
  const [backup] = readdirSync(path.dirname(f.dbPath)).filter(isBackup);
  assert.match(backup, /升级前-v5-/);
  assert.deepEqual(readOnly(path.join(path.dirname(f.dbPath), backup), rows), before);
});

test('版本 6 的库升到 7：项目、成果、记录都在', async t => {
  const f = await bench(t, {modules: aloneModules});
  const project_id = f.projectId;
  const paper = await f.material('规划条件.pdf', 'a');
  await f.deliver('T1', {facts: [fact({material_id: paper, page: 3, grade: 'A'})]});
  const round = await f.round('T2');
  await round.draft(resultOf('T2'));
  await round.submit();
  const wanted = schema(f.db);
  const look = async (client: Client) => ({
    projects: await call(client, 'listProjects'), project: await call(client, 'getProject', {project_id}),
    materials: await call(client, 'listMaterials', {project_id}), progress: await call(client, 'getProgress', {project_id}),
    results: await Promise.all(['T1', 'T2'].map(step_id => call(client, 'readResult', {project_id, step_id}))),
    history: await Promise.all(['T1', 'T2'].map(step_id => call(client, 'getStepHistory', {project_id, step_id}))),
  });
  const before = await look(f.owner);
  f.service.close();
  goBack(f.db, 6);
  f.db.close();

  const owner = f.connect(f.open(), 'owner');
  assert.deepEqual(await look(owner), before);
  assert.deepEqual(before.results.map(result => result.computed_by), [null, null]);
  assert.deepEqual((await call(owner, 'listAllProjects')).map((item: any) => item.use), ['项目']);
  await send(owner, 'startAlone', {module_id: 'k-double', name: '升级后做的'});
  readOnly(f.dbPath, db => assert.deepEqual(schema(db), wanted, '和新建的库一样'));
  assert.match(readdirSync(path.dirname(f.dbPath)).find(isBackup)!, /升级前-v6-/);
});

test('升级后接着用：旧记录查得到；原来标了“不给 GPT 看”的，算负责人标的', async t => {
  const p = place(t);
  makeV4(p.file);
  const service = openService({dbPath: p.file, modules: testModules});
  p.closers.push(service);
  const as = (name: string) => service.connect(service.issueUserCredential(service.listUsers().find(user => user.name === name)!.id));
  const [owner, member, reader] = [as('赵甲'), as('钱乙'), as('孙丙')];
  const [{project_id}] = await call(reader, 'listProjects');
  const kinds = async (step_id: string) =>
    (await call(reader, 'getStepHistory', {project_id, step_id})).map((item: any) => [item.by_name, item.kind, item.version]);

  const [question] = await call(reader, 'listQuestions', {project_id});
  assert.deepEqual([question.answer, question.answered_by_name, question.earlier.length], ['三层', '赵甲', 1]);
  assert.deepEqual(await kinds('T1'), [['钱乙', '开工', null], ['钱乙', '续接点', null], ['钱乙', '和方法不一致', null],
    ['钱乙', '提问', null], ['钱乙', '回答', null], ['赵甲', '回答', null], ['钱乙', '存草稿', 1], ['钱乙', '交回', 1], ['赵甲', '用户修改', 2]]);
  // 版本 4 没有记复核的是第几版、退回的是哪几步
  assert.deepEqual(await kinds('T2'), [['钱乙', '用户修改', 1], ['钱乙', '看过不用改', 1], ['钱乙', '复核', null]]);
  assert.deepEqual(await kinds('T3'), [['钱乙', '用户修改', 1], ['赵甲', '退回', 1]]);
  assert.equal((await call(reader, 'getStepHistory', {project_id, step_id: 'T3'})).at(-1).text, '有这一步的确认卡「确认任务」退回了：缺面积');
  assert.deepEqual(await kinds('T4'), [['钱乙', '开工', null], ['钱乙', '停下', null], ['赵甲', '这一步不做了', null]]);
  // 也没有记是谁停的，只说停下了
  assert.equal((await call(reader, 'getStepHistory', {project_id, step_id: 'T4'}))[1].text, '钱乙做的这一轮停下了：先停一下');
  assert.deepEqual(await call(reader, 'listActivity', {project_id, limit: 9}), []);

  const secret = (await call(reader, 'listMaterials', {project_id})).find((item: any) => item.hidden);
  const show = {project_id, material_id: secret.material_id, hidden: false};
  await rejects(send(member, 'setMaterialHidden', show), 'forbidden');
  await send(owner, 'setMaterialHidden', show);
  assert.equal((await call(reader, 'listActivity', {project_id, limit: 9})).length, 1);
});

for (const withShm of [true, false]) {
  test(`版本 4 的程序中途退出、内容还在 -wal 里：升级后一条不少，备份里也有（${withShm ? '有 -shm' : '没有 -shm'}）`, t => {
    const p = place(t);
    const running = makeV4(path.join(p.dir, '运行中', 'project.db'));
    const old = new DatabaseSync(running);
    p.closers.push(old);
    old.exec("PRAGMA wal_autocheckpoint=0; INSERT INTO users VALUES ('新人', '周戊', '2026-01-06T00:00:00.000Z')");
    mkdirSync(p.folder);
    for (const end of ['', '-wal', ...withShm ? ['-shm'] : []]) copyFileSync(running + end, p.file + end);
    const names = (db: DatabaseSync) => db.prepare('SELECT name FROM users ORDER BY rowid').all().map(row => row.name);

    const db = p.open();
    assert.equal(pragma(db, 'user_version'), 7);
    assert.deepEqual(names(db), ['赵甲', '钱乙', '孙丙', '李丁', '周戊']);
    assert.deepEqual(readOnly(p.backups()[0], names), names(db));
  });
}

test('升级中途失败：原库不变，还是 4；这次的备份删掉，试几次也不会越积越多', t => {
  const p = place(t);
  // 要新建的表已经被占了名字，升级做到这里就会出错
  makeV4(p.file, {mode: 'delete', sql: 'CREATE TABLE project_events (id TEXT)'});
  const look = () => readOnly(p.file, db => [pragma(db, 'user_version'), schema(db), contents(db, columnsOf(db))]);
  const before = look();
  const earlier = path.join(p.folder, 'project.升级前-v4-2026-01-01-000000.db'); // 以前的备份不能动
  writeFileSync(earlier, '以前的备份');
  for (let i = 0; i < 2; i++) {
    const {message} = throws(() => openDatabase(p.file), 'invalid');
    assert.match(message, /没有升级成功.*没有改动/);
    assert.deepEqual(look(), before);
    assert.deepEqual(p.files(), ['project.db', path.basename(earlier)].sort());
  }
});

test('没有硬链接的硬盘也能备份，同样不盖掉已有的文件', t => {
  const links = t.mock.method(fs, 'linkSync', () => { throw Object.assign(new Error('没有硬链接'), {code: 'EPERM'}); });
  syncBuiltinESMExports();
  t.after(() => {
    links.mock.restore();
    syncBuiltinESMExports();
  });
  t.mock.timers.enable({apis: ['Date'], now: new Date(2026, 0, 6, 9, 30, 5)});
  const p = place(t);
  makeV4(p.file, {mode: 'delete'});
  const taken = path.join(p.folder, 'project.升级前-v4-2026-01-06-093005.db');
  writeFileSync(taken, '别的内容');
  throws(() => openDatabase(p.file), 'invalid');
  assert.equal(readFileSync(taken, 'utf8'), '别的内容');
  assert.deepEqual(p.files(), ['project.db', path.basename(taken)].sort());
  t.mock.timers.setTime(new Date(2026, 0, 6, 9, 30, 6).getTime());
  p.open().close();
  assert.equal(links.mock.callCount(), 2);
  const added = p.backups().find(file => file !== taken)!;
  assert.equal(readOnly(added, db => pragma(db, 'user_version')), 4);
});

test('备份写到一半出错：不升级，不动原库，也不留下半份备份', t => {
  const p = place(t);
  makeV4(p.file, {mode: 'delete'});
  // 弄坏最后一张表：前面的表抄得过去，抄到这里才出错
  const {page, size} = readOnly(p.file, db => ({page: Number(db.prepare("SELECT rootpage FROM sqlite_schema WHERE name = 'requests'").get()!.rootpage),
    size: Number(pragma(db, 'page_size'))}));
  const bytes = readFileSync(p.file);
  bytes.fill(0xff, (page - 1) * size, page * size);
  writeFileSync(p.file, bytes);
  const before = hash(p.file);
  assert.match(throws(() => openDatabase(p.file), 'invalid').message, /没能备份.*没有升级/);
  assert.equal(hash(p.file), before);
  assert.deepEqual(p.files(), ['project.db']);
});

test('上次备份到一半程序被关掉：留下的半份看得出没写完，下次升级时清掉，别的文件都不动', t => {
  const p = place(t);
  makeV4(p.file, {mode: 'delete'});
  const left = 'project.db.没写完的备份-v4-2026-01-06-093005.tmp';
  for (const name of [left, `${left}-journal`]) writeFileSync(path.join(p.folder, name), '写了一半');
  const others = [
    'project.sqlite.没写完的备份-v4-2026-01-06-093005.tmp', // 旁边另一个库的，可能正在写
    'project.db.没写完的备份-v4-2026-01-06-093005.tmp.txt', 'project.db.没写完的备份-我的.tmp', 'project.升级前-v4-2026-01-06-093005.db',
  ];
  for (const name of others) writeFileSync(path.join(p.folder, name), '别的');
  const folder = 'project.db.没写完的备份-v4-2026-01-07-093005.tmp';
  mkdirSync(path.join(p.folder, folder));
  p.open().close();
  const [added, ...more] = p.files().filter(name => ![...others, folder, 'project.db'].includes(name));
  assert.deepEqual([more, isBackup(added)], [[], true]);
  for (const name of others) assert.equal(readFileSync(path.join(p.folder, name), 'utf8'), '别的');
  assert.ok(existsSync(path.join(p.folder, folder)));
});

test('备份写不进去：不升级，不动原库，也不动旁边已有的文件', t => {
  t.mock.timers.enable({apis: ['Date'], now: new Date(2026, 0, 6, 9, 30, 5)});
  const p = place(t);
  makeV4(p.file, {mode: 'delete'});
  const taken = path.join(p.folder, 'project.升级前-v4-2026-01-06-093005.db'); // 正好有个同名的文件挡着
  writeFileSync(taken, '别的内容');
  const before = hash(p.file);
  const {message} = throws(() => openDatabase(p.file), 'invalid');
  assert.match(message, /没能备份.*没有升级/);
  assert.equal(hash(p.file), before);
  assert.equal(readFileSync(taken, 'utf8'), '别的内容');
  assert.deepEqual(readdirSync(p.folder).sort(), ['project.db', path.basename(taken)].sort());

  t.mock.timers.setTime(new Date(2026, 0, 6, 9, 30, 6).getTime());
  p.open();
  assert.equal(p.backups().length, 2);
});

test('几个程序同时打开同一个版本 4 的库：一个升级，别的等它做完，都不报错', async t => {
  const {dir} = tempDir(t);
  const [programs, files] = [6, 15];
  const place = (i: number) => path.join(dir, `${i}`, 'project.db');
  for (let i = 0; i < files; i++) makeV4(place(i), {mode: i % 2 ? 'wal' : 'delete'});
  const code = `
    const [url, folder, start] = process.argv.slice(1);
    const {openDatabase} = await import(url);
    while (Date.now() < Number(start)) {}
    for (let i = 0; i < ${files}; i++) {
      const db = openDatabase(folder + '/' + i + '/project.db');
      if (db.prepare('PRAGMA user_version').get().user_version !== 7) throw new Error('不是 7');
      db.prepare('INSERT INTO users VALUES (?, ?, ?)').run(crypto.randomUUID(), '周戊', '2026-01-06');
      db.close();
    }`;
  const start = String(Date.now() + 1000);
  const results = await Promise.all(Array.from({length: programs}, () => new Promise<string>(resolve => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code,
      pathToFileURL(path.join(import.meta.dirname, '..', '..', 'src', 'core', 'database.ts')).href, dir, start]);
    let output = '';
    child.stderr.on('data', data => output += data);
    child.on('close', status => resolve(status === 0 ? '' : output));
  })));
  assert.deepEqual(results, Array(programs).fill(''));
  for (let i = 0; i < files; i++) {
    assert.equal(readOnly(place(i), db => db.prepare('SELECT count(*) AS n FROM users').get()!.n), 4 + programs);
    const files = readdirSync(path.dirname(place(i))).filter(name => !/-(wal|shm)$/.test(name));
    assert.deepEqual([files.length, files.filter(isBackup).length], [2, 1], '只备份一次，也没有别的留下');
  }
});

test('别的程序占着版本 4 的库：等它写完再升级，它写的内容也在备份里', async t => {
  const p = place(t);
  makeV4(p.file);
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    const {DatabaseSync} = await import('node:sqlite');
    const db = new DatabaseSync(process.argv[1]);
    db.exec("BEGIN IMMEDIATE; INSERT INTO users VALUES ('新人', '周戊', '2026-01-06')");
    console.log('锁住了');
    setTimeout(() => { db.exec('COMMIT'); db.close(); }, 500);`, p.file]);
  const closed = new Promise(resolve => child.on('close', resolve));
  await new Promise(resolve => child.stdout.once('data', resolve));
  const db = p.open();
  const count = (on: DatabaseSync) => on.prepare('SELECT count(*) AS n FROM users').get()!.n;
  assert.deepEqual([count(db), readOnly(p.backups()[0], count)], [5, 5]);
  await closed;
});

test('版本比程序新：拒绝打开，提示用新版应用，不改文件也不备份', t => {
  const p = place(t);
  p.open().close();
  const db = new DatabaseSync(p.file);
  db.exec('PRAGMA user_version=8; PRAGMA journal_mode=DELETE');
  db.close();
  const before = hash(p.file);
  assert.match(throws(() => openDatabase(p.file), 'invalid').message, /更新的应用.*请用新版应用打开/);
  assert.equal(hash(p.file), before);
  assert.deepEqual(readdirSync(p.folder), ['project.db']);
});
