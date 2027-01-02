import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync} from 'node:fs';
import type {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import path from 'node:path';
import type {TestContext} from 'node:test';
import {currentUpstream, definitionOf} from '../src/core/basis.ts';
import type {Card} from '../src/core/cards.ts';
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
// 再加三个专业模块：k-double 能单独做、由软件算，k-minutes 能单独做、由 GPT 做，k-shelf 是资料库
export const aloneModules = loadModules({moduleRoots: ['modules', 'alone'].map(name => path.join(fixtures, name)), skillRoots: [skillRoot]});

const TEMP_NAME = '底座 测试-';

// 这个进程和它开的进程，还开着 dir 里的哪些文件。Windows 上这样就删不掉，Linux 上照样能删、看不出来，所以在 Linux 上查。
// 删掉了但还开着的也算，名字后面会带 (deleted)
export function stillOpen(dir: string): string[] {
  if (process.platform !== 'linux') return [];
  const attempt = <T>(read: () => T[]): T[] => {
    try {
      return read();
    } catch {
      return []; // 查的时候刚好关了、退出了
    }
  };
  const children = attempt(() => readFileSync(`/proc/self/task/${process.pid}/children`, 'utf8').split(' ').filter(pid => pid !== ''));
  return ['self', ...children].flatMap(pid => attempt(() => readdirSync(`/proc/${pid}/fd`))
    .flatMap(fd => attempt(() => [readlinkSync(`/proc/${pid}/fd/${fd}`)]))).filter(file => file.startsWith(dir + path.sep));
}

type Cleanup = {dirs: string[]; closers: {close(): void}[]};
const cleanups = new WeakMap<TestContext, Cleanup>();

// 测试结束时先关掉 closers 里的库和读文件的进程，等都关完了，再删这个测试的临时目录；Windows 上文件刚关时可能还删不掉，所以重试。
// 不要另写 t.after 关它们：先登记的先执行，轮到它时目录已经在删了
function cleanupOf(t: TestContext): Cleanup {
  const known = cleanups.get(t);
  if (known) return known;
  const own: Cleanup = {dirs: [], closers: []};
  cleanups.set(t, own);
  t.after(async () => {
    for (const item of own.closers.reverse()) await item.close();
    const left = own.dirs.flatMap(stillOpen);
    for (const dir of own.dirs) rmSync(dir, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
    assert.deepEqual(left, [], '这些文件还开着，在 Windows 上会删不掉');
  });
  return own;
}

export const closersOf = (t: TestContext) => cleanupOf(t).closers;

export function tempDir(t: TestContext): {dir: string; closers: {close(): void}[]} {
  const {dirs, closers} = cleanupOf(t);
  const dir = mkdtempSync(path.join(tmpdir(), TEMP_NAME));
  dirs.push(dir);
  return {dir, closers};
}

// 在测试模块上改几处，另存成一份模块来加载，这样也经过加载时的检查
export function moduleVariant(t: TestContext, edit: (step: (id: string) => any, definition: any) => void): ModuleSet {
  const root = tempDir(t).dir;
  const definition = JSON.parse(readFileSync(path.join(fixtures, 'modules', 'k-test', 'module.json'), 'utf8'));
  edit(id => definition.steps.find((item: {id: string}) => item.id === id), definition);
  mkdirSync(path.join(root, 'k-test'));
  writeFileSync(path.join(root, 'k-test', 'module.json'), JSON.stringify(definition));
  return loadModules({moduleRoots: [root], skillRoots: [skillRoot]});
}

type Who = 'owner' | 'member' | 'reader' | 'outsider';
type OpenOptions = {modules?: ModuleSet; now?: () => Date};
export type Fixture = Record<Who, Client> & {
  service: Service; projectId: string; dbPath: string; dir: string;
  closers: {close(): void}[]; // 放在 dir 里的库都登记到这里，测试结束时先关掉再删目录
  users: Record<Who, string>; // 四个人的用户编号
  open(options?: OpenOptions): Service; // 在同一个库上再开一个服务
  connect(service: Service, who: Who): Client;
  openDb(): DatabaseSync; // 绕过服务直接读写库，测试结束时自动关
};

export async function fixture(t: TestContext, options: {typeId?: string | null} & OpenOptions = {}): Promise<Fixture> {
  const {dir, closers} = tempDir(t);
  const dbPath = path.join(dir, '数据', '项目 库.db');

  const open = (o: OpenOptions = {}) => {
    const opened = openService({dbPath, modules: o.modules ?? options.modules ?? testModules, now: o.now ?? options.now});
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
    service, projectId, dbPath, dir, closers, users, open, connect, openDb, owner,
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

// 只给测试用：绕过服务，直接往库里写一版成果。submit 为 false 时只是草稿；不写 basis 就记下现在全部要用的上游
export function seedResult(db: DatabaseSync, projectId: string, stepId: string, payload: {[key: string]: Json} = {},
  {basis, waived = [], submit = true}: {basis?: Json; waived?: string[]; submit?: boolean} = {}): {task_id: string; version: number} {
  const task = db.prepare(`SELECT t.id, p.created_by FROM tasks t JOIN projects p ON p.id = t.project_id
    WHERE p.id = ? AND t.step_id = ?`).get(projectId, stepId)!;
  const taskId = String(task.id);
  const version = 1 + Number(db.prepare('SELECT count(*) AS n FROM result_versions WHERE task_id = ?').get(taskId)!.n);
  const step = definitionOf({db}, projectId).steps.find(item => item.id === stepId)!;
  const recorded = basis ?? currentUpstream({db, now: new Date()}, projectId, step, waived);
  db.prepare(`INSERT INTO result_versions (task_id, version, origin, payload, basis, waived, created_by, created_at)
    VALUES (?, ?, 'user', ?, ?, ?, ?, '2026-01-01T00:00:00.000Z')`)
    .run(taskId, version, JSON.stringify(payload), JSON.stringify(recorded), JSON.stringify(waived), task.created_by);
  if (submit) db.prepare("UPDATE tasks SET submitted_version = ?, status = 'submitted' WHERE id = ?").run(version, taskId);
  return {task_id: taskId, version};
}

// 只给测试用：给这一步现在交回的那一版写一条确认记录；再写一次，就是更新的一条
export function seedConfirmation(db: DatabaseSync, projectId: string, stepId: string, conclusion: string,
  status: 'open' | 'confirmed' | 'withdrawn' = 'confirmed'): void {
  const task = db.prepare(`SELECT t.id, t.submitted_version, p.created_by FROM tasks t JOIN projects p ON p.id = t.project_id
    WHERE p.id = ? AND t.step_id = ?`).get(projectId, stepId)!;
  const at = '2026-01-01T00:00:00.000Z';
  const items = [{conclusion, step_id: stepId, task_id: task.id, version: task.submitted_version}];
  const decided = status === 'open' ? [null, null, null] : [task.created_by, '赵甲', at];
  const withdrawn = status === 'withdrawn' ? [task.created_by, at, '要改'] : [null, null, null];
  db.prepare(`INSERT INTO confirmations (id, project_id, point_id, fingerprint, items, status, requested_by, requested_at,
    decided_by, decided_name, decided_at, withdrawn_by, withdrawn_at, withdrawn_reason)
    VALUES (?, ?, '测试确认点', '测试', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(randomUUID(), projectId, JSON.stringify(items), status, task.created_by, at, ...decided, ...withdrawn);
}

type Extra = {title?: string; narrative?: string; facts?: Json[]; summary?: string};

// 测试模块里每一步都能交回的一份成果
export function resultOf(step: string, {title = '成果', narrative = '正文', facts = [], summary = '第一稿'}: Extra = {}): any {
  const conclusions: Record<string, any> = {
    T1x: {'甲.0': {summary}},
    T2: {'甲.1': {summary, mainline: {1: `判断：${summary}`}}},
    T3: {'甲.2': {summary, mainline: {2: `任务：${summary}`}}},
    T5: {'乙.1': {summary}},
  };
  return structuredClone({
    title, narrative, facts, assumptions: [], questions: [], actions: [],
    ...step === 'T1' ? {data: {tables: {清单: {columns: ['名称', '数量'], rows: [{cells: {名称: '桌子', 数量: 2}}]}}}} : {},
    ...conclusions[step] ? {conclusions: conclusions[step]} : {},
  });
}

export const fact = (source: Json, mark = '●') => ({text: '一条事实', source, mark});

// 在 fixture 上加：可拨动的时间、开一轮 GPT、直接交一份成果
export async function bench(t: TestContext, options: {typeId?: string; modules?: ModuleSet} = {}) {
  const at = (minutes: number) => new Date(Date.parse('2026-01-01T00:00:00.000Z') + minutes * 60_000);
  const clock = {now: at(0)};
  const f = await fixture(t, {...options, now: () => clock.now});
  const db = f.openDb();
  const project_id = f.projectId;
  const progress = () => call(f.reader, 'getProgress', {project_id});
  const step = async (id: string) => (await progress()).steps.find((item: any) => item.step_id === id);
  const save = (client: Client, step_id: string, result: Json, o: {[key: string]: Json} = {}) =>
    send(client, 'saveUserResult', {project_id, step_id, expected_version: 0, result, origin: 'user', ...o});
  return {
    ...f, db, clock, at, progress, step, save,
    count: (table: string) => Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n),
    async material(name: string, sha: string) {
      const {material_id} = await send(f.owner, 'registerMaterial',
        {project_id, name, rel_path: `项目资料/${name}`, sha256: sha.repeat(64), size: 1});
      return String(material_id);
    },
    // 登记这份资料的一版有多少页
    pages: (material_id: string, count: number | null, o: {version?: number; state?: string; unit?: string | null} = {}) =>
      send(f.member, 'setMaterialPages', {project_id, material_id, version: 1, state: '已读', unit: '页', count, ...o}),
    hide: (material_id: string, hidden = true) => send(f.owner, 'setMaterialHidden', {project_id, material_id, hidden}),
    authorize: (step_id: string, o: {material_ids?: string[]; waived?: string[]} = {}) =>
      send(f.owner, 'authorizeWork', {project_id, step_ids: [step_id], material_ids: [], waived: [], ...o}),
    // 授权、开工、取凭证，返回这一轮的 GPT
    // 凭证只有发它的那个服务认，所以 client 连在另开的服务上时，service 也要给那一个
    async round(step_id: string, o: {client?: Client; service?: Service; material_ids?: string[]; waived?: string[]} = {}) {
      const {client = f.owner, service = f.service, ...rest} = o;
      await this.authorize(step_id, rest);
      const {run_id} = await send(client, 'startRun', {project_id, step_id});
      const gpt = service.connect((await call(client, 'openRunToken', {run_id})).token);
      return {
        run_id, gpt,
        card: () => call(gpt, 'gpt.get_work_card'),
        draft: (result: Json) => send(gpt, 'gpt.save_draft', {result}),
        submit: (answers: Json = [{item: '有依据', ok: true, note: ''}]) => send(gpt, 'gpt.submit_package', {answers}),
        stop: () => send(client, 'stopRun', {run_id, reason: '停'}),
      };
    },
    // 用户直接交一份
    async deliver(step_id: string, extra: Extra | {[key: string]: Json} = {}) {
      const {latest_version} = await step(step_id);
      return save(f.owner, step_id, resultOf(step_id, extra), {expected_version: latest_version ?? 0});
    },
    // 直接改库造出“已退回”：不写结论的步骤不在任何确认卡上，没有方法能退回
    sendBack(step_id: string, reason = '要改') {
      db.prepare("UPDATE tasks SET submitted_version = NULL, status = 'returned', returned_reason = ? WHERE project_id = ? AND step_id = ?")
        .run(reason, project_id, step_id);
    },
    changeDefinition(edit: (step: (id: string) => any) => void) {
      const definition = JSON.parse(String(db.prepare('SELECT definition FROM projects WHERE id = ?').get(project_id)!.definition));
      edit(id => definition.steps.find((item: {id: string}) => item.id === id));
      db.prepare('UPDATE projects SET definition = ? WHERE id = ?').run(JSON.stringify(definition), project_id);
    },
    request: async (point_id: string, client: Client = f.member): Promise<string> =>
      (await send(client, 'requestConfirmation', {project_id, point_id})).confirmation_id,
    showCard: (confirmation_id: string, client: Client = f.reader): Promise<Card> =>
      call(client, 'getConfirmation', {confirmation_id}) as Promise<any>,
    // review_id 是看卡片时看到的那次复核；没复核过就是 null
    confirm: (confirmation_id: string, client: Client = f.owner, review_id: string | null = null) =>
      send(client, 'confirm', {confirmation_id, review_id}),
    withdraw: (confirmation_id: string) => send(f.owner, 'withdrawConfirmation', {confirmation_id, reason: '要改'}),
    mainline: (version?: number) => call(f.reader, 'getMainline', {project_id, ...version ? {version} : {}}),
    // 开一轮复核并取凭证
    async review(point_id: string, client: Client = f.member) {
      const {run_id, expires_at} = await send(client, 'startReview', {project_id, point_id});
      const gpt = f.service.connect((await call(client, 'openRunToken', {run_id})).token);
      return {run_id, expires_at, gpt, save: (items: Json = []) => send(gpt, 'gpt.save_review', {items})};
    },
    // 不写 seen 就是照现在显示的点
    acknowledge: async (step_id: string, client: Client = f.owner, seen?: Json) => {
      const shown = await step(step_id);
      return send(client, 'acknowledgeChanges',
        {project_id, step_id, version: shownIn(shown), note: '看过', seen: seen ?? seenIn(shown.stale)});
    },
  };
}

// 点“看过，不用改”时交回的内容：显示的变化里“有新版”的那几条
export const seenIn = (stale: any[]): any[] => stale.filter(item => item.reason === '有新版')
  .map(({kind, id, current_version}) => ({kind, id, current_version}));

// 进度里这一步显示的是成果的哪一版；还没有成果时随便写一版
export const shownIn = (step: any): number => step.version ?? step.latest_version ?? 1;

export type Bench = Awaited<ReturnType<typeof bench>>;

// 报错里指出的位置
export const places = (error: ApiError) => (error.details as {problems: {at: string; reason: string}[]}).problems.map(item => item.at);
