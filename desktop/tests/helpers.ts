import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import type {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import path from 'node:path';
import type {TestContext} from 'node:test';
import {openDatabase} from '../src/core/database.ts';
import {ApiError} from '../src/core/errors.ts';
import type {ErrorCode, Json} from '../src/core/errors.ts';
import {loadModules} from '../src/core/module-definition.ts';
import type {ModuleSet} from '../src/core/module-definition.ts';
import {openService} from '../src/core/service.ts';
import type {Client, Service} from '../src/core/service.ts';

export const fixtures = path.join(import.meta.dirname, 'fixtures');
export const skillRoot = path.join(fixtures, 'skills');
export const testModules = loadModules({moduleRoots: [path.join(fixtures, 'modules')], skillRoots: [skillRoot]});

const TEMP_NAME = '底座 测试-';

// 测试结束时先关掉 closers 里的连接，再删目录；Windows 上文件刚关时可能还删不掉，所以重试。
// 不要另写 t.after 关库：先登记的先执行，轮到它时目录已经在删了
export function tempDir(t: TestContext): {dir: string; closers: {close(): void}[]} {
  const dir = mkdtempSync(path.join(tmpdir(), TEMP_NAME));
  const closers: {close(): void}[] = [];
  t.after(() => {
    for (const item of closers.reverse()) item.close();
    rmSync(dir, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
  });
  return {dir, closers};
}

type Who = 'owner' | 'member' | 'reader' | 'outsider';
type OpenOptions = {modules?: ModuleSet; now?: () => Date};
export type Fixture = Record<Who, Client> & {
  service: Service; projectId: string; dbPath: string; dir: string;
  users: Record<Who, string>; // 四个人的用户编号
  open(options?: OpenOptions): Service; // 在同一个库上再开一个服务
  connect(service: Service, who: Who): Client;
  openDb(): DatabaseSync; // 绕过服务直接读写库，测试结束时自动关
};

export async function fixture(t: TestContext, options: {typeId?: string | null; now?: () => Date} = {}): Promise<Fixture> {
  const {dir, closers} = tempDir(t);
  const dbPath = path.join(dir, '数据', '项目 库.db');

  const open = (o: OpenOptions = {}) => {
    const opened = openService({dbPath, modules: o.modules ?? testModules, now: o.now ?? options.now});
    closers.push(opened);
    return opened;
  };
  const openDb = () => {
    const db = openDatabase(dbPath);
    closers.push({close: () => db.isOpen && db.close()});
    return db;
  };

  const service = open();
  const users = {
    owner: service.createUser('赵甲'),
    member: service.createUser('钱乙'),
    reader: service.createUser('孙丙'),
    outsider: service.createUser('李丁'),
  };
  const connect = (on: Service, who: Who) => on.connect(on.issueUserCredential(users[who]));
  const owner = connect(service, 'owner');

  const {project_id: projectId} = await send(owner, 'createProject',
    {name: '测试项目', module_id: 'k-test', type_id: options.typeId ?? null});
  await send(owner, 'setMember', {project_id: projectId, user_id: users.member, role: '成员'});
  await send(owner, 'setMember', {project_id: projectId, user_id: users.reader, role: '只读'});

  return {
    service, projectId, dbPath, dir, users, open, connect, openDb, owner,
    member: connect(service, 'member'),
    reader: connect(service, 'reader'),
    outsider: connect(service, 'outsider'),
  };
}

export async function call(client: Client, method: string, input: {[key: string]: Json} = {}): Promise<any> {
  return client.call(method, input);
}

// 调写方法，自动带一个新的 request_id
export async function send(client: Client, method: string, input: {[key: string]: Json} = {}): Promise<any> {
  return client.call(method, {request_id: randomUUID(), ...input});
}

export function assertApiError(error: unknown, code: ErrorCode): asserts error is ApiError {
  assert.ok(error instanceof ApiError, String(error));
  assert.equal(error.code, code, error.message);
  assert.match(error.message.replaceAll('GPT', ''), /^[^A-Za-z]*[。？]$/, '报错要是中文，除了 GPT 不带英文');
  assert.equal(error.cause, undefined);
  assert.ok(!(error.message + JSON.stringify(error)).includes(TEMP_NAME), '报错里不能有本机路径');
}

export async function rejects(promise: Promise<unknown>, code: ErrorCode): Promise<ApiError> {
  const error = await promise.then(() => assert.fail(`应该被拒绝（${code}）`), (e: unknown) => e);
  assertApiError(error, code);
  return error;
}

export function throws(run: () => unknown, code: ErrorCode): ApiError {
  try {
    run();
  } catch (error) {
    assertApiError(error, code);
    return error;
  }
  return assert.fail(`应该报错（${code}）`);
}
