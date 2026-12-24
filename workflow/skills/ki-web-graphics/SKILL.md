---
name: ki-web-graphics
description: "为建筑模型制作可旋转、分组查看的 Three.js 离线网页，或编写 GLSL 着色器、生成艺术和可复现的参数图案。适用于 GLB 交互浏览、展陈动态视觉、可编辑 SVG 点阵及 KI 展示的专项动效。固定取景分析图、普通网页排版、建模和工程计算沿用原技能。"
metadata:
  version: "1.0.0"
---

# KI 建筑三维与生成图形

按交付物选择一个入口。KI 项目沿用当前模型、图号和工作包，只在明确要交互、图形或动效时使用。独立任务不需要创建项目。已有源文件时在副本中做，保留现有交互、配色和导出约定。

下列命令从本技能目录运行，项目文件宜传绝对路径。只需要 Python 3.9+ 标准库。Windows 若无 python 命令，可用 PowerShell 的 `& "$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" -X utf8` 替换命令中的 python。

## 浏览真实模型

- 交互模型总览适合 W7.3。以同版 SU、Rhino 或 Blender 模型导出的自包含 GLB 2.0 为输入，保留分组、单位、材质与原机位截图。仅有平面或透视图时，固定视角分层可用 [建筑分析图](../architecture-analysis-diagrams/SKILL.md)，推演模型应单独标作示意。
- 运行 `python scripts/build.py "新模型.html" --glb "模型.glb" --title "方案名称"`。输出含模型及 Three.js r188，无需服务器，交付前按约定核实模型可见范围。源码在 [页面](assets/layout.html) 和 [渲染逻辑](assets/viewer.js)。
- 自带查看器支持 WebGL 2、静态姿态、旋转、平移、缩放、正交视角、可用分组的独显和 PNG 快照。分组来自场景首个有效分叉，核实组名后才解释为楼层。真实模型默认不移动构件。有明确楼层对应时再按源坐标与父变换计算爆炸位移。输入须嵌入纹理，暂不解码 Draco、Meshopt、KTX2。
- 先断网重开，再与源模型同角度检查正反面、长宽比、漏件和材质，测试窄屏、图层、方向、复位与导出。模型无法读取时指出具体缺项，勿以样例替代。
- 只需体验时运行 `python scripts/build.py "虚拟展亭.html"`，得到含楼层拆分和图案页的虚构样例。

## 生成艺术与着色器

- `python scripts/build.py "图案.html" --pattern-only` 生成可调点阵工具。两种构图可调种子、密度、播放和暂停。SVG 的 metadata 包含种子、构图、点数与相位。需要复现某一帧或其他视觉语言时读 [图形方法](references/graphics.md)。
- 动态幕墙意向、装置视觉或艺术背景可独立编写 GLSL。静态图案优先保留可编辑曲线、分组与参数。图案仅表达视觉意向，工程孔距、开孔率、材料和工艺须另有依据。不要把视觉特效当作气候、照明或结构模拟结果。

## 交接

- 分镜、交互时间线和成片的分工见 [建筑动效](references/motion.md)。保留项目已有图层、取景与标注。有静态交付时逐张复核关键帧。
- 记录输入版本、使用的分组与变换、已测环境、导出文件及未核项。不能通过屏幕效果确认工程精度或材质实样。
