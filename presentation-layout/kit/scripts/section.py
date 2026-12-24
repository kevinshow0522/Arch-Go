"""技术剖面：剖到的结构实涂，后面看到的用细线；有轴线、毫米尺寸链和标高；树、人、车、路灯作配景。
分上下两条：上面是 A-A 横剖面（过入口坡道，带场地，讲日照），下面是 B-B 纵剖面（过楼内坡道，讲坡道和层高）。
树、路灯、云这些配景的画法也在这里，剖轴测（cutaway.py）共用。"""
import math, random
from core import *
from project import *
from layout import *
import entourage as E

# =====================================================================================
# 配景：人、车、树、路灯。都以“脚下的点 (px, py) + 每米像素数 k”为准，两种剖面共用
# =====================================================================================
def person_at(px, py, k, fill=INK, kind="walk", flip=False, s=1.0):
    """人：从照片描出来的剪影。kind 可以是 stand 站着、walk 走着、bike 骑车（各自按位置挑一个），或直接给素材名（couple、dog、women5 等）。"""
    name = {"stand": E.pick(E.STAND, px), "walk": E.pick(E.WALK, px + py), "bike": E.pick(E.BIKE, px)}.get(kind, kind)
    return E.put(name, px, py, k, color=fill, flip=flip, s=s)

def car_at(px, py, k, kind="sedan", fill=INK2, flip=False, slope=0.0):
    """侧面看的车，可以停在坡上。kind：sedan、sedan2、coupe 是剪影，wagon 是线稿，bus 是公交车。fill 是车身的颜色。"""
    return E.put(kind, px, py, k, color=fill, flip=flip, rot=-math.degrees(math.atan(slope)))

def car_end_at(px, py, k, fill=INK2, bus=False):
    """顺着路看过去的车（车头）；bus=True 是公交车。"""
    return E.put("busfront" if bus else "front", px, py, k, color=fill)

def tree_at(px, py, k, h=6.2, r=2.6, kind="round", tone=0, seed=0):
    """立面上的树：有锥度的树干、两三根枝、成团的树冠（只留外轮廓）、几道叶子的弧线。kind：round 圆冠、column 柱形、shrub 灌木。"""
    rnd = random.Random(seed * 7 + int(h * 10)); fill = (SAGE_L, "#b8cba7", SAGE)[tone % 3]
    rx, ry = (r * .55, r * 1.35) if kind == "column" else (r, r * .92); cy = -h
    if kind == "shrub": cy = -r * .8; rx, ry = r, r * .7
    blobs = [(0, cy, min(rx, ry) * .7)]
    for i in range(8):
        a = i * math.pi / 4 + rnd.uniform(-.25, .25); d = rnd.uniform(.5, .62); blobs.append((rx * d * math.cos(a), cy + ry * d * math.sin(a), min(rx, ry) * rnd.uniform(.42, .56)))
    o = []
    if kind != "shrub":
        tb = cy + ry * .55
        o.append(f'<path d="M-.16 0L-.08 {tb:.2f}H.08L.16 0Z" fill="{INK2}"/><path d="M0 {tb + .9:.2f}L{-rx * .45:.2f} {cy + ry * .2:.2f}M0 {tb + .5:.2f}L{rx * .42:.2f} {cy + ry * .1:.2f}M0 {tb:.2f}L{rx * .05:.2f} {cy - ry * .25:.2f}" fill="none" stroke="{INK2}" stroke-width=".07" stroke-linecap="round"/>')
    o.append("".join(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{rr:.2f}" fill="{fill}" stroke="{SAGE_D}" stroke-width=".11"/>' for x, y, rr in blobs))
    o.append("".join(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{rr - .05:.2f}" fill="{fill}"/>' for x, y, rr in blobs))
    for i in range(7 if kind != "shrub" else 3):
        x, y = rnd.uniform(-rx * .6, rx * .6), cy + rnd.uniform(-ry * .6, ry * .6); q = rnd.uniform(.25, .45) * min(rx, ry)
        o.append(f'<path d="M{x - q:.2f} {y:.2f}A{q:.2f} {q:.2f} 0 0 0 {x + q * .6:.2f} {y + q * .8:.2f}" fill="none" stroke="{SAGE_D}" stroke-width=".05" stroke-linecap="round" opacity=".75"/>')
    return f'<g transform="translate({px:.1f},{py:.1f}) scale({k:.2f})" fill-opacity=".96">{"".join(o)}</g>'

def lamp_at(px, py, k, h=8.0, flip=False):
    """路灯：灯杆、挑臂、灯头。"""
    g = (f'<path d="M-.09 0L-.05 {-h}H.05L.09 0Z" fill="{INK2}"/><path d="M0 {-h}Q.2 {-h - .5} 1.5 {-h - .42}" fill="none" stroke="{INK2}" stroke-width=".09"/>'
         f'<rect x="1.2" y="{-h - .5}" width=".7" height=".16" rx=".05" fill="{INK}"/><rect x="-.2" y="-.3" width=".4" height=".3" fill="{INK2}"/>')
    return f'<g transform="translate({px:.1f},{py:.1f}) scale({-k if flip else k:.2f},{k:.2f})">{g}</g>'

def cloud(x, y, s=1.0, stroke=INK2):
    return (f'<path transform="translate({x},{y}) scale({s})" d="M0 0Q-26 -2 -24 -22Q-22 -40 -2 -36Q6 -62 38 -56Q62 -52 64 -30Q88 -34 92 -14Q94 2 74 0Z" fill="{PAPER}" stroke="{stroke}" stroke-width="{1.3 / s:.2f}" stroke-linejoin="round"/>'
            f'<path transform="translate({x},{y}) scale({s})" d="M10 -22Q16 -34 30 -30M44 -18Q54 -24 62 -16" fill="none" stroke="{stroke}" stroke-width="{1 / s:.2f}" stroke-linecap="round" opacity=".7"/>')

def birds(x, y, n=5, seed=1):
    rnd = random.Random(seed); o = []
    for i in range(n):
        bx, by, w = x + rnd.uniform(-60, 60), y + rnd.uniform(-26, 26), rnd.uniform(7, 12)
        o.append(f'<path d="M{bx - w:.1f} {by:.1f}Q{bx - w * .4:.1f} {by - w * .6:.1f} {bx:.1f} {by:.1f}Q{bx + w * .4:.1f} {by - w * .6:.1f} {bx + w:.1f} {by:.1f}" fill="none" stroke="{INK2}" stroke-width="1.2" stroke-linecap="round"/>')
    return "".join(o)

# =====================================================================================
# 技术剖面
# =====================================================================================
class T: k = 10.9; x0 = 300; z0 = -160; y0 = 400; flip = False      # 当前这一条的比例和位置；flip 时横轴反过来（向南看，东在左）

BAND_A = (10.9, 300, -160, 356, False)               # 上面一条：横剖面，横轴是 z，北在左
BAND_B = (12.6, 1418, 3.0, 968, True)                # 下面一条：纵剖面，横轴是 x，向南看所以东在左、西在右
NB = NZ                                              # 切口的里沿，横剖面处楼的北边

def use(band): T.k, T.x0, T.z0, T.y0, T.flip = band

def S(h, y=0.0):
    """横坐标 h（横剖面里是 z，纵剖面里是 x）、标高 y → 画面坐标。"""
    return (round(T.x0 + (T.z0 - h if T.flip else h - T.z0) * T.k, 1), round(T.y0 - y * T.k, 1))

def srect(h0, h1, y0, y1, **a):
    (ax, ay), (bx, by) = S(h0, y1), S(h1, y0); x, w = min(ax, bx), abs(bx - ax); return f'<rect x="{x}" y="{ay}" width="{w:.1f}" height="{by - ay:.1f}"{attrs(a)}/>'

def spoly(pts_, **a): return poly([S(z, y) for z, y in pts_], **a)

def sline(a, b, **k): return line(S(*a), S(*b), **k)

def sperson(z, y=0.0, **k): return person_at(*S(z, y), T.k, **k)

def scar(z, y=0.0, flip=False, slope=0.0, **k): return car_at(*S(z, y), T.k, flip=flip != T.flip, slope=-slope if T.flip else slope, **k)

def stree(z, y=0.15, **k): return tree_at(*S(z, y), T.k, **k)

def level_mark(px, y, text):
    """标高符号：小三角加数字，单位米。px 是画面上的横坐标。"""
    py = S(0, y)[1]
    return (line((px - 34, py), (px + 12, py), stroke=INK, stroke_width=1) + f'<path d="M{px - 8} {py - 10}H{px + 8}L{px} {py}Z" fill="{PAPER}" stroke="{INK}" stroke-width="1.1"/>'
            + label(text, (px + 20, py - 3), size=16, cls="nm", anchor="start", ls=0.02, weight=500))

def _tick(e): return line((e[0] - 4, e[1] + 4), (e[0] + 4, e[1] - 4), stroke=INK, stroke_width=1.5)

def hdim(h0, h1, y_px, text, size=15, ext=10):
    """水平尺寸：尺寸线、两端短斜杠和尺寸界线、数字。"""
    p, q = (S(h0)[0], y_px), (S(h1)[0], y_px); o = [line(p, q, stroke=INK, stroke_width=.9)]
    for e in (p, q): o.append(_tick(e)); o.append(line((e[0], e[1] - ext), (e[0], e[1] + 4), stroke=INK, stroke_width=.7))
    if text: o.append(label(text, ((p[0] + q[0]) / 2, y_px - 6), size=size, ls=0.03, weight=500, cls="nm" if text[0].isdigit() and text[-1].isdigit() else "cn"))
    return "".join(o)

def vdim(x_px, y0, y1, text, size=15, ext=10):
    p, q = (x_px, S(0, y0)[1]), (x_px, S(0, y1)[1]); o = [line(p, q, stroke=INK, stroke_width=.9)]
    for e in (p, q): o.append(_tick(e)); o.append(line((e[0] - 4, e[1]), (e[0] + ext, e[1]), stroke=INK, stroke_width=.7))
    if text: o.append(rlabel(text, (x_px - 7, (p[1] + q[1]) / 2 + 5), -90, size=size, ls=0.03, weight=500, cls="nm"))
    return "".join(o)

def gy(z):
    """横剖面处室外地面的标高：人行道和绿地比路面高 0.15 m，绿化缓冲朝切口方向找坡到 0。"""
    road0, road1 = RZ[1] - HALF, RZ[1] + HALF; a, b = SITE[2] + 6, RAMP_ENTRY[0]
    if road0 < z < road1: return 0.18 if abs(z - RZ[1]) < 1.4 else 0.0
    if a <= z <= b: return 0.15 * (b - z) / (b - a)
    return 0.15 if z < a or z > BZ1 else 0.0

def _earth(h0, h1):
    """地面以下：一层碎石垫层，再下面是土。"""
    a, b, c = S(h0, -0.3), S(h1, -0.75), S(h1, -3.4); x, w = min(a[0], b[0]), abs(b[0] - a[0])
    return (f'<rect x="{x}" y="{b[1]}" width="{w:.1f}" height="{c[1] - b[1]:.1f}" fill="url(#earth)"/>'
            f'<rect x="{x}" y="{a[1]}" width="{w:.1f}" height="{b[1] - a[1]:.1f}" fill="url(#gravel)" stroke="{MID}" stroke-width=".7"/>')

def _footing(h): return srect(h - 0.3, h + 0.3, -1.5, -0.3, fill="none", stroke=INK2, stroke_width=1, stroke_dasharray="5 3") + srect(h - 1.1, h + 1.1, -2.0, -1.5, fill="none", stroke=INK2, stroke_width=1, stroke_dasharray="5 3")

# ---------------------------------------------------------------- A-A 横剖面：过入口坡道的中线，向东看
def _cross(rnd):
    """停车楼的横剖面。后面看到的（柱、停着的车、切口的侧墙）用细线；剖到的楼板、梁、栏板实涂；剖到的入口坡道用强调色。"""
    o = []; roof = LEVELS[-1]; ez0, _, ez1, ey1 = RAMP_ENTRY
    o.append(srect(ez0, NB, 0, roof + PARAPET, fill="#f1f1ee", stroke=CTXL, stroke_width=.8))                       # 切口后面，东翼朝西的墙
    for i in range(6):
        y = i * FH; o.append(srect(ez0 + 0.3, NB, y + PARAPET, y + FH - BEAM, fill="#dfdfda"))
        for z in (ez0 + 0.3, ez0 + 7): o.append(srect(z, z + 0.55, y + PARAPET, y + FH - BEAM, fill="#f1f1ee", stroke=CTXL, stroke_width=.7))
        o.append(sline((ez0, y + FH), (NB, y + FH), stroke=CTXL, stroke_width=.8)); o.append(sline((ez0, y + PARAPET), (NB, y + PARAPET), stroke=CTXL, stroke_width=.8))
    for i in range(6):                                                                                             # 楼内后面看到的：柱、停着的车
        y = i * FH
        for z in (AXIS_A, AXIS_B, AXIS_C): o.append(srect(z - .3, z + .3, y, y + FH - BEAM, fill=PAPER, stroke=CTXL, stroke_width=.8))
        for z, kd, fl in ((-68.5, ("sedan", "sedan2", "coupe")[i % 3], True), (-63.5, ("coupe", "sedan", "sedan2")[i % 3], False), (-52.5, ("sedan2", "coupe", "sedan")[i % 3], False)):
            o.append(scar(z, y, kind=kd, fill=CTXL, flip=fl))
    for z, kd, fl in ((-68.5, "wagon", True), (-63.5, "sedan", False), (-52.5, "sedan2", False)): o.append(scar(z, roof, kind=kd, flip=fl))
    for z, fl in ((-70.4, False), (-49.5, True)): o.append(lamp_at(*S(z, roof), T.k, h=3.6, flip=fl))
    o.append(sperson(-58.6, roof, kind="m1")); o.append(sperson(-57, roof, kind="w2", flip=True))
    for i, y in enumerate(LEVELS):                                                                                 # 剖到的：楼板、梁、栏板
        a = ez1 if i == 0 else NB                                                                                  # 二层楼板从坡顶开始
        o.append(srect(a, BZ1, y - SLAB, y, fill=INK))
        for z in (AXIS_A, AXIS_B, AXIS_C):
            if z > a: o.append(srect(z - .15, z + .15, y - BEAM, y, fill=INK))
        for z in ((NB, BZ1 - 0.18) if i else (BZ1 - 0.18,)): o.append(srect(z, z + 0.18, y, y + PARAPET, fill=INK)); o.append(srect(z - 0.07, z + 0.25, y + PARAPET, y + PARAPET + 0.09, fill=INK))
    o.append(srect(BZ1 - 0.18, BZ1, 0, PARAPET, fill=INK)); o.append(srect(BZ1 - 0.25, BZ1 + 0.07, PARAPET, PARAPET + 0.09, fill=INK))
    ym = entry_y(NB); o.append(spoly([(ez0, 0), (NB, ym), (NB, ym - SLAB), (ez0, -SLAB)], fill=ACC)); o.append(spoly([(NB, ym), (ez1, ey1), (ez1, ey1 - SLAB), (NB, ym - SLAB)], fill=ACC))      # 剖到的入口坡道
    o.append(scar(-78, entry_y(-78), slope=RAMP_SLOPE, kind="wagon", flip=True))
    return "".join(o)

def _site_ground(left, right):
    """横剖面的地面：路面、路缘、人行道、中央绿带都剖出来；切口里的坡道下面是填土。"""
    road0, road1 = RZ[1] - HALF, RZ[1] + HALF; sz0 = SITE[2]; ez0 = RAMP_ENTRY[0]
    surf = [(left, 0.15), (road0, 0.15), (road0, 0), (RZ[1] - 1.4, 0), (RZ[1] - 1.4, 0.18), (RZ[1] + 1.4, 0.18), (RZ[1] + 1.4, 0), (road1, 0), (road1, 0.15), (sz0 + 6, 0.15), (ez0, 0),
            (NB, entry_y(NB) - SLAB), (NB, 0), (BZ1, 0), (BZ1, 0.15), (right, 0.15)]
    return (_earth(left, right) + spoly(surf + [(right, -0.3), (left, -0.3)], fill=GREY)
            + srect(RZ[1] - 1.4, RZ[1] + 1.4, 0.18, 0.34, fill=SAGE) + srect(sz0 + 6, ez0 - 0.3, 0.15, 0.32, fill=SAGE) + srect(BZ1 + 0.4, right, 0.15, 0.32, fill=SAGE)
            + "".join(_footing(z) for z in (AXIS_A, AXIS_B, AXIS_C)))

# ---------------------------------------------------------------- B-B 纵剖面：过楼内上行坡道的中线，向南看
def _long(rnd):
    """停车楼的纵剖面。剖到的楼板、梁、栏板实涂，剖到的坡道用强调色；后面看到的是 B 轴的柱和中间一排车位里的车（车尾朝外）。"""
    o = []; roof = LEVELS[-1]; x0, x1 = RAMP_X
    for k in range(6):                                                                                             # 后面看到的
        y = YL[k]
        for x in COL_X: o.append(srect(x - .3, x + .3, y, y + FH - BEAM, fill=PAPER, stroke=CTXL, stroke_width=.8))
        for (xa, xb), (za, zb), _ in row_ranges(k):
            if not (SEC_Z < za < AXIS_B): continue                                                                 # 剖切面南边紧挨着的一排
            for j in range(int((xb - xa) / STALL_W)):
                cx = xa + (j + .5) * STALL_W
                if rnd.random() < .7 and not any(abs(cx - c) < 1.3 for c in COL_X): o.append(car_end_at(*S(cx, y), T.k, fill=CTXL))
        o.append(srect(x0, x1, y + FH, y + FH + PARAPET, fill="none", stroke=CTXL, stroke_width=.8) if k < 5 else "")       # 坡道井南边的栏板
    o.append(srect(x0, x1, roof, roof + PARAPET, fill="#f1f1ee", stroke=CTXL, stroke_width=.8))
    for (xa, xb), (za, zb), _ in row_ranges(6):
        if SEC_Z < za < AXIS_B:
            for j in range(int((xb - xa) / STALL_W)):
                if rnd.random() < .6: o.append(car_end_at(*S(xa + (j + .5) * STALL_W, roof), T.k))
    for x, fl in ((47, False), (68, True), (10.5, True)): o.append(lamp_at(*S(x, roof), T.k, h=3.6, flip=fl != T.flip))
    for x, kd in ((41, "couple"), (11.5, "m1"), (76, "w2")): o.append(sperson(x, roof, kind=kd))
    for k in range(1, 7):                                                                                          # 剖到的：楼板、梁
        y = YL[k]; spans = [(BX0, x0), (x1, BX1)]
        if k == 1: spans = [(BX0, x0), (x1, ENTRY_X[0]), (ENTRY_X[1], BX1)]                                        # 二层在入口坡道上方是洞口
        for a, b in spans: o.append(srect(a, b, y - SLAB, y, fill=INK))
        for x in COL_X:
            if any(a - .01 <= x <= b + .01 for a, b in spans): o.append(srect(x - .15, x + .15, y - BEAM, y, fill=INK))
        for x in (BX0, BX1 - 0.18): o.append(srect(x, x + 0.18, y, y + PARAPET, fill=INK)); o.append(srect(x - 0.07, x + 0.25, y + PARAPET, y + PARAPET + 0.09, fill=INK))
    for x in (BX0, BX1 - 0.18): o.append(srect(x, x + 0.18, 0, PARAPET, fill=INK))
    for k in range(6):                                                                                             # 剖到的楼内坡道，和坡道中间的托梁
        o.append(spoly([(x0, YL[k]), (x1, YL[k + 1]), (x1, YL[k + 1] - SLAB), (x0, YL[k] - SLAB)], fill=ACC))
        xm = COL_X[2]; ym = ramp_y(k, xm); o.append(srect(xm - .15, xm + .15, ym - BEAM, ym - SLAB, fill=INK))
    ye = entry_y(SEC_Z); o.append(srect(ENTRY_X[0], ENTRY_X[1], ye - SLAB, ye, fill=ACC))                         # 入口坡道在这里被横着剖到
    for k, x in ((0, 21), (2, 27.5), (4, 20), (5, 30)): o.append(scar(x, ramp_y(k, x), slope=RAMP_SLOPE, kind="wagon", flip=True))    # 上坡的车，车头朝东
    for k, x, kd in ((1, 11.5, "w3"), (3, 40.6, "m2"), (2, 9.6, "b3"), (4, 11, "shop"), (5, 39.2, "m1"), (0, 40.5, "w1"), (3, 86, "b5")): o.append(sperson(x, YL[k], fill=INK2, kind=kd))
    return "".join(o)

def tech_section():
    o = []; top = []; rnd = random.Random(4)
    sx0, sx1, sz0, sz1 = SITE; roof = LEVELS[-1]; road0, road1 = RZ[1] - HALF, RZ[1] + HALF; rz0, rz1, rh, rfh = RESID; ez0, ey0, ez1, ey1 = RAMP_ENTRY
    alt = 90 - LATITUDE - 23.44; a = math.radians(alt); sh = (roof + PARAPET) / math.tan(a); tip = ez0 - sh            # 冬至正午的太阳高度角、影长、影子的尽头

    # ================= 上面一条：A-A 横剖面，带场地，讲日照和入口坡道 =================
    use(BAND_A); left, right = -160, -27
    g0 = S(left, 0); o.append(f'<rect x="{g0[0]}" y="52" width="{S(right)[0] - g0[0]:.1f}" height="{g0[1] - 52:.1f}" fill="url(#skyl)" opacity=".8"/>')
    o.append(cloud(S(-138)[0], 136, 1.05)); o.append(cloud(S(-106)[0], 100, .7)); o.append(birds(S(-122)[0], 182, 5, 3))
    for i, (z, h, r, kd) in enumerate(((-100.5, 7.2, 2.9, "round"), (-94.6, 6.0, 2.3, "round"), (-89, 6.6, 2.0, "column"), (-39.8, 6.4, 2.6, "round"), (-36.2, 5.2, 2.1, "round"), (-30.5, 6.8, 2.0, "column"))): o.append(stree(z, gy(z), h=h, r=r, kind=kd, tone=i, seed=i))
    o.append(spoly([(tip, 0), (ez0, 0), (ez0, roof + PARAPET)], fill=SAND, fill_opacity=.42))                           # 影子的范围
    far = 37; o.append(line(S(tip, 0), S(tip + far * math.cos(a), far * math.sin(a)), stroke=ACC, stroke_width=1.6, stroke_dasharray="9 5"))
    sun = S(tip + (far + 4) * math.cos(a), (far + 4) * math.sin(a))
    o.append(f'<circle cx="{sun[0]}" cy="{sun[1]}" r="17" fill="{PAPER}" stroke="{ACC}" stroke-width="1.8"/><circle cx="{sun[0]}" cy="{sun[1]}" r="24" fill="none" stroke="{ACC}" stroke-width="5" stroke-dasharray="1.6 7.82"/>')
    o.append(_cross(rnd)); o.append(_site_ground(left, right))
    for z, rr in ((-136, .35), (-128.5, .25), (-118, .45)): c = S(z, -1.9); o.append(f'<circle cx="{c[0]}" cy="{c[1]}" r="{rr * T.k:.1f}" fill="{PAPER}" stroke="{INK}" stroke-width="1.2"/>')    # 路下的管线
    # 对面住宅（剖到）：楼板、外墙、窗、阳台、女儿墙，屋里有人和家具
    o.append(srect(left, rz1, 0.15, rh, fill=PAPER))
    for i in range(int(rh / rfh) + 1): o.append(srect(left, rz1, i * rfh - 0.3 if i else 0.15, i * rfh if i else 0.3, fill=INK))
    o.append(srect(rz1 - 0.3, rz1, 0.15, rh + 0.7, fill=INK)); o.append(srect(rz1 - 0.38, rz1 + 0.08, rh + 0.7, rh + 0.8, fill=INK))
    for i in range(int(rh / rfh)):
        y = i * rfh + (0.3 if not i else 0); o.append(srect(rz1 - 0.3, rz1, y + 0.1, y + 2.4, fill=PAPER, stroke=INK, stroke_width=1)); o.append(sline((rz1 - 0.15, y + 0.1), (rz1 - 0.15, y + 2.4), stroke=INK, stroke_width=.8))
        if i:                                                                                                                 # 阳台：挑板、栏杆、花
            o.append(srect(rz1, rz1 + 1.3, y - 0.18, y, fill=INK)); o.append(sline((rz1 + 1.25, y), (rz1 + 1.25, y + 1.05), stroke=INK, stroke_width=1.3)); o.append(sline((rz1, y + 1.05), (rz1 + 1.3, y + 1.05), stroke=INK, stroke_width=1.1))
            for zz in (0.35, 0.65, 0.95): o.append(sline((rz1 + zz, y), (rz1 + zz, y + 1.05), stroke=INK2, stroke_width=.6))
            o.append(tree_at(*S(rz1 + 0.9, y + 1.05), T.k, r=.42, kind="shrub", tone=i, seed=i))
        o.append(srect(-158.4, -156.6, y + 0.72, y + 0.8, fill=INK2)); o.append(sline((-158.1, y), (-158.1, y + 0.72), stroke=INK2, stroke_width=1)); o.append(sline((-156.9, y), (-156.9, y + 0.72), stroke=INK2, stroke_width=1))   # 桌子
        o.append(sline((-154.2, y + 2.7 if i < 3 else y + 2.6), (-154.2, y + 2.2), stroke=INK2, stroke_width=.8)); c = S(-154.2, y + 2.1); o.append(f'<path d="M{c[0] - 5} {c[1]}L{c[0] - 3} {c[1] - 5}H{c[0] + 3}L{c[0] + 5} {c[1]}Z" fill="{SAND}" stroke="{INK2}" stroke-width=".7"/>')   # 吊灯
    for i, (z, kd) in enumerate(((-155.2, "b3"), (-153, "w3"), (-155.6, "student"), (-157.4, "m1"))): o.append(sperson(z, i * rfh + (0.3 if not i else 0), fill=INK2, kind=kd, flip=bool(i % 2)))
    o.append(sperson(rz1 + 0.6, 2 * rfh, fill=INK2, kind="shop", flip=True))
    # 路上：公交车、小汽车、路灯、行道树、行人
    k = T.k; o.append(car_end_at(*S(-135.8), k, bus=True)); o.append(car_end_at(*S(-131.2), k)); o.append(car_end_at(*S(-120.6), k, fill=MID)); o.append(car_end_at(*S(-116.6), k))
    o.append(lamp_at(*S(road0 - 0.8, 0.15), k, h=8.5)); o.append(lamp_at(*S(road1 + 0.8, 0.15), k, h=8.5, flip=True))
    for z, kd, fl in ((-147.4, "couple", False), (-144.8, "w1", True), (-111.2, "bike2", False), (-105.6, "dog", False), (-97.6, "women5", False), (-42.2, "m2", True)): o.append(sperson(z, gy(z), kind=kd, flip=fl))
    for z in (-126.6, -125.4): o.append(tree_at(*S(z, 0.34), k, r=.5, kind="shrub", seed=int(-z)))
    o.append(stree(road0 - 3.5, h=6.6, r=2.6, tone=2, seed=11)); o.append(stree(road1 + 3.5, h=6.6, r=2.6, tone=0, seed=12))
    for z in (sz0, sz1): o.append(line((S(z)[0], S(0, 27)[1]), (S(z)[0], S(0, -3.4)[1] + 8), stroke=INK, stroke_width=1.4, stroke_dasharray="14 5 2 5"))
    top.append(rlabel("用地红线", (S(sz0)[0] - 7, S(0, 21)[1]), -90, size=14, ls=0.2, fill=INK2, weight=500))
    o.append(sline((sz0, ENV_H), (sz1, ENV_H), stroke=INK2, stroke_width=1.2, stroke_dasharray="7 5")); top.append(label("限高 24 m", (S(sz1 - 1.5)[0], S(0, ENV_H)[1] - 8), size=15, anchor="end", ls=0.05, fill=INK2))
    tp = S(tip, 0); top.append(f'<path d="M{tp[0] + 50} {tp[1]}A50 50 0 0 0 {tp[0] + 50 * math.cos(a):.1f} {tp[1] - 50 * math.sin(a):.1f}" fill="none" stroke="{ACC}" stroke-width="1.3"/>')
    top.append(label(f"{alt:.1f}°", (tp[0] + 58, tp[1] - 12), size=17, cls="nm", fill=ACC_D, anchor="start", weight=600, ls=0.02))
    top.append(label("住宅", S(-155.5, rh + 2.0), size=17, ls=0.2, weight=600)); top.append(label("停车楼", S((NB + BZ1) / 2, roof + 5.2), size=16, ls=0.2, weight=600))
    p = S(-76.5, entry_y(-76.5)); top.append(rlabel(f"入口坡道 {RAMP_SLOPE * 100:.0f}%", (p[0], p[1] - 34), -math.degrees(math.atan(RAMP_SLOPE)), size=15, fill=ACC_D, weight=600, ls=0.04))
    for nm, z in (("A", AXIS_A), ("B", AXIS_B), ("C", AXIS_C)):                                                                # 轴号
        p = S(z, -3.4); top.append(line((p[0], S(0, -0.3)[1]), (p[0], p[1] + 6), stroke=INK2, stroke_width=.8, stroke_dasharray="10 3 2 3") + f'<circle cx="{p[0]}" cy="{p[1] + 17}" r="11" fill="{PAPER}" stroke="{INK}" stroke-width="1.1"/>' + label(nm, (p[0], p[1] + 22), size=14, cls="nm", weight=600, halo=False))
    yd = S(0, -3.4)[1] + 54
    for a0, b0, t in ((rz1, road0, ""), (road0, road1, "和平路 "), (road1, sz0, ""), (sz0, ez0, "绿化缓冲 "), (ez0, BZ1, "停车楼 "), (BZ1, sz1, "")): top.append(hdim(a0, b0, yd, f"{t}{abs(b0 - a0):g} m"))
    top.append(hdim(rz1, ez0, yd + 30, f"住宅到停车楼北立面 {abs(ez0 - rz1):g} m")); top.append(hdim(tip, ez0, yd + 60, f"冬至正午影长 {sh:.1f} m"))
    top.append(marker(3, (tp[0] - 24, tp[1] - 24), r=14)); top.append(marker(1, S(-84.2, 6.6), r=14))
    top.append(label("A-A 横剖面 · 过入口坡道，向东看", (310, 92), size=16, anchor="start", ls=0.16, fill=INK, weight=600))

    # ================= 下面一条：B-B 纵剖面，过楼内上行坡道，讲坡道、层高和柱网 =================
    use(BAND_B); left, right = BX1 + 6, BX0 - 6                                                                    # 向南看：东在左，西在右
    o.append(_earth(left, right)); o.append(srect(left, right, -0.3, 0, fill=GREY)); o.append("".join(_footing(x) for x in COL_X))
    for x, h_, r_, kd in ((BX1 + 4.2, 6.0, 2.2, "round"), (BX0 - 4.4, 5.6, 1.9, "column")): o.append(stree(x, 0, h=h_, r=r_, kind=kd, tone=1, seed=int(x)))
    o.append(_long(rnd))
    o.append(sperson(BX1 + 2.2, 0, kind="dog")); o.append(sperson(BX0 - 2.2, 0, kind="b2"))
    ya = S(0, -3.4)[1]
    for i, x in enumerate(COL_X):                                                                                  # 轴线和轴号：从西往东编号
        px = S(x)[0]; o.append(line((px, S(0, roof + 2.4)[1]), (px, ya + 56), stroke=INK2, stroke_width=.8, stroke_dasharray="12 4 2 4"))
        top.append(f'<circle cx="{px}" cy="{ya + 70}" r="13" fill="{PAPER}" stroke="{INK}" stroke-width="1.2"/>' + label(str(i + 1), (px, ya + 75.5), size=15, cls="nm", weight=600, halo=False))
    top.append(hdim(BX0, COL_X[0], ya + 20, "")); top.append(hdim(COL_X[-1], BX1, ya + 20, ""))
    for a0, b0, wall, anc in ((BX0, COL_X[0], BX0, "start"), (COL_X[-1], BX1, BX1, "end")):                        # 两端轴线到外皮的小尺寸太窄，数字写在外侧
        top.append(label(f"{(b0 - a0) * 1000:.0f}", (S(wall)[0] + (9 if anc == "start" else -9), ya + 14), size=13, cls="nm", weight=500, ls=0.03, anchor=anc))
    for a0, b0 in zip(COL_X, COL_X[1:]): top.append(hdim(a0, b0, ya + 20, f"{(b0 - a0) * 1000:.0f}", size=14))
    top.append(hdim(BX0, BX1, ya + 44, f"{(BX1 - BX0) * 1000:.0f}"))
    xv = S(left)[0] - 16
    for i, y in enumerate([0] + LEVELS[:-1]): top.append(vdim(xv, y, y + FH, f"{FH * 1000:.0f}", size=14)); top.append(label(f"{i + 1}F", S(BX1 - 2.2, y + 1.25), size=14, cls="nm", fill=INK2, ls=0.03))
    top.append(vdim(xv - 32, 0, roof, f"{roof * 1000:.0f}", size=14))
    xl = S(right)[0] + 44
    for y, t in [(0, "±0.000")] + [(v, f"{v:.3f}") for v in LEVELS] + [(roof + PARAPET, f"{roof + PARAPET:.3f}")]: top.append(level_mark(xl, y, t))
    p = S(27.5, ramp_y(1, 27.5)); top.append(rlabel(f"楼内直坡道 {RAMP_SLOPE * 100:.0f}%，长 {RAMP_LEN:g} m", (p[0], p[1] - 9), math.degrees(math.atan(RAMP_SLOPE)), size=15, fill=ACC_D, weight=600, ls=0.04))
    for t, (xa, xb) in (("横向通道", CROSS[0]), ("横向通道", CROSS[1])): top.append(label(t, (S((xa + xb) / 2)[0], S(0, roof + 2.3)[1]), size=14, ls=0.08, fill=INK2))
    top.append(label("坡道井", (S(sum(RAMP_X) / 2)[0], S(0, roof + 2.3)[1]), size=14, ls=0.2, fill=INK2)); top.append(label("屋顶停车", (S(66)[0], S(0, roof + 3.6)[1]), size=16, ls=0.12, weight=600))
    p = S(sum(ENTRY_X) / 2, entry_y(SEC_Z)); top.append(line((p[0], p[1] + 3), (p[0] + 30, p[1] + 26), stroke=INK, stroke_width=.9) + label("入口坡道", (p[0] + 34, p[1] + 32), size=13, anchor="start", ls=0.06))
    top.append(vdim(S(41.6)[0], FH * 4, FH * 5 - SLAB, f"净高 {(FH - SLAB) * 1000:.0f}", size=13, ext=6))
    top.append(marker(2, S(19.5, ramp_y(3, 19.5) + 1.9), r=14))
    top.append(label("B-B 纵剖面 · 过楼内上行坡道，向南看", (310, 628), size=16, anchor="start", ls=0.16, fill=INK, weight=600))
    # 剖切位置示意
    kx, ky, ks = 1352, 560, 1.55; kp = lambda x, z: (round(kx + (x - BX0) * ks, 1), round(ky + (z + 86) * ks, 1))
    out = [(BX0, -86), (NX0, -86), (NX0, NB), (NX1, NB), (NX1, -86), (BX1, -86), (BX1, BZ1), (BX0, BZ1)]
    top.append(poly([kp(*q) for q in out], fill="#f1f1ee", stroke=INK, stroke_width=1) + poly([kp(RAMP_X[0], RAMP_UP[0]), kp(RAMP_X[1], RAMP_UP[0]), kp(RAMP_X[1], RAMP_DN[1]), kp(RAMP_X[0], RAMP_DN[1])], fill=ACC, fill_opacity=.55)
               + poly([kp(ENTRY_X[0], -86), kp(ENTRY_X[1], -86), kp(ENTRY_X[1], RAMP_ENTRY[2]), kp(ENTRY_X[0], RAMP_ENTRY[2])], fill=ACC, fill_opacity=.55))
    for (p0, p1, nm) in ((kp(SEC_X, -92), kp(SEC_X, -40), "A"), (kp(BX0 - 6, SEC_Z), kp(BX1 + 6, SEC_Z), "B")):
        top.append(line(p0, p1, stroke=INK, stroke_width=1.2, stroke_dasharray="9 3 2 3")); top.append(label(nm, (p0[0] - (0 if nm == "A" else 9), p0[1] - (5 if nm == "A" else -5)), size=13, cls="nm", weight=600, halo=False)); top.append(label(nm, (p1[0] + (0 if nm == "A" else 9), p1[1] + (15 if nm == "A" else 5)), size=13, cls="nm", weight=600, halo=False))
    top.append(label("剖切位置", (kx + 65, ky - 22), size=13, fill=INK2, ls=0.14, halo=False))
    info = dict(alt=round(alt, 1), shadow=round(sh, 1), clear=round(tip - rz1, 1), gap=abs(ez0 - rz1), slope=round(RAMP_SLOPE * 100), run=RAMP_LEN)
    return Drawing("sect", dict(base="".join(o), labels="".join(top))), info

def defs():
    """这一类图要用的图案，和用到的配景素材。生成完各张图之后再调用。"""
    return (f'<defs><pattern id="earth" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="14" stroke="{MID}" stroke-width="1"/><circle cx="7" cy="7" r="1" fill="{MID}"/></pattern>'
            f'<pattern id="gravel" width="9" height="7" patternUnits="userSpaceOnUse"><rect width="9" height="7" fill="{PAPER}"/><circle cx="2" cy="2" r="1.1" fill="{MID}"/><circle cx="6.500" cy="5" r=".9" fill="{MID}"/></pattern>'
            f'<pattern id="skyl" width="10" height="9" patternUnits="userSpaceOnUse"><line x1="0" y1=".5" x2="10" y2=".5" stroke="{HAIR}" stroke-width=".8"/></pattern></defs>') + E.defs()
