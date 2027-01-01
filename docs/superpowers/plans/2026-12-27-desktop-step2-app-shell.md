# 桌面应用第 2 步：应用外壳 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做出能在 Windows 上双击打开的应用：登录、建项目、导入资料、搜到并翻到原文那一页，项目页能看。

**Architecture:** Electron 主进程里跑第 1 步的项目服务，凭证只留在主进程；界面是没有 Node 权限的 React 页面，只能通过一个窄通道调用。资料的文字存在本机单独的 `text.db`，不进项目库；GPT 要读资料时，先由项目服务决定能不能读，再由本机取内容。读文件放在单独的进程里，坏文件只影响它自己。

**Tech Stack:** Electron 45.8.2、React 19.3.1、Vite 8.4.6、TypeScript 7.1.2、`node:sqlite`、pdfjs-dist 6.5.438、@napi-rs/canvas 1.2.1、fflate 0.8.4、fast-xml-parser 5.12.2、jose 6.3.1；测试用 `node:test` 和 Playwright。

**Spec:** `docs/superpowers/specs/2026-12-26-windows-desktop-app-design.md`（第 3、5、6、9、10、11 节）、`docs/superpowers/specs/2026-12-26-k-suite-framework.md`（第 7 节）

## 请审阅时定的四处

| 事 | 本计划的做法 | 影响 |
| --- | --- | --- |
| 第 2 步还没有“建筑项目”的定义（在第 3 步写） | 放一个“试用项目”模块，只用来导入和查资料；其他的显示“还没接入” | 试用项目不能变成建筑项目。第 3 步新建建筑项目时，要把资料重新导入一次 |
| 你怎么试 | 自动构建出一个压缩包，下载、解压、双击就能开，不用装 Node | 没有签名，Windows 会弹警告；正式安装包仍在第 4 步 |
| 复核的 GPT 能不能翻原文 | 能，只能翻被复核的步骤当时获准用的资料 | 设计的工具表里复核原来只能读成果，那样查不出引用对不对 |
| 同名文件来自不同文件夹 | 导入前列出来让你选：当新版，还是另存一份 | 设计写的是同名一律当新版，两份不同的“说明.docx”会混成一份 |

## 执行条件

- 第 1 步经用户验收。
- 不用等第 0 步的真机结果：外壳、资料和界面与引擎无关。登录两种做法都要用，但要到用户验收时才第一次连真实账号。
- 任务 1 的样稿已由用户定稿（2027-01-01），任务 8、9 照它做。
- **任务 8、9、10 暂停。** 2027-01-01 框架改成十个板块、每个都能单独用，这三个任务要按新框架重写：先由用户定第一版先做哪几件事。任务 6 不受影响，照做。重写任务 8 时加上：图标栏能拖动、移走、加回来，排法存在本机，按登录这台电脑的人分开，重新打开还在；测试照样稿的十一项来。

## 已经试过的（2026-12-27，Linux）

| 事 | 结果 | 所以 |
| --- | --- | --- |
| 新的项目服务打成一个文件，放进 Electron 45.8.2 建库、调用 | 能用，约 300 KB | 主进程用 Vite 打包；对旧代码的那一处引用一起打进去 |
| `node:sqlite` 自带的三字索引搜“停车” | 搜不到，中文两个字的词都搜不到 | 不用全文索引，直接逐页查找 |
| 2 万页、每页约 1600 字，逐页查两个词 | 0.26 秒 | 够用，也不用维护索引 |
| pdf.js 在 Electron 的 `utilityProcess` 里读 PDF | 报 `document is not defined`，它把这种进程当成了网页 | 载入 pdf.js 之前把 `process.type` 设为 `undefined`，之后中文取字和出图都正常 |
| Playwright 启动 Electron 窗口 | 能用 | 界面测试用它 |

Windows 上都还没试，任务 6 先在自动检查里跑。

## Global Constraints

- 新代码只放 `desktop/`，不引用 `desktop/spike/`（登录代码搬过来改，不引用）；不改 `workflow/` 下任何文件。
- 依赖锁定上面写的确切版本，不用 `^`；`@types/react` 19.3.4、`@types/react-dom` 19.3.0、`@vitejs/plugin-react` 6.4.0、`playwright` 1.66.1、`@electron/packager` 20.3.1。
- TypeScript 沿用第 1 步的写法（`erasableSyntaxOnly`、`.ts` 后缀）。`src/core` 不引用 `src/local`、`src/app` 或 Electron。
- 程序数据在 `%LOCALAPPDATA%\KI-Arch`，不用 Electron 默认的漫游目录。项目库、日志和给 GPT 的内容里不出现本机绝对路径。
- 用户的原始资料只读，不改、不移、不删。
- 界面窗口：`contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`；禁止打开新窗口和跳转；内容安全策略只允许应用自己的文件。资料里的文字一律按纯文本显示。
- 用户凭证、GPT 凭证和登录令牌都不出主进程。
- 只有 GPT 凭证能让 GPT 读资料；标了“不给 GPT 看”的、没授权的，读取工具一律拒绝。
- 进度状态只用“还没做、正在做、等你、停下了、做完了、需要重看、已退回”；`✔ ● ◐ ○` 只表示可信度。
- 没读到的资料写明“没读到”和原因，不显示成“通过”或“已读”。
- 界面上的话用中文大白话，不出现 `submitted`、哈希、记录编号和堆栈。
- 仓库公开：测试资料全部虚构。

## Review Focus

1. 扫描版 PDF：没有文字可搜。资料列表写“扫描件，搜不到文字”，页面照样能看；搜索结果下面说明有几份没搜到。（任务 4、9）
2. 导入几百个文件，读到一半关掉应用：重开后接着读，不用重新导入，也不重复登记。（任务 5、6）
3. 坏文件、有密码的 PDF、解压后巨大的压缩包：只有这份标“读不了”和原因，其余继续，应用不卡死。（任务 4）
4. 项目文件夹在移动硬盘上，没插：项目能打开看，不能导入，原文打不开时说明原因；不另建空文件夹。（任务 6、9）
5. 双击了两次图标：第二次只是把已有窗口调到前面，不开第二份。（任务 6）

## 文件

| 文件 | 负责什么 |
| --- | --- |
| `desktop/design/src/` | 定稿的界面样稿：`style.css` 是样式，`icons.mjs` 是图标，`pages.mjs` 是 26 页的内容，`app.js` 是切换和动效，`build.mjs` 生成网页 |
| `desktop/src/core/methods/history.ts` | 给人看的记录：问答、步骤经过、现在的授权、项目动态 |
| `desktop/src/core/methods/reading.ts` | 登记页数、GPT 的三个读取工具 |
| `desktop/src/core/upgrade.ts` | 数据库升级 |
| `desktop/src/local/extract/{index,pdf,docx,pptx,xlsx,plain}.ts` | 从一份文件取出每页文字 |
| `desktop/src/local/reader-process.ts` | 在单独进程里跑提取和出图 |
| `desktop/src/local/library.ts` | `text.db`：每份文件的文字、搜索、待读队列 |
| `desktop/src/local/gpt-reading.ts` | 把项目服务的许可和本机内容合成 GPT 看到的结果 |
| `desktop/src/local/import.ts` | 导入前的核对、导入、登记、排队 |
| `desktop/src/app/{main,host,channel,preload,login,settings}.ts` | 主进程、本机方法、窄通道、登录、设置 |
| `desktop/src/ui/` | React 界面 |
| `desktop/modules/k-try/module.json`、`desktop/src/app/sample.ts` | 试用模块、示例项目 |
| `desktop/scripts/{build,package}.mjs` | 打包 |

---

### Task 1: 界面样稿（已定稿）

**Files:**
- `desktop/design/src/{style.css,icons.mjs,axon.mjs,pages.mjs,app.js,build.mjs}`

**Interfaces:**
- Produces: 颜色、圆角和影子在 `style.css` 开头的 `:root` 里，任务 8、9 原样用；每页的结构和用词在 `pages.mjs`；设计文档第 10 节写明分栏和质感的规则。

- [x] 26 页都能点，项目、数字和文件都是虚构的。
- [x] 每页在 1440×900 检查过没有文字超出或重叠，另抽查了 1180×820 到 2560×1300。
- [x] 用户定稿（2027-01-01）。

---

### Task 2: 底座补上给人看的记录，和数据库升级

**Files:**
- Create: `desktop/src/core/methods/history.ts`、`desktop/src/core/upgrade.ts`
- Modify: `desktop/src/core/database.ts`、`service.ts`、`methods/projects.ts`、`methods/materials.ts`
- Test: `desktop/tests/core/history.test.ts`、`desktop/tests/core/upgrade.test.ts`

**Interfaces:**
- Consumes: 第 1 步的全部方法
- Produces（都是用户方法，最低角色“只读”）：
  - `listQuestions({project_id})` → `{question_id, step_id, question, options, affects, asked_at, answer: string|null, answered_by_name, answered_at, earlier: {answer, by_name, at}[]}[]`
  - `getStepHistory({project_id, step_id})` → 按时间排的 `{at, by_name, kind, text, version: number|null}[]`，`kind` 为 `开工|停下|续接点|提问|回答|存草稿|交回|用户修改|和方法不一致|看过不用改|退回|这一步不做了|复核`
  - `getAuthorization({project_id, step_id})` → `{material_ids, waived, by_name, at} | null`
  - `listActivity({project_id, limit})` → 成员增减、改角色、资料标记和取消“不给 GPT 看”，带人名和对象名
  - `listPeople({project_id})` → `{user_id, name}[]`，只给负责人，用来加成员
  - `openDatabase(path)` 遇到低版本先备份再升级；本步把 `user_version` 从 4 升到 5
  - `acknowledgeChanges` 的输入增加 `version`，即这一步成果当时是第几版，对不上就是 `changed`

顺带改掉第 1 步留下的小问题，见[清单](2026-12-27-desktop-step1-decisions.md)第 1–4 条。

- [ ] **Step 1: 写失败的测试**

```ts
test('答过的问题还查得到答案、谁答的、改过几次', …)
test('GPT 报告的不一致、“看过，不用改”的说明，都在步骤经过里，带人名', …)
test('只读成员看得到；不在项目里的人得到 not_found', …)
test('加成员、改角色、标“不给 GPT 看”，都记下是谁对谁做的', …)
test('负责人标的“不给 GPT 看”，成员不能取消：forbidden', …)

test('点“看过，不用改”之前，这一步的成果换了新版：changed', …)
test('不做了的步骤又开工，只提了问题就停下：仍算不做了，问题不留在待办里', …)
test('上级的结论撤回了：卡上写“已撤回确认”，不写“还没有确认”', …)

test('版本 4 的库打开后变成 5，数据一条不少，旁边多一份“升级前”备份', () => {
  // fixtures/v4.sql 是第 1 步结束时的建表语句加几行数据，以后不改
  assert.equal(pragma(db, 'user_version'), 5);
  assert.deepEqual(rows(db, 'projects'), before.projects);
  assert.equal(userVersion(backupPath), 4);
});
test('升级中途失败：原库不变，还是 4', …)
test('版本比程序新：拒绝打开，提示用新版应用', …)
```

- [ ] **Step 2: 运行，确认失败**。
- [ ] **Step 3: 实现**。升级是一张 `{to, sql}[]` 表，在一个事务里依次执行。备份用 `VACUUM INTO`，文件名为 `project.升级前-v4-<日期时间>.db`。成员和资料的动态写进新表 `project_events`，只增不改。`v4.sql` 从第 1 步结束时的提交里导出。
- [ ] **Step 4: 运行，确认通过**；提交：`git commit -m "底座：记录都能查到，数据库能升级"`

---

### Task 3: 底座管 GPT 读资料

**Files:**
- Create: `desktop/src/core/methods/reading.ts`
- Modify: `desktop/src/core/result-schema.ts`、`methods/results.ts`、`methods/confirmations.ts`、`module-definition.ts`（`GPT_TOOLS.review` 加三个读取工具）、`desktop/tests/acceptance/boundary.test.ts`、设计文档第 6 节的工具表
- Test: `desktop/tests/core/reading.test.ts`

**Interfaces:**
- Produces:
  - `setMaterialPages({project_id, material_id, version, state, unit, count})`，成员；`state` 为 `已读|扫描件|未读|读不了`，`unit` 为 `页|张|工作表|段|null`。同一版重复登记，后一次为准
  - `listMaterials` 每个版本多出 `pages: {state, unit, count} | null`
  - `gpt.search_materials({query, material_ids?})` → `{scope: {material_id, name, version}[]}`
  - `gpt.read_pages({material_id, from, to})` → `{material_id, name, version, from, to}`，一次最多 10 页
  - `gpt.view_page({material_id, page})` → `{material_id, name, version, page}`
  - `getProgress` 每步多出 `reading: {name, page: number|null, at} | null`，只在正在做时有

项目服务只回答“能不能读、读哪一版”，不返回内容；内容由任务 5 在本机取。这样以后搬到服务器，这里不用改。

- [ ] **Step 1: 写失败的测试**

```ts
test('只能读这一轮获准的资料；隐藏的、别的项目的、没授权的都是 not_found，三种报错一样', …)
test('搜索范围里没有隐藏的资料；点名要搜没获准的，拒绝', …)
test('读到第 9 页，但资料只有 8 页：拒绝，并说有 8 页', …)
test('草稿引用第 9 页、资料只有 8 页：存不进去，指出是哪一条', () => {
  assert.deepEqual(error.details.problems, [{at: 'facts[0]', reason: '「规划条件.pdf」只有 8 页'}]);
});
test('页数还没登记：能存草稿，不因此拒绝', …)
test('复核这一轮能读被复核步骤获准的资料，别的不行', …)
test('读过哪份、第几页都有记录；getProgress 显示正在读的那一页', …)
test('读取会续占用时间', …)
```

- [ ] **Step 2: 运行，确认失败**。
- [ ] **Step 3: 实现**。页数按资料和版本记，不按文件内容记，免得一个项目能试探另一个项目有没有同一份文件。读取记录写进新表 `read_log`，随任务 2 的升级一起加，仍是版本 5。复核能读的范围沿用 `visibleMaterials`。
- [ ] **Step 4: 运行，确认通过**，越权测试自动覆盖新方法；提交：`git commit -m "底座：GPT 能读哪份资料的哪几页"`

---

### Task 4: 从文件里取出每页文字

**Files:**
- Create: `desktop/src/local/extract/{index,pdf,docx,pptx,xlsx,plain}.ts`、`desktop/src/local/reader-process.ts`
- Test: `desktop/tests/local/extract.test.ts`、`desktop/tests/fixtures/files/`（虚构小文件）

**Interfaces:**
- Produces:

```ts
export type Page = {n: number; label: string; text: string; scanned: boolean};  // label 如“第 3 页”“工作表 指标”
export type Extraction = {state: '已读' | '扫描件' | '未读' | '读不了';
  unit: '页' | '张' | '工作表' | '段' | null; pages: Page[]; reason: string | null};
export function extractFile(path: string, name: string): Promise<Extraction>;
export function renderPage(path: string, name: string, page: number, maxSide: number): Promise<{png: Uint8Array; width: number; height: number}>;
// 在单独进程里跑上面两个；一份超时或崩溃，返回“读不了”，进程重开
export type Reader = {extract(path: string, name: string): Promise<Extraction>;
  render(path: string, name: string, page: number, maxSide: number): Promise<{png: Uint8Array; width: number; height: number}>;
  close(): Promise<void>};
export function startReader(options?: {timeoutMs?: number}): Reader;
```

| 文件 | 怎么分 | 细节 |
| --- | --- | --- |
| PDF | 页 | 用 pdf.js；一页去掉空白后不足 10 个字算扫描页，全部是扫描页才算“扫描件” |
| DOCX | 段 | Word 文件里没有真实页码。按标题分，没有标题就每 1500 字左右分一段，不切断段落和表格。表格一行一行写，格子间用制表符 |
| PPTX | 张 | 按放映顺序，含备注，不含母版文字 |
| XLSX | 工作表 | 取显示的值；日期按日期写；有公式没有结果的写“（没有算出结果）”；隐藏的表写明“（隐藏）” |
| TXT、MD、CSV | 段 | 依次试 UTF-8、UTF-16、GB18030；每 200 行一段 |
| PNG、JPG、WEBP | 页 | 一页，算扫描件 |
| DOC、XLS、PPT | — | 未读，原因写“旧格式，请另存为新格式后再导入” |
| 其他（DWG、SKP 等） | — | 未读，原因写“应用不会读这种文件” |

- [ ] **Step 1: 写失败的测试**。每种文件一份虚构样本，断言页数、标签和其中一句原文。另加：

```ts
test('中文 PDF 用没有内嵌的宋体：取字正确', …)      // 要用到 pdf.js 自带的 cmaps
test('有密码的 PDF：读不了，原因是“有密码”', …)
test('截断的 PDF、改名成 .docx 的图片：读不了，下一份照常', …)
test('解压后超过 500 MB 的 docx：读不了，不会把内存撑满', …)
test('一份超时：返回“读不了”，进程重开后能读下一份', …)
test('读完后原文件的内容和修改时间都没变', …)
test('页面图最长边不超过 maxSide，不是空白', …)
```

- [ ] **Step 2: 运行，确认失败**。
- [ ] **Step 3: 实现**。Office 三种用 fflate 解压、fast-xml-parser 读，只解要用的几个文件，边解边累计大小。XML 不展开外部实体。提取限时 5 分钟，出图限时 30 秒，一份最多 3000 页。`reader-process.ts` 第一行先把 `process.type` 设为 `undefined`，再动态载入 pdf.js（见“已经试过的”）。测试里用普通子进程，应用里用 `utilityProcess`，两者走同一份消息代码。
- [ ] **Step 4: 运行，确认通过**；提交：`git commit -m "桌面应用：按页取出资料文字"`

---

### Task 5: 本机文字库、搜索和 GPT 读取

**Files:**
- Create: `desktop/src/local/library.ts`、`desktop/src/local/gpt-reading.ts`、`desktop/src/local/import.ts`
- Modify: `desktop/src/local/workspace.ts`（`importFile` 增加可选的 `name`）
- Test: `desktop/tests/local/{library,gpt-reading,import}.test.ts`

**Interfaces:**
- Consumes: 任务 3 的方法、任务 4 的 `Reader`、`Workspace`、`Client`
- Produces:

```ts
export type Hit = {sha256: string; page: number; label: string; snippet: string; marks: [number, number][]};
export type Library = {
  pages(sha256: string, from: number, to: number): Page[];
  search(query: string, files: string[]): {hits: Hit[]; more: boolean; unread: string[]};  // 最多 50 条
  enqueue(item: {project_id: string; material_id: string; version: number}): void;
  status(): {waiting: number; current: string | null};
  resume(): void; close(): void};
export function openLibrary(options: {path: string; workspace: Workspace; client: Client; reader: Reader;
  onChange(projectId: string): void}): Library;

export function gptReading(options: {gpt: Client; user: Client; library: Library; workspace: Workspace; reader: Reader}): {
  search_materials(input): Promise<{results: {material_id, name, page, label, snippet}[]; not_searched: {name, reason}[]}>;
  read_pages(input): Promise<{name, pages: {page, label, text}[]; cut: boolean}>;      // 合计最多 2 万字
  view_page(input): Promise<{name, page, png: Uint8Array}>};

export type Preview = {path: string; name: string; from: string; size: number;
  kind: '新的' | '新版' | '已有' | '同名'; existing: string | null};
export function previewImport(projectId: string, paths: string[]): Promise<{files: Preview[]; skipped: {name: string; reason: string}[]}>;
export function runImport(projectId: string, items: {path: string; as: '新版' | '另一份'}[]): Promise<{name: string; result: '已导入' | '已有' | '没导入'; reason: string | null}[]>;
```

- [ ] **Step 1: 写失败的测试**

```ts
test('两个字的词搜得到：“停车”', …)
test('全角半角、大小写、PDF 里多出来的空格不影响：“容积率 2.5”搜得到“容积率２．５”', …)
test('空格隔开的几个词，要在同一页都出现', …)
test('摘录是原文，标出的位置对得上', …)
test('2 万页 1 秒内搜完', …)
test('同一份文件在两个项目里只读一次', …)
test('读到一半关掉，重开后接着读；已读的不重读', …)
test('提取规则升级后，旧文字作废重读', …)

test('GPT 搜不到隐藏的资料；结果里没有哈希和路径', …)
test('读之前文件被改了：不给内容，说“和登记的不一样”', …)
test('扫描页：read_pages 说明没有文字，请用 view_page', …)

test('选一个文件夹：往下找，跳过 ~$ 开头的临时文件、隐藏文件和快捷方式，并列出来', …)
test('两个文件夹里各有一份不同的“说明.docx”：标“同名”；选“另一份”后名字是“说明（合同）.docx”', …)
test('导入 20 个，第 7 个被别的程序占用：其余照常，列出这一个的原因', …)
test('导入中途崩溃再来一次：不重复登记，不多出文件', …)
```

- [ ] **Step 2: 运行，确认失败**。
- [ ] **Step 3: 实现**。`text.db` 两张表：`files(sha256, rule_version, state, unit, count, reason)` 和 `pages(sha256, n, label, text, norm, scanned)`。`norm` 是统一全半角、转小写、去掉空白后的文字，用 `instr` 查。`text.db` 坏了或没了就重建，不影响项目。待读队列就是“已登记但没有页数”的资料，由 `listMaterials` 算出来，不另存。读之前用 `workspace.locate` 核对内容。一次选中超过 2000 个文件时先停下问。
- [ ] **Step 4: 运行，确认通过**；提交：`git commit -m "桌面应用：导入、搜索和 GPT 读资料"`

---

### Task 6: 应用外壳和窄通道

**Files:**
- Create: `desktop/src/app/{main,host,channel,preload,settings}.ts`、`desktop/src/ui/{index.html,main.tsx}`（先只显示一行字）、`desktop/scripts/build.mjs`
- Modify: `desktop/package.json`、`desktop/tsconfig.json`、`.github/workflows/verify.yml`（增加 `desktop-app`，Ubuntu 和 Windows）
- Test: `desktop/tests/app/{channel,shell}.test.ts`

**Interfaces:**
- Produces: 界面里的 `window.ki`

```ts
export type Reply<T> = {ok: true; value: T} | {ok: false; error: {code: string; message: string; details: Json}};
type Ki = {
  call(method: string, input: Json): Promise<Reply<Json>>;        // 项目服务的用户方法
  local(method: LocalMethod, input: Json): Promise<Reply<Json>>;  // 本机方法，名单固定
  onChange(listen: (event: {project_id: string | null; what: '项目' | '资料' | '登录'}) => void): () => void;
  pathOf(file: File): string;                                     // 拖进来的文件
};
```

  `LocalMethod`：`setUp`、`chooseFolder`、`bindFolder`、`folderState`、`chooseFiles`、`previewImport`、`runImport`、`readState`、`searchPages`、`readPages`、`pageImage`、`openOriginal`、`getSettings`、`saveSettings`、`login`、`logout`、`loginState`、`openSample`。

- [ ] **Step 1: 写失败的测试**

```ts
test('界面能调用户方法；调 gpt. 开头的、openRunToken、名单外的本机方法，都被拒绝', …)
test('返回值和报错里没有凭证、令牌、堆栈和本机绝对路径（选文件夹的结果除外）', …)
test('不是应用主窗口发来的请求，不理', …)
// 下面用 Playwright 开真的窗口
test('窗口里没有 require 和 process；打不开新窗口，跳不到别的网址', …)
test('第一次打开：问名字，看过“资料会发给 OpenAI”的说明后才能进', …)
test('再开一次：不再问；第二个窗口不出现，原窗口到前面', …)
test('数据在指定的目录里，路径含中文和空格也行', …)
test('项目库版本过新、损坏：显示说明，不写入', …)
test('项目文件夹不在：folderState 说明原因，不建新文件夹', …)
```

- [ ] **Step 2: 运行，确认失败**。
- [ ] **Step 3: 实现**。主进程、预加载和读文件进程由 `build.mjs` 用 Vite 打成单个文件；pdf.js 的 `cmaps`、`standard_fonts`、`wasm` 和方法正本 `workflow/skills` 作为资源一起放。界面用自定义协议 `app://ki/` 提供，不用 `file://`。`KI_DATA_DIR` 环境变量只在没打包时有效，供测试用。启动时先拿单实例锁，再开库。日志在 `logs/`，保留 7 天，写之前去掉路径、令牌和资料内容。`settings.json` 只有用户编号、已看过说明、窗口大小。
- [ ] **Step 4: 运行，确认通过**，Windows 自动检查通过；提交：`git commit -m "桌面应用：外壳和窄通道"`

---

### Task 7: 登录 ChatGPT

**Files:**
- Create: `desktop/src/app/login.ts`
- Test: `desktop/tests/app/login.test.ts`（假登录服务器从 `desktop/spike/tests/fake-auth.mjs` 搬过来）

**Interfaces:**
- Produces: `openAccount({dataDir, crypt, openBrowser, fetch, issuer?, apiBase?}): {state(), login(), logout(), session()}`；`state()` 返回 `{status: '没登录' | '已登录' | '要重新登录' | '连不上', models: {slug, name}[], message: string | null}`。`session()` 只给主进程，第 3 步的引擎用，过期前 5 分钟自动续。

- [ ] **Step 1: 写失败的测试**：保留第 0 步登录测试的全部断言，另加：

```ts
test('令牌加密后存 login.bin；文件里搜不到令牌原文', …)
test('这台电脑不能加密：不存盘，本次能用，并说明下次要重新登录', …)
test('重开应用还是已登录；解不开旧文件（换了 Windows 账户）时变成“没登录”，不报错退出', …)
test('同时两处要用、令牌正好过期：只续一次', …)
test('断网：显示“连不上”，不清掉登录', …)
test('退出登录：断开授权、删掉文件；断不开也删本机的，并说明', …)
test('模型列表里没有 gpt-5.5', …)
```

- [ ] **Step 2: 运行，确认失败**。
- [ ] **Step 3: 实现**。从 `desktop/spike/src/login.mjs` 搬过来改成 TypeScript，行为不变。加密用 `safeStorage` 的异步方法（同步的已标为弃用）。请求改走 Electron 的 `net.fetch`，由调用方传入：它自己跟随 Windows 的系统代理，PAC 也能用，不再要用户设环境变量。只保存访问令牌、续期令牌、过期时间、`clientId` 和 `hostId`，不存邮箱。
- [ ] **Step 4: 运行，确认通过**；提交：`git commit -m "桌面应用：登录 ChatGPT"`

---

### Task 8: 试用模块、示例项目，和项目列表、新建、设置

分两段做，每段单独复查：8A 没有界面，8B 是界面。

**Files:**
- 8A Create: `desktop/modules/k-try/module.json`、`desktop/src/app/{sample,catalog}.ts`；Test: `desktop/tests/app/sample.test.ts`
- 8B Create: `desktop/src/ui/{app,sidebar,projects,wizard,settings,first,icons,parts}.tsx`、`desktop/src/ui/{style.css,client.ts,words.ts}`；Test: `desktop/tests/app/projects-ui.test.ts`

**Interfaces:**
- Consumes: `window.ki`、任务 1 的 `desktop/design/src/`
- Produces: `client.ts` 的 `useKi(method, input)`（读，收到 `onChange` 自动重读）和 `act(method, input)`（写，自动带 `request_id`，网络重试用同一个编号）；`words.ts` 是代号到大白话的唯一对照表；`icons.tsx` 和 `parts.tsx` 是图标、按钮、条板、浅池、切换排等共用零件，任务 9 直接用

**8A**

- [ ] **Step 1: 写试用模块**。一章“试用”，两步：`整理资料`（表 `资料清单`：名称、说明什么、可信度）、`写结论`（结论 `试用.1`，确认点一个）。能被 `loadModules` 载入。
- [ ] **Step 2: 章节加可选的 `board`**，只能写六个板块之一，不写就是 `项目`；`module-definition.ts`、它的测试和 `desktop/README.md` 的字段表一起改。板块只管显示在哪里，不影响先后和能不能开工。`catalog.ts` 写六个板块（项目、城市、研究、设计、表达、校审）和两条流程，按框架第 1 节；接入与否由有没有 `module.json` 决定。
- [ ] **Step 3: 写示例项目**。`openSample` 用真实方法（`createProject`、`authorizeWork`、`startRun`、`gpt.` 方法、`requestConfirmation`）造出一个虚构项目：四份小资料（含一份扫描件）、一份有出处的成果、一个等回答的问题、一张确认卡、一处需要重看。只能有一个；名字写明“示例”。
- [ ] **Step 4: 测试先行，运行通过，提交**：`git commit -m "桌面应用：试用模块、示例项目和六个板块"`

**8B**

- [ ] **Step 5: 写失败的界面测试**

```ts
test('第一次打开：写名字、看过发给 OpenAI 的说明，才能开始；不登录也能开始', …)
test('没有项目时：两个按钮，“新建项目”和“打开示例”', …)
test('向导：不选类型、不写名字、不选文件夹，都不能继续，并说明缺什么', …)
test('选的文件夹已经给别的项目用了：当场说明，不建项目', …)
test('建好后重开应用还在；连点两下“建好”只有一个项目', …)
test('没接入的板块和类型看得到、点不动，读屏软件也读得出“还没接入”', …)
test('下级项目在左边缩进显示在上级下面，列表里写明属于哪一个', …)
test('设置里能改名字、登录、退出、看数据放在哪；数据位置只能打开看，不能改', …)
test('点过一项再按任意键：没有圈；用 Tab 走动：走到的那项有柔光；每个按钮都走得到', …)
test('窗口 1120×700、1440×900、2560×1300：没有文字超出、重叠和横向滚动条', …)
test('断网打开：字体照样是 MiSans 和 Inter', …)
```

- [ ] **Step 6: 实现**。

| 事 | 定法 |
| --- | --- |
| 样式 | 从 `design/src/style.css` 搬过来，颜色、影子、圆角和动效的数值不改；没用到的页面样式不搬。样稿里不合理的地方写进报告，不自己换样式 |
| 窗口大小 | 1440×900 时和样稿一样。更大的窗口按比例放大，最多 1.5 倍，多出来的宽度给中间。最小 1120×700；小窗口不缩字，先收窄空白，左栏的文件夹自己滚动 |
| 窗口按钮 | 用 Windows 自己的最小化、最大化、关闭（`titleBarOverlay`），底色和样稿一致；上边空着的地方能拖动窗口 |
| 字体 | `@luzixu/mi-sans` 0.1.2 和 `@fontsource-variable/inter` 6.0.2，构建时原样复制进应用，连同两份许可文件；仓库里不放字体文件。设置页底下写“字体用了 MiSans 和 Inter” |
| 动效 | 图标碰到或选中时动一次；系统设了减少动画就不动 |
| 总览里的模型 | 示例项目用样稿的停车楼。真实项目在有体量之前只放一块空底座，不画假的建筑 |

- [ ] **Step 7: 和样稿逐页对照截图**（项目列表、还没有项目、新建三步、设置、第一次打开、数据版本过新），两张并排看，差别写进报告。提交：`git commit -m "桌面应用：项目列表、新建和设置"`

---

### Task 9: 项目页、资料和原文

**Files:**
- Create: `desktop/src/ui/{project,overview,results,history,todo,recheck,board,chat,materials,viewer,import}.tsx`
- Test: `desktop/tests/app/project-ui.test.ts`

**Interfaces:**
- Consumes: 示例项目、`getProgress`、`readResult`、`getStepHistory`、`listQuestions`、`listConfirmations`、`getMainline`、任务 5 的本机方法

本步的项目页**只看不改流程**：能导入、隐藏、搜索、翻原文、看成果和卡片；回答、确认、退回、修改成果、开工在第 3 步接上，这些按钮照样稿画好但不能点，同一页只写一次“第 3 步接入”。

页面和样稿的对应：总览 `home`、成果 `results`、记录 `log`、等你处理 `ask` 和 `confirm`、需要重看 `recheck`、资料和原文 `search`、导入前核对 `import`、读不了的资料 `locked` `cad` `scan`、找不到文件夹 `nofolder`。点研究、设计等板块，看这个项目在这个板块里的步骤；没有就写“还没接入”，不照样稿画以后的内容。右边的 GPT 一栏在本步只显示这一步的经过，输入框不能用。

- [ ] **Step 1: 写失败的界面测试**

```ts
test('总览的进度槽和 getProgress 一致，七种说法都有样子', …)
test('右边一栏按时间显示这一步的经过；换步骤就换内容', …)
test('需要重看：两版的那一页并排，文字不同的地方标出来；扫描件写“比不了，请看原文”', …)
test('记录：全部、你做的、GPT 做的，三种都对', …)
test('点成果里的一条事实：打开那份资料的那一页，标出是第几版', …)
test('引用的是旧版：写明“这是第 1 版，现在有第 2 版”，两版都能看', …)
test('引用没有页码、资料是扫描件、资料找不到了：各有说明，不是空白', …)
test('拖文件进来：先看核对表，再导入；读取进度看得到', …)
test('搜“停车”：按资料分组，点一条跳到那一页，词标出来', …)
test('有扫描件和读不了的：搜索结果下面写“另有 2 份没有搜到，因为……”', …)
test('卡片打开时另一张卡被确认：卡片重新读一次，“会替换哪一栏”是新的', …)
test('标“不给 GPT 看”：立即显示；只读成员没有这个开关', …)
test('项目文件夹不在：导入按钮不能点并说明原因，已读的文字照样能搜能看', …)
test('500 份资料、成果表格 300 行：滚动和切换不卡（操作到显示 200 毫秒内）', …)
```

- [ ] **Step 2: 运行，确认失败**。
- [ ] **Step 3: 实现**。原文查看：PDF 和图片显示页面图，其余显示分段文字；PDF 可以切到文字。页面图用 `pageImage` 按需取，前后各预取一页，最多留 20 张。“用本机程序打开原文件”走 `openOriginal`，打开前核对内容。
- [ ] **Step 4: 运行，确认通过；和样稿逐页对照截图**，两张并排看，差别写进报告。提交：`git commit -m "桌面应用：项目页、资料和原文"`

---

### Task 10: Windows 试用包、文档和用户验收

**Files:**
- Create: `desktop/scripts/package.mjs`、`desktop/试用说明.md`、`desktop/tests/acceptance/app-flow.test.ts`
- Modify: `.github/workflows/verify.yml`、`desktop/README.md`、设计文档第 3、5、6、9、10 节

- [ ] **Step 1: 写全流程界面测试**，在打好的包上跑：第一次打开 → 建试用项目 → 导入 6 种文件 → 等读完 → 搜到一句 → 翻到那一页 → 关掉重开还在。Ubuntu 和 Windows 都跑。再查一遍：项目库里搜不到本机路径，`text.db` 之外没有资料全文，日志里没有资料内容。
- [ ] **Step 2: 写打包脚本**。用 `@electron/packager` 出 Windows x64 文件夹，压成 `KI-Arch-试用.zip`。自动检查在 `claude/` 分支推送时把它存为可下载的文件，保留 14 天。包里没有源码仓库路径、测试资料和开发依赖。记录解压后的大小。
- [ ] **Step 3: 写试用说明**，一页：从哪里下载、怎么解压、弹出“未知发布者”怎么办、试哪几件事、数据在哪、怎么删。说明第 2 步的数据只供试用，不要放唯一的一份资料。
- [ ] **Step 4: 改设计文档**：第 3 节补上“已经试过的”，限制子代理和处理 `$名字` 改为第 3 步；第 5 节写明资料文字存在本机 `text.db`、项目服务只管许可；第 6 节工具表；第 9 节 Word 按段不按页；第 7 节写全需要重看的六种情况；第 10 节已经对齐样稿，只核对。
- [ ] **Step 5: 运行全部检查**：`desktop` 里 `npm run typecheck && npm test`；仓库根目录 `sha256sum -c SHA256SUMS.txt` 和 `node workflow/scripts/verify-source.mjs`。预期全部通过，`git diff --stat origin/main -- workflow` 没有输出。
- [ ] **Step 6: 提交并推送**，确认自动检查全绿、包能下载，把下载链接和试用说明给用户。
- [ ] **Step 7: 用户验收**（用户在自己的 Windows 电脑上做）：

| 做什么 | 过关 |
| --- | --- |
| 双击打开，用自己的 ChatGPT 账号登录，关掉重开 | 还是已登录，看得到模型 |
| 导入一批真实资料，含 PDF、Word、Excel、扫描件 | 每份都写明读到了还是没读到、为什么 |
| 想 5 句资料里确实有的话去搜 | 都能搜到，点开就是那一页 |
| 看项目文件夹里的原文件 | 没有被改动或移动 |
| 打开示例项目，看总览、成果和记录 | 看得懂哪些做完了、哪些在等你 |

## 我替你定的几处

| 事 | 定法 |
| --- | --- |
| 数据放哪 | 程序数据固定在 `%LOCALAPPDATA%\KI-Arch`，不能改；项目文件夹每个项目自己选 |
| Word 没有页码 | 按标题分段，出处写“第几段”和标题 |
| 旧版 Office（.doc、.xls、.ppt） | 不读，提示另存为新格式 |
| 扫描件认字 | 本步不做，GPT 直接看页面图 |
| “不给 GPT 看” | 负责人标的，只有负责人能取消 |

## 不在本计划内

- 引擎、GPT 对话、项目讨论、开工、回答、确认、改成果、导出、选用哪档模型、建筑项目的真实定义：第 3 步。
- 设计第 3 节原定第 2 步做的两件事，限制子代理对话、处理用户输入里的 `$名字`，都要有引擎才能做，移到第 3 步。
- 正式安装包、每天自动备份、从备份恢复：第 4 步。本步只在升级数据库前备份一次。
- 扫描件认字、DWG 和 SKP 内容、旧项目导入、多人账号和云服务器：另写设计。
