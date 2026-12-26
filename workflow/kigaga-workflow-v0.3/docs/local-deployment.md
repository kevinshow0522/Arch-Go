# 本地部署

## 保持同一个项目库

先确定程序、现有数据库和长期项目目录。用 `KIGAGA_DB_PATH` 指向实际数据库，`KIGAGA_PROJECTS_ROOT` 指向授权的项目根目录；不要在其他磁盘建立平行项目库。参考库默认没有目录，可在仅保存在本机的 `storage-location.json` 中配置 `referenceRoots`，每项为 `label` 与绝对 `path`。

在本目录运行 `npm ci`、`npm run build`、`npm test`。配置 `KIGAGA_DB_PATH` 后运行 `node scripts/configure.mjs` 生成本机 `.mcp.json`；原有配置不一致时拒绝覆盖。`node scripts/doctor.mjs` 检查安装与临时数据库保存重开，不证明真实宿主已连接。

## 接入当前 GPT 对话

在 MCP 客户端中使用本机 Node 可执行文件作为命令、`src/server.mjs` 的绝对路径作为参数，并传入同一个 `KIGAGA_DB_PATH`。已有共享库可分别使用 `src/server-gpt.mjs` 与 `src/server-claude.mjs`，连接报告将区分接口身份。独立接口在库不存在时停止，避免误建空库。

重连后实际调用 `kg_get_connection` 核对 `interface_id`、`data_source_id`、方法版本，再用 `kg_find_projects` 和 `kg_get_context` 续接。仅配置文件存在不等于宿主已连接；不为检查而创建真实项目或写入测试成果。

只使用已配置的云端侧栏工作台。本机 `kg_open_workbench` 为数据兼容接口，不能打开页面。所有设计修改、问题回复和确认继续在对话中执行。

## 保存边界

数据库、账号配置、原始资料、导出进度、成果文件与诊断日志不纳入 Git。公开仓库只提供程序和方法；真实项目的目录范围与写入用途须另有用户授权。需要迁移时先备份并验证，不能将安装命令当作迁移授权。

## 执行规则 1 和重启续接

更新客户端指向的这份程序后，重启两个本地 MCP 进程并重新连接。保留现有数据库和项目目录。用 `kg_get_connection` 读取 `execution_policy_version=1`、`method_version=1.30` 和 `rules_revision`。两端的 `data_source_id` 应相同。旧进程不会随源码更新，不应混用。服务从相邻的 `workflow/skills/ki-archmain` 读取方法目录，部署时保留此目录。

1. 用 `kg_find_projects` 确认项目，`kg_prepare_task` 明确 `work_package`、`executor`、条目标签和输入。旧任务用 `kg_bind_task_context` 补绑，保持原任务编号、成果、方法版本和绑定历史。显式传入 `record_ids` 会替换输入，省略则保留。
2. 按[开工授权格式](../../skills/ki-archmain/references/work-package-execution.md)用 `kg_save_record` 保存实际用户授权。项目服务检查记录、版本和范围，调用者负责核实用户原话。开工授权不能确认成果。
3. 用 `kg_get_context` 核对上下文和 `execution_readiness`。首次 `kg_checkpoint_task` 传 `authorization_record_id`、`status=in_progress`、执行者、版本、续接卡和新请求编号。重启后用 `kg_get_task` 取回同一个 `task.execution.id` 与续接点，不重复开工。
4. 后续存续接点及 `kg_save_result` 传 `execution_id`、`executor`、`expected_state_version` 和 `expected_context_version`。保存成果另传 `expected_revision`。版本冲突先核对变更，再重读。保存返回的 `file_export` 单独说明文件是否落盘。原保存请求重试返回 `already_applied`，导出失败用 `kg_export_result` 补写。
5. 离开执行中先保存新的 `handoff`，再传 `handoff_record_id` 和当前轮次更新状态。结案时写入检查结果。换人后按交接范围另开轮次，原执行编号失效。条件性讨论稿不能正式结案。

## 按项目同步私有工作台

在运行服务的宿主中设置 `KIGAGA_WORKBENCH_URL` 为仅所有者可访问的站点 HTTPS 根地址。通过宿主的凭据管理将已有的 Sites 服务令牌注入 `KIGAGA_WORKBENCH_TOKEN`，只传令牌值，无需 Bearer 前缀。不要把令牌写进仓库、命令行、聊天或项目记录。未配置时本地照常存取，工作台不发布。只需沿用现有站点的 GET 项目详情和 POST 发布接口，不需要新建站点或改变访问范围。

1. 在用户授权的项目和展示范围内，调用 `kg_get_workbench_sync({project_id})` 核对 `configured`、`source_id`、`context_version`、`publication_revision` 和 `published_source_version`。首次发布的云端版本为 0。已有项目若意外显示为首次发布，先核对项目库路径、主机和原来源编号，防止另建副本。
2. 章末交接和用户确认后，调用 `kg_sync_workbench`，传 `project_id`、新 UUID `request_id`，以及从上一步取得的 `expected_context_version` 和 `expected_publication_revision`。同步为显式单项目操作。快照含项目名称和摘要、项目目录、子项目、实际任务与最新文字成果、检查和续接点、确认状态、章末、主线、指标以及最近交接。发布前核对这些字段中的自由文本。原始资料、历史正文、授权记录、服务配置、文件附件不随快照上传。
3. 返回 `verified=true` 表示目标版本与内容已回读一致，`synced=true` 表示本地版本仍一致。断线后用原请求重试，已存在的同版副本不重复发布。版本冲突时重读两端并核对变更。工作台约每 20 秒刷新一次已发布内容。文件只用现有的 `ki_cloud_publish_artifact` 按明确选择单独发布。

运行 `node --test tests/chapter-flow.test.mjs tests/dual-interface.test.mjs tests/service-publication.test.mjs` 可在独立数据库检查授权、双端交接、重启续写、发布和断线重试。测试使用仓库内的工作台发布代码及临时 SQLite 模拟 D1，不访问正式站点。
