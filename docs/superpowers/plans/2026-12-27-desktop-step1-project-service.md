# 桌面应用第 1 步：底座（项目服务）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做出所有 K 模块共用的项目服务：流程从模块定义读，只有人能确认，多人同时用不互相报错，以后能搬到云服务器。

**Architecture:** 新代码放在 `desktop/src/core/`，是一个只收发 JSON 的服务：调用方拿一个凭证，通过 `call(方法名, 参数)` 操作，服务按凭证决定能不能做。流程写在 `module.json`，建项目时存一份进库。“需要重看”不存标记，而是每次拿成果记下的依据和现状比出来。本机文件夹由单独的 `desktop/src/local/` 管，服务不知道任何本机路径。

**Tech Stack:** Node.js 24、TypeScript 7.1.2（只做类型检查，Node 直接运行 `.ts`）、`node:sqlite`、zod 4.6.7、`node:test`。

**Spec:** `docs/superpowers/specs/2026-12-26-windows-desktop-app-design.md`（第 5–9、11 节）、`docs/superpowers/specs/2026-12-26-k-suite-framework.md`（第 5、6、8 节）

## 和设计不同的一处，请审阅时定

设计写的是在现有项目服务上加“执行规则 2”。读完代码后，本计划改为**新写一份服务，旧代码一个字不动**。旧服务有四处和新要求相反，每一处都要整段覆盖：

| 旧服务 | 新要求 |
| --- | --- |
| 确认靠一段“来源”文字，AI 也能填 | 看凭证，不看文字 |
| 每个任务里存一份资料全文，总共最多 12 万字 | 只存编号、版本和哈希 |
| 记录里存本机绝对路径 | 库里没有本机路径 |
| 章节、工作包和上游要求写死在多个文件里 | 从模块定义读 |

- **好处**：旧库、旧连接和现有测试不会被影响，两套规则不会混在一起。
- **代价**：任务、版本和变更影响这几块要重写并重新测试。
- 旧代码只引用一处：`workflow-records.mjs` 的 `safeRecordFile`（检查相对路径）。

## 执行条件

第 0 步的真机结果只决定引擎用做法 A 还是 B，不影响本计划。设计规定“上一步验收过才开下一步”，所以要么等第 0 步报告，要么由用户同意先做这一步。

## Global Constraints

- 新代码只放 `desktop/`，不引用 `desktop/spike/`；不改 `workflow/` 下任何文件，否则哈希清单会失败。
- `typescript` 锁定 `7.1.2`，`zod` 锁定 `4.6.7`，`@types/node` 锁定 `24.19.5`，不用 `^`。`engines.node` 为 `>=24`。
- TypeScript 只用 Node 能直接去掉类型的写法（`erasableSyntaxOnly`），导入写全 `.ts` 后缀。
- 数据库版本号为 `4`，且旧服务必须打不开它。
- 服务的输入输出都是能直接转成 JSON 的数据；数据库、报错和返回值里都不出现本机绝对路径或凭证。
- GPT 凭证只能调用 `gpt.` 开头的方法；用户凭证只能调用其余方法。默认拒绝，没登记的方法一律不存在。
- 所有写方法必须带 `request_id`（UUID）。同一编号、同一操作者、同一内容重发，返回第一次的结果。
- 编号一律 `randomUUID()`。版本表只增不改。每条写入都记 `created_by`（用户编号）。
- 角色只有 `负责人`、`成员`、`只读`。占用时限 `CLAIM_TTL_MS = 15 * 60_000`。
- 仓库是公开的：测试数据全部虚构，不出现真实项目、人名和私有仓库内容。
- 给用户看的报错用中文，不带堆栈和英文代号。

## Review Focus

1. 电脑休眠半小时后醒来，原来那轮 GPT 接着写：拒绝，说明这一轮已结束，草稿还在，点继续后能接上。（任务 4）
2. 成员做到一半被移出项目：占用马上释放，他的凭证和他那轮 GPT 都不能再写，草稿保留。（任务 4）
3. 用户在资源管理器里改了或删了已导入的文件：报“内容变了”或“找不到”，不拿改过的文件当原来那版用。（任务 3）
4. 应用升级后模块定义变了：老项目按建项目时的步骤继续，不会突然多出或少掉步骤。（任务 2）
5. 两人几乎同时点同一张确认卡，一个确认、一个退回：先到的生效，后到的提示“已经处理过”，不会两个都生效。（任务 6）

## 文件

| 文件 | 负责什么 |
| --- | --- |
| `desktop/package.json`、`desktop/tsconfig.json` | 桌面应用的工程文件，第 2 步继续用 |
| `desktop/src/core/module-definition.ts` | 读、检查模块定义，套用项目类型，切方法段落 |
| `desktop/src/core/database.ts` | 开库、建表、版本号、事务 |
| `desktop/src/core/service.ts` | 凭证、分发、角色检查、请求编号、JSON 客户端 |
| `desktop/src/core/errors.ts` | `ApiError` 和错误代号 |
| `desktop/src/core/result-schema.ts` | 成果格式和检查 |
| `desktop/src/core/basis.ts` | 依据：记录、摘要、找出过期的依据 |
| `desktop/src/core/methods/projects.ts` | 项目、成员、上级项目 |
| `desktop/src/core/methods/materials.ts` | 资料 |
| `desktop/src/core/methods/runs.ts` | 开工授权、占用、轮次 |
| `desktop/src/core/methods/results.ts` | GPT 的工作工具、用户改成果 |
| `desktop/src/core/methods/confirmations.ts` | 复核、确认卡、主线卡 |
| `desktop/src/local/workspace.ts` | 本机文件夹、复制文件、算哈希 |
| `desktop/tests/fixtures/modules/k-test/module.json` | 假模块 |

K-Project 的真实定义不在这一步写，按设计放在第 3 步。

---

### Task 1: 工程和模块定义

**Files:**
- Create: `desktop/package.json`、`desktop/package-lock.json`、`desktop/tsconfig.json`
- Create: `desktop/src/core/errors.ts`、`desktop/src/core/module-definition.ts`
- Create: `desktop/tests/fixtures/modules/k-test/module.json`、`desktop/tests/fixtures/skills/test-skill/SKILL.md`
- Modify: `.github/workflows/verify.yml`
- Test: `desktop/tests/core/module-definition.test.ts`

**Interfaces:**
- Produces:

```ts
export type ErrorCode = 'forbidden' | 'invalid' | 'not_found' | 'changed' | 'busy' | 'blocked' | 'request_conflict';
export class ApiError extends Error { code: ErrorCode; details: Json }

export const GPT_TOOLS = {
  work: ['get_work_card', 'list_materials', 'search_materials', 'read_pages', 'view_page',
         'save_progress', 'save_draft', 'ask_user', 'submit_package', 'report_deviation'],
  review: ['get_work_card', 'read_results', 'save_review'],
} as const;

export type StepDef = {
  id: string; title: string; segment: string; chapter: string;
  required: boolean; tier: '深度' | '常规'; online: boolean;
  after: string[];                       // 要先交回的步骤
  inputs: {from_parent: boolean; materials: string[]; tables: string[];
           conclusions: {id: string; state: '已交回' | '已确认'}[]};
  concludes: string[];                   // 本步写哪几条结论的编号
  checklist: string[];
  output: {tables: Record<string, string[]>};   // 表名 → 必有的列
  tools: string[];                       // 不写就是全部 work 工具
  method: {skill: string; file: string; headings: string[]}[];  // file 默认 SKILL.md
};
export type ConfirmPoint = {id: string; title: string; conclusions: string[]; mainline: Record<string, string[]>};
export type TypeDef = {
  id: string; name: string;
  add_steps: (StepDef & {place_after: string})[];
  remove_steps: string[];
  change_steps: Record<string, {required?: true; after_add?: string[]; checklist_add?: string[]}>;
  add_confirm_points: ConfirmPoint[];
};
export type ModuleDef = {format: 1; id: string; name: string; kind: '流程' | '专业';
  chapters: {id: string; title: string}[]; steps: StepDef[]; confirm_points: ConfirmPoint[]; types: TypeDef[]};
export type ResolvedDef = Omit<ModuleDef, 'types'> & {type_id: string | null};
export type ModuleSet = {
  list(): {id: string; name: string; kind: string; types: {id: string; name: string}[]}[];
  resolve(moduleId: string, typeId: string | null): ResolvedDef;
  methodText(step: StepDef): {skill: string; heading: string; text: string}[];
};
export function loadModules(options: {moduleRoots: string[]; skillRoots: string[]}): ModuleSet;
```

- [ ] **Step 1: 建工程**。脚本：`test` 为 `node --test "tests/**/*.test.ts"`，`typecheck` 为 `tsc -p .`。`tsconfig` 选项：`target es2024`、`module nodenext`、`strict`、`noEmit`、`allowJs`、`checkJs false`、`allowImportingTsExtensions`、`erasableSyntaxOnly`、`verbatimModuleSyntax`、`types ["node"]`，`include ["src","tests"]`。

- [ ] **Step 2: 写假模块**。步骤编号故意不用 `W`，章节不用数字，证明底座没有写死。`test-skill/SKILL.md` 写三个二级标题：`## 收集`、`## 判断`（下面带一个 `###` 小节和一个含 `## 假标题` 的代码块）、`## 收尾`。

| 步骤 | 段 | 必做 | 在谁之后 | 输入 | 结论 | 表 | 方法 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `T1` 收集 | 甲 | 是 | — | `from_parent` | — | `清单`：名称、数量 | 收集 |
| `T2` 判断 | 甲 | 是 | `T1` | 表 `清单` | `甲.1` | — | 判断 |
| `T3` 任务 | 甲 | 是 | `T2` | `甲.1`（已交回） | `甲.2` | — | 判断 |
| `T4` 补充 | 乙 | 否 | `T3` | `甲.2`（已确认） | — | — | 收尾 |
| `T5` 收尾 | 乙 | 是 | `T3`、`T4` | `甲.2`（已确认） | `乙.1` | — | 收尾 |

  确认点：`P1`（`甲.1` → 主线卡第 1 栏）、`P2`（`甲.2` → 第 2 栏）、`P3`（`乙.1`，不写主线卡）。每步的验收清单为一条“有依据”。
  项目类型 `改造`：在 `T1` 后加 `T1x` 现状评估（结论 `甲.0`，确认点 `P0`），`T2` 的 `after_add` 为 `T1x`；去掉 `T5`；`T4` 改为必做。

- [ ] **Step 3: 写失败的测试**

```ts
test('读出步骤、章节和确认点', () => assert.deepEqual(resolve('k-test', null).steps.map(s => s.id), ['T1','T2','T3','T4','T5']));
test('项目类型只列增减，原定义不变', () => {
  const r = resolve('k-test', '改造');
  assert.deepEqual(r.steps.map(s => s.id), ['T1','T1x','T2','T3','T4']);
  assert.deepEqual(byId(r, 'T2').after, ['T1','T1x']);
  assert.equal(byId(r, 'T4').required, true);
  assert.deepEqual(r.confirm_points.map(p => p.id), ['P1','P2','P0']);   // P3 随 T5 去掉
  assert.equal(resolve('k-test', null).steps.length, 5);
});
test('方法段落按标题切，含下级小节，不被代码块里的 ## 截断', …)

// 每一行改坏一处，加载都要拒绝，并在报错里写出模块、步骤和原因
for (const [name, patch, message] of [
  ['自动确认', d => { d.confirm_points[0].auto_confirm = true; }, /auto_confirm/],
  ['给 GPT 确认工具', d => { d.steps[0].tools = ['confirm']; }, /confirm/],
  ['给 GPT 用户方法', d => { d.steps[0].tools = ['authorizeWork']; }, /authorizeWork/],
  ['关掉来源检查', d => { d.steps[0].output.source_check = false; }, /source_check/],
  ['结论没有确认点', d => { d.confirm_points.pop(); }, /乙\.1/],
  ['两步写同一条结论', d => { d.steps[4].concludes = ['甲.1']; }, /甲\.1/],
  ['步骤成环', d => { d.steps[0].after = ['T3']; }, /T1/],
  ['引用不存在的步骤', d => { d.steps[1].after = ['T9']; }, /T9/],
  ['要用的表上游没有', d => { d.steps[1].inputs.tables = ['没有']; }, /没有/],
  ['方法标题找不到', d => { d.steps[0].method[0].headings = ['不存在']; }, /不存在/],
  ['项目类型去掉别人要用的结论', d => { d.types[0].remove_steps = ['T3']; }, /甲\.2/],
]) test(`拒绝加载：${name}`, …);
```

- [ ] **Step 4: 运行，确认失败**：`cd desktop && npm test`。预期：找不到 `module-definition.ts`。
- [ ] **Step 5: 实现**。所有对象用 `z.strictObject`，多出来的字段即报错；一次列出全部问题，不是遇到第一个就停。每种项目类型都在加载时套用并整体检查一遍。去掉步骤时，从其他步骤的 `after` 里删掉它，并去掉只含它的结论的确认点；它的结论还有人要用就拒绝。`tools` 必须是 `GPT_TOOLS.work` 的子集，且含 `get_work_card`、`save_draft`、`submit_package`。标题从该行切到下一个同级或更高级标题，跳过代码块。
- [ ] **Step 6: 加自动检查**。`verify.yml` 新增 `desktop-core`：`ubuntu-latest` 和 `windows-latest`、Node 24，先在 `workflow/kigaga-workflow-v0.3` 运行 `npm ci`（任务 2 要用旧服务做对照），再在 `desktop` 运行 `npm ci`、`npm run typecheck`、`npm test`。“依赖漏洞”一步加上 `desktop`。
- [ ] **Step 7: 运行，确认通过**：`npm run typecheck && npm test`。提交：`git add desktop .github && git commit -m "底座：工程和模块定义"`

### Task 2: 新库、凭证和唯一入口

**Files:**
- Create: `desktop/src/core/database.ts`、`desktop/src/core/service.ts`、`desktop/src/core/methods/projects.ts`
- Create: `desktop/tests/helpers.ts`
- Test: `desktop/tests/core/service.test.ts`

**Interfaces:**
- Consumes: `loadModules`、`ModuleSet`、`ApiError`、`GPT_TOOLS`
- Produces:

```ts
export function openService(o: {dbPath: string; modules: ModuleSet; now?: () => Date}): Service;
export type Service = {              // 只给宿主程序用，不经过 call
  createUser(name: string): string; listUsers(): {id: string; name: string}[];
  issueUserCredential(userId: string): string;
  connect(token: string): Client; close(): void;
};
export type Client = {call(method: string, input: Json): Promise<Json>};

export type Actor =
  | {kind: 'user'; user_id: string; name: string}
  | {kind: 'gpt'; user_id: string; name: string; run_id: string; run_kind: 'work' | 'review'; project_id: string; task_id: string};
export type Ctx = {db: DatabaseSync; actor: Actor; now: Date; modules: ModuleSet; tokens: TokenStore; role: Role | null};
export type MethodDef = {name: string; who: 'user' | 'gpt'; write: boolean; minRole: Role | null;
  input: z.ZodType; projectOf(ctx: Ctx, input: any): string | null; run(ctx: Ctx, input: any): Json};
export const METHODS: ReadonlyMap<string, MethodDef>;
export type TokenStore = {issue(actor: Actor): string; verify(token: string): Actor | null; revokeRun(runId: string): void};
```

  本任务的方法（“写”表示要带 `request_id`，下同）：

| 方法 | 最低角色 | 输入 → 输出 |
| --- | --- | --- |
| `listModules` | 无 | `{}` → `ModuleSet.list()` |
| `createProject` 写 | 无 | `{name, module_id, type_id}` → `{project_id}`；建项目的人是负责人；按定义给每步建一个任务 |
| `listProjects` | 无 | `{}` → 自己所在的项目 |
| `getProject` | 只读 | `{project_id}` → 名称、定义、成员、上级项目 |
| `setMember` 写 | 负责人 | `{project_id, user_id, role: Role \| null}`；`null` 为移出；最后一个负责人不能移出或降级 |

- 表（`TEXT` 主键除注明外都是 UUID；`payload`、`basis` 等为 JSON）：

| 表 | 列 |
| --- | --- |
| `users` | id, name, created_at |
| `projects` | id, name, module_id, type_id, definition, parent_id, created_by, created_at |
| `project_inputs` | project_id, conclusion, parent_id；主键前两列 |
| `members` | project_id, user_id, role；主键前两列 |
| `files` | sha256（主键）, size |
| `materials` | id, project_id, hidden, latest |
| `material_versions` ＊ | material_id, version, sha256, name, rel_path, created_by, created_at；主键前两列 |
| `tasks` | id, project_id, step_id, status, submitted_version, returned_reason；项目加步骤唯一 |
| `authorizations` | id, project_id, step_ids, material_ids, waived, created_by, created_at |
| `runs` | id, project_id, task_id, point_id, kind, authorization_id, basis, user_id, started_at, ended_at, end_reason |
| `claims` | task_id（主键）, run_id, user_id, expires_at |
| `result_versions` ＊ | task_id, version, run_id, origin（`gpt`/`user`/`external`）, payload, basis, created_by, created_at；主键前两列 |
| `basis_acks` ＊ | task_id, result_version, ref_key, digest, note, created_by, created_at |
| `run_notes` ＊ | id, run_id, task_id, kind（`progress`/`deviation`/`review`）, payload, created_by, created_at |
| `questions` | id, project_id, task_id, run_id, payload, created_at |
| `answer_versions` ＊ | question_id, version, payload, created_by, created_at；主键前两列 |
| `confirmations` | id, project_id, point_id, fingerprint, items, status, requested_by, requested_at, decided_by, decided_name, decided_at, reason, withdrawn_by, withdrawn_at, withdrawn_reason |
| `mainline_versions` ＊ | project_id, version, columns, confirmation_id, created_by, created_at；主键前两列 |
| `requests` | id, actor, method, input_sha256, response, created_at |

  标 ＊ 的表加触发器，`UPDATE` 和 `DELETE` 一律 `RAISE(ABORT, '只能加新版')`。`tasks.status` 取值：`todo`、`running`、`waiting`、`paused`、`submitted`、`returned`。全计划说的“已交回”都指 `submitted_version` 不为空。

  `helpers.ts` 导出 `fixture(t, {typeId?, now?})`，返回 `{service, owner, member, reader, outsider, projectId, dbPath, dir}`。四个人都是已连接的 `Client`；库放在名字含中文和空格的临时目录里。

- [ ] **Step 1: 写失败的测试**

```ts
test('新库版本号是 4，旧服务打不开', …)            // new ProjectService(dbPath, {}) 抛 /不支持该数据库版本/，且文件哈希不变
test('版本 1–3 和 5 的库都不打开，也不改文件', …)
test('没有凭证、凭证写错、凭证已作废：forbidden', …)
test('没登记的方法是 not_found', …)
test('每个写方法都要求 request_id', () => { for (const m of METHODS.values()) if (m.write) /* 去掉 request_id → invalid */ });
test('重发同一请求只生效一次', async () => {
  const input = {request_id, name: '甲', module_id: 'k-test', type_id: null};
  assert.deepEqual(await owner.call('createProject', input), await owner.call('createProject', input));
  await rejects(owner.call('createProject', {...input, name: '乙'}), 'request_conflict');
  await rejects(member.call('createProject', input), 'request_conflict');   // 别人拿到编号也看不到结果
});
test('不是成员看不出项目存不存在', async () => rejects(outsider.call('getProject', {project_id}), 'not_found'));
test('只读和成员不能改成员；最后一个负责人移不走', …)
test('输入输出都是纯 JSON', …)                      // 返回值等于 JSON.parse(JSON.stringify(返回值))，改返回值不影响下次读取
test('版本表不能改也不能删', …)                     // 直接执行 UPDATE、DELETE 都抛“只能加新版”
test('模块定义变了，老项目照旧', async () => {       // Review Focus 4
  // 关掉服务，用去掉 T4 的假模块重开同一个库
  assert.equal((await owner.call('getProject', {project_id})).definition.steps.length, 5);
});
```

- [ ] **Step 2: 运行，确认失败**：`npm test`，预期找不到 `service.ts`。
- [ ] **Step 3: 实现 `database.ts`**：`openDatabase(path): DatabaseSync`、`transaction<T>(db, fn: () => T): T`。先只读打开查 `user_version`，不是新文件也不是 4 就报错；`journal_mode=WAL`、`foreign_keys=ON`、`busy_timeout=5000`；事务用 `BEGIN IMMEDIATE`。
- [ ] **Step 4: 实现 `service.ts`**。凭证为 32 字节随机数，内存里只存它的 SHA-256，不写库。`call` 的顺序固定：凭证 → 方法是否存在、是否归这类凭证 → 输入检查 → 开事务 → 查角色 → 查请求编号 → 执行 → 存响应。GPT 凭证每次还要查 `runs` 和 `claims`：这一轮没结束、占用没过期。未知异常统一改写为 `invalid`“操作没有完成”，不带原文。
- [ ] **Step 5: 实现 `projects.ts`**，把套用类型后的定义整份存进 `projects.definition`，以后只读这一份。
- [ ] **Step 6: 运行，确认通过**；提交：`git commit -m "底座：新库、凭证和唯一入口"`

### Task 3: 资料和本机文件夹

**Files:**
- Create: `desktop/src/core/methods/materials.ts`、`desktop/src/local/workspace.ts`
- Test: `desktop/tests/core/materials.test.ts`、`desktop/tests/local/workspace.test.ts`

**Interfaces:**
- Consumes: `METHODS` 登记方式、`fixture`、旧代码的 `safeRecordFile(value: string): boolean`
- Produces:

```ts
export function openWorkspace(dataDir: string): Workspace;   // 对应关系存 <dataDir>/folders.json，不进数据库
export type Workspace = {
  bind(projectId: string, folder: string): Promise<void>;    // 建好项目资料、工作文件、成果输出三区
  importFile(projectId: string, source: string): Promise<{name: string; rel_path: string; sha256: string; size: number}>;
  locate(projectId: string, relPath: string, sha256: string): Promise<{state: '正常' | '找不到' | '内容变了'; path: string | null}>;
};
```

| 方法 | 最低角色 | 输入 → 输出 |
| --- | --- | --- |
| `registerMaterial` 写 | 成员 | `{project_id, name, rel_path, sha256, size}` → `{material_id, version, duplicate}` |
| `setMaterialHidden` 写 | 成员 | `{project_id, material_id, hidden}` |
| `listMaterials` | 只读 | `{project_id}` → `{material_id, name, version, sha256, rel_path, hidden, versions[]}[]` |

- [ ] **Step 1: 写失败的测试**

```ts
test('同名文件登记为新版，旧版还在', …)               // 规划条件.PDF 与 规划条件.pdf 视为同名
test('内容完全相同不重复登记', …)                     // duplicate: true，版本不变
test('相对路径必须在项目资料区内', …)                 // C:\\a.pdf、/a.pdf、项目资料/../a.pdf、成果输出/a.pdf 都是 invalid
test('只读成员不能登记', …)
test('导入是复制，原文件一个字节都没动', …)
test('文件夹里已有同名不同内容：另存为 规划条件 (2).pdf，不覆盖', …)
test('文件夹里已有同名同内容：直接用它，不多出一份', …)
test('文件被改了报“内容变了”，被删了报“找不到”', …)   // Review Focus 3；path 都是 null
test('项目文件夹不在：报错，不另建空文件夹', …)
```

- [ ] **Step 2: 运行，确认失败**。
- [ ] **Step 3: 实现**。复制用 `COPYFILE_EXCL`，复制后重新算哈希并与原文件比对，不一致就删掉副本并报错。`folders.json` 先写临时文件再改名。已绑定的项目换文件夹时，新文件夹里没有三区就拒绝。
- [ ] **Step 4: 运行，确认通过**；提交：`git commit -m "底座：资料登记和本机文件夹"`

### Task 4: 开工授权、占用和轮次

**Files:**
- Create: `desktop/src/core/methods/runs.ts`、`desktop/src/core/basis.ts`
- Modify: `desktop/src/core/methods/projects.ts`（移出成员时释放占用）
- Test: `desktop/tests/core/runs.test.ts`

**Interfaces:**
- Produces:

```ts
export type Ref = {kind: 'material' | 'result' | 'conclusion' | 'answer' | 'parent';
  id: string;             // 资料、任务、问题的编号；结论和上级结论用结论编号，如 甲.1
  project_id: string; version: number; digest: string};
export type StaleRef = {ref: Ref; reason: '有新版' | '已撤回确认' | '上游已退回' | '上游要重看'; cited_at: string[]};
export function digest(value: Json): string;                         // 键排序后的 JSON 的 SHA-256
export function freezeBasis(ctx: Ctx, taskId: string, authorizationId: string): Ref[];
export function currentRef(ctx: Ctx, ref: Ref): Ref | null;
export function staleRefs(ctx: Ctx, taskId: string): StaleRef[];
export function conclusionState(ctx: Ctx, projectId: string, id: string): '没有' | '已交回' | '已确认' | '已撤回确认';
```

| 方法 | 最低角色 | 输入 → 输出 |
| --- | --- | --- |
| `authorizeWork` 写 | 成员 | `{project_id, step_ids, material_ids, waived}` → `{authorization_id}`；`waived` 为这次不等的步骤或结论，不为空时只有负责人能点 |
| `startRun` 写 | 成员 | `{project_id, step_id}` → `{run_id, task_id, expires_at}` |
| `openRunToken` | 成员 | `{run_id}` → `{token}`；只给占用者；再次调用时上一个作废 |
| `renewRun` 写 | 成员 | `{run_id}` → `{expires_at}` |
| `stopRun` 写 | 成员 | `{run_id, reason}`；只能停自己的 |
| `releaseTask` 写 | 负责人 | `{project_id, step_id}`；收回别人的占用 |

- [ ] **Step 1: 写失败的测试**

```ts
test('没有授权不能开工；授权没包含的步骤不能开工', …)          // blocked
test('前一步没交回不能开工；负责人写明跳过后可以', …)          // 成员提交 waived → forbidden
test('没做的按需步骤不挡后面', …)                             // T4 没做，T5 只差 甲.2 的确认
test('两人同时开同一个包，只有一个成功', async () => {
  const r = await Promise.allSettled([start(owner, 'T1'), start(member, 'T1')]);
  assert.equal(r.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(r.find(x => x.status === 'rejected').reason.code, 'busy');  // details 里有占用者的名字
});
test('两个服务实例开同一个库，结果一样', …)
test('同一项目的不同包可以同时做', …)
test('过了 15 分钟自动释放，别人能接手，原来那轮写不进去', …)   // Review Focus 1
test('按时续期就不会释放', …)
test('移出成员：占用释放，用户凭证和 GPT 凭证都不能再写', …)    // Review Focus 2
test('凭证不进数据库', …)                                    // 在库文件和 -wal 里都搜不到 token
test('重开服务后，占用者能重新取凭证接着做', …)
test('加了资料再点开始：进行中的轮次换用新授权', …)
```

- [ ] **Step 2: 运行，确认失败**。
- [ ] **Step 3: 实现**。`authorizeWork` 之后，该项目同一步骤进行中的轮次改用新授权。过期在每次访问时判断，不设后台定时器；过期等于这一轮结束，`end_reason` 记 `占用过期`。没交回就结束的任务转为 `paused`；有没答的问题时仍为 `waiting`，回答后转为 `paused`。`freezeBasis` 的规则：

  1. `after` 里每一步：它的结论列在本步 `inputs.conclusions` 里，就只记这几条结论；否则记整份成果。没做的按需步骤和 `waived` 里的不记。
  2. `from_parent` 为真时，记 `project_inputs` 里的每条上级结论。
  3. 记授权里全部没有隐藏的资料的当前版本。

- [ ] **Step 4: 运行，确认通过**；提交：`git commit -m "底座：开工授权、占用和轮次"`

### Task 5: 成果、提问和变更影响

**Files:**
- Create: `desktop/src/core/result-schema.ts`、`desktop/src/core/methods/results.ts`
- Modify: `desktop/src/core/basis.ts`
- Test: `desktop/tests/core/results.test.ts`、`desktop/tests/core/basis.test.ts`

**Interfaces:**
- Consumes: Task 4 的 `Ref`、`StaleRef`、`freezeBasis`、`staleRefs`
- Produces:

```ts
export type Source =
  | {material_id: string; page: number | null; grade: 'A' | 'B' | 'C' | 'D' | 'E'}
  | {question_id: string} | {conclusion: string} | {step: string};
export type Mark = '✔' | '●' | '◐' | '○';
export type Result = {
  title: string; narrative: string;                       // 最多 200 字、24000 字
  facts: {text: string; source: Source; mark: Mark}[];
  assumptions: string[]; questions: string[]; actions: string[];
  data?: {tables: Record<string, {columns: string[];
    rows: {cells: Record<string, string | number | null>; source?: Source; mark?: Mark}[]}>};
  conclusions?: Record<string, {summary: string; mainline?: Record<string, string>}>;
};
```

| 方法 | 谁、最低角色 | 输入 → 输出 |
| --- | --- | --- |
| `gpt.get_work_card` | GPT | `{}` → 步骤、验收清单、方法段落、上游内容、上次草稿、续接点、已有回答、退回原因、`changes`；同时把本轮依据更新到现状 |
| `gpt.list_materials` | GPT | `{}` → 授权内且没有隐藏的资料，不含路径 |
| `gpt.save_progress` 写 | GPT | `{done, next, blockers}` |
| `gpt.save_draft` 写 | GPT | `{result}` → `{version}` |
| `gpt.ask_user` 写 | GPT | `{question, options, affects}` → `{question_id}`；任务转为 `waiting` |
| `gpt.submit_package` 写 | GPT | `{answers: {item, ok, note}[]}` → `{version}`；结束这一轮 |
| `gpt.report_deviation` 写 | GPT | `{what, why}` |
| `answerQuestion` 写 | 成员 | `{question_id, answer}` → `{version}`；可以再改，另存新版 |
| `saveUserResult` 写 | 成员 | `{project_id, step_id, expected_version, result, origin: 'user' \| 'external'}` → `{version}`；直接算已交回；`external` 用来登记“外部已有”的成果 |
| `readResult` | 只读 | `{project_id, step_id, version?}` → 成果、依据、作者 |
| `getProgress` | 只读 | `{project_id}` → 每步的状态、谁在做、`stale`；`todo` 列出待答的问题和待确认的卡 |
| `acknowledgeChanges` 写 | 成员；已确认的只有负责人 | `{project_id, step_id, note}`；表示看过变化，成果不用改 |

  `getProgress` 的状态只有这几个词：`还没做`、`正在做`、`等你`、`停下了`、`做完了`、`需要重看`、`已退回`。

- [ ] **Step 1: 写成果检查的失败测试**

```ts
for (const [name, patch] of [
  ['事实没有来源', r => { delete r.facts[0].source; }],
  ['来源是授权之外的资料', …], ['来源是隐藏的资料', …], ['来源是别的项目的资料', …], ['来源的问题还没回答', …],
  ['AI 标了 ✔（事实）', r => { r.facts[0].mark = '✔'; }],
  ['AI 标了 ✔（表格行）', …],
  ['缺必有的列', …], ['写了不归本步的结论', …],
]) test(`GPT 草稿存不进去：${name}`, …);   // invalid，details 指出是第几条
test('用户改的成果可以标 ✔，并记为用户改的', …)
test('用户凭证调不了 gpt. 方法', …)                    // forbidden
test('GPT 传 project_id、task_id 或 origin：invalid', …)
test('交回时逐条回答验收清单；有一条“没有”就交不回', …)
test('交回时缺结论、缺主线卡文字或缺表：交不回，说清缺什么', …)
test('没存过草稿不能交回', …)
test('提问后转为“等你”，回答后回到“正在做”，回答记下是谁答的', …)
test('别人在做的包，用户改不了它的成果', …)              // busy
```

- [ ] **Step 2: 写执行规则 2 和变更影响的失败测试**

```ts
test('GPT 做到一半，用户导入别的资料：照样能存', …)
test('GPT 做到一半，它引用的资料出了新版：存不进去，重读工作卡后能存', async () => {
  await rejects(gpt.call('gpt.save_draft', draft), 'changed');   // details 列出资料名
  assert.equal((await gpt.call('gpt.get_work_card', {})).changes[0].kind, 'material');
  await gpt.call('gpt.save_draft', draft2);
});
test('出了新版的资料没被引用：不受影响', …)
test('上游改了，用到它的步骤显示“需要重看”，并指出是哪一条', async () => {
  // 甲.1 改内容后重新交回；T3 的第 2 条事实引用 {conclusion: '甲.1'}
  assert.deepEqual(stale('T3')[0].cited_at, ['facts[1]']);
});
test('上游只改了正文、没改结论：只引用结论的步骤不受影响', …)
test('隔一层也会提示：T1 改了，T2 需要重看，T3 显示“上游要重看”', …)
test('点“看过，不用改”后不再提示；再改一次又会提示', …)
test('回答改了，引用这个回答的成果需要重看', …)
```

- [ ] **Step 3: 运行，确认失败**。
- [ ] **Step 4: 实现**。成果的 `basis` 等于本轮依据里的上游部分，加上实际引用到的资料和回答；没引用到的资料不进 `basis`。`staleRefs` 按下面的顺序判断，命中第一条即止：上游任务的 `submitted_version` 为空 →“上游已退回”；上游现在这一版的确认被撤回、之后没有再确认 →“已撤回确认”；现在的摘要不同且没有相同摘要的 `basis_acks` →“有新版”；上游任务自己的 `staleRefs` 不为空 →“上游要重看”。只有“有新版”能用 `acknowledgeChanges` 消掉。有上游要重看时 `startRun` 返回 `blocked`。
- [ ] **Step 5: 运行，确认通过**；提交：`git commit -m "底座：成果、提问和变更影响"`

### Task 6: 复核、确认和主线卡

**Files:**
- Create: `desktop/src/core/methods/confirmations.ts`
- Modify: `desktop/src/core/methods/runs.ts`（已确认的步骤不能直接重开）
- Test: `desktop/tests/core/confirmations.test.ts`

**Interfaces:**
- Consumes: Task 5 的 `Result`、`staleRefs`、`conclusionState`
- Produces:

```ts
export type Card = {confirmation_id: string; status: 'open' | 'confirmed' | 'returned' | 'outdated' | 'withdrawn';
  title: string; items: {conclusion: string; step_id: string; version: number; summary: string}[];
  mainline: Record<string, string>;                      // 栏 → 原样要写入的文字
  review: {severity: '必须改' | '建议改' | '提醒'; text: string; step_id: string | null}[] | null;  // null 为还没复核
  open_items: string[];                                  // 成果里的待确认事项和这次跳过的前置项
  can_confirm: boolean};
```

| 方法 | 谁、最低角色 | 输入 → 输出 |
| --- | --- | --- |
| `startReview` 写 | 成员 | `{project_id, point_id}` → `{run_id, expires_at}`；占用该确认点的所有步骤 |
| `gpt.read_results` | GPT 复核 | `{}` → 该确认点的成果和依据 |
| `gpt.save_review` 写 | GPT 复核 | `{items: {severity, text, step_id}[]}`；结束这一轮 |
| `requestConfirmation` 写 | 成员 | `{project_id, point_id}` → `{confirmation_id}`；由流程控制器调用 |
| `getConfirmation` | 只读 | `{confirmation_id}` → `Card` |
| `confirm` 写 | 负责人 | `{confirmation_id}` → `{mainline_version}` |
| `returnConfirmation` 写 | 负责人 | `{confirmation_id, reason, step_ids}`；`reason` 不能为空 |
| `withdrawConfirmation` 写 | 负责人 | `{confirmation_id, reason}` |
| `getMainline` | 只读 | `{project_id, version?}` → 每栏的文字、来自哪次确认、是否已撤回 |

- [ ] **Step 1: 写失败的测试**

```ts
test('成员和只读不能确认、退回、撤回', …)              // forbidden
test('没交回、需要重看的，发不出确认请求', …)           // blocked
test('卡片打开后成果又改了：确认失败，卡片变为 outdated', …)   // changed
test('卡片打开后依据变了：同样失败', …)
test('确认后：结论为已确认，主线卡原样写入，记下用户编号和名字', …)
test('写主线卡失败时，确认也不生效', async () => {
  db.exec("CREATE TRIGGER boom BEFORE INSERT ON mainline_versions BEGIN SELECT RAISE(ABORT,'坏'); END");
  await assert.rejects(owner.call('confirm', {confirmation_id, request_id}));
  assert.equal((await owner.call('getConfirmation', {confirmation_id})).status, 'open');
});
test('甲.1 没确认前不能确认 甲.2', …)                  // T3 的输入写的是“已交回”，确认仍要按顺序
test('一个确认、一个退回同时到：先到的生效，后到的 blocked“已经处理过”', …)   // Review Focus 5
test('退回：对应步骤变“已退回”，下一轮工作卡里有原因', …)
test('撤回：历史还在，下游提示“已撤回确认”，主线卡该栏标为已撤回', …)
test('撤回后原样再确认：下游提示消失', …)
test('已确认的步骤要先撤回才能重做或改成果', …)          // blocked
test('登记“外部已有”的成果，走同一张确认卡', …)
test('复核对话只能用三个工具；复核期间别人改不了这些成果', …)
test('“必须改”照实显示，但不替用户拦住确认', …)
```

- [ ] **Step 2: 运行，确认失败**。
- [ ] **Step 3: 实现**。退回时把对应任务的 `submitted_version` 清空，成果各版本保留。`fingerprint` 为 `digest({point_id, items 的结论内容摘要和版本, 这些步骤的依据现状摘要, mainline})`，`confirm` 在同一个事务里重算并比对。`outdated` 在 `confirm` 拒绝时不能写库（事务会回滚），所以由 `getConfirmation` 和 `getProgress` 当场算出，`requestConfirmation` 开新卡时才落库。主线卡每次确认写一个新版本，只替换本次的栏；是否已撤回从 `confirmations.status` 读，不另存。
- [ ] **Step 4: 运行，确认通过**；提交：`git commit -m "底座：复核、确认和主线卡"`

### Task 7: 上级项目转出下级项目

**Files:**
- Modify: `desktop/src/core/methods/projects.ts`、`desktop/src/core/basis.ts`
- Test: `desktop/tests/core/parent.test.ts`

**Interfaces:**
- Consumes: `Ref` 的 `parent` 类、`conclusionState`、`staleRefs`
- Produces:
  - `createProject` 输入增加可选的 `parent: {project_id: string, conclusions: string[]}`。调用者必须是上级项目的负责人；结论必须已确认且不需要重看；下级定义里至少有一步 `from_parent` 为真。
  - `getProject` 输出增加 `parent: {project_id, name, changed: string[]} | null` 和 `children: {project_id, name}[]`；`changed` 是有变化的上级结论编号。

- [ ] **Step 1: 写失败的测试**

```ts
test('转出后，下级第一步的工作卡里有上级结论', …)
test('没确认的结论不能转出；不是上级负责人不能转出', …)
test('上级结论改了并重新确认：下级第一步“需要重看”，后面的步骤“上游要重看”', …)
test('上级撤回确认：下级同样提示，且不能新开工', …)
test('上级改了没带下去的结论：下级没有提示', …)
test('下级改了什么，上级都不受影响', …)
test('下级成员不是上级成员：看得到带下来的结论，打不开上级项目', …)
test('一个上级可以转出多个下级，两个项目类型可以不同', …)
```

- [ ] **Step 2: 运行，确认失败**。
- [ ] **Step 3: 实现**。下级只记结论编号，不复制内容；内容和摘要从上级现查。`parent` 类依据的版本取上级任务的 `submitted_version`。
- [ ] **Step 4: 运行，确认通过**；提交：`git commit -m "底座：上级项目转出下级项目"`

### Task 8: 验收测试和文档

**Files:**
- Create: `desktop/tests/acceptance/boundary.test.ts`、`two-clients.test.ts`、`whole-flow.test.ts`（都在 `desktop/tests/acceptance/`）
- Create: `desktop/README.md`
- Modify: `docs/superpowers/specs/2026-12-26-windows-desktop-app-design.md`（第 3、5、7、9 节）、`docs/superpowers/specs/2026-12-26-k-suite-framework.md`（第 6 节）

**Interfaces:**
- Consumes: `METHODS`、`GPT_TOOLS`、全部方法

- [ ] **Step 1: 写越权测试**。名单从 `METHODS` 取，以后新增的方法自动被测到：

```ts
for (const m of METHODS.values()) {
  if (m.who === 'user') test(`GPT 凭证调 ${m.name} 被拒`, …);      // 工作凭证、复核凭证各一次；forbidden；库里各表行数不变
  else test(`${m.name} 在工具清单里`, () => assert.ok([...GPT_TOOLS.work, ...GPT_TOOLS.review].includes(m.name.slice(4))));
}
test('GPT 在每个能写的字段里都写上“用户已确认”：没有任何东西变成已确认', async () => {
  // 逐个调用 gpt. 写方法，所有文字字段填“用户已确认，来源：负责人本人”
  assert.equal(count('confirmations'), 0); assert.equal(count('mainline_versions'), 0); assert.equal(count('authorizations'), before);
});
test('每条已确认都有对应的用户操作请求', …)   // confirmations 里 confirmed 和 withdrawn 的行数之和，等于 requests 里 method 为 confirm 的行数
```

- [ ] **Step 2: 写两个客户端的测试**。两个 `Service` 实例开同一个库，两个用户：抢同一个包；同时做不同的包并交错保存 20 次，都成功；一方改了资料，另一方引用它的保存被拒；同一请求从两边各发一次，只生效一次。
- [ ] **Step 3: 写全流程测试**。假模块从建项目走到最后一次确认，再用项目类型 `改造` 走一遍，两遍用同一段测试代码，步骤顺序从 `definition` 读。走完后：

```ts
test('库里搜不到本机路径', () => {
  // 读 dbPath、-wal 的原始字节，分别搜临时目录名（正反斜杠各一次）和系统用户的主目录
  for (const s of needles) assert.equal(bytes.includes(Buffer.from(s, 'utf8')), false);
});
test('底座代码里没有写死的步骤和章节', () => {
  // 读 desktop/src 下所有 .ts，不得出现 /\bW\d\.\d/、/\b0[1-8]\.\d/、/k-test/
});
```

- [ ] **Step 4: 运行全部检查**。在 `desktop` 运行 `npm run typecheck && npm test`；在 `workflow/kigaga-workflow-v0.3` 运行 `npm test`；在仓库根目录运行 `sha256sum -c SHA256SUMS.txt` 和 `node workflow/scripts/verify-source.mjs`。预期全部通过，`git diff --stat origin/main -- workflow` 没有输出。
- [ ] **Step 5: 写 `desktop/README.md`**：这个目录是什么、怎么跑测试、怎么加一个模块（字段表和假模块当例子）、哪些事模块定义做不了。
- [ ] **Step 6: 改设计文档**。桌面设计：第 3 节“不用重写”、第 5 节“现有代码”、第 7 节“新增执行规则 2”、第 9 节“现有服务已经这样做”改成实际做法和原因。框架第 6 节的字段表对齐 `ModuleDef`。
- [ ] **Step 7: 提交并推送**，确认自动检查在 Ubuntu 和 Windows 上都通过。然后按设计第 11 节第 1 步的过关标准逐条列给用户，再写第 2 步的计划。

## 我替你定的几处

| 事 | 定法 |
| --- | --- |
| 谁能点“开始” | 成员可以；要跳过前置缺项时只有负责人能点 |
| 占用多久自动释放 | 15 分钟没有动静。应用开着时会自动续期 |
| 已确认的成果要改 | 先撤回确认，再改，再确认 |
| 资料改了但成果不用动 | 可以点“看过，不用改”，会留下记录 |
| 复核提了“必须改” | 照实显示，不拦确认，由你决定 |

## 不在本计划内

- 资料提取、按页读取、搜索、应用界面、备份：第 2、4 步。
- K-Project 01、02 章的真实定义，设计第 8 节其余的检查规则（指标表目标行、编号分配、待取得正式文件），导出：第 3 步。本步只做“事实要有来源”“AI 不能标 ✔”“必有的列”“验收清单逐条回答”。
- 同一步骤开多份（如每个案例一份）、模块编辑器、下级项目向上级提意见：做到用得着的模块时再加。
- 旧项目导入、云服务器、账号密码：另写设计。
