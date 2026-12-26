# 公开源码同步记录 · 2026-10-27

## 范围

新增完整工作流目录，保留仓库根目录 7 个方法 Skill 的 10 项正本文件、原 `SHA256SUMS.txt` 和既有 `map2model` 内容。本次不导入本机总仓库的历史，也不上传任何设计项目、学习资料库、数据库、账号配置、发布记录、截图、备份或临时产物。

整合包包括 KI-design 0.9.0、SketchUp 建模修复版、建筑设计专家库通用入口。主流程负责治理，章节负责工作包，KI-design 负责空间判断；SketchUp 负责已授权的可编辑建模与核验。主线、证据、指标、模型版本、保存和确认继续使用现有协议，8 段方法接口分布于 5 个入口。

## 公开版适配

- 去除专家库入口的个人目录、服务说明中的指定项目与私人站点地址；研究校验记录中的本机根目录改为占位符。参考库原文与续学记录不在此包内。根目录正本已经公开的历史示例保持原样。
- 云端配置只保留通用 D1/R2 绑定名和 MCP 能力；项目服务的参考库默认空列表，由使用者自行配置授权目录。
- 安装器兼容本仓库目录布局，增加专家库入口的清单同步和正确包计数。保留原有备份、差异更新、并发变更保护、上游哈希检查与回读逻辑。
- 方法目录的 `source_sha256` 对应加入接口后的实际主入口；原正本及接口基线仍由各自清单校验。解决整合 Skill 后旧哈希阻止 UI 构建的问题。
- Git 按字节保存校验文件，启动脚本保留原行尾，避免重新检出时 Windows 换行转换使清单失配。
- 安装说明与诊断按现行单一云端入口调整；本地诊断检查数据保存重开及无重复入口，不再请求已撤下的本地页面资源。
- 不包含旧离线预览生成入口、个人磁盘迁移脚本和真实对话预览数据；共享视觉源与云端 UI 保持米灰底、橙色强调、立体卡片及手机底部导航。
- 第三方许可证、NOTICE 和包内来源记录保留；9 张未明确再分发许可的历史案例 PNG 留在本机，公开包明确缺图边界并更新清单。SketchUp 的 MCP 程序与扩展运行包未在本次升级或发布。

这些适配发生在独立公开副本中，未覆盖本机已安装 Skill、现行服务、云端站点或任何项目库。以后回装到已有机器，应继续按哈希和差异合并，保留原配置。

## 检查

- 项目服务完整测试：145 项通过；随后对安装诊断、配置和 Skill 同步的 19 项针对性检查通过，包含新增的保存重开诊断测试。
- 云端工作台：12 项测试通过；单一侧栏入口、只读桥、分页读取、发布版本和跨站写入边界均有独立检查。
- 项目服务构建、云端共享 UI 导入、MCP Apps 桥构建及云端生产构建通过。
- 在隔离目录完成 Skill 安装：最终每处 300 个清单文件，两处共 600 次哈希回读；重复检查 0 项变化。10 个 Skill 的安装不包含根目录独立的 map2model。
- 本目录完整源码的文件数、大小与 SHA256 在 `SOURCE-MANIFEST.json` 记录，可用 `node workflow/scripts/verify-source.mjs` 复核。

构建和自动检查只证明公开源码及隔离流程通过验证；本次未重新发布云端站点、重启客户端，或执行真实建筑项目验收。

## 2026-11-16 收口修订

只改方法文字，不改项目服务和工作台代码。方法版本号仍为 1.30，服务端的版本校验不受影响。

- 根目录正本：`ki-archmain`（1.30 修订）、`brief-and-metrics` v0.3、`site-study` v0.3、`case-study` v0.2、`concept-scheme` v0.3。四个章节 Skill 按主流程第 5、6、7、9 节改齐可信度叫法、编号、主线卡栏目和授权节奏；主流程明确 ✔ 只由用户确认产生、符号只表示可信度、08.3 在 a、b 阶段做简版。
- 随之更新：根目录 `SHA256SUMS.txt`；`local-skill-adapters.json` 的正本哈希和三个章节的标题锚点；`framework-catalog.json` 的 `source_sha256`、W8.2 阶段说明；`LOCAL-SHA256SUMS.txt` 中这两个文件的哈希；用 `sync-skills.mjs` 重新生成 `skills/` 下 5 个整合入口；重新构建 `assets/workbench.html` 和云端 `public/workbench-method.js`（两处只有方法目录的三处文字变化）；`SOURCE-MANIFEST.json`。
- 检查（Node 24，隔离环境）：项目服务测试 146 项中 144 项通过、2 项跳过、0 项失败；云端工作台 12 项通过；`sync-skills` 在隔离目录安装并回读 600 次哈希；`sha256sum -c SHA256SUMS.txt` 与 `verify-source.mjs` 通过。

本次没有回装到任何已安装的 Skill 目录，没有重启服务或重新发布云端站点，也没有做真实项目验收。类型参考卡里原来的“已核”改成了“● 已对照原文”，是否升 ✔ 由用户逐条确认。

## 2026-11-16 第二次修订：中途进场

仍只改方法文字，方法版本号 1.30 不变。

- `ki-archmain` 第 2 节加“中途进场”：带着已有文档（多是 PDF、PPT）直接出效果图或平面图时，接收文档、写进场卡（主线卡进场版 v0.1 加简版 01.5 章末摘要）、按目标成果查最小输入。进场卡和简版 01.5 满足项目服务对 05／06／07 成果引用主线卡和上游章末摘要的现有要求，服务代码不用改。
- `concept-scheme` v0.4：W5.4 加效果图提示词任务单；有数据依据才叫效果图，否则只能列为意向图。
- 随之更新的清单、整合入口和工作台资产与上一次相同；重建后的资产只有 `source_sha256` 变化。
- 检查（Node 24，隔离环境）：项目服务测试 146 项中 144 项通过、2 项跳过、0 项失败；云端工作台 12 项通过；哈希清单与源码清单校验通过。

“中途进场”还没有在真实项目上试过；进场卡按主线卡记录保存的做法只核对了服务代码里的规则，没有连真实项目库验证。

## 2026-11-18 修订：旧版文档坏链

- `skills/ki-archmain/legacy/references/subprojects.md` 第 53 行“框架与服务深度”原指向 `framework-v04.md`，该文件在仓库历史中从未存在；改为指向 `../../references/framework-catalog.json`。
- 随之更新：`LOCAL-SHA256SUMS.txt` 中该文件的哈希；`SOURCE-MANIFEST.json` 中该文件、`LOCAL-SHA256SUMS.txt` 和本文件的大小与哈希。只改 1.20 旧版参考文字，方法版本号 1.30、主入口、整合入口和工作台资产均不变。

## 2026-11-19 修订：工作包执行检查接口

把本机 2026-10-27 起随项目服务“执行规则1”使用的 `ki-archmain` 接口并入公开源码。方法版本号仍为 1.30，根目录正本不变。

- `skills/ki-archmain`：新增接口片段 `references/execution-interfaces/ki-archmain.txt` 和说明 `references/work-package-execution.md`；`local-skill-adapters.json` 登记 `work-package-execution` 接口（正本基线 dbf16c43…）；`references/project-service.md` 开头加“当前执行补充”。整合入口 `SKILL.md` 由 `sync-skills.mjs` 生成，三段接口依次为 KI-design、SketchUp、工作包执行检查；`framework-catalog.json` 的 `source_sha256` 和 `LOCAL-SHA256SUMS.txt` 随之更新。
- `kigaga-workflow-v0.3/scripts/sync-skills.mjs`：增加 `work-package-execution` 接口类型，不依赖其他本机 Skill 包，只允许挂在 `ki-archmain/SKILL.md`。
- 检查：`sync-skills` 演练对仓库 `skills/` 与一处已安装目录均为 0 项变化，接口 9 段；三组 Skill 同步测试 15 项通过；`verify-source.mjs` 通过。未运行项目服务全量测试，未重新发布云端站点。
- 本机私有版里的云端工作台地址与具体项目名未带入公开包。

## 2026-11-20 修订：确认不再连带整章复核

项目服务在子项目里写入任何 `decision` 记录时，会把整个子项目的任务及其下游都标为待复核。各章都是子项目，成果确认也是 `decision` 记录，于是确认一个成果会把本章和后面各章的任务全部标为待复核，尽管这些任务的内容没有变。

- `kigaga-workflow-v0.3/src/workflow-store.mjs`：成果确认（带 `task_id` 与版本的确认记录，确认和撤回都算）不再按子项目范围连带复核，只复核明确引用这条记录的任务；章末摘要只改确认状态（`status`、`decision_ref` 等）、正文不变并改为“已确认”时，不复核引用它的任务。普通决定仍按子项目范围复核；章末改回“待确认”或连同正文一起修改时照常复核。
- 新增 `tests/confirmation-scope.test.mjs` 4 项；其中 2 项在修改前失败、修改后通过，另 2 项确认原有复核仍然生效。
- 检查：项目服务测试 150 项全部通过；`verify-source.mjs` 通过。本机运行中的服务需重新连接后才加载新规则。

## 2026-11-23 修订：开工先选起点，门槛按任务定

只改方法文字，方法版本号仍为 1.30，项目服务和工作台代码不变。起因：一个测试项目只有一份简版 02.7 就进了 05 章，01、03、04 都缺，方法没有拦住；用户接手的项目进度各不相同，不采用固定门槛，改为每次开工由用户选起点、按任务定门槛。

- 根目录 `ki-archmain`：第 4 节开头加“开工前先选起点、定门槛”。新项目、续接、开新工作包前，AI 先列项目进度，由用户选从哪里开始、这次做什么；门槛内容由用户按这次任务定，缺项由用户定现在补、登记“外部已有”或“这次不做”，“这次不做”写成记录、不算缺项，没表态的不能静默跳过。第 1 节第 1 条、第 2 节“从任何阶段进入”和中途进场第 3 步、第 3 节 b 阶段常用顺序随之改写；第 14 节加修订记录。
- 随之更新：根目录 `SHA256SUMS.txt`；`local-skill-adapters.json` 中三段 `ki-archmain` 接口的正本基线；用 `sync-skills.mjs` 重新生成 `skills/ki-archmain/SKILL.md`；`framework-catalog.json` 的 `source_sha256`；`LOCAL-SHA256SUMS.txt` 中这两个文件的哈希；`assets/workbench.html` 和云端 `public/workbench-method.js` 内嵌方法目录的 `source_sha256`（11-19 起没有跟上，这次一并对齐；内嵌目录其余内容与 `framework-catalog.json` 一致，没有重新打包）；`SOURCE-MANIFEST.json`。
- 检查（Node 25，独立 worktree）：项目服务测试 150 项全部通过；`sync-skills` 演练对仓库 `skills/` 和一处临时安装目录均为 0 项变化，接口 9 段；两个工作台资产内嵌的方法目录与生成脚本的输出逐字节一致；`SHA256SUMS.txt`、`LOCAL-SHA256SUMS.txt` 与 `verify-source.mjs` 校验通过。

没有回装到任何已安装的 Skill 目录，没有重新发布云端站点，新规则也还没有在真实项目上试过。

## 2026-11-25 修订：流程反馈、按段推进与三个深度

改方法文字、方法目录和依赖目录的测试断言，方法版本号仍为 1.30；本包里的项目服务代码（`kigaga-workflow-v0.3/src`）和工作台源码没有动。分两轮：先按用户在一个测试项目里攒下的 10 条流程反馈改，再按用户当天定的框架取舍、三个深度的子项、中途进入的衔接和第七章接口改。

第一轮（流程反馈）：

- 根目录 `ki-archmain`：工作包做完默认结案，用户确认集中由主总控问一次，一个包只存一版成果；总控派子代理做包，没有方向抉择就接着做，做完才回主线，主线卡只在回主线时更新；互不依赖的包可以并行（随用户提速要求补）；防对话过长、项目运行规则存项目库、汇报短和读取窄、按任务选模型；分析阶段（01–04 章）的图只出够下判断的草图，内容照样核对，要正式画的列进交接记录的正式图清单，出图的线程直接开在 07 章；加“已确认的上游前提被推翻”的处理。
- 根目录 `site-study` v0.4：加“选址核查与周边建筑（必做）”一节，选址候选卡必须核现状建筑和历史资源，周边建筑清单和图、紧邻建筑从按需改为必做。`brief-and-metrics` v0.4、`case-study` v0.3、`concept-scheme` v0.5 只把和新规则冲突的句子改齐。
- `skills/ki-archmain`：接口片段 `references/execution-interfaces/ki-archmain.txt`；`references/work-package-execution.md`（开工授权默认带 `complete`，新增“上游与用户确认”，参考类记录、主线卡和确认接替的打回规则，换对话凭 `execution_id` 续做）；`references/project-service.md`（加连续推进补充和读取工具的选用，主线卡升版一句改写）。

第二轮（框架取舍与三个深度，2026-11-25 用户定）：

- 01 章不动，W1.1、W1.2 不合并、内容不减：业主更看重立项分析和立项阶段的经济测算，前期分析要加深。
- 工作包合并，编号不重排：W2.2 并入 W2.1（使用、条件与立项测算），W3.3 并入 W3.2（场地条件），W4.3 并入 W4.1（案例借鉴，一个包出借鉴问题、案例卡和 04.7），W5.5a 并入 W5.5，W8.2 并入 W8.1（收尾，由主总控做）。停用的编号在 `framework-catalog.json` 的 `work_packages` 里保留，标 `retired: true` 和 `merged_into`，老项目的旧编号仍能查到。W5.1 改为带草模的方向粗选，W5.2–W5.4 只做挑中的方向。06、07 的包不变。
- 总控按五段合并，代替每章一个章总控：立项与任务书（01–02）、场地与案例（03–04）、概念方案（05）、深化（06）、展示与交付（07–08）。确认点：01.5 和 02.7、03.8 和 04.7、05.1 连同挑方向、05.9、06.9、08.3，主线卡在确认之后一次写入对应的栏。03 和 04 并行。
- 三个深度各用哪些子项：`ki-archmain` 第 2 节改成项目策划、概念方案、方案设计三张表；`framework-catalog.json` 的条目要求、`core_by_stage`、`declared_core_by_stage`、`entry_backfill`、`source_document`、`revision_note` 随之更新。项目策划加 01.4、立项测算表和对标案例（04.1、04.3、04.6、简版 04.7，并在 W2.1 里做）；概念方案把 03.1、04.7 列为核心，不做 06 和 03.7；方案设计把 08.2 列为核心。07 两个条目登记了各深度做不做，仍不计入完成情况。表列核心由 0／a／b／c 的 3／8／13／9 项变为 3／12／15／10 项，加上章末必做为 3／16／16／10 项。
- 中途进场：所有中途进入的项目先做接收包、出进场卡，按进入位置只补下游要引用的那几项；原“直出”作为细则保留。`entry_backfill` 去掉 b 的 03.1（已是本深度核心）和 c 的 03.1、03.8。
- 第七章只留接口：`ki-archmain` 第 11 节加“分析图出图风格”和“输出文件与交互界面版式”两个接口，风格和版式待跑完一个项目后讨论，没有设计具体风格。
- 章节 Skill 同步：`brief-and-metrics` v0.5（立项测算表、策划深度的对标案例）、`site-study` v0.5（各深度做哪些）、`case-study` v0.4（W4.1 一个包、先按 C02- 写借鉴问题）、`concept-scheme` v0.6（草模粗选、W5.5 含速核、强排示意）。
- 接口片段、`work-package-execution.md`、`project-service.md` 里的“同章／跨章”改为“同段／跨段”，各包默认要已确认的上游章末改为：W2.x 不要求；W3.x 和 W4.x 都只要 02.7；W5.1 要 02.7、03.8、04.7；W5.2 起要 02.7、03.8、05.1；W6.x 要 05.9。

随之更新：

- 根目录 `SHA256SUMS.txt`（五个 Skill）；`local-skill-adapters.json` 八段接口的正本基线和 `site-study`、`case-study`、`concept-scheme` 的标题锚点；用 `sync-skills.mjs` 重新生成 `skills/` 下 `ki-archmain`、`site-study`、`brief-and-metrics`、`case-study`、`concept-scheme` 五个入口；`framework-catalog.json` 的 `source_sha256`；`LOCAL-SHA256SUMS.txt` 中五个文件的哈希；`SOURCE-MANIFEST.json`。
- 工作台内嵌的方法目录这次内容变了，用构建脚本重新生成：在 `kigaga-workflow-v0.3` 目录运行 `node scripts/build-v04.mjs`（即 `npm run build`，esbuild 0.28.2）生成 `assets/workbench.html`；在 `sites/ki-workbench` 目录运行 `node scripts/import-workbench.mjs` 生成云端 `public/workbench-method.js`。重建前后对比：`workbench.html` 除内嵌目录一段外逐字节相同；云端 `public/workbench-runtime.js` 和 `workbench/page.html` 重新生成后与原文件相同，没有变化。
- `tests/process-workflow.test.mjs`：目录测试改为按新目录断言核心项个数、两张清单与条目表一致、停用包号的 `merged_into`、每个条目都挂在在用的包上、`entry_backfill`。

检查（Node 25，独立 worktree）：项目服务测试 150 项全部通过；`sync-skills` 演练对仓库 `skills/` 和一处临时安装目录均为 0 项变化，接口 9 段；两个工作台资产内嵌的方法目录与生成脚本的算法输出一致；`SHA256SUMS.txt`、`LOCAL-SHA256SUMS.txt` 与 `verify-source.mjs` 校验通过。云端工作台测试这次没有跑。

**服务代码这次没有同步。** `work-package-execution.md` 和 `project-service.md` 写的放行规则（同段上游结案即可开下包，跨段上游要本包确认或该章章末已确认；W2.x 不必等 01.5，W3.x 和 W4.x 只要 02.7；笔记、交接和主线卡升版不自动打回；确认被接替后自动改引用；内容没变的复核重存保留原确认）是私有维护版项目服务 2026-11-25 的行为。本包 `kigaga-workflow-v0.3/src` 仍是 2026-11-20 的快照，会按旧规则拦下游、打回任务；要对齐，需另做一次服务代码同步，连同 `tests/chapter-flow.test.mjs`。

没有回装到任何已安装的 Skill 目录，没有重新发布云端站点（云端仍是旧的方法目录）；按段推进和三个深度的新写法还没有在真实项目上完整走过一遍。

## 2026-11-26 修订：测试项目跑完后的流程补充

改方法文字和方法目录里两个工作包的说明，方法版本号仍为 1.30；本包里的项目服务代码（`kigaga-workflow-v0.3/src`）和工作台源码没有动。起因是一个测试项目跑完后留下的流程问题。

- 根目录 `ki-archmain`：第 4 节确认点表加“谁来问”一列（05.1 连同挑方向由概念方案段总控在段内直接问，其余由主总控问），写明章末摘要由待确认改成已确认时怎么改、段末汇总正式图清单；第 6 节编号体系加 03.8 启示的编号（必n、可n、不n）；第 7 节主线卡第 3 栏逐条带编号写入，交接记录给出项目服务能通过的完整写法，加“正式图清单”记录和章末摘要确认的说明；第 9 节写明成果文件分服务导出的机器副本和按章的人读版，以项目库的成果版本为准；第 11 节 07 只读“正式图清单”一条记录，可以存一条不计入完成情况的章末摘要；第 3、12 节 W8.1 改由展示与交付段总控派子代理做，05 的方向草模在没有 GPT 端可用时由 Claude 出体量简图代替；第 13 节章末结论要修订时另开同包号的修订任务；第 14 节加修订记录。另按用户当天定的改一处：05.1 确认后主线卡不马上写，矛盾、方向、策略三栏留到概念方案段末，和 05.9 的第 8 栏一起由主总控写入，卡升 v1；段内以 05.1 的章末摘要和确认记录为依据（第 4、7 节，`concept-scheme` 和两个引用文件同步）。
- 根目录 `brief-and-metrics` v0.6（02.7 的指标表目标行必须有容量类指标和单位面积效率指标）、`site-study` v0.6（03.8 的启示逐条编号）、`concept-scheme` v0.7（草模的替代做法、05.1 谁来问、逐条核“05 必须”）。`case-study` 没有改。
- `skills/ki-archmain`：`references/work-package-execution.md`（`task_readiness`、版本变化的报错、上游章末引用的报错、复核重存用 `review_note`、条件性开工只在用户明确只要讨论稿时用、交接记录模板、章末摘要确认时的 `affects`、章末结论修订、记录长度上限）；`references/project-service.md`（加“测试项目跑完后的补充”一节，改交接字段、07 章末摘要、两套成果文件）；`references/framework-catalog.json`（W8.1、W5.1 两个包的说明和 `source_document`）。
- 随之更新：根目录 `SHA256SUMS.txt`；`local-skill-adapters.json` 中 `ki-archmain` 三段、`site-study` 两段、`concept-scheme` 两段接口的正本基线和后两个 Skill 的标题锚点；用 `sync-skills.mjs` 重新生成 `skills/` 下 `ki-archmain`、`site-study`、`brief-and-metrics`、`concept-scheme` 四个入口；`framework-catalog.json` 的 `source_sha256`；`LOCAL-SHA256SUMS.txt` 中四个文件的哈希；方法目录内容有变，按 2026-11-25 的两条命令重新生成 `assets/workbench.html` 和云端 `public/workbench-method.js`（`workbench.html` 除内嵌目录一段外逐字节相同；云端 `workbench-runtime.js`、`workbench/page.html` 重新生成后没有变化）；`SOURCE-MANIFEST.json`。
- 检查（Node 25，独立 worktree）：项目服务测试 150 项全部通过；`sync-skills` 演练对仓库 `skills/` 和一处临时安装目录均为 0 项变化，接口 9 段；两个工作台资产内嵌的方法目录与生成脚本的算法输出一致；`SHA256SUMS.txt`、`LOCAL-SHA256SUMS.txt` 与 `verify-source.mjs` 校验通过。云端工作台测试这次没有跑。

同日第二轮（2026-11-26 用户定四个目标和六条做法），仍只改方法文字，方法目录内容没有变：

- 根目录 `ki-archmain`：第 1 节加第 8 条“四个目标”（质量、速度、省 token、不跑偏，冲突时按这个次序取舍）；第 4 节加“把关与对齐”六条：每包验收清单、确认点前独立复核、交回时三行对齐检查、偏离当场报告、固定简报和一页子代理操作卡、会话按段精简配置（01–06 各段只开用得上的工具，展示与交付段保留动效和出图连接器）；第 8、11、12 节加 W1.1、W1.2、W7.x、W8.1 的验收清单，第 12 节加每个项目记四组数；第 11 节把“07 用哪些动效、出图连接器”列为待讨论。
- 控制正本篇幅：模板和格式放新文件 `skills/ki-archmain/references/briefing-and-review.md`，子代理操作卡放 `references/subagent-card.md`；第 14 节的历次修订记录原样挪到 `references/revision-history.md`，正本只留当前版本一行。三个新文件都进了 `LOCAL-SHA256SUMS.txt`，随 `sync-skills.mjs` 安装。没有测试、锚点或脚本依赖第 14 节的内容。
- 根目录 `brief-and-metrics` v0.7、`site-study` v0.7、`case-study` v0.5、`concept-scheme` v0.8：各加“验收清单”一节，每个包 3–6 条，都从各自已有的硬规则里提出来，没有新增要求。
- `references/work-package-execution.md`、`references/project-service.md`、接口片段 `references/execution-interfaces/ki-archmain.txt` 各加一句，指向操作卡和模板文件。
- 随之更新：根目录 `SHA256SUMS.txt`（五个 Skill）；`local-skill-adapters.json` 八段接口的正本基线和 `site-study`、`case-study`、`concept-scheme` 的标题锚点；重新生成 `skills/` 下五个入口；`framework-catalog.json` 的 `source_sha256`，两处工作台资产只按字节换这一个值；`SOURCE-MANIFEST.json`（文件数 555 变为 558）。检查结果同上，补充文件由 292 个变为 295 个。

**服务代码仍然没有同步。** 这次写进 `work-package-execution.md` 和 `project-service.md` 的行为，是私有维护版项目服务 2026-11-26 的行为：章末摘要确认时只改确认信息不打回、改了正文按 `affects` 打回；`kg_save_result` 的 `review_note` 和内容相同的复核重存保留原确认；主线卡和指标表 40000 字上限；`task_readiness`；版本变化和缺上游章末引用的报错内容。本包 `kigaga-workflow-v0.3/src` 仍是 2026-11-20 的快照，没有这些行为，放行和打回也仍按旧规则。交接记录模板不在此列：对交接字段的校验，公开快照和私有版代码相同。要对齐，需另做一次服务代码同步。

没有回装到任何已安装的 Skill 目录，没有重新发布云端站点（云端仍是旧的方法目录）。

## 2026-11-28 修订：整体审查后的方法修订与修订日期

起因是对整个公开包做的一次审查。方向和四处细则由用户 2026-11-28 在对话里逐条定；方法版本号仍为 1.30。这次修订做在 2026-11-26 两轮修订之上（先在云端分支上改，后把 main 合进来、在 main 的文字上重新套了一遍）。

**已知限制：公开包里没有“执行规则1”的服务代码，不计划补。** `skills/ki-archmain/SKILL.md` 的接口要求写入前核对连接返回 `execution_policy_version=1`，没有就只读；`references/work-package-execution.md` 用到的 `authorization_record_id`、`execution_id`、`execution_readiness`、`task_readiness`、`kg_bind_task_context`、`entry_mode`、`required_summary_items`、`affects` 等字段和工具，在本包 `kigaga-workflow-v0.3/src` 和测试里都不存在。2026-11-19 并入的只是接口文字。所以只用本包的 Skill 加本包的项目服务，按 Skill 自己的规则只能读、不能写；另外本包服务在主线卡升版时仍会把引用旧版的任务标为待复核，和“主线卡升版不自动打回”的方法文字相反。前几条记录里“服务代码没有同步”说的是分段放行和确认规则，实际缺的是 2026-10-27 起的整套执行规则。用户 2026-11-28 说明另一台电脑上的私有版只是测试项目，不做同步。

方法文字（根目录正本）：

- `ki-archmain`：第 14 节“最近修订”改为 2026-11-28，这个日期写进交接记录和章末摘要的 `method_revision`（第 7 节），简报里带上给子代理用（第 4 节）。项目启动（0）单独做时不设段总控，主总控直接派子代理，01.5 做完单独确认并建主线卡 v0.1；默认不做 W8.1，要交服务建议时按需做 08.1，项目到此为止时在确认记录里写归档说明。从策划深度直接做 01 和 02 的，01.5 仍随 02.7 确认，三种情况先停下单独确认：不值得推进、服务范围要变、缺关键条件。策划深度的对标结论（04.7 简版）随 02.7 确认，场地与案例段末在策划深度只确认 03.8 简版（第 2、3、4 节）。第 5 节：用户确认不改变来源等级，内容分外部事实、甲方的目标和要求、用户能定的事三类；“待取得正式文件”的销项分物理事实和法定权属事实两种；当门槛用的甲方口头目标记“待甲方书面确认”；没销掉的在 08.1 列成交付条件（第 12 节）。第 6 节：策划深度的对标问题沿用 Q 编号。
- `ki-archmain` 和 `concept-scheme`（同日用户补定的两条）：进入 05 先谈定设计思路。设计思路从前四章的分析和总结里得出，W5.1 固定单开对话、用最强模型，先出一页讨论底稿，不提方向、不做草模，和用户谈定后存确认记录“设计思路”，再提方向；这一步不派复核；05.1 连同挑方向也改为用户在 W5.1 的对话里直接确认（原来由概念方案段总控问），05.1 的复核由 W5.1 的对话在问之前派；主线卡第 5 栏开头写确认过的设计思路。取消逆向补卡：中途进入的项目不从已有成果反推矛盾和策略，从进入的那一章起照方法定的章节和条目接着做，已有方案的方向和锁定项写在进场卡里；接收包和进场卡照旧。
- `brief-and-metrics` v0.8：“策划深度的对标案例”重写，先写对标问题；不用案例等级甲／乙／丙，也不另设等级，每个数字直接标可信度（能点开责任方原始文件的 ●，只有转述的 ◐ 并写成区间，没出处的不进卡）；口径加“哪个阶段的数”；五栏对标卡；验收清单 W2.1 改第 6 条、加第 7 条。
- `case-study` v0.6：写明案例等级只用于概念方案和方案设计深度的设计借鉴。
- `site-study` v0.8：选址条件和硬限制随第 5 节改写；验收清单 W3.4 第 2 条随之改写。
- `concept-scheme` v0.9：05.9 门槛关用到记着“待取得正式文件”“待甲方书面确认”的条目时在比选表注明，靠它过关或出局的结论写成以取得为条件；验收清单 W5.5 第 2 条补一句。审查时指出的“门槛关缺 05 必须”已由 2026-11-26 的修订补上，这次没有重复改。

05.1 改在 W5.1 的对话里确认后，确认前的独立复核保留、改由这个对话派，中途进场的接收包和进场卡保留，这两点用户 2026-11-28 确认。转述数字互相印证不升 ●、只能追到原件或由用户确认来升，用户 2026-11-28 确认。

同日精简（用户要求整体速度快、省 token，规则不变）：四个章节 Skill 的“版本”一节挪到 `skills/ki-archmain/references/revision-history.md`，原处只留当前版本一行；停车楼类型卡从 `brief-and-metrics/SKILL.md` 挪到新文件 `brief-and-metrics/type-cards/停车楼.md`，做停车楼项目时才读，根目录 `SHA256SUMS.txt` 因此从 10 项变为 11 项；这次修订加的文字压缩了一遍。结果：四个章节 Skill 都比 2026-11-26 的版本短（`brief-and-metrics` 12%、`site-study` 8%、`case-study` 5%、`concept-scheme` 1%），主流程多 7%，五个正本合计基本持平。随后再精简主流程（用户同意）：正文里逐处标的“某日用户定”去掉，原标注存进 `references/revision-history.md` 的“正文标注存档”；“中途进场”和“直出”两节挪到新文件 `skills/ki-archmain/references/mid-entry.md`，正文留四条要点，中途进入的项目开工时才读；“按任务选模型”原地压成三条，没有挪走，因为总控每次派子代理都要用。主流程因此比 2026-11-26 的版本短 5%，五个正本合计短约 6%。四个章节 Skill 正文里的同类标注（24 处）也去掉，同样存档。

随之更新：

- 根目录 `SHA256SUMS.txt`（五个 Skill）；`local-skill-adapters.json` 八段接口的正本基线和 `site-study`、`case-study`、`concept-scheme` 的标题锚点；用 `sync-skills.mjs` 重新生成 `skills/` 下五个入口；`framework-catalog.json` 加 `method_revision`，改 01.5（0、a）、04.1（a）、04.7（a）、05.1（b）的条件说明和 W5.1 的阶段说明、`source_document`、`revision_note`、`source_sha256`。
- `references/` 下：`work-package-execution.md`、`project-service.md`（确认点、`method_revision`、`rules_revision`）；`subagent-card.md`（交接示例加 `method_revision`）；`briefing-and-review.md`（简报多写一行修订日期，确认点和复核要查的内容各补一句）；`revision-history.md` 加本次修订。`LOCAL-SHA256SUMS.txt`、`SOURCE-MANIFEST.json` 随之更新。
- 工作台内嵌的方法目录内容变了，用构建脚本重新生成 `assets/workbench.html` 和云端 `public/workbench-method.js`。
- 项目服务代码改了一处：`src/method-version.mjs` 加 `SERVICE_RULES_REVISION`（本包为 2026-11-20），`kg_get_connection` 多返回 `rules_revision`，让对话能看出服务的放行和打回规则是哪一天的。放行、打回规则本身没有动。
- 新增 `tests/method-revision.test.mjs` 3 项：交接和章末摘要带不带 `method_revision` 都能保存读回；修订日期不代替方法版本号；服务报告规则日期。`tests/process-service.test.mjs` 加一句核对 `rules_revision`。
- 根目录 `README.md` 和本目录 `README.md` 里“最近一次修订是 2026-11-16”的说法改为指向本记录。

检查（Node 22，云端容器；说明要求 Node 24）：项目服务测试 153 项，151 项通过、2 项 Windows 专项跳过、0 项失败；云端工作台 12 项通过；`sync-skills` 在临时目录安装并回读 612 次哈希，再次演练 0 项变化，接口 9 段；`SHA256SUMS.txt`、`LOCAL-SHA256SUMS.txt` 与 `verify-source.mjs` 校验通过。

没有回装到任何已安装的 Skill 目录，没有重新发布云端站点。新规则没有在真实项目上试过。审查里列的其余次要问题这次没有改。

## 2026-11-28 第二次：审查里的次要问题与自动检查

用户要求把整体审查里列的次要问题一并改掉。各条的写法由 AI 按审查时的建议拟定，用户 2026-11-28 逐条看过并确认；其中 W6.5 起初拟为最强模型，用户定改回次强；W5.2 的“4–6 步”按建模步骤理解、即策略动作 2–4 个，用户确认。方法版本号仍为 1.30，最近修订日期不变。

- 一个确认点同时确认两项时，先确认上游那项；上游有改动的，下游只复核引用到的部分（`ki-archmain` 第 4 节）。
- 策划深度要做强排示意时，02.7 的规模先记“待强排验证”；放不下按第 13 节走变更，立项策划报告里写明强排结论（`ki-archmain` 第 2 节、`concept-scheme`、`brief-and-metrics`）。
- 统一性校核只留 `ki-archmain` 第 11 节一份，`concept-scheme` 不另列；有冲突按第 13 节走变更。
- “章末结论单独做”的例外补上策划深度的 04.7 简版；W6.5、W8.1 和含对标结论的 W2.1 写明用次强（W6.5 起初拟为最强，用户定改回次强）。
- W3.2 的阶段补上 a 按需（03.3、03.4）和 c 按需（03.7）；策划深度的紧邻建筑只量距离和高度（`ki-archmain` 第 3 节、`site-study`、方法目录）。
- 06 章的章末定为 06.9，由它汇总本章结论；06.8 只做指标对照（`ki-archmain` 第 2、4 节，方法目录两条的说明）。
- W5.2 的“4–6 步”写明指建模步骤（第 1–5 步），即策略动作 2–4 个。
- 正本里的本机路径（专家库位置）和具体项目名（停车楼试点的单位名）去掉；仓库历史里仍然查得到。
- 新增 `.github/workflows/verify.yml`：推送到 main 和每个合并请求都跑三份哈希清单、整合入口与正本一致、项目服务构建与测试、云端工作台构建与测试，并核对构建产物没有漂移。它在 `workflow/` 之外，不进 `SOURCE-MANIFEST.json`。

随之更新：`brief-and-metrics` v0.9、`site-study` v0.9、`concept-scheme` v0.10；根目录 `SHA256SUMS.txt`；接口基线和标题锚点；五个整合入口；`framework-catalog.json`（W3.2 的阶段、06.8 和 06.9 的说明、`source_sha256`）；`references/revision-history.md`；`LOCAL-SHA256SUMS.txt`；两处工作台资产；`SOURCE-MANIFEST.json`。

检查（Node 22，云端容器）：项目服务测试 153 项，151 项通过、2 项 Windows 专项跳过、0 项失败；云端工作台 12 项通过；三份哈希清单与 `verify-source.mjs` 校验通过；`sync-skills` 重跑 0 项变化。自动检查在 GitHub 上（Node 24）第一次运行通过。

没有回装到任何已安装的 Skill 目录，没有重新发布云端站点。

## 2026-11-29 修订：07 展示和各章并行

起因是用户在讨论里提出：07 是展示，前面各章要画的图都可以交给 07 画，方向一确定 07 就可以同步开始。流程由用户 2026-11-29 在对话里定；包怎么拆、谁来派、验收清单和几条画图细则由 AI 拟定，用户没有逐条讨论，合并前由用户过目。方法版本号仍为 1.30，最近修订日期改为 2026-11-29。讨论记录和版式样张在仓库 `discussions/07-展示-2026-11-26/`。

- `ki-archmain` 第 11 节重写。三样成果（静态文本、动态展示、交互界面）共用同一批图和同一套版式，最后再选，主稿是动态展示；原来的“主稿是交互页加 60–90 秒影片，PPT / PDF 只作导出备份”和“两个接口（先留位）”删去。
- 07 分三步：选版式和配色（主总控在第一个段末确认里一并问，不另设包）、分章出图（W7.1，各段段末确认后按章各派一个子代理，和后面的段并行）、合成呈现（W7.2，放最后）。触发点是立项与任务书、场地与案例、概念方案、深化四个段末确认；05.1 挑完方向后不开。
- 四个包号不变，内容改了：W7.1 由“成果选择与统一性校核”改为“分章出图”，W7.2 由“文本展示”改为“合成呈现”，统一性校核五条挪到 W7.2，W7.3 改为“交互界面”，W7.4 不变。W7.1 列为“一个包只派一个子代理”的例外，按章分（第 3 节）。
- 各章只出够下判断的草图、正式分析图由 07 画，范围从 01–04 章扩到 01–06 章；05、06 的 CAD 图和模型导出图是设计成果，仍在章内做（第 4、11 节）。
- 段末确认时，本段要正式画的图和章末结论一起给用户看，不为图另停一次；确认后主总控开下一段的同时告诉展示与交付段总控，由它派 W7.1（第 4 节）。正式图清单每条写出自哪一章（第 7 节）。主线卡表达基准写明选的是哪一套版式。
- 版式：统一 16:9，每套有封面、目录、扉页、内容页；现有四套（单色、藏青、黑白、细框），项目只选配色，特殊项目可以另做（第 11 节）。分析图的画法细则和版式的模板文件没有写进方法，留给待建的展示表达 skill；在这之前 07 的成果仍标“暂用风格”。
- W7.1、W7.2 各有验收清单（第 11 节）。
- `concept-scheme` v0.11：本章只出分析草图，正式的 B1、B2、B9 列进正式图清单、由 07 画；统一性校核改指 W7.2。

随之更新：根目录 `SHA256SUMS.txt`；接口基线和 `concept-scheme` 的标题锚点；`ki-archmain`、`concept-scheme` 两个整合入口；`framework-catalog.json`（W7.1–W7.3 的标题和所用 skill、W7.1 的条目改为 07.1、`method_revision`、`source_sha256`）；`references/revision-history.md`；`references/work-package-execution.md` 交接模板里的示例日期；`LOCAL-SHA256SUMS.txt`；两处工作台资产；`SOURCE-MANIFEST.json`；两份 README 里的修订日期。

没有改的：项目服务的代码和规则。公开包里的服务对 07 的包只要求成果注明当前主线卡版本，新流程用得上；“W7.1 要等本章章末确认后才开”目前只写在方法里，服务不拦。

检查（Node 22，云端容器）：项目服务测试 153 项，151 项通过、2 项 Windows 专项跳过、0 项失败；云端工作台 12 项通过；三份哈希清单与 `verify-source.mjs` 校验通过；`sync-skills` 重跑后仓库里 0 项变化。

没有回装到任何已安装的 Skill 目录，没有重新发布云端站点。

## 2026-11-30 修订：新建 presentation-layout（展示表达）

用户 2026-11-30 要求把四套版式做成能直接填内容的模板文件，连同画法细则建成展示表达 skill，并定了四件事：内容文件加生成脚本、连动效一起做、两个画图 skill 里冲突的句子一起改、名字叫 presentation-layout。方法版本号仍为 1.30，最近修订日期改为 2026-11-30。

- 新增根目录 `presentation-layout/`：`SKILL.md`（三样成果的关系、统一层、画法层、符号和动法、动效、四套版式、用法、W7.1 和 W7.2 验收清单）；`references/content-format.md`（内容文件写法）；`assets/` 里的版式样式、页面骨架和放映脚本；`scripts/build_deck.py`（内容文件生成单个 HTML，按用到的字嵌开源字体子集，断网能开）；`examples/` 里的示例内容文件和四张分层示意图。
- 一个生成文件同时是动态展示（放映：图层逐步出现、镜头在预设取景间移动、指北针钉角、数字增长、翻页过渡，尊重“减少动态效果”）和静态文本（打印：A3 横版，一个取景一页，页边信息排在下留边）。
- 四套版式照 07 讨论的定稿样张；补了推演、表、文字、结论四种页，各套都有。
- 字体包（约 250 MB，全部 SIL OFL）不进仓库，用 `build_deck.py --fetch-fonts` 从 npm 取；没有时改联网加载。
- `ki-archmain`：第 3 节包表、第 4 节把关第 6 条（展示与交付段不另开连接器）、第 11 节改成指向 presentation-layout；“暂用风格”的规定取消。
- `architecture-analysis-diagrams`：周边建筑只画细线框不填色、不带影子；取景是预设的几个；统一画法和版式以 presentation-layout 为准。
- `urban-design-analysis` v1.3：建筑项目白模轴测不带影子；图上的字用思源黑体；流线和位置点可以一直动；交互页版式随项目选的那套。
- `sync-skills.mjs` 的正本 skill 列表加入 presentation-layout，三份同步测试随之加上。

随之更新：根目录 `SHA256SUMS.txt`（新增 11 个文件）；接口基线；整合入口（新增 `skills/presentation-layout/`）；`framework-catalog.json`（W7.1–W7.3 的 skill、`method_revision`、`source_sha256`）；`references/revision-history.md`；`references/work-package-execution.md` 的示例日期；`LOCAL-SHA256SUMS.txt`；两处工作台资产；`SOURCE-MANIFEST.json`；两份 README。

检查（Node 22、Python 3.13，云端容器）：项目服务测试 153 项，151 项通过、2 项 Windows 专项跳过、0 项失败；云端工作台 12 项通过；三份哈希清单与 `verify-source.mjs` 校验通过；`sync-skills` 重跑 0 项变化。示例内容文件按四套版式各生成一次，逐页截图看过，无报错、无出界；放映逐步、目录跳转、存 PDF（12 页加 4 个取景页共 16 页）都试过。`build_deck.py` 按 Python 3.8 语法解析通过。

没有回装到任何已安装的 Skill 目录，没有重新发布云端站点。

## 2026-12-24 修订：在 presentation-layout 中加入画图工具

方法仍是 1.30，修订日期为 2026-12-24。保留 11 个整合包和四套版式，不另建展示入口。`ki-archmain` 第 11 节和 `presentation-layout` v0.2 明确：轴对齐盒子试排、图表、配景、底图可用脚本，真实几何仍用模型导出或 CAD；B1 必须逐步导出。

- 从 [#14](https://github.com/kevinshow0522/Arch-Go/pull/14) 的 [3ffc22c](https://github.com/kevinshow0522/Arch-Go/commit/3ffc22c304c59c8c01935499bad2a5eb03a493f4) 移入 16 个 Python 脚本、示例数据、样张页模板、USGS 影像、Openclipart 剪影和来源说明。[画法定稿记录](../discussions/07-展示-2026-11-29/README.md) 保留原讨论和自核说明。
- [画图工具](skills/presentation-layout/kit/README.md) 加 `--svg` 导出分层 SVG，地图内嵌底图。五页示例用原 `build_deck.py` 合成，未改版式和播放器。与旧稿相比，样张 `index.html` 仅改了 `clearCustom()`：切回预设时一并清除强调色、辅色和衍生色的覆盖值，图形和两张底图不变。`kit/tests/test_palette.js` 在浏览器中核对切色；`python3 presentation-layout/kit/tests/test_export.py` 另查 SVG 引用和内容文件衔接，需 numpy。
- 同步正本与补充文件清单、主入口三段接口的基线、整合包、方法目录和修订记录、交接示例、两处工作台内嵌方法目录、公开源码清单及两份 README。未改项目服务逻辑，不回装、不发布。

## 2026-12-24 增补 · 视觉审稿和三维交互

在 [#17](https://github.com/kevinshow0522/Arch-Go/pull/17) 的展示表达 v0.2 上整合两个已有技能。保留方法 1.30 与八个方法正本。整合包由 11 个变为 13 个。五处视觉入口沿用原工作包。自由查看 GLB、着色器与生成图形经 KI-Aesthetics 按需调用。项目服务与工作台继续使用同一份方法目录。

同步校验覆盖视觉文件、入口唯一性、离线查看器与许可。新测试在独立目录复查同步可重复性及可选 UI 工具的保留。未纳入第三方界面工具安装目录、项目资料、用户设置或试点分支的项目级技能。

## 2026-12-24 增补 · Arch-Go 2.0 专项工具

从 22d71dc 按能力选取脚本和方法，沿用 KI 1.30 与 13 个整合包。主流程、场地、概念与展示按需读取同一工具目录。保留三维查看器原接口，容量试算按楼层导出 GLB。面积核查支持排除图纸中平方毫米等面积文字。新增 [离线合成检查](scripts/check-arch-tools.py)，保留第三方许可。未纳入试点私有配置、Python 库、桌面程序或项目数据。

## 2026-12-26 项目服务执行规则 1 和工作台同步

本次补齐公开项目服务的执行规则，取代 2026-11-28 记录中的只读限制。方法仍为 1.30。服务校验工作包授权、轮次和版本，支持跨对话续接、受控补绑、交接与复核。主线升版只按明确影响范围触发复核。工作台优先显示服务核对的当前成果确认状态，保留历史快照识别。

新增按项目核对版本、发布和回读的工具。发布沿用私有站点的受保护接口。接入条件、隔离测试与数据范围见[本地部署](kigaga-workflow-v0.3/docs/local-deployment.md)。源码升级不修改真实项目库，不发布站点或项目数据。

## 2026-12-26 · 移除旧工作台前端

移除两套历史界面和 0.6 版网页、侧栏、示例预览与构建入口。网站根路径返回 HTTP 410。项目快照、读写、发布、附件、续接和授权规则保留，原有云端地址及存储绑定不变。此前有关界面和侧栏的记录只反映对应日期的状态。Arch-Go 2.0 专项工具和 KI 系列技能独立保留。

## 2026-12-26 · 规则文字改齐、依赖升级和自动检查补全

- **规则文字**：旧工作台界面已移除，主流程“章末多一步”由“同步到工作台”改为“存进项目库”，存的六样不变；发布到私有云端单列，用户授权后才做。05.1 由谁确认统一为“用户在 W5.1 的对话里直接确认”，此前执行接口和两份参考文件还写着“由概念方案段总控问”。写明 `类型:` 标签不会自动带出执行者。流程、确认点、包号和方法版本号不变，修订日期改为 2026-12-26。新增 `tests/method-consistency.test.mjs`，以后几处写法不一致会报错。
- **依赖**：项目服务升级 MCP SDK、测试用客户端和 zod。云端服务升级 Next.js、React、vinext、Vite、Cloudflare 插件、wrangler 和 zod（3 升 4，只改了连接器预览里两处 `z.record` 写法）。两处都没有高危和严重告警；云端还剩中危，来自 drizzle-kit 的旧 esbuild 和 vinext 自带的出图组件，暂无不降级的修法。
- **自动检查**：增加 Windows 上的项目服务测试、Linux 和 Windows 上的 Python 测试（场地建模、画图工具、专项工具、KI-design），以及高危依赖检查。`claude/` 开头的分支推送时也会跑。

没有改项目服务的放行和打回规则，没有回装 Skill，没有重新发布云端站点，没有做真实项目验收。
