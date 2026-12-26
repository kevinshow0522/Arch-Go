# KI建筑设计工作流 · 可公开源码

本目录同步 2026-10-27 本机工作流的通用方法、项目服务和云端 UI。方法版本 **1.30**，KI-design **0.9.0**，工作台功能 **0.6**、视觉 **0.6.1**。不包含任何真实项目、数据库、参考库原文、账号配置或发布凭据。

## 目录与来源

| 目录 | 用途 |
| --- | --- |
| `skills/` | 13 个整合包：主流程、四个章节、两类分析图、07 展示表达、KI-design、SketchUp 建模、建筑设计专家库入口、KI-Aesthetics 和 KI 建筑三维与生成图形 |
| `kigaga-workflow-v0.3/` | 对话项目服务、流程规则、共享 UI 视觉源、安装与校验脚本 |
| `sites/ki-workbench/` | 仅所有者可访问的云端只读工作台及侧栏入口源码 |

仓库根目录的 8 个方法 Skill 及 `SHA256SUMS.txt` 是方法正本，2026-10-27 的基线提交为 `0861311395dcf1a9be131167ea2c5d4ea6b80f27`；2026-11-30 新加 presentation-layout，最近一次修订（2026-12-24）在其中接入[画图工具](skills/presentation-layout/kit/README.md)（Python 3 和 numpy）。整合包、接口基线和方法目录每次随之重新生成，见[同步记录](PUBLIC-SYNC.md)。根目录 `map2model/` 保持原样，独立安装。当前完整工作流使用本目录的整合包：7 个入口加入 12 段设计、视觉、建模和工作包接口；方法正本与补充规则分别校验。不要同时安装两份同名 Skill。

## 安装 Skill

需要 Node.js 24 或更新版本。从仓库根目录运行：

```sh
node workflow/kigaga-workflow-v0.3/scripts/sync-skills.mjs
node workflow/kigaga-workflow-v0.3/scripts/sync-skills.mjs --apply
```

第一条只检查；第二条备份将被替换的文件，然后逐文件安装并校验。默认目标为用户目录下 `.codex/skills`；Claude 可追加 `--dest <你的 .claude/skills 绝对路径>`。清单外的已有文件保留。源正本哈希变化时会拒绝套用旧接口，先复核 `local-skill-adapters.json`。专家库仅安装方法入口，需自行配置已授权资料位置；SketchUp 的 MCP 服务、扩展和宿主兼容性另按包内说明核实，不随 Skill 自动安装。

## 展示和视觉检查

- [展示表达 v0.2](skills/presentation-layout/SKILL.md) 负责制图、放映和打印。画图工具随包同步，仍用原四套版式。
- [KI-Aesthetics](skills/ki-aesthetics/SKILL.md) 在主流程、概念方案、两类分析图和展示表达中按需参与。UI UX Pro Max、Frontend Design、Impeccable 是独立的可选扩展。同步脚本保留已有版本，不代装这些扩展。
- [KI 建筑三维与生成图形](skills/ki-web-graphics/SKILL.md) 提供离线模型浏览和 SVG 图案工具。查看器内置 Three.js r188 精简包及其 [MIT 许可](skills/ki-web-graphics/assets/three-LICENSE.txt)。GLB 须自包含，按层操作依赖源模型分组。示例的拆分仅供演示。
- 请从完整仓库运行同步脚本。稀疏检出时须包含根目录的八个方法包及 workflow/skills。首次同步先看变更清单，重复同步应为零改动。脚本只管理清单列出的文件。

从仓库根目录可运行以下离线检查。示例输出使用新文件名，需 Python 3.9 以上和支持 WebGL 2 的浏览器。画图测试还需 numpy。

```sh
python3 workflow/skills/ki-aesthetics/scripts/review.py doctor
python3 presentation-layout/kit/tests/test_export.py
python3 workflow/skills/ki-web-graphics/scripts/build.py /path/to/new-preview.html
```

## 项目服务

```sh
cd workflow/kigaga-workflow-v0.3
npm ci
npm run build
npm test
```

本地构建只编译共享 UI 资产，既不创建离线预览，也不注册第二个工作台。日常操作在对话中完成。配置现有项目库与 MCP 客户端见 [本地部署](kigaga-workflow-v0.3/docs/local-deployment.md)。测试使用独立临时库；不要把真实项目目录用作测试目录。

项目服务已接入执行规则 1。双端读写、旧项目补绑、重启续接和单项目工作台发布见[连接说明](kigaga-workflow-v0.3/docs/local-deployment.md)。更新后要重新连接宿主，核对 `execution_policy_version=1`。本地保存与云端同步各有回执。

## 云端 UI

从 `workflow/sites/ki-workbench` 运行：

```sh
npm ci
node scripts/import-workbench.mjs
node scripts/build-mcp-host.mjs
node --test tests/*.test.mjs
npm run build
```

前两个构建脚本读取本目录的项目服务依赖和同一视觉源。`.openai/hosting.json` 仅含通用 D1/R2 绑定名，没有账号或站点 ID。正式发布须在自己的 Sites 环境配置所有者权限、D1、R2 和平台认证；普通静态托管不提供这些访问控制。开发环境的模拟认证不能用于公开生产服务。详见 [云端说明](sites/ki-workbench/README.md)。

工作台只有一个全屏侧栏入口，只读查看流程、目录、主线、指标、交接及选定成果。没有地图和设计确认操作。云端保存已发布的副本，不替代本地项目库，也不代表 AI 后台持续执行。

## 核验与更新

运行 `node workflow/scripts/verify-source.mjs` 验证本次公开快照；修改源码后先测试，再用 `--write` 更新清单。具体检查与公开版适配见 [同步记录](PUBLIC-SYNC.md)。方法文件中的“已部署”“已安装”是原维护环境的记录，不能证明新电脑已完成安装或项目验收。

第三方组件的 `LICENSE`、`NOTICE` 与来源记录原样保留。建模包的 9 张历史案例参考图未纳入公开包，使用时需另行取得授权参考。项目源码公开不改变各自许可条件，也不授权分发用户的参考资料原文。

## Arch-Go 2.0 专项能力

[逐项比对](skills/ki-archmain/references/arch-go-2/comparison.md)覆盖试点的 47 项。14 项沿用现行能力，13 项提供计算与文件处理，20 项提供方法节选和可生成的中文工作表。均从现有工作包按需调用，受管技能仍为 13 个。完整仓库同步后，按[调用说明](skills/ki-archmain/references/arch-go-2/README.md)准备本机 Python 依赖。QGIS、Revit 与 Rhino 的桌面连接需单独核实。
