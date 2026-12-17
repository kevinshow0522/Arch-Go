# Arch-Go 2.0 试用版

以 KI 1.30 八章为基础。试用版接入项目级工具，不改变原服务、方法编号和审批状态。用 Codex 打开本仓库，在项目内提出需求，例如「走 Arch-Go 2.0，核对这份地块台账和边界，列出缺项，暂不修改项目库」。

| 环节 | 入口和输出 | 使用边界 |
| --- | --- | --- |
| 02、03 地块校核 | parcels 输出 join.csv 和 summary.json | 保留编号前导零。面积单位为平方米。重叠按几何并集去重，漏项保留 |
| 03、07 地图 | qgis-map-workflow 与 QGIS MCP | 先 ping，成功后在副本中加载 WKT，编号按文本读入。无连接时只交核对表 |
| 05 容量 | massing-study 生成 GLB、OBJ、示意图与报告 | 体量初筛未计算消防、结构、日照合规性 |
| 06 校核 | area-check 核闭合轮廓，drawing-register-qa 查图签，markup-review 归批注 | 中文图签只支持可提取文字的常见标签。扫描图、错位图签应人工复核 |
| 08 归档 | 按原工作包交接 | 区分执行、复核、项目负责人确认和正式归档 |

## 在此 Windows 工作副本运行

从仓库根目录执行以下命令。最后一条的输出目录须是新目录。

```powershell
$run = '.\integrations\arch-go-2\run.ps1'
$demo = '.\integrations\arch-go-2\example'
& $run test
& $run parcels "$demo\register.csv" "$demo\shapes.csv" --crs LOCAL_M --out .local\trial01
```

台账填 id、name、target_m2、tolerance_pct。容差栏的 1 表示 1%。边界表填 id、wkt，使用同一米制坐标系的 Polygon 或 MultiPolygon。现场控制点确认后替换 LOCAL_M 为相应的米制投影编号。程序可查单位，无法凭坐标值核实测绘来源。以 UTF-8 CSV 交换，导入时将编号设为文本。结果码 0 表示该次比较通过，3 表示存在待核，2 表示输入或执行错误。无效面不计入有效面面积。试算样例以本地坐标表示两个地块，总计 2,000 ㎡。体量输入 massing.json 只对应第一块 1,200 ㎡的模拟地，不代表实际工程。

```powershell
& $run massing "$demo\massing.json" --out .local\study01
& $run area --dxf plan.dxf --room-layer A-ROOM --units mm --md .local\areas.md
& $run register set.pdf --out .local\sheets.csv
```

DXF 示例假定图纸单位已经核实为毫米。运行前把文件名和图层换成实际值。真实成果写入项目指定位置，保留源文件版本。

## 组件与复现

项目内有 45 个 [Architect](https://github.com/gaia-computer-technologies/architect/tree/f76127b88d9c909bcc63fdcbb0c4efcb2c6fb5b9) 模块，保留 MIT 许可。在项目内按名称调用，避免自动覆盖 KI 方法。图纸目录脚本已增加中文图名、图号、比例、版本、日期和设计阶段匹配。另有 [QGIS Map Workflow](https://github.com/maydengximin-sketch/qgis-map-workflow/tree/6b872788172a801ddd296acb4125057e6e4280d7) 和 Arch-Go 2.0 入口。未引入第三方自动执行钩子。

本机的 Python 扩展包、[QGIS MCP](https://github.com/nkarasiak/qgis-mcp/tree/6a8c64a52bb883d27353a5ee86d19b9f856a182d) 服务端、插件与安装包存于本工作副本 .local 下，配置位于 .codex/config.toml，均不随源码分发。换机运行离线检查需 Python 3.12 和 shapely 2、pyproj 3、ezdxf、pymupdf、trimesh、mapbox-earcut、numpy、matplotlib。在其他环境直接运行 python -X utf8 integrations/arch-go-2/check.py。IFC 功能另需 ifcopenshell。

- QGIS 服务端已完成握手。桌面端需要 QGIS 3.28–4.x 和同版插件。在 QGIS 插件管理器中安装 QGIS MCP 并启用 Start Server，默认使用本机 9876 端口。连接后先读取当前工程和图层，不直接修改原始数据。
- [Rhino MCP](https://mcneel.github.io/RhinoAI/docs/getting-started/codex/) 0.4.0 的 Windows 包标为 rh8_19。当前 8.13 不兼容。升级到兼容版本后通过 PackageManager 安装 Rhino-MCP-Platform，运行 MCPConnect 获取本机配置，校验单位与空白模型。
- [Heron](https://github.com/blueherongis/Heron) 0.5.2 的 Windows 包已解包到 .local/grasshopper/Heron，尚未加载。可通过 Rhino 的 PackageManager 安装 heron。避免同时从多个位置加载。
- [NeuralNote](https://github.com/DamRsn/NeuralNote/releases/tag/v2.2.1) 是独立的音乐插件，仅备好 Windows 安装程序。安装包的 SHA-256 与发布页记录一致。它不参与建筑项目或离线测试。
