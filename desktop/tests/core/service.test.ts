import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import type {TestContext} from 'node:test';
import {pathToFileURL} from 'node:url';
import {z} from 'zod';
import {openDatabase} from '../../src/core/database.ts';
import type {Json} from '../../src/core/errors.ts';
import {loadModules} from '../../src/core/module-definition.ts';
import {METHODS, openService} from '../../src/core/service.ts';
import type {Actor, Ctx, MethodDef} from '../../src/core/service.ts';
import {call, fixture, fixtures, rejects, send, skillRoot, tempDir, testModules, throws} from '../helpers.ts';
import type {Fixture} from '../helpers.ts';

const src = path.join(import.meta.dirname, '..', '..', 'src', 'core');
const hash = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const count = (db: DatabaseSync, table: string) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n;

// 临时登记一个方法，测试结束后还原
function withMethod(t: TestContext, def: Partial<MethodDef> & {name: string}): void {
  const methods = METHODS as Map<string, MethodDef>;
  const before = methods.get(def.name);
  methods.set(def.name, {who: def.name.startsWith('gpt.') ? 'gpt' : 'user', write: false, minRole: null,
    input: z.strictObject({}), projectOf: () => null, run: () => null, ...def});
  t.after(() => before ? methods.set(def.name, before) : methods.delete(def.name));
}

// 直接往库里写一轮进行中的 GPT 任务，再给它发凭证
async function gptRun(f: Fixture, o: {kind?: 'work' | 'review'; step?: string; expires?: string} = {}) {
  const kind = o.kind ?? 'work';
  const db = f.openDb();
  const at = '2026-01-01T00:00:00.000Z';
  const task = String(db.prepare('SELECT id FROM tasks WHERE project_id = ? AND step_id = ?').get(f.projectId, o.step ?? 'T1')!.id);
  const authorization = randomUUID();
  const run = randomUUID();
  db.prepare('INSERT INTO authorizations VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(authorization, f.projectId, '[]', '[]', '[]', f.users.member, at);
  db.prepare(`INSERT INTO runs (id, project_id, task_id, point_id, kind, authorization_id, basis, user_id, started_at)
    VALUES (?, ?, ?, ?, ?, ?, '[]', ?, ?)`)
    .run(run, f.projectId, task, kind === 'review' ? 'P1' : null, kind, authorization, f.users.member, at);
  db.prepare('INSERT INTO claims VALUES (?, ?, ?, ?)')
    .run(task, run, f.users.member, o.expires ?? '2999-01-01T00:00:00.000Z');
  const actor: Actor = {kind: 'gpt', user_id: f.users.member, name: '钱乙', run_id: run, run_kind: kind,
    project_id: f.projectId, task_id: task};
  const methods = METHODS as Map<string, MethodDef>;
  let revoke = () => {};
  methods.set('testToken', {name: 'testToken', who: 'user', write: false, minRole: null,
    input: z.strictObject({}), projectOf: () => null, run: ctx => {
      revoke = () => ctx.tokens.revokeRun(run);
      return ctx.tokens.issue(actor);
    }});
  const token = await call(f.member, 'testToken');
  methods.delete('testToken');
  return {client: f.service.connect(token), token, db, run, task, revoke: () => revoke()};
}

test('新库版本号是 4，旧服务打不开', async t => {
  const f = await fixture(t);
  f.service.close();
  assert.equal(readFileSync(f.dbPath).readUInt32BE(60), 4);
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

test('版本 1–3 和 5 的库都不打开，也不改文件', t => {
  const {dir} = tempDir(t);
  for (const version of [1, 2, 3, 5]) {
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

test('别的版本的程序中途退出、改动还在 -wal 里的库：不打开，也不改文件', t => {
  const {dir, closers} = tempDir(t);
  for (const [name, inFile, sql] of [
    ['旧版', 3, 'CREATE TABLE 后加的表 (id TEXT)'],
    ['新版', 4, 'PRAGMA user_version=5'], // 主文件里还写着 4
  ] as const) {
    const running = path.join(dir, name, '库.db');
    openDatabase(running).close();
    const db = new DatabaseSync(running);
    closers.push(db);
    db.exec(`PRAGMA user_version=${inFile}; PRAGMA wal_checkpoint(TRUNCATE); ${sql}`);
    // 趁它开着复制一份，等于程序突然退出后留下的样子
    const left = path.join(dir, `${name} 留下的`, '库.db');
    cpSync(path.dirname(running), path.dirname(left), {recursive: true});
    assert.equal(readFileSync(left).readUInt32BE(60), inFile);
    const state = () => [readdirSync(path.dirname(left)).sort(), hash(left), hash(`${left}-wal`)];
    const before = state();
    throws(() => openService({dbPath: left, modules: testModules}), 'invalid');
    assert.deepEqual(state(), before);
  }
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

test('没有凭证、凭证写错、凭证已作废：forbidden', async t => {
  const f = await fixture(t);
  const {client, revoke} = await gptRun(f);
  withMethod(t, {name: 'gpt.get_work_card'});
  assert.equal(await call(client, 'gpt.get_work_card'), null);
  revoke();
  await rejects(call(client, 'gpt.get_work_card'), 'forbidden');
  for (const token of ['', 'x'.repeat(43), undefined as any, null as any]) {
    await rejects(call(f.service.connect(token), 'listModules'), 'forbidden');
    await rejects(call(f.service.connect(token), '没有的方法'), 'forbidden');
  }
  // 另开的服务不认这边发的凭证
  await rejects(call(f.open().connect(f.service.issueUserCredential(f.users.owner)), 'listModules'), 'forbidden');
  throws(() => f.service.issueUserCredential(randomUUID()), 'not_found');
});

test('凭证每次都不同，不进数据库', async t => {
  const f = await fixture(t);
  const {token} = await gptRun(f);
  const tokens = [token, f.service.issueUserCredential(f.users.owner), f.service.issueUserCredential(f.users.owner)];
  assert.equal(new Set(tokens).size, 3);
  for (const value of tokens) assert.equal(Buffer.from(value, 'base64url').length, 32);
  await call(f.service.connect(tokens[1]), 'listModules');
  for (const file of [f.dbPath, `${f.dbPath}-wal`]) {
    const bytes = readFileSync(file);
    for (const value of tokens) {
      assert.equal(bytes.includes(value), false);
      assert.equal(bytes.includes(createHash('sha256').update(value).digest('hex')), false);
    }
  }
});

test('没登记的方法是 not_found', async t => {
  const {owner} = await fixture(t);
  for (const name of ['没有的方法', 'gpt.nothing', 'constructor', '', undefined as any]) {
    await rejects(call(owner, name), 'not_found');
  }
});

test('用户凭证调不了 gpt. 方法，GPT 凭证调不了其余方法', async t => {
  const f = await fixture(t);
  let ran = 0;
  const run = () => ++ran;
  withMethod(t, {name: 'gpt.get_work_card', run});
  withMethod(t, {name: 'gpt.save_review', run});
  withMethod(t, {name: 'gpt.save_draft', run});
  withMethod(t, {name: 'gpt.other', run});
  await rejects(call(f.owner, 'gpt.get_work_card'), 'forbidden');

  const work = await gptRun(f);
  const review = await gptRun(f, {kind: 'review', step: 'T2'});
  for (const {client} of [work, review]) {
    for (const method of METHODS.values()) {
      if (method.who === 'user') await rejects(send(client, method.name), 'forbidden');
    }
    await rejects(call(client, 'gpt.other'), 'forbidden');
  }
  await rejects(call(work.client, 'gpt.save_review'), 'forbidden');
  await rejects(call(review.client, 'gpt.save_draft'), 'forbidden');
  assert.equal(ran, 0);
  await call(work.client, 'gpt.save_draft');
  await call(work.client, 'gpt.get_work_card');
  await call(review.client, 'gpt.save_review');
  await call(review.client, 'gpt.get_work_card');
  assert.equal(ran, 4);
});

test('GPT 只能用这一步的定义里列出的工具', async t => {
  const f = await fixture(t);
  const {client, db} = await gptRun(f);
  withMethod(t, {name: 'gpt.save_draft'});
  withMethod(t, {name: 'gpt.ask_user'});
  await call(client, 'gpt.ask_user');
  const definition = JSON.parse(String(db.prepare('SELECT definition FROM projects').get()!.definition));
  definition.steps[0].tools = ['get_work_card', 'save_draft', 'submit_package'];
  db.prepare('UPDATE projects SET definition = ?').run(JSON.stringify(definition));
  await rejects(call(client, 'gpt.ask_user'), 'forbidden');
  await call(client, 'gpt.save_draft');
});

test('GPT 的项目和任务只来自凭证；用它的人要至少是成员', async t => {
  const f = await fixture(t);
  const other = await send(f.owner, 'createProject', {name: '另一个', module_id: 'k-test', type_id: null});
  const {client, task} = await gptRun(f);
  let seen: Ctx | undefined;
  withMethod(t, {name: 'gpt.get_work_card', input: z.looseObject({}), projectOf: (_, input) => input.project_id,
    run: ctx => {
      seen = ctx;
      return null;
    }});
  await call(client, 'gpt.get_work_card', {project_id: other.project_id, task_id: randomUUID()});
  assert.equal(seen!.role, '成员');
  assert.ok(seen!.actor.kind === 'gpt' && seen!.actor.project_id === f.projectId && seen!.actor.task_id === task);

  await send(f.owner, 'setMember', {project_id: f.projectId, user_id: f.users.member, role: '只读'});
  await rejects(call(client, 'gpt.get_work_card'), 'forbidden');
  await send(f.owner, 'setMember', {project_id: f.projectId, user_id: f.users.member, role: null});
  await rejects(call(client, 'gpt.get_work_card'), 'not_found');
});

test('这一轮已结束、占用过期或被别人接手：forbidden，说明这一轮已结束', async t => {
  let now = new Date('2026-01-01T00:00:00.000Z');
  const f = await fixture(t, {now: () => now});
  const {client, db, run, task} = await gptRun(f, {expires: '2026-01-01T00:15:00.000Z'});
  withMethod(t, {name: 'gpt.save_draft', write: true});
  const ended = async () => assert.match((await rejects(send(client, 'gpt.save_draft'), 'forbidden')).message, /这一轮已经结束/);

  now = new Date('2026-01-01T00:14:59.999Z');
  await send(client, 'gpt.save_draft');
  now = new Date('2026-01-01T00:15:00.000Z');
  await ended();
  db.exec("UPDATE claims SET expires_at = '2026-01-01T01:00:00.000Z'");
  await send(client, 'gpt.save_draft');

  // 同一个任务被另一轮占用
  const next = randomUUID();
  db.prepare(`INSERT INTO runs SELECT ?, project_id, task_id, point_id, kind, authorization_id, basis, user_id,
    started_at, NULL, NULL FROM runs WHERE id = ?`).run(next, run);
  db.prepare('UPDATE claims SET run_id = ? WHERE task_id = ?').run(next, task);
  await ended();
  db.prepare('UPDATE claims SET run_id = ? WHERE task_id = ?').run(run, task);
  await send(client, 'gpt.save_draft');

  db.prepare("UPDATE runs SET ended_at = '2026-01-01T00:16:00.000Z', end_reason = '停止' WHERE id = ?").run(run);
  await ended();
  db.prepare('UPDATE runs SET ended_at = NULL, end_reason = NULL WHERE id = ?').run(run);
  db.exec('DELETE FROM claims');
  await ended();
  assert.equal(db.prepare("SELECT count(*) AS n FROM requests WHERE method = 'gpt.save_draft'").get()!.n, 3);
});

test('等着写库的时候这一轮被结束了：也写不进去', async t => {
  const f = await fixture(t);
  const {client, db} = await gptRun(f);
  let ran = false;
  withMethod(t, {name: 'gpt.save_draft', write: true, run: () => ran = true,
    // 检查输入在开事务之前，正好用来模拟这段空当
    input: z.strictObject({}).refine(() => {
      db.exec("UPDATE runs SET ended_at = '2026-01-01T00:16:00.000Z', end_reason = '停止'");
      return true;
    })});
  await rejects(send(client, 'gpt.save_draft'), 'forbidden');
  assert.equal(ran, false);
});

test('每个写方法都要求 request_id', async t => {
  const f = await fixture(t);
  const {client} = await gptRun(f);
  const missing = (error: {details: Json}) => (error.details as {fields: string[]}).fields.includes('request_id');
  let writes = 0;
  for (const m of METHODS.values()) {
    if (!m.write) continue;
    writes++;
    const caller = m.who === 'gpt' ? client : f.owner;
    assert.ok(missing(await rejects(call(caller, m.name), 'invalid')), m.name);
    assert.ok(missing(await rejects(call(caller, m.name, {request_id: '不是编号'}), 'invalid')), m.name);
    assert.ok(!missing(await rejects(call(caller, m.name, {request_id: randomUUID(), 多余: 1}), 'invalid')), m.name);
  }
  assert.ok(writes >= 2);
  const complete = {name: '甲', module_id: 'k-test', type_id: null};
  assert.deepEqual((await rejects(call(f.owner, 'createProject', complete), 'invalid')).details, {fields: ['request_id']});
});

test('输入不对时，说清是哪几个字段', async t => {
  const {owner} = await fixture(t);
  const error = await rejects(send(owner, 'createProject', {name: ' ', type_id: 3, 多余: true}), 'invalid');
  assert.deepEqual((error.details as {fields: string[]}).fields.sort(), ['module_id', 'name', 'type_id', '多余'].sort());
  const loop: any = {};
  loop.loop = loop;
  for (const input of [loop, {n: 1n}, undefined, null, [], '文字'] as any[]) {
    await rejects(owner.call('getProject', input), 'invalid');
    await rejects(owner.call('createProject', input), 'invalid');
  }
});

test('重发同一请求只生效一次', async t => {
  const f = await fixture(t);
  const {owner, member} = f;
  const db = f.openDb();
  const before = Number(count(db, 'projects'));
  const input = {request_id: randomUUID(), name: '甲', module_id: 'k-test', type_id: null};
  const first = await call(owner, 'createProject', input);
  assert.deepEqual(await call(owner, 'createProject', input), first);
  const {type_id, module_id, name, request_id} = input;
  assert.deepEqual(await call(owner, 'createProject', {type_id, module_id, name, request_id}), first, '字段顺序不算不同');
  assert.deepEqual(await call(f.connect(f.open(), 'owner'), 'createProject', input), first, '换一个连接也一样');
  assert.equal(count(db, 'projects'), before + 1);

  const conflicts = [
    await rejects(call(owner, 'createProject', {...input, name: '乙'}), 'request_conflict'),
    await rejects(call(member, 'createProject', input), 'request_conflict'),
    await rejects(call(owner, 'setMember',
      {request_id, project_id: f.projectId, user_id: f.users.outsider, role: '只读'}), 'request_conflict'),
  ];
  for (const error of conflicts) assert.ok(!JSON.stringify(error).includes(first.project_id));
  assert.equal(count(db, 'projects'), before + 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM members WHERE user_id = ?').get(f.users.outsider)!.n, 0);
});

test('重发也先查角色；失败的请求不记，改好后能用同一编号', async t => {
  const f = await fixture(t);
  const input = {request_id: randomUUID(), project_id: f.projectId, user_id: randomUUID(), role: '只读'};
  await rejects(call(f.owner, 'setMember', input), 'not_found');
  const fixed = {...input, user_id: f.users.member, role: '负责人'};
  await call(f.owner, 'setMember', fixed);
  await call(f.owner, 'setMember', fixed);
  await send(f.member, 'setMember', {project_id: f.projectId, user_id: f.users.owner, role: '成员'});
  await rejects(call(f.owner, 'setMember', fixed), 'forbidden');
  await send(f.member, 'setMember', {project_id: f.projectId, user_id: f.users.owner, role: null});
  await rejects(call(f.owner, 'setMember', fixed), 'not_found');
});

test('GPT 重发按轮次区分：同一轮得到第一次的结果，用户和别的轮次都是冲突', async t => {
  const f = await fixture(t);
  let ran = 0;
  const run = () => ++ran;
  withMethod(t, {name: 'gpt.save_draft', write: true, run});
  withMethod(t, {name: 'userWrite', write: true, run});
  const first = await gptRun(f);
  const second = await gptRun(f, {step: 'T2'});
  const input = {request_id: randomUUID()};
  assert.equal(await call(first.client, 'gpt.save_draft', input), 1);
  assert.equal(await call(first.client, 'gpt.save_draft', input), 1);
  await rejects(call(second.client, 'gpt.save_draft', input), 'request_conflict');
  await rejects(call(f.member, 'userWrite', input), 'request_conflict');
  assert.equal(ran, 1);
});

test('不是成员看不出项目存不存在', async t => {
  const f = await fixture(t);
  const seen = [];
  for (const project_id of [f.projectId, randomUUID()]) {
    seen.push(await rejects(call(f.outsider, 'getProject', {project_id}), 'not_found'));
    seen.push(await rejects(send(f.outsider, 'setMember', {project_id, user_id: f.users.outsider, role: '负责人'}), 'not_found'));
  }
  for (const error of seen) {
    assert.equal(error.message, seen[0].message);
    assert.deepEqual(error.details, seen[0].details);
  }
  assert.deepEqual(await call(f.outsider, 'listProjects'), []);
});

test('只读和成员不能改成员；最后一个负责人移不走', async t => {
  const f = await fixture(t);
  const set = (who: 'owner' | 'member' | 'reader', target: keyof Fixture['users'], role: string | null) =>
    send(f[who], 'setMember', {project_id: f.projectId, user_id: f.users[target], role});
  const roles = async () => (await call(f.owner, 'getProject', {project_id: f.projectId})).members;
  const before = await roles();
  assert.deepEqual(before, [
    {user_id: f.users.owner, name: '赵甲', role: '负责人'},
    {user_id: f.users.member, name: '钱乙', role: '成员'},
    {user_id: f.users.reader, name: '孙丙', role: '只读'},
  ]);
  for (const who of ['member', 'reader'] as const) {
    await rejects(set(who, 'outsider', '只读'), 'forbidden');
    await rejects(set(who, who, '负责人'), 'forbidden');
    await rejects(set(who, who, null), 'forbidden');
  }
  await rejects(set('owner', 'owner', null), 'blocked');
  await rejects(set('owner', 'owner', '成员'), 'blocked');
  await rejects(set('owner', 'member', '主管'), 'invalid');
  await rejects(set('owner', 'outsider', null), 'not_found');
  await set('owner', 'owner', '负责人');
  assert.deepEqual(await roles(), before);

  await set('owner', 'member', '负责人');
  await set('member', 'owner', null);
  await rejects(call(f.owner, 'getProject', {project_id: f.projectId}), 'not_found');
  await rejects(set('member', 'member', null), 'blocked');
});

test('建项目：建项目的人是负责人，每一步都有任务，按需的也有', async t => {
  const now = new Date('2026-01-02T03:04:05.678Z');
  const f = await fixture(t, {typeId: '改造', now: () => now});
  const project = await call(f.reader, 'getProject', {project_id: f.projectId});
  assert.deepEqual(project.definition, JSON.parse(JSON.stringify(testModules.resolve('k-test', '改造'))));
  assert.equal(project.name, '测试项目');
  assert.equal(project.parent, null);
  const db = f.openDb();
  const tasks = db.prepare('SELECT * FROM tasks WHERE project_id = ?').all(f.projectId);
  assert.deepEqual(tasks.map(row => row.step_id).sort(), ['T1', 'T1x', 'T2', 'T3', 'T4']);
  assert.ok(tasks.every(row => row.status === 'todo' && row.submitted_version === null && row.returned_reason === null));
  assert.deepEqual({...db.prepare('SELECT created_by, created_at FROM projects').get()},
    {created_by: f.users.owner, created_at: now.toISOString()});
  assert.deepEqual(await call(f.reader, 'listProjects'),
    [{project_id: f.projectId, name: '测试项目', module_id: 'k-test', type_id: '改造', role: '只读'}]);
  await rejects(send(f.owner, 'createProject', {name: '甲', module_id: '没有', type_id: null}), 'not_found');
  await rejects(send(f.owner, 'createProject', {name: '甲', module_id: 'k-test', type_id: '没有'}), 'not_found');
  assert.equal(count(db, 'projects'), 1);
});

test('输入输出都是纯 JSON', async t => {
  const f = await fixture(t);
  const results: Record<string, () => Promise<any>> = {
    listModules: () => call(f.owner, 'listModules'),
    listProjects: () => call(f.owner, 'listProjects'),
    getProject: () => call(f.owner, 'getProject', {project_id: f.projectId}),
  };
  for (const [name, read] of Object.entries(results)) {
    const value = await read();
    const copy = JSON.parse(JSON.stringify(value));
    assert.deepEqual(value, copy, name);
    const target = Array.isArray(value) ? value[0] : value;
    for (const key of Object.keys(target)) target[key] = '改掉';
    assert.deepEqual(await read(), copy, `${name}：改返回值不影响下次读取`);
  }
  const input = {request_id: randomUUID(), name: '乙', module_id: 'k-test', type_id: null};
  const created = await call(f.owner, 'createProject', input);
  assert.deepEqual(created, JSON.parse(JSON.stringify(created)));
  const {project_id} = created;
  created.project_id = '改掉';
  assert.deepEqual(await call(f.owner, 'createProject', input), {project_id});
  assert.equal(await send(f.owner, 'setMember', {project_id, user_id: f.users.member, role: '只读'}), null);
});

test('意外出错：统一说“操作没有完成”，不带原文，写到一半的全部退回', async t => {
  const f = await fixture(t);
  const db = f.openDb();
  withMethod(t, {name: 'boom', write: true, run: ctx => {
    ctx.db.prepare('INSERT INTO files VALUES (?, 1)').run('a'.repeat(64));
    throw new Error(`EPERM ${f.dbPath}`);
  }});
  withMethod(t, {name: 'badSql', run: ctx => ctx.db.prepare('SELECT * FROM 没有的表').all() as any});
  for (const method of ['boom', 'badSql']) {
    const error = await rejects(method === 'boom' ? send(f.owner, method) : call(f.owner, method), 'invalid');
    assert.match(error.message, /^操作没有完成/);
    assert.equal(error.details, null);
  }
  assert.equal(count(db, 'files'), 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM requests WHERE method = 'boom'").get()!.n, 0);
  await call(f.owner, 'listProjects');

  f.service.close();
  assert.match((await rejects(call(f.owner, 'listProjects'), 'invalid')).message, /^操作没有完成/);
});

test('版本表不能改也不能删', async t => {
  const f = await fixture(t);
  const {run, task} = await gptRun(f);
  const db = openDatabase(f.dbPath);
  t.after(() => db.close());
  const [user, at] = [f.users.owner, '2026-01-01T00:00:00.000Z'];
  const [material, question, confirmation, note] = Array.from({length: 4}, () => randomUUID());
  const sha = 'a'.repeat(64);
  db.exec(`
    INSERT INTO files VALUES ('${sha}', 1);
    INSERT INTO materials VALUES ('${material}', '${f.projectId}', 0, 1);
    INSERT INTO questions VALUES ('${question}', '${f.projectId}', '${task}', '${run}', '{}', '${at}');
    INSERT INTO confirmations (id, project_id, point_id, fingerprint, items, status, requested_by, requested_at)
      VALUES ('${confirmation}', '${f.projectId}', 'P1', '${sha}', '[]', 'open', '${user}', '${at}');`);
  const rows: Record<string, string> = {
    material_versions: `'${material}', 1, '${sha}', '甲.pdf', '项目资料/甲.pdf', '${user}', '${at}'`,
    result_versions: `'${task}', 1, '${run}', 'gpt', '{}', '[]', '${user}', '${at}'`,
    basis_acks: `'${task}', 1, 'material:甲', '${sha}', '看过', '${user}', '${at}'`,
    run_notes: `'${note}', '${run}', '${task}', 'progress', '{}', '${user}', '${at}'`,
    answer_versions: `'${question}', 1, '{}', '${user}', '${at}'`,
    mainline_versions: `'${f.projectId}', 1, '{}', '${confirmation}', '${user}', '${at}'`,
  };
  for (const [table, values] of Object.entries(rows)) {
    db.exec(`INSERT INTO ${table} VALUES (${values})`);
    const before = db.prepare(`SELECT * FROM ${table}`).all();
    assert.throws(() => db.exec(`UPDATE ${table} SET created_at = '改掉'`), /只能加新版/, table);
    assert.throws(() => db.exec(`DELETE FROM ${table}`), /只能加新版/, table);
    assert.throws(() => db.exec(`INSERT OR REPLACE INTO ${table} VALUES (${values})`), /只能加新版/, table);
    assert.deepEqual(db.prepare(`SELECT * FROM ${table}`).all(), before);
  }
});

test('库自己也拦住说不通的数据', async t => {
  const f = await fixture(t);
  await gptRun(f);
  const db = openDatabase(f.dbPath);
  t.after(() => db.close());
  const [user, at] = [f.users.owner, '2026-01-01T00:00:00.000Z'];
  for (const [name, sql] of Object.entries({
    角色: `UPDATE members SET role = '主管'`,
    状态: `UPDATE tasks SET status = 'done'`,
    没有的成果版本: `UPDATE tasks SET submitted_version = 1`,
    没有的人: `INSERT INTO members VALUES ('${f.projectId}', '${randomUUID()}', '成员')`,
    没人决定的确认: `INSERT INTO confirmations (id, project_id, point_id, fingerprint, items, status, requested_by, requested_at)
      VALUES ('${randomUUID()}', '${f.projectId}', 'P1', 'x', '[]', 'confirmed', '${user}', '${at}')`,
    同一步两个任务: `INSERT INTO tasks (id, project_id, step_id) VALUES ('${randomUUID()}', '${f.projectId}', 'T1')`,
    定义不是JSON: `UPDATE projects SET definition = '{'`,
  })) {
    assert.throws(() => db.exec(sql), /constraint failed/, name);
  }
});

test('模块定义变了，老项目照旧', async t => {
  const f = await fixture(t);
  f.service.close();
  const changed = JSON.parse(readFileSync(path.join(fixtures, 'modules', 'k-test', 'module.json'), 'utf8'));
  changed.steps = changed.steps.filter((step: any) => step.id !== 'T4');
  for (const step of changed.steps) step.after = step.after?.filter((id: string) => id !== 'T4');
  changed.types = [];
  const root = path.join(f.dir, '新模块');
  mkdirSync(path.join(root, 'k-test'), {recursive: true});
  writeFileSync(path.join(root, 'k-test', 'module.json'), JSON.stringify(changed));

  const service = f.open({modules: loadModules({moduleRoots: [root], skillRoots: [skillRoot]})});
  const owner = f.connect(service, 'owner');
  const stepsOf = async (project_id: string) => (await call(owner, 'getProject', {project_id})).definition.steps.length;
  assert.equal(await stepsOf(f.projectId), 5);
  const fresh = await send(owner, 'createProject', {name: '新项目', module_id: 'k-test', type_id: null});
  assert.equal(await stepsOf(fresh.project_id), 4);
});
