"""功能分区和流线：扁平的爆炸轴测。
把首层、标准层、屋顶三块楼板上下拉开，一块板讲一层：色块是分区，粗线是流线，右边一排图标方块写这一层有什么。
画法：板是白的，板边涂黑；全部平涂，没有纹理、阴影和配景；颜色只有强调色（坡道、人行）和辅色（车行）两种。
      车进和上行是实线，车出和下行是虚线，人行是点线。
机位和体量推演是同一个方向。楼内布置取自 layout.py。"""
import math
from core import *
from project import *
from layout import *
from maps import arrowhead, _unit
from icons import tile

BN = RAMP_ENTRY[0]                                                    # 北立面
SC, LIFT, TH = 7.8, 42.0, 1.7                                         # 每米像素数；两块板拉开多高；板厚
CX, CY = 700, 566; ANCH = Bv(47, -66, LIFT)                           # 中间那块板的中心落在画面的哪里
LV = (0.0, LIFT, 2 * LIFT)
Z_STALL, Z_EV, Z_RAMP, Z_RAMP_D = "#e4ddcc", "#d1e2e4", "#ecaa9b", "#d68675"
OUTLINE = [(BX0, BN), (NX0, BN), (NX0, NZ), (NX1, NZ), (NX1, BN), (BX1, BN), (BX1, BZ1), (BX0, BZ1)]


def A(x, z, y=0.0):
    p = Bv(x, z, y) - ANCH; return (round(CX + float(p @ RIGHT) * SC, 1), round(CY - float(p @ UP) * SC, 1))

def quad(p3, **a): return poly([A(*p) for p in p3], **a)

def flat(x0, x1, z0, z1, y, **a): return quad([(x0, z0, y), (x1, z0, y), (x1, z1, y), (x0, z1, y)], **a)

def _pd(px, r):
    if len(px) < 3 or r <= 0: return "M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in px)
    def toward(p, q, dist):
        L = math.hypot(q[0] - p[0], q[1] - p[1]) or 1; t = min(dist, L / 2) / L; return (p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t)
    d = f"M{px[0][0]:.1f} {px[0][1]:.1f}"
    for i in range(1, len(px) - 1):
        a = toward(px[i], px[i - 1], r); b = toward(px[i], px[i + 1], r); d += f"L{a[0]:.1f} {a[1]:.1f}Q{px[i][0]:.1f} {px[i][1]:.1f} {b[0]:.1f} {b[1]:.1f}"
    return d + f"L{px[-1][0]:.1f} {px[-1][1]:.1f}"

def flow(xz, y, color, w=5.6, kind="solid", r=9, head=(15, 13), tail=True):
    """躺在标高 y 上的一条流线。kind：solid 实线、dash 虚线、dots 点线。白边垫底，头部是带缺口的箭头，起点一个小圆环。"""
    px = [A(x, z, y) for x, z in xz]; (u, _) = _unit(px[-2], px[-1]); hl, hw = head or (0, 0)
    d = _pd(px[:-1] + [(px[-1][0] - u[0] * hl * .6, px[-1][1] - u[1] * hl * .6)], r); cap = "round" if kind == "dots" else "butt"
    dash = {"solid": "", "dash": f' stroke-dasharray="{w * 1.8:.1f} {w * 1.1:.1f}"', "dots": f' stroke-dasharray="0.1 {w * 1.9:.1f}"'}[kind]
    o = [f'<path d="{d}" fill="none" stroke="{PAPER}" stroke-width="{w + 4}" stroke-linejoin="round" stroke-linecap="{cap}"/>',
         f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{w}" stroke-linejoin="round" stroke-linecap="{cap}"{dash}/>']
    if tail: o.append(f'<circle cx="{px[0][0]}" cy="{px[0][1]}" r="{w * .8:.1f}" fill="{PAPER}" stroke="{color}" stroke-width="{max(1.6, w * .36):.1f}"/>')
    if head: o.append(arrowhead(px[-1], u, hl, hw, fill=color))
    return "".join(o)

def chev(x, z, y, east, col=PAPER):
    s = 1 if east else -1; return f'<polyline points="{pts([A(x - s * 1.3, z - 1.3, y), A(x, z, y), A(x - s * 1.3, z + 1.3, y)])}" fill="none" stroke="{col}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'


def ground():
    """首层板下面的场地：只画绿带、车道、一段路和西侧的人行铺地。"""
    g0, g1 = GATE_X - 4.5, GATE_X + 4.5; rn1 = RZ[1] + HALF; o = []
    o.append(flat(22, 86, rn1 - 8, rn1, 0, fill="#dfded6")); o.append(flat(g0, g1, rn1, BN, 0, fill="#dfded6")); o.append(flat(NX0, NX1, BN, NZ, 0, fill="#dfded6"))
    for a, b in ((BX0 - 4, g0), (g1, BX1 + 4)): o.append(flat(a, b, SITE[2], BN, 0, fill=LAWN))
    o.append(flat(BX0 - 13, BX0, -72, -58, 0, fill="#f1ede3"))
    o.append(line(A(BX0 - 13, SITE[2]), A(BX1 + 9, SITE[2]), stroke=ACC, stroke_width=1.3, stroke_dasharray="14 5 2 5"))
    return "".join(o)

def plate(k, y):
    """一块楼板。k：0 首层，3 标准层，6 屋顶。返回两部分：板和上面的色块；立起来的东西（坡道、交通核）。流线画在两者之间，立起来的东西才能挡住它后面的线。"""
    o = []; up = []; ink = dict(fill=INK, stroke=INK, stroke_width=1.2, stroke_linejoin="round"); x0, x1 = RAMP_X
    for a, b, z in ((BX0, NX0, BN), (NX1, BX1, BN), (NX0, NX1, NZ)): o.append(quad([(a, z, y - TH), (b, z, y - TH), (b, z, y), (a, z, y)], **ink))          # 朝北的板边
    for x, a, b in ((BX1, BN, BZ1), (NX0, BN, NZ)): o.append(quad([(x, a, y - TH), (x, b, y - TH), (x, b, y), (x, a, y)], **ink))                               # 朝东的板边
    o.append(quad([(x, z, y) for x, z in OUTLINE], fill="#ffffff", stroke=INK, stroke_width=1.5, stroke_linejoin="round"))
    for (xa, xb), (z0, z1), _ in row_ranges(k):
        n = int((xb - xa) / STALL_W); ev = k == 0 and z1 <= AXIS_A and xb < NX0; o.append(flat(xa, xa + n * STALL_W, z0 + .5, z1 - .5, y, fill=Z_EV if ev else Z_STALL))
    if k == 6:                                                          # 屋顶：坡道井是个洞
        o.append(flat(x0, x1, RAMP_UP[0], RAMP_DN[1], y, fill=Z_RAMP_D, stroke=INK, stroke_width=1)); o.append(line(A(x0, RAMP_UP[1], y), A(x1, RAMP_UP[1], y), stroke=PAPER, stroke_width=1.2))
    else:                                                               # 其它层：一块往东升起的坡道，北半是上行，南半是下行
        h = FH; za, zb = RAMP_UP[0], RAMP_DN[1]; o, base = up, o
        o.append(quad([(x1, za, y), (x1, zb, y), (x1, zb, y + h), (x1, za, y + h)], fill=Z_RAMP_D, stroke=INK, stroke_width=1, stroke_linejoin="round"))                    # 东端的立面
        o.append(quad([(x0, za, y), (x1, za, y), (x1, za, y + h)], fill=Z_RAMP_D, stroke=INK, stroke_width=1, stroke_linejoin="round"))                                 # 北侧面
        o.append(quad([(x0, za, y), (x1, za, y + h), (x1, zb, y + h), (x0, zb, y)], fill=Z_RAMP, stroke=INK, stroke_width=1, stroke_linejoin="round"))
        ry = lambda x: y + (x - x0) / (x1 - x0) * h
        o.append(line(A(x0, RAMP_UP[1], y), A(x1, RAMP_UP[1], y + h), stroke=PAPER, stroke_width=1.2))
        for x in (21, 27, 33): o.append(chev(x, sum(RAMP_UP) / 2, ry(x), True)); o.append(chev(x - 2, sum(RAMP_DN) / 2, ry(x - 2), False))
        o = base
    if k == 0:                                                          # 入口坡道：从切口外升到二层
        xa, xb = ENTRY_X; z0, z1 = BN, RAMP_ENTRY[2]; o, base = up, o
        o.append(quad([(xb, z0, y), (xb, z1, y), (xb, z1, y + FH)], fill=Z_RAMP_D, stroke=INK, stroke_width=1, stroke_linejoin="round"))
        o.append(quad([(xa, z0, y), (xb, z0, y), (xb, z1, y + FH), (xa, z1, y + FH)], fill=Z_RAMP, stroke=INK, stroke_width=1, stroke_linejoin="round"))
        o.append(line(A((xa + xb) / 2, z0, y), A((xa + xb) / 2, z1, y + FH), stroke=PAPER, stroke_width=1.2)); o = base
    sa, sb, sc, sd = STAIR; h = 3.6; base = o; o = up                   # 交通核：一个黑盒子
    o.append(quad([(sa, sc, y), (sb, sc, y), (sb, sc, y + h), (sa, sc, y + h)], **ink)); o.append(quad([(sb, sc, y), (sb, sd, y), (sb, sd, y + h), (sb, sc, y + h)], **ink))
    o.append(quad([(sa, sc, y + h), (sb, sc, y + h), (sb, sd, y + h), (sa, sd, y + h)], fill=INK, stroke=PAPER, stroke_width=1, stroke_linejoin="round"))
    return "".join(base), "".join(up)


def flow_scene():
    car, ped = TEAL, ACC; layers = dict(base=ground()); top = []; e = .3
    f = {0: [flow([(26, -112.6), (52.2, -112.6), (52.2, -88)], e, car), flow([(52.2, -99.5), (47.2, -93), (47.2, -74), (11.5, -74), (11.5, -58), (86, -58), (86, -74), (67.5, -74)], e, car, tail=False),
             flow([(55.8, -88), (55.8, -96)], e, car, kind="dash", head=None), flow([(66, -74), (60.8, -74), (60.8, -90.5), (55.8, -97), (55.8, -112.6), (84, -112.6)], e, car, kind="dash", tail=False),
             flow([(-7, -66), (8.3, -66), (8.3, -56.2)], e, ped, w=4.4, kind="dots", head=(12, 10.5)), flow([(80, -55.9), (16.8, -55.9)], e, ped, w=4.4, kind="dots", head=(12, 10.5))],
         3: [flow([(37.8, -68.5), (40.5, -68.5), (40.5, -58), (11.5, -58), (11.5, -68.5), (14.2, -68.5)], LV[1] + e, car), flow([(14.2, -63.5), (11.5, -63.5), (11.5, -74), (40.5, -74), (40.5, -63.5), (37.8, -63.5)], LV[1] + e, car, kind="dash"),
             flow([(86, -79.5), (86, -56.2), (16.8, -56.2)], LV[1] + e, ped, w=4.4, kind="dots", head=(12, 10.5))],
         6: [flow([(37.8, -68.5), (40.5, -68.5), (40.5, -58), (82, -58)], LV[2] + e, car), flow([(11.5, -58), (11.5, -74), (40.5, -74), (40.5, -63.5), (37.8, -63.5)], LV[2] + e, car, kind="dash")]}
    for i, k in enumerate((0, 3, 6)):
        y = LV[i]; base, up = plate(k, y); o = [base, *f[k], up]
        if i < 2:                                                       # 两块板之间：四角的细虚线，坡道顶上一条往上的点线
            for x, z in ((BX0, BN), (BX1, BN), (BX1, BZ1), (BX0, BZ1)): o.append(line(A(x, z, y), A(x, z, LV[i + 1] - TH), stroke=INK2, stroke_width=.9, stroke_dasharray="2 5"))
            o.append(line(A(RAMP_X[1], -68.5, y + FH), A(RAMP_X[1], -68.5, LV[i + 1] - TH), stroke=car, stroke_width=2.2, stroke_dasharray="0.1 6", stroke_linecap="round"))
        layers[("first", "typical", "roof")[i]] = "".join(o)
    # 右边：每层的名字和这一层有什么
    n = [stall_count(k) for k in range(7)]; ev = int((NX0 - 2.5 - BX0 - 2.5) / STALL_W); lx = 1160
    rows = (("1F", "首层", f"{n[0]} 个车位，进出都在这一层", (("enter", "车行口"), ("ramp", "入口坡道"), ("ev", f"充电 {ev}"), ("walk", "人行入口"), ("stair", "楼梯"), ("lift", "电梯"))),
            ("2–6F", "标准层", f"每层 {n[3]} 个车位（二层 {n[1]} 个）", (("P", "停车"), ("ramp", "上下并排"), ("stair", "楼梯"), ("lift", "电梯"))),
            ("RF", "屋顶", f"{n[6]} 个车位", (("P", "停车"), ("ramp", "坡道到顶"), ("stair", "楼梯"))))
    for i, (tag, name, sub, ics) in enumerate(rows):
        ay = A(BX0, BN, LV[i])[1] - 62; top.append(line((lx, ay - 58), (lx + 560, ay - 58), stroke=INK, stroke_width=1.6))
        top.append(f'<text x="{lx - 2}" y="{ay}" font-size="58" font-weight="600" fill="{INK}" class="nm" letter-spacing="-0.01em">{tag}</text>')
        tx = lx + (118 if len(tag) < 3 else 196); top.append(label(name, (tx, ay - 26), size=20, anchor="start", weight=600, ls=0.12, halo=False)); top.append(label(sub, (tx, ay - 1), size=15, anchor="start", fill=INK2, ls=0.06, halo=False))
        for j, (ic, cap) in enumerate(ics):
            p = (lx + 21 + j * 92, ay + 46); top.append(tile(ic, p, 42, fill=ACC if j == 0 else INK)); top.append(label(cap, (p[0], p[1] + 43), size=13.5, fill=INK2, ls=0.04, halo=False))
        q = A(BX0, BN, LV[i] - TH / 2); top.append(line((q[0] + 8, q[1]), (lx - 16, q[1]), stroke=INK, stroke_width=1)); top.append(line((lx - 16, q[1]), (lx - 16, ay - 58), stroke=INK, stroke_width=1))
    return Drawing("flow", layers, top="".join(top)), dict(n1=n[0], ev=ev, far=round(((86 - 16.8) + (79.5 - 56.2)) / 5) * 5)
