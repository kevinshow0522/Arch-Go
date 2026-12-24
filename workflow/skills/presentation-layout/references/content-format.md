# 内容文件怎么写

一个项目一份内容文件（JSON，UTF-8）。照 `../examples/示例-城南停车楼.json` 改最快。文字里要换行就写 `\n`；没写的可选项不显示。

## 整份的字段

| 字段 | 必填 | 写什么 |
| --- | --- | --- |
| `style` | 是 | 版式：`mono` 单色、`navy` 藏青、`bw` 黑白、`frame` 细框 |
| `accent` | 是 | 项目强调色，`#rrggbb`，从色卡选 |
| `deep` | 否 | 只对藏青：深色页的颜色，`navy` 藏青（默认）、`moss` 墨绿、`brick` 赭红、`coal` 炭灰、`accent` 跟强调色压暗，或直接写 `#rrggbb` |
| `project` | 是 | 项目名 |
| `kind` | 否 | 文本名，如“概念方案汇报”“项目策划报告” |
| `stage` | 否 | 阶段，如“概念方案” |
| `org` | 否 | 编制单位 |
| `date` | 否 | 日期，如 `2026.11` |
| `edition` | 否 | 版次，如“第一版” |
| `tagline` | 否 | 一句话概括，用顿号分开几段（藏青封面拆成几段排） |
| `tagline_lines` | 否 | 黑白封面左下那句，自己断行 |
| `title_lines` | 否 | 细框封面的项目名，自己断行，如 `城南\n停车楼` |
| `note` | 否 | 免责声明，如“示例数据，仅用于看版式”；打印时排在页边 |
| `mark` | 否 | 细框页眉中间的字，默认 `KI` |
| `logo` | 否 | 项目 logo 的 SVG 文件；不写用事务所的标志 |
| `figures` | 是 | 图的登记：`{"名字": "相对内容文件的 SVG 路径"}` |
| `pages` | 是 | 每页一段，顺序就是页序 |

## 图怎么引用

页面里凡是放图的地方（`figure`、`strip`、每一步的 `figure`），写图的名字，或者写一段：

| 字段 | 写什么 |
| --- | --- |
| `src` | 图的名字（`figures` 里登记的） |
| `view` | 取景：`x y 宽 高`，SVG 坐标；不写用整张图 |
| `fit` | `meet` 完整放下（默认），`slice` 裁满（封面、竖条、扉页大图用） |
| `steps` | 放映时第几步出哪几组图层：`[["base","site"],["walk"],["circle"]]`，第一步的组一开始就显示；没列的组一直显示 |
| `views` | 每一步的取景，和 `steps` 一样多或更少；打印时每个取景一页 |
| `pin` | 钉在角上的图层：`{"compass":"br","scale":"bl"}`，角写 `tl` `tr` `bl` `br`。名字里带 `compass` 的保持大小不变；其余跟着地图缩放 |
| `label` | 给读屏的说明；不写用页标题 |

同一页想在不同版式里用不同的图，加 `figure_<版式代号>`，如封面在细框里换成海报画面：`"figure_frame": {"src": "poster", "fit": "slice"}`。

**用画图工具出图**：`kit/scripts/build.py` 加 `--svg` 输出 `figures/*.svg`；登记的是 SVG，不是画法预览页。见 [分层名称和生成命令](../kit/README.md) 和 [五页示例](../kit/examples/内容.json)。例如 `figures` 中登记 `"traffic": "figures/tra.svg"` 后，内容页的 `figure` 写成：

```json
{
  "src": "traffic",
  "steps": [["base", "site", "drive"], ["walk", "labels"]],
  "views": ["0 0 1800 1200", "108 72 1584 1056"],
  "pin": {"scale": "br", "compass": "br"}
}
```

第一步看车行，第二步放大并叠加步行和文字；退回时隐藏第二步。`steps` 是累加，不是替换。体量试排 `s1` 到 `s4` 是四张不同的图，要并排比较就用下面的 `type: "steps"`，不要把四个文件名当作一张图的图层。

## 每页的写法

每页都有 `type`。共用的可选字段：`fig_no` 图号，`kicker` 小标题（如“03.2 到达条件”），`strategy` 对应哪条策略（01–04 章的图在 05.9 后回填），`source` 来源，`tone` 深浅（`dark` / `light`，单色和藏青用）。

| type | 是什么 | 要写的 |
| --- | --- | --- |
| `cover` | 封面 | 可选 `title`（不写用项目名）、`figure`（封面画面） |
| `toc` | 目录 | 自动列出所有扉页。可选 `figure`（单色右栏的图）、`note` |
| `chapter` | 扉页 | `no` 章号（如 `"03"`）、`title`、`lead` 本章一句结论；可选 `figure`（藏青的图）、`strip`（藏青目录竖条的图）、`lead_short`（藏青目录里的短句）、`items`（本章列表，不写自动取本章各页标题和页码） |
| `figure` | 内容页 · 图 | `title` 一句结论、`figure`；可选 `text`（一段或几段）、`stats`、`points`（藏青用，最多 4 条 `{title,text}`） |
| `steps` | 内容页 · 推演 | `title`、`steps`（2–4 步，每步 `{title,text,figure}`）；可选 `note` |
| `table` | 内容页 · 表 | `title`、`table`（`head` 表头、`rows` 各行、`sum: true` 最后一行是合计）；可选 `text`、`stats`、`figure` |
| `text` | 内容页 · 文字 | `title`、`text`；可选 `stats`、`figure`（带图时排成图文页） |
| `conclusion` | 结论页 | `points`（最多 6 条 `{no,title,text}`）、`stats`；可选 `title`（默认“结论”） |

`stats` 是大数字：`[{"value": "900", "label": "个车位"}]`，最多 3 个（黑白、细框的内容页只显示第 1 个）。放映时数字从 0 长到目标值，千分位、小数、单位照原样保留。

## 字数

标题不超过 30 字，正文每页不超过 220 字；超了生成时会提示。页面放不下时先删字，不改字号。
