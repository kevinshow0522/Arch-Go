---
name: arch-go-2
description: 使用 Arch-Go 2.0 试用流程开展 KI 建筑方案和城市更新项目，尤其是地块台账与边界核对、QGIS 制图、Rhino 和 Grasshopper 建模、面积及图纸校核、交接。说“走 Arch-Go 2.0”或要求跨工具联动时使用。
---

# Arch-Go 2.0 ｜ 项目内扩展

从仓库根目录读取 workflow/skills/ki-archmain/SKILL.md。沿用原方法 1.30 的工作包、阶段、主线卡和项目服务权限。项目库没有明确授权写入时，报告本地草稿与下一步即可。不要把插件安装或测试算成工作包完成。按任务读取同级目录下相应 SKILL.md，不让 architect 总菜单替代 KI。

1. 确认项目、工作包、边界版本、指标口径与来源。分开记实测、批复、假设和待核。WKT 用同一米制投影，确认东、北、单位和当地坐标偏移。不得把经纬度或互联网偏移坐标直接当米。
2. 02 和 03 章先核对台账。运行 `python -X utf8 .agents/skills/arch-go-2/scripts/parcels.py 台账.csv 边界.csv --crs EPSG:代码 --out 新目录`，依赖 shapely 和 pyproj。仅已知以米为单位的本地直角坐标可用 LOCAL_M。台账字段 id,name,target_m2,tolerance_pct，边界字段 id,wkt。编号保持字符串。结果码 0 表示该次核对通过，3 表示待核，2 表示输入或运行错误。逐项处理重叠、漏项、超差和多余图形。结果为平面几何面积，不能替代规划计容结论。
3. 03 和 07 章用 qgis-map-workflow。先检查服务和桌面端，确认工程副本、图层与坐标系。用 join.csv 的 wkt 列和已确认的 CRS 加载边界，按 status 分类，保留编号。LOCAL_M 禁止直接套在线底图。按 urban-design-analysis 的配色和图例出图。未连接时交付校核表与制图条件，勿声称已生成 qgz。
4. 05 章沿用 KI-design。用 massing-study 做初筛，分别记录限高、退线、层高和面积口径。用 rhino-grasshopper 前检查 Rhino 版本和活动文档，Heron 导入后对照至少两个控制点和已知长度。保留原模型与新旧图层，先预览后烘焙。无连接可用本地 GLB/OBJ 草模，注明假设。
5. 06 章读 area-check、drawing-register-qa、markup-review 和 cost-check。分开核用地与楼面。单列漏图、图号冲突、版本不符和无法识别的中文图签。06.8 的指标对照写回主线卡第 10 栏草稿，06.9 按同版量价复核，费用注明地区、年份、依据。政策依据用 citation-check 回查发布机关、效力和适用范围。
6. 08 章交接记录包含项目与工作包、输入版本及来源、成果路径、实测结果、待核项、责任人和下一步。人工确认另记。所有真实项目资料与输出存到指定项目位置，不提交进源码。
