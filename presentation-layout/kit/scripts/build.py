"""生成整套样张页面。

用法：python3 build.py <输出目录> [--palette 键名] [--palette-file 配色.json] [--static] [--svg]
  --palette       页面打开时默认用哪套配色，默认 terracotta（定稿配色）
  --palette-file  加入用户给的配色，格式见 README
  --static        只带 --palette 那一套，页面上不显示配色切换（给单套导出用）
  --svg           同时把分层 SVG 写到输出目录的 figures/，供 build_deck.py 引用
换项目数据：设环境变量 DIAGRAM_PROJECT=数据文件名（不带 .py），并改下面 PAGES 里每张图的文字。
只用到 Python 标准库和 numpy。"""
import argparse, base64, json, shutil, sys
from pathlib import Path
import style, core, axon, maps, siteplan, section, cutaway, layout, floorplan, charts

ap = argparse.ArgumentParser(description="停车楼画法样张和分层 SVG")
ap.add_argument("out")
ap.add_argument("--palette", default="terracotta")
ap.add_argument("--palette-file")
ap.add_argument("--static", action="store_true")
ap.add_argument("--svg", action="store_true", help="同时生成供内容文件引用的 figures/*.svg")
args = ap.parse_args()
here = Path(__file__).resolve().parent; out = Path(args.out); (out / "base").mkdir(parents=True, exist_ok=True)
for f in (here.parent / "assets" / "base").glob("*.jpg"): shutil.copy(f, out / "base" / f.name)        # 区位、交通的底图
palettes = dict(style.PALETTES)
if args.palette_file: palettes.update(style.load(args.palette_file))
if args.palette not in palettes: sys.exit(f"没有这套配色：{args.palette}。可选：{', '.join(palettes)}")

loc, la = maps.location_scene(); tra, ti = maps.traffic_scene(); plan, pi = siteplan.plan_scene(); sect, si = section.tech_section(); cut = cutaway.cutaway_scene(); flw, fi = floorplan.flow_scene(); cht, ci = charts.chart_scene(la)
drawings = [loc, tra, *(axon.scene(s) for s in (1, 2, 3, 4)), plan, flw, sect, cut, cht]
syms = "".join(pic.symbol() for pic in drawings)
section_defs = section.defs()
defs = axon.DEFS + core.DEFS2 + siteplan.DEFS3 + maps.DEFS4 + maps.DEFS6 + cutaway.DEFS8 + section_defs

if args.svg:
    figures = out / "figures"
    figures.mkdir(exist_ok=True)
    extras = {"loc": maps.DEFS4, "tra": maps.DEFS4 + maps.DEFS6, "plan": siteplan.DEFS3,
              "sect": section_defs, "cut": siteplan.DEFS3 + cutaway.DEFS8 + section_defs}
    for pic in drawings:
        resources = core.DEFS2 + extras.get(pic.sid, axon.DEFS if pic.vig == "vig" else "")
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {core.W} {core.H}" '
               f'font-family="Noto Sans SC, sans-serif">{resources}{pic.content(named=True)}</svg>')
        svg = style.to_static(svg, palettes[args.palette])
        # 展示文件可以移到别处，不能依赖样张页旁的 base/。
        if pic.sid in ("loc", "tra"):
            rel = "base/city.jpg" if pic.sid == "loc" else "base/dist.jpg"
            data = base64.b64encode((out / rel).read_bytes()).decode("ascii")
            svg = svg.replace(f'href="{rel}"', f'href="data:image/jpeg;base64,{data}"')
        (figures / f"{pic.sid}.svg").write_text(svg, encoding="utf-8")
    print("ok", figures, len(drawings), "张 SVG")

# 每张图左栏的文字：图号、结论句、大数字、图例、要点。这是示例项目的内容，换项目时重写。
AX = "250 190 1300 780"; MP = "200 130 1400 940"          # 底下小图的取景范围
loc_pts = [f"地铁换乘站在东北方向，直线 {la['metro']} m", f"商业中心 {la['dests']['商业中心']}，体育馆 {la['dests']['体育馆']}", f"下快速路后开 {la['drive']} km 到车行口"]
NSTALL = sum(layout.stall_count(k) for k in range(7))          # 车位数：按楼内布置逐层数出来的
PAGES = [
 dict(sym="loc", tab="区位", crop=MP, no="场地分析 · 区位", title="基地在老城中心，1 km 内有商业中心、公园和地铁换乘站", big=[str(la["metro"]), "m", "到地铁换乘站的直线距离"],
      legend=[["site", "acc", "基地"], ["hub", "acc", "目的地（圆里的图形表示类型）"], ["mi", "acc", "地铁换乘站"], ["flow", "acc", "主要联系：车从快速路过来"], ["flowdash", "acc", "次要联系：到目的地"], ["dotline", "acc", "步行联系：到地铁站"],
              ["road", "grey", "快速路、主干路"], ["dash", "grey", "地铁线（点划线是铁路）"], ["ring", "grey", "地铁站"], ["fill", "#c9d6b8", "绿地"]], pts=loc_pts),
 dict(sym="tra", tab="交通", crop=MP, no="场地分析 · 交通", title="车右进右出，人过一个路口去地铁",
      big=[str(ti["walk"]), "m", f"步行到地铁换乘站，约 {ti['mins']} 分钟"],
      legend=[["flow", "acc", "进场车流"], ["flowdash", "acc", "出场车流"], ["dotline", "acc", "步行路线"], ["mi", "acc", "地铁换乘站"], ["dash", "grey", "地铁线"], ["pt", "grey", "公交站"]],
      pts=["进：车在西侧路口右转上和平路，再右转进场", "出：右转出场，到城东大道路口分流", f"人：出门过和平路和城东大道，走 {ti['walk']} m 到地铁换乘站"]),
 dict(sym="s1", tab="范围", crop=AX, no="概念方案 · 体量推演 1/4", title="退线 6 m、限高 24 m，围出能建的盒子", big=["24", "m", "规划限高"],
      legend=[["box", "sand", "可建范围"], ["dashdot", "ink", "用地红线"], ["dash", "ink2", "退线 6 m"], ["tri", "acc", "车行口"]], pts=["红线四边各退 6 m", "盒子 105 × 58 m，高 24 m"]),
 dict(sym="s2", tab="体量", crop=AX, no="概念方案 · 体量推演 2/4", title="600 个车位，排成六层", big=["600", "车位", "每层约 100 个 · ◐ 按 32 ㎡ 一个车位估算"],
      legend=[["box", "acc", "这一步新放入的体量"], ["dotline", "ink2", "可建范围的轮廓"], ["dashdot", "ink", "用地红线"]], pts=["层高 3.3 m，总高 19.8 m", "离 24 m 的限高还有 4.2 m"]),
 dict(sym="s3", tab="退", crop=AX, no="概念方案 · 体量推演 3/4", title="北面后退 6 m，给对面住宅留出缓冲", big=["6", "m", "北面多退的距离"],
      legend=[["hatch", "acc", "这一步拿掉的部分"], ["fill", "sage", "绿化缓冲"], ["arrow", "acc", "体量动作"]], pts=["回应矛盾 C1：北边临街，但对着住宅（策略 P3）", "缓冲带种两排树，中间留一条步道"]),
 dict(sym="s4", tab="切", crop=AX, no="概念方案 · 体量推演 4/4", title="北面切开放坡道，正对车行口", big=None,
      legend=[["hatch", "acc", "这一步拿掉的部分"], ["flow", "teal", "车行流线"], ["fill", "ramp", "坡道"], ["tri", "acc", "车行口"]], pts=["车进门就上坡（策略 P1）", "切口宽 20 m、进深 14 m；入口坡道 15%，长 22 m，直上二层"]),
 dict(sym="plan", tab="总平面", crop=AX, no="概念方案 · 总平面", title="车走北面，人走西面，北侧留 17 m 绿带", big=None,
      stats=[["用地面积", f"{pi['area']:,} m²".replace(",", " ")], ["基底面积", f"{pi['base']:,} m²".replace(",", " ")], ["建筑密度", f"{pi['density']}%"], ["层数 / 高度", "6 层 / 19.8 m"], ["建筑平面", "84 × 40 m"], ["北侧绿带", "17 m"], ["车位", f"{NSTALL} 个"]],
      legend=[["dashdot", "acc", "用地红线"], ["fill", "#c3d0a8", "草地和绿化缓冲"], ["fill", "ramp", "坡道"], ["tri", "acc", "车行出入口"], ["tri", "ink", "人行入口"]],
      pts=["车从和平路右进右出，进门 17 m 后上坡道", "北侧 17 m 绿化缓冲，对着住宅", "人从西侧小广场进出"]),
 dict(sym="flow", tab="分区流线", crop="330 90 1440 1040", no="概念方案 · 功能分区和流线", title="车从北面进出，人从西面进出；楼内车流单向绕行",
      stats=[["首层车位", f"{fi['n1']} 个"], ["其中充电车位", f"{fi['ev']} 个"], ["车行口", "1 处，右进右出"], ["人行入口", "1 处，在西侧"], ["交通核", "1 处，在西南角"], ["最远步行", f"约 {fi['far']} m"]],
      legend=[["fill", "#e4ddcc", "车位"], ["fill", "#d1e2e4", "充电车位"], ["fill", "ramp", "坡道"], ["fill", "ink", "交通核"], ["flow", "teal", "车进、上行"], ["flowdash", "teal", "车出、下行"], ["dotline", "acc", "人行"]],
      pts=["车从和平路右转进门，分两路：上入口坡道去二层，或贴着坡道西侧进首层", "楼内坡道上行、下行并排，每层在同一个位置；点线表示接着往上一层", "标准层上行绕坡道井南半圈，下行绕北半圈", "人从西侧进楼，直接到西南角的交通核"]),
 dict(sym="sect", tab="技术剖面", crop="280 90 1500 1050", no="概念方案 · 剖面 · 技术剖面", title="两条坡道都是 15%；冬至正午的影子落在路上，到不了对面住宅",
      big=[f"{si['slope']}", "%", f"入口坡道和楼内坡道的坡度，升一层 3.3 m 要 {si['run']:g} m"],
      legend=[["fill", "ink", "剖到的结构"], ["fill", "acc", "剖到的坡道"], ["dashdot", "ink", "用地红线、轴线"], ["flowdash", "acc", "冬至正午的光线"], ["fill", "sand", "影子的范围"]],
      pts=[f"入口坡道 {si['run']:g} m 升到二层，过了坡顶还有 3 m 平段，接上南车道", "楼内上行、下行各一条直坡道，并排在西翼中间；两端各有 7 m 宽的横向通道，接南北两条车道",
           f"冬至正午太阳高度角 {si['alt']}°（◐ 示例按北纬 32° 算），影长 {si['shadow']} m，离住宅还有 {si['clear']} m"]),
 dict(sym="cut", tab="剖透视", crop="280 90 1500 1050", no="概念方案 · 剖面 · 剖透视（轴测画法）", title="顺着 A 轴纵向剖开：车从切口上坡到二层，再沿楼内坡道一层层往上", big=[str(NSTALL), "车位", f"按这套布置数出来的，六层加屋顶；比早先按面积估的 600 少 {600 - NSTALL} 个"],
      legend=[["fill", "ink", "剖到的梁、柱、楼板"], ["fill", "#f5c8bd", "坡道"], ["fill", "#c9b27a", "金属格栅"], ["dash", "ink2", "切掉部分的外轮廓"], ["fill", "sage", "树和绿地"]],
      pts=["入口坡道从切口进楼，直上二层", "楼内坡道在西翼中间，上行、下行并排，每层在同一个位置；剖切面和技术剖面的纵剖面是同一个方向", "一层没有切，留着看车位和进出的车道"]),
 dict(sym="chart", tab="图表", crop="170 80 1560 1060", no="概念方案 · 指标图表", title=f"平日够用；比赛日下午接近停满", big=[str(ci['floors']['total']), "车位", f"六层加屋顶，每层 {min(ci['floors']['n'])} 到 {max(ci['floors']['n'])} 个"],
      legend=[["fill", "acc", "强调：比赛日、建筑、最近的一处"], ["fill", "ink", "对照：平日、车道"], ["fill", "#a3bb92", "绿地"], ["fill", "sand", "广场铺装"]],
      pts=["各层车位按楼内布置逐层数出", f"占用率和 {charts.CAP}% 参考线是示意数据，不是调查结果", f"用地四项相加等于用地面积 {ci['land']['area']:,.0f} m²".replace(",", " "), f"距离是区位图上的直线距离；步行按每分钟 {charts.WALK} m"])
]

svg = f'<svg width="0" height="0" style="position:absolute" aria-hidden="true">{defs}{syms}</svg>'; pages = json.dumps(PAGES, ensure_ascii=False)
shown = {args.palette: palettes[args.palette]} if args.static else palettes
pals = [dict(key=k, label=p.get("label", k), note=p.get("note", ""), accent=p.get("accent", style.BASE["accent"]), flow=p.get("flow", style.BASE["flow"])) for k, p in shown.items()]
page = (here / "page.html").read_text(encoding="utf-8")
page = (page.replace("__PALETTE_CSS__", style.css(shown, args.palette)).replace("__SYMBOLS__", style.to_vars(svg)).replace("__PAGES__", style.to_vars(pages))
            .replace("__PALS__", json.dumps(pals, ensure_ascii=False)).replace("__CUSTOM__", style.custom_table()).replace("__DEFAULT_PAL__", args.palette)
            .replace("__W__", str(core.W)).replace("__H__", str(core.H)))
(out / "index.html").write_text(page, encoding="utf-8")
print("ok", out / "index.html", len(page) // 1024, "KB;", "配色：" + "、".join(p["label"] for p in pals))
