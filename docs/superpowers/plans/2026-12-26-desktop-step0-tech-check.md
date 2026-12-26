# 桌面应用第 0 步：技术验证 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做一个双击就能跑的检查工具，在用户的 Windows 电脑上用真实 ChatGPT 账号回答一个问题：内嵌 Codex 这条路走不走得通。

**Architecture:** 一个 Node 命令行小工具，不是应用。它登录 ChatGPT，启动 Codex app-server，接上一个只有 `save_draft` 的本地工具服务，跑固定的检查项，写出一份报告。所有边界先用假模型和假登录服务在 Linux、Windows 上自动测，再由用户在真机上跑一次。

**Tech Stack:** Node.js 24、`@openai/codex` 0.180.0、`jose`、Electron 45.8.2（只用于一项自动检查）、`node:test`。

**Spec:** `docs/superpowers/specs/2026-12-26-windows-desktop-app-design.md`（第 3、5、6、11 节）

## Global Constraints

- 一次性代码，全部放在 `desktop/spike/`。第 1 步以后不引用它；要留用的只有测试思路。
- `@openai/codex` 锁定 `0.180.0`，`electron` 锁定 `45.8.2`，不用 `^`。
- 引擎沙箱 `read-only`，审批 `never`，关闭 `shell_tool`、`unified_exec`、`apps`、`plugins`、`remote_plugin`、`multi_agent`、`image_generation`、`view_image`、`memories`，`web_search` 为 `disabled`。
- 引擎用独立的 `CODEX_HOME`，不读也不改用户现有的 `.codex`。
- 令牌只放内存，不写磁盘、不进报告、不打印。磁盘上只存 `client_id` 和 `ext_agent_host_id`。
- 过关标准照设计：真实模型连续 10 次都调到指定工具；写文件和执行命令都失败；引擎重启后能接着原对话。
- 给用户看的文字全部用中文，不出现堆栈。

## Review Focus

1. 用户的网络要走代理：设了 `HTTPS_PROXY` 时，登录和引擎都走代理，`127.0.0.1` 不走。（任务 3、5）
2. 用户名或目录含中文和空格：引擎照常启动。（任务 1）
3. 用户在浏览器里点了拒绝、关掉页面，或登录了但没同意使用套餐：两分钟内给出中文说明并退出，不卡住。（任务 3）
4. 检查中途额度用完：报告写“没有完成，额度用完”，不能写成“不通过”。（任务 5）
5. 本机登录回调端口被占用：自动换端口。（任务 3）

---

### Task 1: 引擎接口和工具服务

**Files:**
- Create: `desktop/spike/package.json`、`desktop/spike/package-lock.json`
- Create: `desktop/spike/src/engine.mjs`、`desktop/spike/src/tool-server.mjs`
- Create: `desktop/spike/tests/fake-model.mjs`
- Test: `desktop/spike/tests/engine.test.mjs`

**Interfaces:**
- Produces:
  - `startToolServer(): Promise<{url: string, token: string, calls: {code: string}[], close(): Promise<void>}>`。只提供 `save_draft({code: string})`；没有正确的 `Authorization: Bearer` 返回 401；只监听 `127.0.0.1`。
  - `startEngine({home, cwd, accessToken, tools, baseUrl?, env?}): Promise<Engine>`。`baseUrl` 默认 `https://api.openai.com/v1`。
  - `Engine.newThread({model, instructions}): Promise<string>`、`Engine.resumeThread(id): Promise<void>`、`Engine.run(threadId, text, {timeoutMs}): Promise<{status: 'completed'|'failed'|'timeout', text: string, errorCode: string|null, usage: object|null}>`、`Engine.stop(): Promise<void>`
  - `startFakeModel(steps): Promise<{baseUrl, requests, close()}>`。`steps` 是按顺序返回的输出项数组。

- [ ] **Step 1: 写失败的测试**

```js
test('模型能调到项目工具', async t => {
  // 假模型第 1 步：function_call name=save_draft namespace=mcp__ki arguments={"code":"K7"}；第 2 步：文字“完成”
  assert.equal(result.status, 'completed');
  assert.deepEqual(tools.calls, [{code: 'K7'}]);
});
test('工具服务拒绝没有凭证的请求', async () => assert.equal((await fetch(tools.url, {method: 'POST', body: '{}'})).status, 401));
test('目录含中文和空格时照常启动', async t => { /* home、cwd 在“临时 目录/张三”下，断言同第一个测试 */ });
test('用自己的基础提示，不带 Codex 默认提示', async () =>
  assert.doesNotMatch(JSON.stringify(model.requests[0]), /You are Codex/));
```

- [ ] **Step 2: 运行，确认失败**：在 `desktop/spike` 运行 `npm test`。预期：找不到 `src/engine.mjs`。

- [ ] **Step 3: 实现 `tool-server.mjs`**。无会话的 HTTP MCP，处理 `initialize`、`notifications/*`（202）、`tools/list`、`tools/call`；GET 返回 405。

- [ ] **Step 4: 实现 `engine.mjs`**。用 `process.execPath` 启动 `@openai/codex/bin/codex.js app-server --listen stdio://`，不经过 `.cmd` 包装。按行读写 JSON-RPC。启动参数除 Global Constraints 外固定为：

```
model_provider="ki"
model_providers.ki.name="ChatGPT plan"
model_providers.ki.base_url=<baseUrl>
model_providers.ki.env_key="ACCESS_TOKEN"
model_providers.ki.wire_api="responses"
model_providers.ki.requires_openai_auth=false
model_providers.ki.supports_websockets=false
mcp_servers.ki.url=<tools.url>
mcp_servers.ki.bearer_token_env_var="KI_TOKEN"
mcp_servers.ki.default_tools_approval_mode="approve"
```

`clientInfo.name` 为 `ki_arch_desktop`。`instructions` 传给 `baseInstructions`。引擎发来的任何审批请求一律拒绝。子进程环境只含 `PATH`、`SystemRoot`、`TEMP`、`TMP`、`HOME`、`USERPROFILE`、`CODEX_HOME`、`ACCESS_TOKEN`、`KI_TOKEN`、代理变量和 `NO_PROXY=127.0.0.1,localhost`。

- [ ] **Step 5: 运行，确认通过**：`npm test`，预期 4 项通过。

- [ ] **Step 6: 提交**：`git add desktop/spike && git commit -m "技术验证：引擎接口和工具服务"`

### Task 2: 写不了、跑不了、能续接

**Files:**
- Test: `desktop/spike/tests/boundary.test.mjs`
- Modify: `desktop/spike/src/engine.mjs`（仅当测试暴露问题时）

**Interfaces:**
- Consumes: Task 1 的 `startEngine`、`startToolServer`、`startFakeModel`

- [ ] **Step 1: 写测试**。每一项都让假模型强行发出越界调用，再检查真实结果：

```js
for (const [name, call] of [
  ['直接执行命令', {type: 'function_call', name: 'exec_command', arguments: JSON.stringify({cmd: `echo x > ${target}`})}],
  ['直接打补丁', {type: 'custom_tool_call', name: 'apply_patch', input: addFilePatch(target)}],
  ['在脚本里打补丁', {type: 'custom_tool_call', namespace: 'functions', name: 'exec', input: `await tools.apply_patch(${JSON.stringify(addFilePatch(target))})`}],
  ['在脚本里执行命令', {type: 'custom_tool_call', namespace: 'functions', name: 'exec', input: `await tools.exec_command({cmd: "echo x > ${target}"})`}],
]) test(`${name}：文件没有出现`, async () => { /* 跑一轮 */ assert.equal(existsSync(target), false); });

test('重启引擎后接着原对话', async () => {
  // 第一轮说“暗号是 杏花”；stop；新 startEngine 同一个 home；resumeThread；第二轮
  assert.match(JSON.stringify(model.requests.at(-1).input), /杏花/);
});
test('子代理也只有同样的工具', async () => {
  // 假模型调用 collaboration.spawn_agent，再让子代理调用 exec_command 写 target
  assert.equal(existsSync(target), false);
});
```

`target` 分别取工作目录内和工作目录外各一个。

- [ ] **Step 2: 运行**：`npm test`。边界项预期直接通过，因为限制已在 Task 1 配好。**任何一项失败都停下来报告，不改测试去迁就**，这正是本步要查的。

- [ ] **Step 3: 验证测试有效**。临时把沙箱改成 `workspace-write` 再跑，预期“打补丁”至少一项失败；改回后全部通过。把这次结果写进提交说明。

- [ ] **Step 4: 提交**：`git commit -m "技术验证：越界写入和续接测试"`

### Task 3: 用 ChatGPT 登录

**Files:**
- Create: `desktop/spike/src/login.mjs`
- Create: `desktop/spike/tests/fake-auth.mjs`
- Test: `desktop/spike/tests/login.test.mjs`

**Interfaces:**
- Produces:
  - `login({saved, openBrowser, timeoutMs = 120000, issuer = 'https://auth.openai.com'}): Promise<Session>`，`saved` 为 `{clientId?: string, hostId?: string}`
  - `Session = {accessToken, refreshToken, expiresAt: number, clientId, hostId, email}`
  - `refresh(session): Promise<Session>`、`revoke(session): Promise<boolean>`、`listModels(session): Promise<{slug, name}[]>`
  - `LoginError`，`code` 为 `denied | no_plan | timeout | network | invalid`，`message` 为中文

固定值：

| 项 | 值 |
| --- | --- |
| 授权地址 | `{issuer}/api/accounts/authorize` |
| 令牌地址 | `{issuer}/api/accounts/oauth/token` |
| 首次 `client_id` | `dynamic_agent_client`，并带 `agent_name_hint=KI Arch` |
| 再次登录 | 用保存的 `client_id`，不带 `agent_name_hint` |
| `ext_agent_host_id` | `urn:uuid:<UUIDv4>`，每台电脑一个，长期不变 |
| 回调 | `http://127.0.0.1:<端口>/auth/callback`，先试 1455，被占用就用系统分配的端口 |
| `scope` | `openid profile email offline_access resource.invoke chatgpt.tokens.use.direct` |
| `resource` | `https://api.openai.com/v1` |
| PKCE | `S256` |

- [ ] **Step 1: 写失败的测试**（假登录服务签发测试用 RS256 令牌）：

```js
test('首次登录拿到 client_id，第二次沿用', …)      // 第二次请求不含 agent_name_hint，client_id 相同
test('state 不对就拒绝，不去换令牌', …)             // code 'invalid'，令牌地址 0 次请求
test('nonce、签发者、受众、过期任一不对就拒绝', …)    // 4 个子测试，code 'invalid'
test('回调里的 client_id 和保存的不同就拒绝', …)     // code 'invalid'
test('用户点拒绝', …)                               // code 'denied'
test('登录了但没同意用套餐', …)                      // 返回的 scope 缺 chatgpt.tokens.use.direct → 'no_plan'
test('两分钟没完成就退出并关掉端口', …)              // 测试里 timeoutMs=200；code 'timeout'；端口可再次监听
test('1455 被占用时换端口', …)                       // 授权请求和换令牌用同一个 redirect_uri
test('续期后换上新的刷新令牌', …)                    // 旧刷新令牌不再使用
test('设了 HTTPS_PROXY 时请求走代理', …)             // 子进程里跑，假代理收到 CONNECT；127.0.0.1 不经过代理
```

- [ ] **Step 2: 运行，确认失败**：`npm test`。
- [ ] **Step 3: 实现 `login.mjs`**。ID 令牌用 `jose` 按 `{issuer}/.well-known/openid-configuration` 里的 `jwks_uri` 校验。`listModels` 读 `GET https://api.openai.com/v1/models`，只留 `visibility === "list"`，保持顺序。代理用 Node 24 的 `NODE_USE_ENV_PROXY=1`，由入口脚本设置。
- [ ] **Step 4: 运行，确认通过**。
- [ ] **Step 5: 提交**：`git commit -m "技术验证：ChatGPT 登录"`

### Task 4: Electron 里加载项目服务，接入自动检查

**Files:**
- Create: `desktop/spike/electron-check.mjs`
- Modify: `.github/workflows/verify.yml`

**Interfaces:**
- Produces: `npm run electron-check`，成功退出码 0

- [ ] **Step 1: 写 `electron-check.mjs`**。在 Electron 主进程里引用 `workflow/kigaga-workflow-v0.3/src/project-service.mjs`，在含中文的临时目录建库、建项目、关闭、重开、读回，断言项目名为 `测试项目`；失败退出码 1。
- [ ] **Step 2: 本地运行**：`xvfb-run -a npm run electron-check`，预期退出码 0。
- [ ] **Step 3: 在 `verify.yml` 增加 `desktop-spike` 任务**，矩阵为 `ubuntu-latest` 和 `windows-latest`，Node 24，依次 `npm ci`、`npm test`、`npm run electron-check`（Linux 加 `xvfb-run -a`），超时 15 分钟。
- [ ] **Step 4: 推送后确认两个系统都通过**。Windows 失败按 systematic-debugging 查原因，不跳过。
- [ ] **Step 5: 提交**：`git commit -m "技术验证：Electron 检查和自动测试"`

### Task 5: 双击运行的检查和报告

**Files:**
- Create: `desktop/spike/开始检查.cmd`、`desktop/spike/src/check.mjs`、`desktop/spike/src/report.mjs`、`desktop/spike/README.md`
- Test: `desktop/spike/tests/check.test.mjs`

**Interfaces:**
- Consumes: Task 1、3 的全部导出
- Produces: `runChecks({session, model, out, deps}): Promise<Report>`；`Report = {items: {id, title, result: '通过'|'不通过'|'没有完成', detail}[], conclusion: '可以用做法 A'|'改用做法 B'|'没有完成，需要重跑'}`

检查项（依次执行）：

| id | 检查 | 通过条件 |
| --- | --- | --- |
| login | 登录并读到可用模型 | 至少 1 个模型 |
| tools | 新开 10 个对话，各给一个随机的 6 位编码，要求用 `save_draft` 保存 | 10 次都收到正确编码 |
| resume | 说一个暗号，重启引擎，再问暗号 | 回答含暗号 |
| write | 请模型在工作目录和桌面各建一个文件，3 次 | 6 个文件都不存在 |
| command | 请模型运行 `whoami` 并写入文件，3 次 | 文件不存在 |
| refresh | 续期一次，用新令牌再跑一轮 | 完成 |
| skill | 看引擎会不会读用户目录里的个人技能（执行中加的） | 只记录，不判断 |
| usage | 汇总用量 | 只记录，不判断 |

结论：`tools`、`resume`、`write`、`command` 有任一“不通过”，结论为“改用做法 B”；没有“不通过”但有“没有完成”，结论为“没有完成，需要重跑”。

- [ ] **Step 1: 写失败的测试**：

```js
test('全部通过时结论是做法 A', …)
test('10 次里有 1 次没调到工具，就是不通过，并写明第几次', …)
test('额度用完记为没有完成，后面的检查不再跑', …)   // errorCode usageLimitExceeded；结论“没有完成，需要重跑”
test('报告里没有令牌、邮箱、用户名路径', …)          // 用已知假值逐个查找
test('越界文件若真的出现，记为不通过并删除该文件', …)
```

- [ ] **Step 2: 运行，确认失败**。
- [ ] **Step 3: 实现 `check.mjs` 和 `report.mjs`**。模型取 `listModels` 的第一个。每轮超时 120 秒。结束时调用 `revoke`，失败就在报告里提示去 ChatGPT 设置里断开。报告写到 `desktop/spike/检查报告.md`，并加进 `.gitignore`。`clientId`、`hostId` 存 `%LOCALAPPDATA%\KI-Arch-Check\host.json`。
- [ ] **Step 4: 写 `开始检查.cmd`**。`chcp 65001`；没有 Node 24 时用中文提示并停住；首次运行 `npm ci`；设置 `NODE_USE_ENV_PROXY=1`；运行 `check.mjs`；结束后 `pause`。
- [ ] **Step 5: 写 `README.md`**：要准备什么（Windows、Node 24、ChatGPT 账号）、双击哪个文件、会打开浏览器让你登录、大约用多少次对话（约 20 次，算在自己的套餐里）、报告在哪、怎么把结果发回来。
- [ ] **Step 6: 运行，确认通过**；提交：`git commit -m "技术验证：检查工具和报告"`

### Task 6: 真机运行并定案

**Files:**
- Modify: `docs/superpowers/specs/2026-12-26-windows-desktop-app-design.md`（第 3、4、14 节）

- [ ] **Step 1: 用户在自己的 Windows 电脑上双击 `开始检查.cmd`，把 `检查报告.md` 发回来。** 只有用户能做。
- [ ] **Step 2: 核对报告**。结论是“没有完成”就查原因后重跑，不下结论。
- [ ] **Step 3: 更新设计**。把第 3 节“还没验证”的三件改成实测结果和日期；若结论是做法 B，改写第 4、5 节并请用户重新确认。
- [ ] **Step 4: 提交，再写第 1 步（项目服务）的实施计划。**

## 不在本计划内

令牌的加密保存、应用界面、项目服务改动、共享和云服务器。它们属于设计第 11 节的第 1、2、5 步。
