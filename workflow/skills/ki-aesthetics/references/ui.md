# UI 设计与精修

## 按任务选搭配

| 用户要做什么 | 本次用法 |
|---|---|
| 新产品或完整改版 | 读 [Frontend Design](../../frontend-design/SKILL.md) 确定独特之处，拿真实内容做构图。用 [UI UX Pro Max](../../ui-ux-pro-max/SKILL.md) 的设计系统检索为配色、字体和交互提供候选。保留契合产品的部分，明确淘汰不适用的默认模式 |
| 已有界面微调 | 先看现有主题、设计变量、共用组件和真实状态。按问题选用 [Impeccable](../../impeccable/SKILL.md) 的 [字阶](../../impeccable/reference/typeset.md)、[布局](../../impeccable/reference/layout.md)、[精简](../../impeccable/reference/distill.md) 或 [精修](../../impeccable/reference/polish.md)，用一个代表页面验证后再扩展 |
| 评图、可用性或发布前复查 | 先独立观察界面并走任务，再用 [审稿量表](../../impeccable/reference/critique-rubric.md) 和适用的检测。明确要求完整 Impeccable 命令时沿其原生入口处理。可用且任务相关时结合 Product Design 的截图审查、Figma 的现有组件或设计稿。单次只评不改时保持只读 |
| KI 的 W7.3 或已有工作台 | 以现有任务、图层和导航为准。已有只读页面不增加保存、发布、审批或假操作。项目展示沿主线配色与字，复用对应分析图的逻辑，UI 技能只辅助层级、输入状态和可读性 |

## 工作方法

- **按使用情境构图。** 操作工具让人快速找目标、看异常、执行和撤销，缩短操作与内容之间的距离。阅读页讲究行长、定位与相邻章节。作品集让项目本身占主导，保留可回到原位置的路径。营销页面先给可信内容。可参考 Apple 的层级、Linear 的高密度定位或 Notion 的文档结构，先核当前实例和适用性，不机械复制整套视觉。
- **视觉系统。** 由现有品牌、关键图片或项目材料找一个有依据的识别点。定义背景、正文、辅助、主操作与状态的语义角色，区分项目功能色与 UI 警示色。以真实中文和混排校准字重、行高、焦点及长词换行。重复的边框、圆角或渐变仅在表达分组、层级或交互时保留。
- **核状态。** 在目标宽度试主任务、键盘顺序与焦点、空白、等待、失败和恢复。需要时再查窄屏重排、缩放、深色与减少动态。交互分析图额外核图例开关、复位、平移缩放、比例尺、侧栏遮挡，以及取消悬停后能否看到同样信息。无功能的静态稿标明演示范围。
- **先看实图，再解释检测结果。** 局部对比不足应检查实际叠色。纯色可用 `python scripts/review.py contrast "#667085" "#FFFFFF"`，返回比值，不为透明层、照片背景或整体无障碍背书。按 [W3C 对比度说明](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) 判断适用阈值。
- **保持用户边界。** 沿原文件结构和工具链。在只读审查中仅调用只读方法，不擅自写 DESIGN.md、存快照到真实项目或安装钩子。新项目需要的上下文优先从本次材料和已有规则取得。第三方范例中的客户设定不视作用户经历或授权。

## 本机调用

在当前项目目录，`$s` 指向已安装的同级 Skill 根目录。以下是独立选用的命令示例，用实际任务词和路径替换示例。用项目当前的 Python 3。Windows 的 PATH 未配置时可使用下方随 Codex 提供的解释器。无需修改系统设置。

```powershell
$s = Join-Path $env:USERPROFILE '.codex/skills'
$python = Join-Path $env:USERPROFILE '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe'
& $python -X utf8 "$s/ui-ux-pro-max/scripts/search.py" "architecture portfolio editorial" --design-system -f markdown
& $python -X utf8 "$s/ui-ux-pro-max/scripts/search.py" "chinese CJK" --domain typography -n 2
& $python -X utf8 "$s/ui-ux-pro-max/scripts/search.py" "keyboard focus visible" --domain ux -n 2
& "$s/impeccable/scripts/impeccable.cmd" detect --json "index.html"
```

中文检索未命中时用简短英文术语和对应 domain 重试。判断首条是否适合当前产品。若仍不匹配，说明未命中，回到可验证的原稿与设计原则。不要把检索示例的 CTA、默认字体或行业色直接套在建筑图纸上。Impeccable 的检测有提示时会返回非零状态，区分提示和执行错误。未做原生完整审查时如实标注实际检查范围。
