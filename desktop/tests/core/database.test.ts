import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {openDatabase} from '../../src/core/database.ts';
import {openService} from '../../src/core/service.ts';
import {fixture, tempDir, testModules, throws} from '../helpers.ts';

const src = path.join(import.meta.dirname, '..', '..', 'src', 'core');
const hash = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const count = (db: DatabaseSync, table: string) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n;

test('新库版本号是 7，旧服务打不开', async t => {
  const f = await fixture(t);
  f.service.close();
  assert.equal(readFileSync(f.dbPath).readUInt32BE(60), 7);
  const before = hash(f.dbPath);
  const old = path.join(src, '..', '..', '..', 'workflow', 'kigaga-workflow-v0.3', 'src', 'project-service.mjs');
  const {ProjectService} = await import(pathToFileURL(old).href);
  assert.throws(() => new ProjectService(f.dbPath, {}), /不支持该数据库版本/);
  assert.equal(hash(f.dbPath), before);
  assert.deepEqual(readdirSync(path.dirname(f.dbPath)), [path.basename(f.dbPath)]);
});

function refused(dbPath: string): void {
  const folder = path.dirname(dbPath);
  const files = readdirSync(folder).sort();
  const before = files.map(name => hash(path.join(folder, name)));
  const error = throws(() => openService({dbPath, modules: testModules}), 'invalid');
  assert.match(error.message, /不是本版应用能用的项目库/);
  assert.ok(!(error.message + JSON.stringify(error)).includes(path.basename(dbPath)));
  assert.deepEqual(readdirSync(folder).sort(), files, '不能留下 -wal、-shm');
  assert.deepEqual(files.map(name => hash(path.join(folder, name))), before, '不能改文件');
}

test('版本 1–3 和更新的、没有本应用标记的库都不打开，也不改文件', t => {
  const {dir} = tempDir(t);
  for (const version of [1, 2, 3, 5, 6, 7]) {
    for (const mode of ['delete', 'wal']) {
      const dbPath = path.join(dir, `旧库 ${version} ${mode}`, '库.db');
      mkdirSync(path.dirname(dbPath));
      const db = new DatabaseSync(dbPath);
      db.exec(`PRAGMA journal_mode=${mode}; CREATE TABLE projects (id TEXT); PRAGMA user_version=${version};`);
      db.close();
      refused(dbPath);
    }
  }
});

test('别的程序的库、不是数据库的文件都不打开，也不改文件', t => {
  const {dir} = tempDir(t);
  const place = (name: string) => {
    mkdirSync(path.join(dir, name));
    return path.join(dir, name, '库.db');
  };
  const other = place('没有版本号的库');
  const db = new DatabaseSync(other);
  db.exec('CREATE TABLE 别人的表 (id TEXT)');
  db.close();
  refused(other);
  for (const [name, content] of [['短', '不是库'], ['长', '不是数据库'.repeat(500)]]) {
    const file = place(name);
    writeFileSync(file, content);
    refused(file);
  }
  throws(() => openService({dbPath: dir, modules: testModules}), 'invalid');
});

// 在库还开着、改动还在 -wal 里时复制一份，等于程序突然退出后留下的样子
function crashed({dir, closers}: ReturnType<typeof tempDir>, sql: string, withShm: boolean): string {
  const running = path.join(dir, '运行中', '库.db');
  openDatabase(running).close();
  const db = new DatabaseSync(running);
  closers.push(db);
  db.exec(sql);
  const left = path.join(dir, '留下的', '库.db');
  cpSync(path.dirname(running), path.dirname(left), {recursive: true});
  if (!withShm) rmSync(`${left}-shm`);
  return left;
}

for (const withShm of [true, false]) {
  const shm = withShm ? '有 -shm' : '没有 -shm';

  test(`别的版本的程序中途退出、改动还在 -wal 里的库：不打开，也不改文件（${shm}）`, t => {
    const {dir, closers} = tempDir(t);
    for (const [name, inFile, sql] of [
      ['旧版', 3, 'CREATE TABLE 后加的表 (id TEXT)'],
      ['新版', 7, 'PRAGMA user_version=8'], // 主文件里还写着 7
    ] as const) {
      const left = crashed({dir: path.join(dir, name), closers},
        `PRAGMA user_version=${inFile}; PRAGMA wal_checkpoint(TRUNCATE); ${sql}`, withShm);
      assert.equal(readFileSync(left).readUInt32BE(60), inFile);
      const state = () => [readdirSync(path.dirname(left)).sort(), hash(left), hash(`${left}-wal`)];
      const before = state();
      const {message} = throws(() => openService({dbPath: left, modules: testModules}), 'invalid');
      assert.match(message, name === '新版' ? /请用新版应用打开/ : /不是本版应用能用的项目库/);
      assert.deepEqual(state(), before);
    }
  });

  test(`本版应用中途退出留下的库：照常打开，-wal 里的内容还在（${shm}）`, t => {
    const left = crashed(tempDir(t), "INSERT INTO users VALUES ('甲', '赵甲', '2026-01-01')", withShm);
    const db = openDatabase(left);
    assert.equal(count(db, 'users'), 1);
    db.close();
  });
}

test('版本号也是 4 或 5、但不是本应用建的库：不打开，也不改文件', t => {
  const {dir} = tempDir(t);
  for (const [name, id] of [['没有标记', 0], ['别的标记', 12345]] as const) {
    for (const version of [4, 5]) {
      const dbPath = path.join(dir, `${name} ${version}`, '库.db');
      mkdirSync(path.dirname(dbPath));
      const db = new DatabaseSync(dbPath);
      db.exec(`PRAGMA application_id=${id}; CREATE TABLE users (id TEXT); PRAGMA user_version=${version};`);
      db.close();
      refused(dbPath);
    }
  }
});

test('切不到 WAL 就不打开', () => {
  throws(() => openDatabase(':memory:'), 'invalid');
});

test('空文件当新库用；上级文件夹不在就建好；重开后内容还在', t => {
  const {dir, closers} = tempDir(t);
  const empty = path.join(dir, '空.db');
  writeFileSync(empty, '');
  const deep = path.join(dir, '一层', '两层 有空格', '库.db');
  for (const dbPath of [empty, deep]) {
    const service = openService({dbPath, modules: testModules});
    closers.push(service);
    const id = service.createUser('赵甲');
    service.close();
    service.close();
    const again = openService({dbPath, modules: testModules});
    closers.push(again);
    assert.deepEqual(again.listUsers(), [{id, name: '赵甲'}]);
  }
  writeFileSync(path.join(dir, '挡路'), '文件');
  throws(() => openService({dbPath: path.join(dir, '挡路', '库.db'), modules: testModules}), 'invalid');
});

test('几个程序同时新建同一个库：都能打开，只建一次表', async t => {
  const {dir} = tempDir(t);
  const [programs, files] = [6, 40];
  const code = `
    const [url, folder, start] = process.argv.slice(1);
    const {openDatabase} = await import(url);
    while (Date.now() < Number(start)) {}
    for (let i = 0; i < ${files}; i++) {
      const db = openDatabase(folder + '/' + i + '/库.db');
      db.prepare('INSERT INTO users VALUES (?, ?, ?)').run(crypto.randomUUID(), '赵甲', '2026-01-01');
      if (db.prepare('PRAGMA journal_mode').get().journal_mode !== 'wal') throw new Error('不是 WAL');
      db.close();
    }`;
  const start = String(Date.now() + 1000);
  const results = await Promise.all(Array.from({length: programs}, () => new Promise<string>(resolve => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code,
      pathToFileURL(path.join(src, 'database.ts')).href, dir, start]);
    let output = '';
    child.stderr.on('data', data => output += data);
    child.on('close', status => resolve(status === 0 ? '' : output));
  })));
  assert.deepEqual(results, Array(programs).fill(''));
  for (let i = 0; i < files; i++) {
    const db = openDatabase(path.join(dir, `${i}`, '库.db'));
    assert.equal(count(db, 'users'), programs);
    db.close();
  }
});

test('别的程序正锁着库：等它放开再打开', async t => {
  const {dir} = tempDir(t);
  const dbPath = path.join(dir, '库.db');
  openDatabase(dbPath).close();
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode=DELETE'); // 刚建好、还没切到 WAL 的样子
  db.close();
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    const {DatabaseSync} = await import('node:sqlite');
    const db = new DatabaseSync(process.argv[1]);
    db.exec('BEGIN IMMEDIATE');
    console.log('锁住了');
    setTimeout(() => db.close(), 500);`, dbPath]);
  const closed = once(child, 'close');
  await once(child.stdout, 'data');
  const opened = openDatabase(dbPath);
  assert.equal(opened.prepare('PRAGMA journal_mode').get()!.journal_mode, 'wal');
  opened.close();
  await closed;
});
