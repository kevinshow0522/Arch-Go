"""图表：扁平、极简的画法。一张图上四块，每块一种形式。
  01 各层车位数   把楼板叠起来当柱状图：楼本身就是图表
  02 全天占用率   一圈 24 小时的钟：色块是比赛日，黑针是平日
  03 用地构成     一个方块按比例切成几块，数字直接写在块里
  04 到周边的距离 步行 5、10、15 分钟的半圆，目的地用图标方块标在对应的距离上
规矩：只用墨色加一个强调色（用地构成另用绿和沙色，和其它图同色同义）；全部平涂，没有渐变、纹理和阴影；
      数字大，说明文字小；文字一律用墨色。
占用率是示意数据。其余数字取自楼内布置、总平面和区位图。"""
import math
from core import *
from project import *
from layout import *
from icons import tile

GRID = OUT
WEEKDAY = [12, 10, 9, 8, 8, 9, 12, 20, 34, 48, 56, 62, 68, 66, 62, 60, 62, 66, 72, 74, 68, 54, 38, 24, 14]      # 0 到 24 时的占用率（%），示意数据
EVENT = [14, 11, 9, 8, 8, 9, 13, 22, 36, 50, 60, 70, 82, 90, 92, 91, 88, 86, 88, 84, 72, 56, 40, 26, 16]
CAP = 85                                              # 有效容量的参考线（%）
WALK = 80                                             # 步行速度，米每分钟


def _num(s): return float(s.split()[0]) * (1000 if s.endswith("km") else 1)

def _tip(el, text): return el[:-2] + f"><title>{text}</title></{el[1:el.index(' ')]}>"            # 鼠标停留时的说明

def head(n, name, claim, x, y):
    """每块上面的三样：编号、画的是什么、结论。"""
    return (label(f"{n:02d}", (x, y + 16), size=15, anchor="start", fill=ACC, cls="nm", weight=700, ls=0.06, halo=False) + label(name, (x + 34, y + 16), size=15, anchor="start", fill=INK2, ls=0.16, halo=False)
            + label(claim, (x, y + 52), size=23, anchor="start", weight=500, ls=0.05, halo=False))

def big(val, unit, p, size=64, fill=INK):
    return f'<text x="{p[0]}" y="{p[1]}" font-size="{size}" font-weight="600" fill="{fill}" class="nm" letter-spacing="-0.01em">{val}<tspan font-size="{size * .34:.0f}" font-weight="500" dx="5" fill="{INK2}">{unit}</tspan></text>'

def small(t, p, **k): return label(t, p, **{**dict(size=14.5, anchor="start", fill=INK2, ls=0.08, halo=False, weight=400), **k})


def floors_chart(x, y):
    """01 各层车位数：一层楼一块板，板的长度是车位数。东端对齐，黑的是端面，红的是板面。"""
    n = [stall_count(k) for k in range(7)]; names = ["1F", "2F", "3F", "4F", "5F", "6F", "屋顶"]; s = 6.2; dp, th, gap = 15.0, 2.7, 2.3
    ox, oy = x + 150, y + 500                                                       # 东北下角落在哪里
    def P(a, b, c): p = Bv(a, b, c); return (round(ox + float(p @ RIGHT) * s, 1), round(oy - float(p @ UP) * s, 1))       # a 向东（负数向西），b 向南，c 向上
    o = [head(1, "各层车位数 · 个", f"一层让出进楼的车道，比标准层少 {max(n) - n[0]} 个", x, y)]
    for k in range(7):
        y0 = k * (th + gap); y1 = y0 + th; L = n[k]
        top = poly([P(0, 0, y1), P(-L, 0, y1), P(-L, dp, y1), P(0, dp, y1)], fill=ACC, stroke=INK, stroke_width=1.2, stroke_linejoin="round")
        north = _tip(poly([P(0, 0, y0), P(-L, 0, y0), P(-L, 0, y1), P(0, 0, y1)], fill="#ffffff", stroke=INK, stroke_width=1.2, stroke_linejoin="round"), f"{names[k]}：{n[k]} 个车位")
        east = poly([P(0, 0, y0), P(0, dp, y0), P(0, dp, y1), P(0, 0, y1)], fill=INK, stroke=INK, stroke_width=1.2, stroke_linejoin="round")
        o += [top, north, east]
        a = P(-L, 0, (y0 + y1) / 2); o.append(line((a[0] + 5, a[1]), (a[0] + 26, a[1]), stroke=INK, stroke_width=1)); o.append(label(str(n[k]), (a[0] + 32, a[1] + 6.5), size=19, anchor="start", cls="nm", weight=600, ls=0.01, halo=False))
        b = P(0, dp, (y0 + y1) / 2); o.append(label(names[k], (b[0] - 12, b[1] + 5.5), size=15, anchor="end", fill=INK2, ls=0.04, halo=False, cls="cn" if k == 6 else "nm"))
    return "".join(o), dict(n=n, total=sum(n))

def clock_chart(x, y):
    """02 全天占用率：24 小时围成一圈，0 时在正上方，顺时针走。"""
    cx, cy, r0, L = x + 270, y + 300, 56, 136; over = [h for h, v in enumerate(EVENT) if v >= CAP]; pk = EVENT.index(max(EVENT)); pw = WEEKDAY.index(max(WEEKDAY[:24]))
    pt = lambda r, deg: (cx + r * math.sin(math.radians(deg)), cy - r * math.cos(math.radians(deg)))
    def sector(h, v, half, fill):
        a0, a1 = h * 15 - half, h * 15 + half; r1 = r0 + L * v / 100; p = [pt(r0, a0), pt(r1, a0), pt(r1, a1), pt(r0, a1)]
        return f'<path d="M{p[0][0]:.1f} {p[0][1]:.1f}L{p[1][0]:.1f} {p[1][1]:.1f}A{r1:.1f} {r1:.1f} 0 0 1 {p[2][0]:.1f} {p[2][1]:.1f}L{p[3][0]:.1f} {p[3][1]:.1f}A{r0} {r0} 0 0 0 {p[0][0]:.1f} {p[0][1]:.1f}Z" fill="{fill}"/>'
    o = [head(2, "全天占用率 · %（示意数据）", f"平日够用；比赛日 {over[0]} 到 {over[-1]} 时超过 {CAP}%", x, y)]
    for v in (50, 100): o.append(f'<circle cx="{cx}" cy="{cy}" r="{r0 + L * v / 100}" fill="none" stroke="{GRID}" stroke-width="1"/>')
    o.append(f'<circle cx="{cx}" cy="{cy}" r="{r0 + L * CAP / 100}" fill="none" stroke="{INK}" stroke-width="1.1"/>')
    for h in range(24):
        o.append(_tip(sector(h, EVENT[h], 5.6, ACC), f"{h} 时：比赛日 {EVENT[h]}%，平日 {WEEKDAY[h]}%")); o.append(sector(h, WEEKDAY[h], 1.5, INK))
    for h in (0, 6, 12, 18):
        p = pt(r0 + L + 22, h * 15); o.append(label(f"{h}", (p[0], p[1] + 6), size=16, cls="nm", weight=600, ls=0.02, halo=False)); q0, q1 = pt(r0 + L + 3, h * 15), pt(r0 + L + 9, h * 15); o.append(line(q0, q1, stroke=INK, stroke_width=1.2))
    o.append(label("时", (cx, cy + 6), size=15, fill=INK2, ls=0.1, halo=False)); q = pt(r0 + L * CAP / 100, 232); o.append(label(f"{CAP}%", (q[0] - 6, q[1] + 16), size=14, cls="nm", anchor="end", weight=600, ls=0.02))
    tx = x + 520
    o.append(big(EVENT[pk], "%", (tx, y + 190), size=92)); o.append(f'<rect x="{tx + 4}" y="{y + 211}" width="13" height="13" fill="{ACC}"/>'); o.append(small(f"比赛日 {pk} 时", (tx + 26, y + 223), fill=INK, size=16))
    o.append(big(WEEKDAY[pw], "%", (tx, y + 338), size=92)); o.append(f'<rect x="{tx + 9}" y="{y + 359}" width="3.5" height="13" fill="{INK}"/>'); o.append(small(f"平日最高，{pw} 时", (tx + 26, y + 371), fill=INK, size=16))
    o.append(line((tx + 4, y + 408), (tx + 250, y + 408), stroke=GRID, stroke_width=1)); o.append(small(f"细圈是 {CAP}% 参考线，", (tx + 4, y + 438))); o.append(small("色块伸出圈外的时段最难停车", (tx + 4, y + 462)))
    return "".join(o), dict(peak=EVENT[pk], peak_h=pk, over=(over[0], over[-1]), weekday=max(WEEKDAY))

def land_chart(x, y, side=318):
    """03 用地构成：一个方块按面积切成四块。右边一组指标数字。"""
    sx0, sx1, sz0, sz1 = SITE; area = (sx1 - sx0) * (sz1 - sz0); bn = RAMP_ENTRY[0]
    base = (BX1 - BX0) * (BZ1 - bn) - (NX1 - NX0) * (NZ - bn); drive = 9 * (bn - sz0) + (NX1 - NX0) * (NZ - bn)
    green = (sx1 - sx0 - 9) * (bn - .6 - sz0) + (sx1 - BX1 - 3.5) * (sz1 - bn + .6) + (BX1 + 4.5 - BX0) * (sz1 - BZ1 - 3); pave = area - base - green - drive
    o = [head(3, f"用地构成 · {area:,.0f} m²".replace(",", " "), f"建筑占 {base / area * 100:.0f}%，绿地占 {green / area * 100:.0f}%", x, y)]
    g = 4; x0, y0 = x, y + 84; w1 = side * base / area; w2 = side - w1 - g; h1 = (side - g) * green / (area - base); h2 = side - g - h1; w3 = (w2 - g) * pave / (pave + drive); w4 = w2 - g - w3
    for name, v, (bx, by, bw, bh), fill, ink in (("建筑基底", base, (x0, y0, w1, side), ACC, PAPER), ("绿地", green, (x0 + w1 + g, y0, w2, h1), SAGE, INK),
                                                 ("广场铺装", pave, (x0 + w1 + g, y0 + h1 + g, w3, h2), SAND, INK), ("车道", drive, (x0 + w1 + g + w3 + g, y0 + h1 + g, w4, h2), INK, PAPER)):
        pct = v / area * 100; o.append(_tip(f'<rect x="{bx:.1f}" y="{by:.1f}" width="{bw:.1f}" height="{bh:.1f}" fill="{fill}"/>', f"{name}：{v:,.0f} m²，{pct:.0f}%".replace(",", " ")))
        if bw > 80:
            o.append(f'<text x="{bx + 14:.1f}" y="{by + 50:.1f}" font-size="44" font-weight="600" fill="{ink}" class="nm">{pct:.0f}<tspan font-size="17" dx="3">%</tspan></text>'); o.append(label(name, (bx + 15, by + 76), size=15, anchor="start", fill=ink, ls=0.1, halo=False))
        else:                                                                       # 块太窄写不下的，数字写在块下面
            o.append(label(f"{name} {pct:.0f}%", (bx + bw, by + bh + 22), size=14.5, anchor="end", ls=0.06, halo=False))
    gfa = base * 6; n = sum(stall_count(i) for i in range(7)); tx = x + side + 62
    for i, (name, val, unit) in enumerate((("建筑面积", f"{gfa:,.0f}".replace(",", " "), "m²"), ("容积率", f"{gfa / area:.2f}", ""), ("建筑密度", f"{base / area * 100:.0f}", "%"), ("每个车位的建筑面积", f"{gfa / n:.1f}", "m²"))):
        cx_, cy_ = tx + (i % 2) * 215, y0 + (i // 2) * 150; o.append(line((cx_, cy_), (cx_ + 180, cy_), stroke=INK, stroke_width=1.6)); o.append(small(name, (cx_, cy_ + 30))); o.append(big(val, unit, (cx_ - 2, cy_ + 88), size=50))
    o.append(small("建筑面积按六层算，屋顶停车不计入", (tx, y0 + side + 22), size=13.5))
    return "".join(o), dict(area=area, base=base, green=green, gfa=gfa)

def reach_chart(x, y, la):
    """04 到周边的直线距离：半圆是步行 5、10、15 分钟能到的范围。距离按比例，方向是示意。"""
    items = sorted([("地铁站", f"{la['metro']} m")] + list(la["dests"].items()), key=lambda t: _num(t[1])); kind = {"地铁站": "metro", "商业中心": "shop", "体育馆": "stadium", "公园": "tree", "火车站": "train"}
    ang = {"地铁站": 20, "火车站": 46, "公园": 80, "商业中心": 118, "体育馆": 150}; cx, cy, k = x + 350, y + 414, 0.238
    pt = lambda r, deg: (cx + r * math.cos(math.radians(deg)), cy - r * math.sin(math.radians(deg)))
    o = [head(4, "到周边的直线距离", f"地铁站最近，走过去约 {math.ceil(_num(items[0][1]) / WALK)} 分钟", x, y)]
    for m in (5, 10, 15):
        r = m * WALK * k; o.append(f'<path d="M{cx - r:.1f} {cy}A{r:.1f} {r:.1f} 0 0 1 {cx + r:.1f} {cy}" fill="none" stroke="{INK if m == 5 else GRID}" stroke-width="{1.2 if m == 5 else 1}"/>')
        o.append(label(f"{m} 分钟", (cx - r, cy + 22), size=14, fill=INK2, cls="nm", ls=0.02, halo=False))
    o.append(line((cx - 15 * WALK * k - 30, cy), (cx + 15 * WALK * k + 30, cy), stroke=INK, stroke_width=1.2))
    for i, (name, d) in enumerate(items):
        p = pt(_num(d) * k, ang[name]); near = i == 0; right = ang[name] < 100
        o.append(line((cx, cy), p, stroke=ACC if near else INK, stroke_width=2.2 if near else 1)); o.append(f"<g><title>{name}：{d}</title>{tile(kind[name], p, 42, fill=ACC if near else INK)}</g>")
        tx = p[0] + (30 if right else -30); o.append(label(name, (tx, p[1] - 3), size=15.5, anchor="start" if right else "end", ls=0.08, halo=False, weight=600 if near else 500))
        o.append(label(d, (tx, p[1] + 17), size=15, anchor="start" if right else "end", cls="nm", fill=INK2, ls=0.02, halo=False))
    o.append(tile("P", (cx, cy), 46, fill=ACC)); o.append(small("距离按比例，方向是示意", (cx + 15 * WALK * k + 30, cy + 22), anchor="end", size=13.5))
    return "".join(o), dict(first=items[0][0], mins=math.ceil(_num(items[0][1]) / WALK))


def chart_scene(la):
    a, ia = floors_chart(310, 96); c, ic = clock_chart(1000, 96); b, ib = land_chart(310, 668); d, id_ = reach_chart(1110, 668, la)
    rule = line((310, 640), (1760, 640), stroke=INK, stroke_width=1.2)
    pic = Drawing("chart", dict(base=rule, floors=a, clock=c, land=b, reach=d))
    return pic, dict(floors=ia, occ=ic, land=ib, reach=id_)
