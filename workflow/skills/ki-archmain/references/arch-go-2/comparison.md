# Arch-Go 2.0 与 KI 1.30 逐项比对

本次检查 47 个候选项。14 项复用既有能力，13 项提取脚本，20 项整理为可调用的中文工作表。只保留原来的 13 个受管技能。

[操作与验收](README.md) · [工具入口](run.py) · [工作表方法](methods.md)

| 序号 | 试点名称 | 处理 | 环节 | 现有能力 | 取舍及用法 |
|---:|---|---|---|---|---|
| 01 | [ai-policy](methods.md#ai-policy) | 方法 | 01 | KI 资料分级 | 补充事务所 AI 使用范围、资料许可与客户披露清单 |
| 02 | [arch-go-2](scripts/parcels.py) | 工具 | 02、03 | 主流程已有，缺地块关联计算 | 提取地块编号、重叠、缺项、坐标单位、面积差异和并集核验 |
| 03 | architect | 复用 | 全程 | ki-archmain | 沿用现行八章、分工和任务入口，避免产生第二个总控 |
| 04 | [area-check](scripts/area_check.py) | 工具 | 05、06 | CAD 房间面积已有，跨格式核算不足 | 提取 DXF 闭合边界、IFC 空间或面积表，与任务书逐项对照 |
| 05 | [bid-response](methods.md#bid-response) | 方法 | 01、07 | 已有汇报排版 | 新增招标强制条件、评分权重、应答位置和证明材料对照 |
| 06 | [carbon-estimate](scripts/carbon_estimate.py) | 工具 | 05、06 | 现有估算以投资为主 | 由用户的工程量与有来源的因子试算隐含碳，分阶段列缺口 |
| 07 | [citation-check](methods.md#citation-check) | 方法 | 01–08 | 已有来源等级 | 补充逐句引证、原页定位、失效和跨版本差异核对 |
| 08 | [client-pushback](methods.md#client-pushback) | 方法 | 01、变更 | 已有变更记录 | 补充范围、费用、节点冲突的会前备选和让步边界 |
| 09 | concept-narrative | 复用 | 05、07 | concept-scheme、ki-design | 沿用条件、主张、空间动作和表现依据 |
| 10 | concept-parti | 复用 | 05 | concept-scheme、ki-design | 沿用 05.1 多方向推演和 05.9 比选 |
| 11 | [contract-admin-letter](methods.md#contract-admin-letter) | 方法 | 变更、08 | 已有交接与版本记录 | 按合同角色、条款、事实、时限与送达要求起草函件，待复核 |
| 12 | [cost-check](methods.md#cost-check) | 方法 | 02、06 | brief-and-metrics、现有投资测算 | 只补计价基数、地域时点、包含项、排除项和敏感性对照 |
| 13 | design-brief | 复用 | 02 | brief-and-metrics | 沿用目标、功能、规模、指标与任务书 |
| 14 | design-critique | 复用 | 05–07 | ki-design、ki-aesthetics | 使用既有方案反证、视觉审稿与实稿复查 |
| 15 | [design-diagram](scripts/adjacency_diagram.py) | 工具 | 02、05 | 已有建筑及场地 B/T 图 | 仅补面积比例气泡、邻接关系和分层堆叠 SVG |
| 16 | [drawing-register-qa](scripts/register_qa.py) | 工具 | 06、08 | 原有清点和命名规则 | 核 PDF 中英文图签，对照发图目录、版次和缺失文字层 |
| 17 | [dxf-drawing](scripts/plan_to_dxf.py) | 工具 | 05、06 | 已有 CAD 和室内制图 | 补结构化房间与墙体数据转 DXF、PNG/SVG 和目标面积断言 |
| 18 | [fee-proposal](methods.md#fee-proposal) | 方法 | 01 | 已有项目投资指标 | 分设计阶段、人员、工时、范围、增项和付款节点草拟设计费建议 |
| 19 | [ifc-query](scripts/ifc_query.py) | 工具 | 06 | 已有模型检查，不含 IFC 查询 | 只读统计 IFC 分类、构件属性、缺项和数量清单 |
| 20 | [markup-review](scripts/extract_annotations.py) | 工具 | 06、08 | 已有审稿流程 | 按页提取 PDF 原生批注，保留位置和作者，形成答复台账 |
| 21 | [massing-study](scripts/massing.py) | 工具 | 02、05 | 已有 SU 建模与 07 盒子图 | 按边界、退界、限高和容积率做容量初筛，逐层 GLB 接入三维查看器 |
| 22 | [material-palette](methods.md#material-palette) | 方法 | 05、06 | KI 审美已有材质比选 | 补样板、耐候、接缝、替代料与维护记录 |
| 23 | [meeting-minutes](methods.md#meeting-minutes) | 方法 | 01–08 | 主线卡和交接已有 | 从会议原话区分决议、建议和分歧，落实责任人与期限 |
| 24 | [objection-response](methods.md#objection-response) | 方法 | 03、07 | 已有利益相关方与场地判断 | 按主题整理公众意见、证据、响应、图纸修改和未解决事项 |
| 25 | planning-research | 复用 | 02、03 | site-study、brief-and-metrics、urban-renewal | 沿用属地历史、依据、范围和约束核验 |
| 26 | [poe-study](methods.md#poe-study) | 方法 | 08、回访 | 已有项目复盘 | 补使用后访谈、观察与设计预期对照，保留采样偏差 |
| 27 | [practice-pulse](scripts/practice_pulse.py) | 工具 | 经营专项 | 项目投资与经营工时口径不同 | 仅按需用匿名工时、费用与完成比例计算消耗和偏差 |
| 28 | precedent-study | 复用 | 04 | case-study | 已有原例条件、机制和失效条件分析 |
| 29 | presentation-deck | 复用 | 07 | presentation-layout、ki-aesthetics | 保留 PR 17 的版式、放映、打印和图面验收 |
| 30 | programme-schedule | 复用 | 02 | brief-and-metrics | 已有房间清单、面积目标、交通与总净比例 |
| 31 | [project-description](methods.md#project-description) | 方法 | 07、08 | 已有方案汇报 | 补作品集、奖项、发布文稿的事实确认、署名和长度版本 |
| 32 | project-email | 复用 | 全程 | 日常写作与交接流程 | 现有对话可草拟往来邮件，不引入通用代写或发送工具 |
| 33 | [qgis-map-workflow](methods.md#qgis-map-workflow) | 方法 | 03、07 | 已有场地分析与底图整理 | 补 QGIS 数据连接、坐标校核、可编辑图层、制图及布局验收 |
| 34 | [regulation-navigator](methods.md#regulation-navigator) | 方法 | 02、06 | 已有规划条件与规范依据 | 补属地、版本、生效日、适用条件、例外和条文定位 |
| 35 | render-prompt | 复用 | 07 | ki-archmain、ki-aesthetics | 沿用效果图任务单、模型锁定及原机位复查 |
| 36 | [revit-mcp](methods.md#revit-mcp) | 方法 | 06 | 现有建模流程缺 Revit 协同 | 补连通检查、只读盘点、变更集与回读，缺连接时走 IFC |
| 37 | [rfi](methods.md#rfi) | 方法 | 06、协作 | 已有专业接口 | 补技术询问编号、冲突图号、备选处理与书面回复状态 |
| 38 | [rhino-grasshopper](methods.md#rhino-grasshopper) | 方法 | 05、06 | 原有 Rhino 建模分工 | 补参数树、烘焙边界、版本兼容、单位与回读流程 |
| 39 | site-context | 复用 | 03 | site-study、urban-design-analysis | 已有场地圈层、边界、交通、地形与启示 |
| 40 | [site-map](scripts/site_map.py) | 工具 | 03 | 现有地图整理与展示 | 补本地 GeoJSON 转图底关系、周边底图与可选 DXF |
| 41 | [site-visit-report](methods.md#site-visit-report) | 方法 | 03、06 | 已有现场资料记录 | 补踏勘或巡查的照片定位、事实与待核项、复查期限 |
| 42 | [snag-list](scripts/snag_report.py) | 工具 | 06、08 | 既有交付检查无现场整改清单 | 由整改 CSV 生成按房间、专业和状态分组的打印页 |
| 43 | space-feel | 复用 | 05 | ki-design、ki-aesthetics | 已有进入、转折、停留、光影及空间感受判断 |
| 44 | [spec-writer](methods.md#spec-writer) | 方法 | 06 | 已有节点与材料意向 | 补性能条款、样品、执行标准、接口和验收证据草稿 |
| 45 | [sun-study](scripts/sun_study.py) | 工具 | 03、05 | 已有太阳高度与遮阳示意 | 按坐标、时区和日期计算太阳路径、影长，可读 EPW |
| 46 | tool-setup | 复用 | 全程 | 现有宿主工具发现和连接检查 | 保留项目服务、CAD、SU 等原配置，不启用另一套安装流程 |
| 47 | [value-engineering](methods.md#value-engineering) | 方法 | 05、06 | 已有比选和估算 | 补减项、替换、投资差、碳差、使用维护与风险权衡 |
