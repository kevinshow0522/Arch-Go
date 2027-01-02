import {createHash, randomBytes, randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {z} from 'zod';
import {digest} from './basis.ts';
import {openDatabase, transaction} from './database.ts';
import {ApiError} from './errors.ts';
import type {Json} from './errors.ts';
import {aloneMethods} from './methods/alone.ts';
import {confirmationMethods} from './methods/confirmations.ts';
import {gptWorkMethods} from './methods/gpt-work.ts';
import {historyMethods} from './methods/history.ts';
import {materialMethods} from './methods/materials.ts';
import {projectMethods, requireRole, roleIn} from './methods/projects.ts';
import {readingMethods, recordRead} from './methods/reading.ts';
import type {ReadOutcome} from './methods/reading.ts';
import {resultMethods} from './methods/results.ts';
import {renewClaims, runMethods, whyOver} from './methods/runs.ts';
import {GPT_TOOLS} from './module-definition.ts';
import type {ModuleSet, ResolvedDef} from './module-definition.ts';

export type Role = '负责人' | '成员' | '只读';
export type Service = { // 只给宿主程序用，不经过 call
  createUser(name: string): string;
  renameUser(userId: string, name: string): void; // 编号不变，以前的记录还是这个人的
  listUsers(): {id: string; name: string}[];
  issueUserCredential(userId: string): string;
  connect(token: string): Connection;
  close(): void;
};
export type Client = {call(method: string, input: Json): Promise<Json>};
export type Connection = Client & {
  // 应用把资料内容给了 GPT 以后登记，没给成的写上原因；同一次读的几条一起登记。不是工具，GPT 用 call 叫不到。这里拒绝了，内容就不能给
  recordRead(...outcomes: ReadOutcome[]): Promise<void>;
};

export type Actor =
  | {kind: 'user'; user_id: string; name: string}
  | {kind: 'gpt'; user_id: string; name: string; run_id: string; run_kind: 'work' | 'review'; project_id: string; task_id: string;
    token_no: number}; // 和 runs.token_no 相同的才是最新发的那个
type GptActor = Extract<Actor, {kind: 'gpt'}>;
export type TokenStore = {issue(actor: Actor): string; verify(token: string): Actor | null; rename(userId: string, name: string): void};
export type Ctx = {db: DatabaseSync; actor: Actor; now: Date; modules: ModuleSet; tokens: TokenStore; role: Role | null;
  definitions?: Map<string, ResolvedDef>}; // 这一次调用里读过的流程定义，调用完就丢，见 definitionOf
export type MethodDef = {
  name: string;
  who: 'user' | 'gpt';
  write: boolean;
  minRole: Role | null; // gpt 方法不写时按“成员”查
  input: z.ZodType; // 用 z.strictObject；写方法的 request_id 由分发统一检查和取下，这里不写
  projectOf(ctx: Ctx, input: any): string | null; // 只对用户凭证有用：GPT 的项目来自凭证
  run(ctx: Ctx, input: any): Json; // 已经在事务里
};

function register(defs: MethodDef[]): ReadonlyMap<string, MethodDef> {
  const methods = new Map<string, MethodDef>();
  for (const def of defs) {
    if (methods.has(def.name)) throw new Error(`方法重名：${def.name}`);
    if ((def.who === 'gpt') !== def.name.startsWith('gpt.')) throw new Error(`方法名和使用者对不上：${def.name}`);
    methods.set(def.name, def);
  }
  return methods;
}

export const METHODS = register([...projectMethods, ...materialMethods, ...runMethods, ...resultMethods, ...gptWorkMethods,
  ...readingMethods, ...confirmationMethods, ...historyMethods, ...aloneMethods]);

function tokenStore(): TokenStore {
  const actors = new Map<string, Actor>(); // 键是凭证的 SHA-256
  const key = (token: string) => createHash('sha256').update(token).digest('hex');
  return {
    issue(actor) {
      // GPT 凭证有没有作废由库说了算，这里只是不让旧的越积越多：同一个人在同一个任务上只留最新的
      for (const [id, old] of actors) {
        if (actor.kind === 'gpt' && old.kind === 'gpt' && old.user_id === actor.user_id && old.task_id === actor.task_id) {
          actors.delete(id);
        }
      }
      const token = randomBytes(32).toString('base64url');
      actors.set(key(token), Object.freeze({...actor}));
      return token;
    },
    verify: token => typeof token === 'string' ? actors.get(key(token)) ?? null : null,
    rename(userId, name) {
      for (const [id, actor] of actors) if (actor.user_id === userId) actors.set(id, Object.freeze({...actor, name}));
    },
  };
}

function personName(name: string): string {
  if (!name.trim()) throw new ApiError('invalid', '名字不能为空。');
  return name.trim();
}
const noUser = () => new ApiError('not_found', '没有这个用户。');

const badToken = () => new ApiError('forbidden', '凭证无效或已经作废，请重新连接。');

// 这一轮没结束，占用还是它的，没过期，而且没有重新发过凭证
function checkRun(db: DatabaseSync, actor: GptActor, now: Date): void {
  const active = db.prepare(`
    SELECT 1 FROM runs r JOIN claims c ON c.run_id = r.id AND c.user_id = r.user_id
    WHERE r.id = ? AND r.kind = ? AND r.user_id = ? AND r.project_id = ? AND r.token_no = ?
      AND r.ended_at IS NULL AND c.task_id = ? AND (r.kind = 'review' OR r.task_id = c.task_id) AND c.expires_at > ?`)
    .get(actor.run_id, actor.run_kind, actor.user_id, actor.project_id, actor.token_no, actor.task_id, now.toISOString());
  if (!active) throw whyOver(db, actor.run_id, now) ?? badToken();
}

function toolsOf(db: DatabaseSync, actor: GptActor): readonly string[] {
  if (actor.run_kind === 'review') return GPT_TOOLS.review;
  const row = db.prepare(`
    SELECT t.step_id, p.definition FROM tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = ? AND p.id = ?`)
    .get(actor.task_id, actor.project_id);
  const definition: ResolvedDef | null = row ? JSON.parse(String(row.definition)) : null;
  const listed = definition?.steps.find(step => step.id === row!.step_id)?.tools ?? [];
  return GPT_TOOLS.work.filter(tool => listed.includes(tool));
}

function findMethod(db: DatabaseSync, actor: Actor, name: string): MethodDef {
  const def = METHODS.get(name);
  if (!def) throw new ApiError('not_found', '没有这个操作。');
  if (def.who !== actor.kind) {
    throw new ApiError('forbidden', actor.kind === 'gpt' ? '这个操作只能由人来做。' : '这个操作只能由 GPT 在任务里做。');
  }
  if (actor.kind === 'gpt' && !toolsOf(db, actor).includes(name.slice('gpt.'.length))) {
    throw new ApiError('forbidden', '这一步没有给 GPT 这个工具。');
  }
  return def;
}

const badInput = (fields: string[]) =>
  new ApiError('invalid', '填写的内容不对，请检查后再试。', {fields: [...new Set(fields)].filter(Boolean)});

// raw 是调用方给的原样内容，用来比对重发的请求；input 是检查过的
function readInput(def: MethodDef, value: unknown): {requestId: string | null; raw: Json; input: unknown} {
  let raw: any;
  try {
    raw = JSON.parse(JSON.stringify(value));
  } catch {
    throw badInput([]);
  }
  let rest = raw;
  let requestId: string | null = null;
  const wrong: string[] = [];
  if (def.write) {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) ({request_id: requestId, ...rest} = raw);
    if (!z.uuid().safeParse(requestId).success) wrong.push('request_id');
  }
  const parsed = def.input.safeParse(rest);
  for (const issue of parsed.error?.issues ?? []) {
    const at = issue.path.map(String);
    if (issue.code === 'unrecognized_keys') wrong.push(...issue.keys.map(key => [...at, key].join('.')));
    else wrong.push(at.join('.'));
  }
  if (wrong.length || !parsed.success) throw badInput(wrong);
  return {requestId, raw, input: parsed.data};
}

function checkRole(ctx: Ctx, def: MethodDef, input: unknown): Role | null {
  const {db, actor} = ctx;
  const need = def.minRole ?? (actor.kind === 'gpt' ? '成员' : null);
  const projectId = actor.kind === 'gpt' ? actor.project_id : def.projectOf(ctx, input);
  if (need !== null) return requireRole(db, projectId, actor.user_id, need);
  return projectId === null ? null : roleIn(db, projectId, actor.user_id);
}

function runOnce(ctx: Ctx, def: MethodDef, requestId: string, raw: Json, input: unknown): string {
  const {db, actor, now} = ctx;
  const who = actor.kind === 'gpt' ? actor.run_id : actor.user_id;
  const sha256 = digest(raw);
  const earlier = db.prepare('SELECT actor, method, input_sha256, response FROM requests WHERE id = ?').get(requestId);
  if (earlier) {
    if (earlier.actor === who && earlier.method === def.name && earlier.input_sha256 === sha256) return String(earlier.response);
    throw new ApiError('request_conflict', '这个请求编号已经用在别的操作上了，请重新操作一次。');
  }
  const response = JSON.stringify(def.run(ctx, input));
  db.prepare('INSERT INTO requests (id, actor, method, input_sha256, response, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(requestId, who, def.name, sha256, response, now.toISOString());
  return response;
}

// 意外错误的原文可能带本机路径，只说没完成，也不留 cause
function plainly<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    throw error instanceof ApiError ? error : new ApiError('invalid', '操作没有完成，请再试一次。');
  }
}

export function openService(options: {dbPath: string; modules: ModuleSet; now?: () => Date}): Service {
  const {modules, now = () => new Date()} = options;
  const db = openDatabase(options.dbPath);
  const tokens = tokenStore();

  function dispatch(token: string, choose: (actor: Actor) => MethodDef, value: unknown): Json {
    const actor = tokens.verify(token);
    if (!actor) throw badToken();
    if (actor.kind === 'gpt') checkRun(db, actor, now());
    const def = choose(actor);
    const {requestId, raw, input} = readInput(def, value);
    const text = transaction(db, () => {
      const ctx: Ctx = {db, actor, now: now(), modules, tokens, role: null, definitions: new Map()};
      // 等锁的时候，这一轮可能刚被结束，拿到锁后再查一次
      if (actor.kind === 'gpt') checkRun(db, actor, ctx.now);
      ctx.role = checkRole(ctx, def, input);
      const response = requestId === null ? JSON.stringify(def.run(ctx, input)) : runOnce(ctx, def, requestId, raw, input);
      if (actor.kind === 'gpt') renewClaims(ctx, actor.run_id); // 只是读也算有动静
      return response;
    });
    return JSON.parse(text);
  }

  return {
    createUser(name) {
      const id = randomUUID();
      db.prepare('INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)').run(id, personName(name), now().toISOString());
      return id;
    },
    renameUser(userId, name) {
      const {changes} = db.prepare('UPDATE users SET name = ? WHERE id = ?').run(personName(name), userId);
      if (!changes) throw noUser();
      tokens.rename(userId, personName(name)); // 确认时记的名字取自凭证
    },
    listUsers: () => db.prepare('SELECT id, name FROM users ORDER BY rowid').all()
      .map(row => ({id: String(row.id), name: String(row.name)})),
    issueUserCredential(userId) {
      const user = db.prepare('SELECT name FROM users WHERE id = ?').get(userId);
      if (!user) throw noUser();
      return tokens.issue({kind: 'user', user_id: userId, name: String(user.name)});
    },
    connect: token => ({
      call: async (method, input) => plainly(() => dispatch(token, actor => findMethod(db, actor, method), input)),
      recordRead: async (...outcomes) => plainly(() => {
        dispatch(token, actor => {
          for (const {tool} of outcomes) findMethod(db, actor, `gpt.${tool}`); // 能用这个读取工具，才能登记用它读的
          return recordRead;
        }, outcomes);
      }),
    }),
    close() {
      if (db.isOpen) db.close();
    },
  };
}
