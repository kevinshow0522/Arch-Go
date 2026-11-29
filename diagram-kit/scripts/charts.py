"""图表：一张图上四个小图，每个小图用一种最合适的形式。
  各层车位数      量的大小    → 细横条，数字写在条的末端
  全天占用率      随时间变化  → 折线；要讲的那条用强调色实线，对照的那条用灰色虚线
  用地构成        一个整体分成几份 → 一条分段的横带，比例写在段里
  到周边的距离    量的大小    → 细杆加圆点，背后是步行时间的参考线
规矩：颜色最后定，一张小图里只有一个强调色；文字一律用墨色，不用数据的颜色；网格是细实线，退到后面；不用双纵轴。
占用率是示意数据。其余数字取自楼内布置、总平面和区位图。"""
import math
from core import *
from project import *
from layout import *

GRID = OUT                                            # 网格和轴线
T1 = dict(size=16, fill=INK2, ls=0.14, weight=500, halo=False, anchor="start")        # 小图的名称
T2 = dict(size=21, fill=INK, ls=0.06, weight=500, halo=False, anchor="start")         # 小图的结论
WEEKDAY = [12, 10, 9, 8, 8, 9, 12, 20, 34, 48, 56, 62, 68, 66, 62, 60, 62, 66, 72, 74, 68, 54, 38, 24, 14]      # 0 到 24 时的占用率（%），示意数据
EVENT = [14, 11, 9, 8, 8, 9, 13, 22, 36, 50, 60, 70, 82, 90, 92, 91, 88, 86, 88, 84, 72, 56, 40, 26, 16]
CAP = 85                                              # 有效容量的参考线（%）
WALK = 80                                             # 步行速度，米每分钟


def _num(s): return float(s.split()[0]) * (1000 if s.endswith("km") else 1)

def _tip(el, text): return el[:-2] + f"><title>{text}</title></{el[1:el.index(' ')]}>"            # 给图元加上鼠标停留时的说明

def hbar(x, y, w, h, fill, r=5.6):
    """横条：从基线长出来，基线一端是方的，数据一端是圆角。"""
    r = min(r, h / 2, w); return f'<path d="M{x} {y}h{w - r:.1f}a{r} {r} 0 0 1 {r} {r}v{h - 2 * r:.1f}a{r} {r} 0 0 1 {-r} {r}h{-(w - r):.1f}z" fill="{fill}"/>'

def smooth(ps):
    """过每个点的平滑曲线。"""
    d = f"M{ps[0][0]:.1f} {ps[0][1]:.1f}"
    for i in range(len(ps) - 1):
        p0, p1, p2, p3 = ps[max(i - 1, 0)], ps[i], ps[i + 1], ps[min(i + 2, len(ps) - 1)]
        d += f"C{p1[0] + (p2[0] - p0[0]) / 6:.1f} {p1[1] + (p2[1] - p0[1]) / 6:.1f} {p2[0] - (p3[0] - p1[0]) / 6:.1f} {p2[1] - (p3[1] - p1[1]) / 6:.1f} {p2[0]:.1f} {p2[1]:.1f}"
    return d

def dot(p, fill, r=6.2): return f'<circle cx="{p[0]:.1f}" cy="{p[1]:.1f}" r="{r}" fill="{fill}" stroke="{PAPER}" stroke-width="2.8"/>'


def floors_chart(x, y):
    """各层车位数。"""
    n = [stall_count(k) for k in range(7)]; names = ["1F", "2F", "3F", "4F", "5F", "6F", "屋顶"]; x0 = x + 82; k = 4.6; o = []
    o.append(label("各层车位数 · 个", (x, y + 18), **T1)); o.append(label(f"一层让出进楼的车道，比标准层少 {max(n) - n[0]} 个", (x, y + 52), **T2))
    for i in range(7):
        j = 6 - i; yy = y + 95 + i * 54
        o.append(label(names[j], (x0 - 14, yy + 18), size=16, anchor="end", fill=INK2, ls=0.04, halo=False, cls="cn" if j == 6 else "nm"))
        o.append(_tip(hbar(x0, yy, n[j] * k, 24, ACC if n[j] == min(n) else "#ecaa9b"), f"{names[j]}：{n[j]} 个车位")); o.append(label(str(n[j]), (x0 + n[j] * k + 10, yy + 18), size=17, anchor="start", cls="nm", ls=0.02, weight=600, halo=False))            # 结论说的那一条用实的强调色，其余用浅一级
    yb = y + 95 + 7 * 54 - 12; o.append(line((x0, y + 83), (x0, yb), stroke=INK, stroke_width=1.2)); o.append(line((x, yb + 12), (x0 + 78 * k + 60, yb + 12), stroke=GRID, stroke_width=1))
    o.append(label("合计", (x0 - 14, yb + 42), size=16, anchor="end", fill=INK2, ls=0.1, halo=False)); o.append(label(str(sum(n)), (x0, yb + 44), size=24, anchor="start", cls="nm", weight=600, ls=0.02, halo=False))
    return "".join(o), dict(n=n, total=sum(n))

def occupancy_chart(x, y, w=890):
    """全天占用率：比赛日和平日。"""
    x0, x1, y0, y1 = x + 60, x + w, y + 455, y + 105; fx = lambda h: x0 + (x1 - x0) * h / 24; fy = lambda v: y0 + (y1 - y0) * v / 100; o = []
    over = [h for h, v in enumerate(EVENT) if v >= CAP]; pk = EVENT.index(max(EVENT))
    o.append(label("全天占用率 · %（示意数据）", (x, y + 18), **T1)); o.append(label(f"平日够用；比赛日 {over[0]} 到 {over[-1]} 时超过 {CAP}%", (x, y + 52), **T2))
    for v in (0, 25, 50, 75, 100):
        o.append(line((x0, fy(v)), (x1, fy(v)), stroke=INK if v == 0 else GRID, stroke_width=1.2 if v == 0 else 1)); o.append(label(f"{v}", (x0 - 12, fy(v) + 5), size=14.5, anchor="end", fill=INK2, cls="nm", ls=0.02, halo=False))
    for h in (0, 6, 12, 18, 24):
        o.append(line((fx(h), y0), (fx(h), y0 + 6), stroke=INK, stroke_width=1)); o.append(label(f"{h} 时", (fx(h), y0 + 26), size=14.5, fill=INK2, cls="nm", ls=0.02, halo=False))
    o.append(line((x0, fy(CAP)), (x1, fy(CAP)), stroke=INK2, stroke_width=1)); o.append(label(f"{CAP}% 参考线", (x1, fy(CAP) - 8), size=14, anchor="end", fill=INK2, ls=0.04, halo=False))
    pe = [(fx(h), fy(v)) for h, v in enumerate(EVENT)]; pw = [(fx(h), fy(v)) for h, v in enumerate(WEEKDAY)]
    o.append(f'<path d="{smooth(pe)}L{x1} {y0}L{x0} {y0}Z" fill="{ACC}" fill-opacity=".1"/>')
    o.append(f'<path d="{smooth(pw)}" fill="none" stroke="{INK2}" stroke-width="2.8" stroke-dasharray="9 6" stroke-linejoin="round" stroke-linecap="round"/>')
    o.append(f'<path d="{smooth(pe)}" fill="none" stroke="{ACC}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/>')
    o.append(_tip(dot(pe[pk], ACC), f"比赛日 {pk} 时：{EVENT[pk]}%")); o.append(_tip(dot(pw[pk], INK2), f"平日 {pk} 时：{WEEKDAY[pk]}%"))
    o.append(label(f"比赛日 {EVENT[pk]}%", (pe[pk][0], pe[pk][1] - 15), size=16.5, weight=600, ls=0.04)); o.append(label(f"平日 {WEEKDAY[pk]}%", (pw[pk][0], pw[pk][1] + 28), size=16.5, weight=600, ls=0.04, fill=INK2))
    lx = x1 - 250                                                       # 图例：两条线
    o.append(line((lx, y + 13), (lx + 34, y + 13), stroke=ACC, stroke_width=2.8)); o.append(label("比赛日", (lx + 42, y + 18), size=15, anchor="start", ls=0.06, halo=False))
    o.append(line((lx + 126, y + 13), (lx + 160, y + 13), stroke=INK2, stroke_width=2.8, stroke_dasharray="9 6")); o.append(label("平日", (lx + 168, y + 18), size=15, anchor="start", ls=0.06, halo=False))
    return "".join(o), dict(peak=EVENT[pk], peak_h=pk, over=(over[0], over[-1]), weekday=max(WEEKDAY))

def land_chart(x, y, w=890):
    """用地构成：一条分段的横带。"""
    sx0, sx1, sz0, sz1 = SITE; area = (sx1 - sx0) * (sz1 - sz0); bn = RAMP_ENTRY[0]
    base = (BX1 - BX0) * (BZ1 - bn) - (NX1 - NX0) * (NZ - bn); drive = 9 * (bn - sz0) + (NX1 - NX0) * (NZ - bn)
    green = (sx1 - sx0 - 9) * (bn - .6 - sz0) + (sx1 - BX1 - 3.5) * (sz1 - bn + .6) + (BX1 + 4.5 - BX0) * (sz1 - BZ1 - 3)
    parts = [("建筑基底", base, ACC, PAPER), ("绿地", green, SAGE, INK), ("广场铺装", area - base - green - drive, SAND, INK), ("车道", drive, ROAD, INK)]
    o = [label(f"用地构成 · {area:,.0f} m²".replace(",", " "), (x, y + 18), **T1), label(f"建筑占 {base / area * 100:.0f}%，绿地占 {green / area * 100:.0f}%", (x, y + 52), **T2)]
    gap = 3; cx = x; yb = y + 92; lx = x
    for name, v, col, ink in parts:
        bw = (w - gap * (len(parts) - 1)) * v / area; pct = f"{v / area * 100:.0f}%"
        o.append(_tip(f'<rect x="{cx:.1f}" y="{yb}" width="{bw:.1f}" height="40" rx="5.6" fill="{col}"/>', f"{name}：{v:,.0f} m²，{pct}".replace(",", " ")))
        if bw > 70: o.append(label(pct, (cx + 14, yb + 26), size=17, anchor="start", cls="nm", weight=600, ls=0.02, fill=ink, halo=False))
        txt = f"{v:,.0f} m²".replace(",", " ") + ("" if bw > 70 else f" · {pct}")                # 段太窄写不下比例的，写在图例里
        o.append(f'<rect x="{lx}" y="{yb + 66}" width="15" height="15" rx="3" fill="{col}"/>'); o.append(label(name, (lx + 23, yb + 79), size=15.5, anchor="start", ls=0.06, halo=False))
        o.append(label(txt, (lx + 23, yb + 102), size=14.5, anchor="start", fill=INK2, cls="nm", ls=0.02, halo=False)); lx += 222; cx += bw + gap
    # 下面一排指标：只是数字，不画图
    gfa = base * 6; n = sum(stall_count(i) for i in range(7)); yt = yb + 150; o.append(line((x, yt), (x + w, yt), stroke=GRID, stroke_width=1))
    for i, (name, val, unit) in enumerate((("建筑面积", f"{gfa:,.0f}".replace(",", " "), "m²"), ("容积率", f"{gfa / area:.2f}", ""), ("建筑密度", f"{base / area * 100:.0f}", "%"), ("每个车位的建筑面积", f"{gfa / n:.1f}", "m²"))):
        tx = x + i * 222; o.append(label(name, (tx, yt + 34), size=15, anchor="start", fill=INK2, ls=0.08, halo=False))
        o.append(f'<text x="{tx}" y="{yt + 84}" font-size="38" font-weight="500" fill="{INK}" class="nm" letter-spacing="0.01em">{val}<tspan font-size="17" dx="6" fill="{INK2}">{unit}</tspan></text>')
    o.append(label("建筑面积按六层算，屋顶停车不计入", (x, yt + 118), size=13.5, anchor="start", fill=INK2, ls=0.06, halo=False))
    return "".join(o), dict(area=area, base=base, green=green, gfa=gfa)

def reach_chart(x, y, la):
    """到周边的直线距离，背后是步行 5、10、15 分钟的参考线。"""
    items = sorted([("地铁站", f"{la['metro']} m")] + list(la["dests"].items()), key=lambda t: _num(t[1])); x0 = x + 96; k = 0.262; o = []
    o.append(label("到周边的直线距离", (x, y + 18), **T1)); o.append(label(f"地铁站最近，走过去约 {math.ceil(_num(items[0][1]) / WALK)} 分钟", (x, y + 52), **T2))
    yt, yb = y + 80, y + 100 + len(items) * 50
    for m in (5, 10, 15):
        px = x0 + m * WALK * k; o.append(line((px, yt), (px, yb), stroke=GRID, stroke_width=1)); o.append(label(f"{m} 分钟", (px, yb + 22), size=14, fill=INK2, cls="nm", ls=0.02, halo=False))
    o.append(line((x0, yt), (x0, yb), stroke=INK, stroke_width=1.2)); o.append(label("步行", (x0, yb + 22), size=14, fill=INK2, ls=0.06, halo=False))
    for i, (name, d) in enumerate(items):
        yy = y + 112 + i * 50; px = x0 + _num(d) * k; col = ACC if i == 0 else MID
        o.append(label(name, (x0 - 14, yy + 5.5), size=16, anchor="end", fill=INK if i == 0 else INK2, ls=0.06, halo=False, weight=600 if i == 0 else 500))
        o.append(line((x0, yy), (px, yy), stroke=col, stroke_width=2.8)); o.append(_tip(dot((px, yy), col, r=6.6), f"{name}：{d}"))
        o.append(label(d, (px + 15, yy + 6), size=16.5, anchor="start", cls="nm", ls=0.02, weight=600 if i == 0 else 500, halo=False))
    return "".join(o), dict(first=items[0][0], mins=math.ceil(_num(items[0][1]) / WALK))


def chart_scene(la):
    a, ia = floors_chart(215, 104); d, id_ = reach_chart(215, 672, la); c, ic = occupancy_chart(800, 104); b, ib = land_chart(800, 672)
    rule = line((215, 630), (1690, 630), stroke=GRID, stroke_width=1) + line((745, 104), (745, 1070), stroke=GRID, stroke_width=1)
    return wrap("chart", rule + a + d + c + b, "", vig="vigp"), dict(floors=ia, occ=ic, land=ib, reach=id_)
