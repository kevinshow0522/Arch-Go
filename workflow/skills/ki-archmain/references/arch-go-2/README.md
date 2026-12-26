# KI 建筑专项工具

主入口为 [ki-archmain](../../SKILL.md)。沿用当前项目、工作包、资料级别、版本和分工。只选能回答当前问题的工具，每次明确输入版本、面积口径、单位、输出目录、待核项。独立检查不创建项目。现有 KI 审美、三维、图纸与放映流程继续使用。

- [47 项对照](comparison.md) 记录复用和补充的取舍。脚本及方法文件不注册为新的 Skill。
- [20 类工作表](methods.md) 按名称读取相应段落。用 `python run.py form rfi` 看字段，追加一个全新 CSV 文件名即生成空表。原版参考只提供方法素材。项目要求、软件状态、当地条款和真实授权以本次核对为准。
- 程序使用 Python 3.12。以下命令在本目录运行。Windows 无 python 命令时可在 PowerShell 中设置 `$py = "$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"`，以 `& $py -B -X utf8` 代替 python。运行器仅在子进程搜索当前用户的 KiGAGA 专用依赖目录，也可用 KI_ARCH_TOOLS_LIB 指向自备依赖目录。其他环境依所选工具配置 [依赖清单](requirements.txt)。
- `python run.py list` 查看名称。各脚本文件开头附参数与字段样例，原生输出多数为英文。运行器对已有输出报错，请使用新目录和新文件名前缀。返回码 3 通常表示需要复核，检查报告后再判断。中文路径和文本使用 UTF-8，表格编号和批注按文本读入。
- 地块、体量及面积仅为几何初筛。气候、碳、造价、合同与条文结果保留条件和复核人。模型间的 0.30 m 层板间隔服务于示意辨识。原始资料、技术判断和负责人确认分别记载。

## 从地块到浏览器

在本目录执行。样例为两个合成地块，体量仅试算其中一块。实际使用时将输入和输出替换成项目的明确路径。

```powershell
python run.py arch-go-2 examples/register.csv examples/shapes.csv --crs LOCAL_M --out 新核对
python run.py massing-study examples/massing.json --out 试排
python ../../../ki-web-graphics/scripts/build.py 浏览.html --glb 试排.glb --title "假设体量"
```

地块表的 id 按文本匹配，target_m2 为平方米，tolerance_pct 的 1 表示 1%。只在已明确为米制的本地直角坐标下用 LOCAL_M。它不能直接叠加在线地图。规划红线、控制点与权属面积须另行核实。输出核对表保留漏项和重复覆盖提示。容量模型为平层重复试算，GLB 保留独立楼层节点，OBJ 保留原合并几何。查看器支持分层独显，真实模型拆分依赖原始分组。

## 13 个脚本及输入

下表参数放在 `python run.py` 后。每次只用一行。原则上使用本地已有资料。在线取图会向地图服务发送坐标，仅在授权使用该来源的任务中使用。

| 任务 | 示例参数 | 注意事项 |
|---|---|---|
| 地块关联 | `arch-go-2 register.csv shapes.csv --crs LOCAL_M --out 新目录` | 核对编号、面积、有效面、漏项与几何并集 |
| 房间面积 | `area-check --dxf 新平面.dxf --room-layer A-ROOM --units mm --brief 目标.csv --md 差异.md` | 目标表 name,target_area,tolerance_pct 的面积用平方米。DXF 无单位数字按房名原文匹配，`001` 与 `1` 不同；面积标注请写明单位（如 `mm²`、`㎡`）。同一闭合面内多段文字用 ` / ` 连接，需回图核对 |
| 隐含碳 | `carbon-estimate 工程量.csv 因子.csv --out 碳表.csv` | 因子要有来源、边界和单位，缺失值不默认为零 |
| 功能邻接 | `design-diagram 功能.json --mode bubble --out 关系.svg` | stack 为分层图。面积气泡表达相对关系 |
| 图纸目录 | `drawing-register-qa 图纸.pdf --out 图签.csv --md 问题.md` | 先对照一张图，文字层缺失、图框异常时人工核图 |
| DXF 生成 | `dxf-drawing 平面.json --out 新平面.dxf` | expected_area 与坐标单位的平方一致。毫米图纸 120 ㎡ 对应 120000000 mm²，另有 PNG、SVG |
| IFC 查询 | `ifc-query 模型.ifc summary` | 先核模式与单位，再用 schedule、gaps 或 qto 查属性与工程量 |
| PDF 批注 | `markup-review 批注.csv 审阅.pdf` | 提取原生批注，扫描图及压平批注需目视复核 |
| 体量试算 | `massing-study 条件.json --out 新体量` | 坐标、退界用米，核楼层、容积率、限高与退界来源。凹形地块支持零退界或统一内退（斜接角）；凸形可逐边指定，边号从 0 起，按输入顶点顺序。退界或按覆盖率内缩后分成多块或无剩余面积时停止试算 |
| 设计工时 | `practice-pulse 工时.csv 费用.csv 人员.csv` | 完成比例由负责人提供，金额同币种。默认匿名汇总 |
| 图底与场地 | `site-map --geojson 环境.geojson --dxf --out 新底图` | 需要含坐标系与类型字段的本地数据。底图推定高度、当地投影和测绘坐标分别核实 |
| 整改台账 | `snag-list 整改.csv -o 整改.html` | ref、area、description 为必要字段，复检记录决定关闭状态 |
| 太阳路径 | `sun-study --lat 34 --lon 108 --tz Asia/Shanghai --year 2026 --height 12 --out 太阳` | 数值为样例。影长未考虑周边遮挡，不能用于日照合规认定 |

## 来源和维护

取自 [Arch-Go 试点 22d71dc](https://github.com/kevinshow0522/Arch-Go/tree/22d71dc7a81b10fab8aa7f1f6a273cb17441f059)。地块脚本和合成输入来自该试点。其余脚本、专业方法节选与参考资料源于 [Architect](https://github.com/gaia-computer-technologies/architect/tree/f76127b88d9c909bcc63fdcbb0c4efcb2c6fb5b9) 和 [QGIS Map Workflow](https://github.com/maydengximin-sketch/qgis-map-workflow/tree/6b872788172a801ddd296acb4125057e6e4280d7)，分别保留 [Architect 许可](licenses/architect.txt) 与 [QGIS 许可](licenses/qgis-map-workflow.txt)。本次整理为 KI 调用、中文工作表及离线测试，调整命令行选项、面积标注识别和 GLB 节点。未包含第三方桌面应用、授权信息或项目记忆。

复核时在完整仓库根目录执行 `python -B -X utf8 workflow/scripts/check-arch-tools.py`，可追加安装后的技能根目录。该检查只使用合成数据，不访问项目库。
