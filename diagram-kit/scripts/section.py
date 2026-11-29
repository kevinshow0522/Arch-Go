"""剖面类分析图：技术剖面和剖透视。

技术剖面：剖到的结构实涂，后面看到的用细线；有轴线、毫米尺寸链和标高；树、人、车、路灯作配景。
          分上下两条：上面是场地剖面，下面是放大的建筑剖面。
剖透视：  剖到的结构用浓的实色，楼内按一点透视画成淡色和细线，人用对比色的剪影，天空用细线。"""
import math, random
from core import *
from project import *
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
class T: k = 10.9; x0 = 300; z0 = -160; y0 = 400      # 当前这一条的比例和位置：每米像素数；z=z0 落在 x0；地面的纵坐标

BAND_A = (10.9, 300, -160, 372)                       # 上面一条：场地剖面
BAND_B = (19.0, 590, -92, 960)                        # 下面一条：放大的建筑剖面
NB = -72                                             # 剖切处建筑的北边（切口的里沿）
FULL = {FH * 2, FH * 4, FH * 6}                      # 这几层的楼板在剖切处是完整的，其余几层被坡道的洞口断开
AXES = (("A", NB + 0.5), ("B", -59), ("C", BZ1 - 0.5))   # 轴线：轴号和位置

def use(band): T.k, T.x0, T.z0, T.y0 = band

def S(z, y=0.0): return (round(T.x0 + (z - T.z0) * T.k, 1), round(T.y0 - y * T.k, 1))

def srect(z0, z1, y0, y1, **a):
    (ax, ay), (bx, by) = S(z0, y1), S(z1, y0); return f'<rect x="{ax}" y="{ay}" width="{bx - ax:.1f}" height="{by - ay:.1f}"{attrs(a)}/>'

def spoly(pts_, **a): return poly([S(z, y) for z, y in pts_], **a)

def sline(a, b, **k): return line(S(*a), S(*b), **k)

def sperson(z, y=0.0, **k): return person_at(*S(z, y), T.k, **k)

def scar(z, y=0.0, **k): return car_at(*S(z, y), T.k, **k)

def stree(z, y=0.15, **k): return tree_at(*S(z, y), T.k, **k)

def level_mark(z, y, text):
    """标高符号：小三角加数字，单位米。"""
    px, py = S(z, y)
    return (line((px - 34, py), (px + 12, py), stroke=INK, stroke_width=1) + f'<path d="M{px - 8} {py - 10}H{px + 8}L{px} {py}Z" fill="{PAPER}" stroke="{INK}" stroke-width="1.1"/>'
            + label(text, (px + 20, py - 3), size=16, cls="nm", anchor="start", ls=0.02, weight=500))

def _tick(e): return line((e[0] - 4, e[1] + 4), (e[0] + 4, e[1] - 4), stroke=INK, stroke_width=1.5)

def hdim(z0, z1, y_px, text, size=15, ext=10):
    """水平尺寸：尺寸线、两端短斜杠和尺寸界线、数字。"""
    p, q = (S(z0)[0], y_px), (S(z1)[0], y_px); o = [line(p, q, stroke=INK, stroke_width=.9)]
    for e in (p, q): o.append(_tick(e)); o.append(line((e[0], e[1] - ext), (e[0], e[1] + 4), stroke=INK, stroke_width=.7))
    if text: o.append(label(text, ((p[0] + q[0]) / 2, y_px - 6), size=size, ls=0.03, weight=500, cls="nm" if text[0].isdigit() and text[-1].isdigit() else "cn"))
    return "".join(o)

def vdim(x_px, y0, y1, text, size=15, ext=10):
    p, q = (x_px, S(0, y0)[1]), (x_px, S(0, y1)[1]); o = [line(p, q, stroke=INK, stroke_width=.9)]
    for e in (p, q): o.append(_tick(e)); o.append(line((e[0] - 4, e[1]), (e[0] + ext, e[1]), stroke=INK, stroke_width=.7))
    if text: o.append(rlabel(text, (x_px - 7, (p[1] + q[1]) / 2 + 5), -90, size=size, ls=0.03, weight=500, cls="nm"))
    return "".join(o)

def ramp_poly(r, t=None):
    z0, y0, z1, y1 = r; t = SLAB if t is None else t; return [(z0, y0), (z1, y1), (z1, y1 - t), (z0, y0 - t)]

def gy(z):
    """室外地面的标高：人行道和绿地比路面高 0.15 m，绿化缓冲朝切口方向找坡到 0。"""
    road0, road1 = RZ[1] - HALF, RZ[1] + HALF; a, b = SITE[2] + 6, RAMP_ENTRY[0]
    if road0 < z < road1: return 0.18 if abs(z - RZ[1]) < 1.4 else 0.0
    if a <= z <= b: return 0.15 * (b - z) / (b - a)
    return 0.15 if z < a or z > BZ1 else 0.0

def _ground(left, right, detail):
    """剖到的地面：面层实涂，下面一层碎石垫层，再下面是土；路面、路缘、人行道、中央绿带都剖出来。"""
    road0, road1 = RZ[1] - HALF, RZ[1] + HALF; sz0 = SITE[2]; ez0, _, ez1, ey1 = RAMP_ENTRY; ym = (NB - ez0) / (ez1 - ez0) * ey1
    surf = [(left, 0.15), (road0, 0.15), (road0, 0), (RZ[1] - 1.4, 0), (RZ[1] - 1.4, 0.18), (RZ[1] + 1.4, 0.18), (RZ[1] + 1.4, 0), (road1, 0), (road1, 0.15), (sz0 + 6, 0.15), (ez0, 0),
            (NB, ym - SLAB), (NB, 0), (BZ1, 0), (BZ1, 0.15), (right, 0.15)]          # 入口坡道在切口里是填土起坡
    a, b = S(left, -0.3), S(right, -0.75); c = S(right, -3.4)
    o = [f'<rect x="{a[0]}" y="{b[1]}" width="{b[0] - a[0]:.1f}" height="{c[1] - b[1]:.1f}" fill="url(#earth)"/>',
         f'<rect x="{a[0]}" y="{a[1]}" width="{b[0] - a[0]:.1f}" height="{b[1] - a[1]:.1f}" fill="url(#gravel)" stroke="{MID}" stroke-width=".7"/>',
         spoly(surf + [(right, -0.3), (left, -0.3)], fill=GREY),
         srect(RZ[1] - 1.4, RZ[1] + 1.4, 0.18, 0.34, fill=SAGE), srect(sz0 + 6, ez0 - 0.3, 0.15, 0.32, fill=SAGE), srect(BZ1 + 0.4, right, 0.15, 0.32, fill=SAGE)]
    for _, z in AXES:                                                                  # 柱下独立基础：柱在剖切面后面，没有剖到，画虚线
        o.append(srect(z - 0.3, z + 0.3, -1.5, -0.3, fill="none", stroke=INK2, stroke_width=1, stroke_dasharray="5 3")); o.append(srect(z - 1.1, z + 1.1, -2.0, -1.5, fill="none", stroke=INK2, stroke_width=1, stroke_dasharray="5 3"))
    return "".join(o)

def _building(detail, rnd):
    """停车楼：后面看到的用细线，剖到的楼板、边梁、栏板实涂，剖到的坡道用强调色。detail=True 时加上灯、管线、格栅、车挡等细部。"""
    o = []; roof = LEVELS[-1]; ez0, ey0, ez1, ey1 = RAMP_ENTRY; lw = 1 if detail else .8
    # 切口后面，东翼朝西的立面：每层一条栏板、一条敞开的带
    o.append(srect(ez0, NB, 0, roof + PARAPET, fill="#f1f1ee", stroke=CTXL, stroke_width=lw))
    for i in range(6):
        y = i * FH; o.append(srect(ez0 + 0.3, NB, y + PARAPET, y + FH - SLAB, fill="#dfdfda"))
        for z in (ez0 + 0.3, ez0 + 7):
            o.append(srect(z, z + 0.55, y + PARAPET, y + FH - SLAB, fill="#f1f1ee", stroke=CTXL, stroke_width=.7))
        o.append(sline((ez0, y + FH), (NB, y + FH), stroke=CTXL, stroke_width=lw)); o.append(sline((ez0, y + PARAPET), (NB, y + PARAPET), stroke=CTXL, stroke_width=.8))
        if detail and i > 1: o.append(label(f"{i + 1}F", S((ez0 + NB) / 2, y + 0.38), size=13, cls="nm", fill=CTXL, ls=0.08, halo=False))      # 一、二层的字会被坡道的标注挡住，不写
    # 楼内后面看到的：柱、梁底线、灯、喷淋管
    for i in range(6):
        y = i * FH; c = y + FH - SLAB
        for _, z in AXES: o.append(srect(z - .3, z + .3, y, c, fill=PAPER, stroke=CTXL, stroke_width=lw))
        if detail:
            for _, z in AXES: o.append(srect(z - .3, z + .3, y, y + 1.0, fill="none", stroke=ACC, stroke_width=1.1, stroke_opacity=.55)); o.append(label(f"{i + 1}", S(z, y + 1.55), size=11, cls="nm", fill=CTXL, halo=False, weight=600))
            o.append(sline((NB + 0.9, c - 0.42), (BZ1 - 0.9, c - 0.42), stroke=CTXL, stroke_width=1.1))                       # 喷淋主管和喷头
            for z in range(-70, -47, 3): o.append(sline((z, c - 0.42), (z, c - 0.55), stroke=CTXL, stroke_width=1.1))
            for z in (-67.5, -62.5, -55.5, -50.2): o.append(srect(z - .5, z + .5, c - 0.16, c - 0.06, fill=SAND, stroke=INK2, stroke_width=.6))   # 灯
    for y in LEVELS:                                                                   # 剖切处被坡道洞口断开的几层：洞口后面楼板还在，没有剖到，画细线
        if y in FULL: continue
        a0, a1 = (NB, ez1) if y == LEVELS[0] else (RAMPS_CUT[0][0], RAMPS_CUT[0][2])
        o.append(srect(a0, a1, y - SLAB, y, fill="#f1f1ee", stroke=CTXL, stroke_width=lw))
        if y == LEVELS[0]:                                                             # 二层北边：入口坡道从这里进楼，剖切处没有边梁和栏板，后面的画细线
            o.append(srect(NB, NB + 0.3, y - 0.75, y, fill="#f1f1ee", stroke=CTXL, stroke_width=lw)); o.append(srect(NB, NB + 0.18, y, y + PARAPET, fill="#f1f1ee", stroke=CTXL, stroke_width=lw))
    for r in RAMPS_BEYOND: o.append(spoly(ramp_poly(r), fill="none", stroke=INK2, stroke_width=1.1 if detail else .9, stroke_dasharray="7 4" if detail else "4 3"))
    # 停着的车和车挡
    kinds = ("sedan", "sedan2", "coupe", "sedan", "sedan2", "coupe")
    for i in range(6):
        z = -52.6 if i % 2 == 0 else -64.6; o.append(scar(z, i * FH, kind=kinds[i], fill=CTXL, flip=bool(i % 2)))
        if detail: zz = z + (2.5 if not i % 2 else -2.5); o.append(spoly([(zz - .12, i * FH), (zz - .06, i * FH + .13), (zz + .06, i * FH + .13), (zz + .12, i * FH)], fill=INK2))
    # 屋顶：车、灯杆、面层
    o.append(scar(-64.2, roof, kind="wagon")); o.append(scar(-52.4, roof, kind="sedan", flip=True))
    for z, fl in ((-68.5, False), (-49.5, True)): o.append(lamp_at(*S(z, roof), T.k, h=3.6, flip=fl))
    # 剖到的：楼板、边梁、栏板和压顶
    for y in LEVELS:
        if y in FULL: o.append(srect(NB, BZ1, y - SLAB, y, fill=INK))
        elif y == LEVELS[0]: o.append(srect(ez1, BZ1, y - SLAB, y, fill=INK))
        else: o.append(srect(NB, RAMPS_CUT[0][0], y - SLAB, y, fill=INK)); o.append(srect(RAMPS_CUT[0][2], BZ1, y - SLAB, y, fill=INK))
        north = y != LEVELS[0]                                                         # 二层北边是坡道进楼的洞口
        for z in ((NB, BZ1 - 0.3) if north else (BZ1 - 0.3,)): o.append(srect(z, z + 0.3, y - 0.75, y, fill=INK))                # 边梁
        for z in ((NB, BZ1 - 0.18) if north else (BZ1 - 0.18,)): o.append(srect(z, z + 0.18, y, y + PARAPET, fill=INK)); o.append(srect(z - 0.07, z + 0.25, y + PARAPET, y + PARAPET + 0.09, fill=INK))   # 栏板和压顶
    o.append(srect(BZ1 - 0.18, BZ1, 0, PARAPET, fill=INK)); o.append(srect(BZ1 - 0.25, BZ1 + 0.07, PARAPET, PARAPET + 0.09, fill=INK))
    if detail:
        zs = BZ1 + 0.55                                                                                                            # 南立面的金属格栅：竖龙骨、横片、每层的支架
        o.append(sline((zs, 0.6), (zs, roof + PARAPET + 0.3), stroke=INK, stroke_width=1.3))
        y = 0.8
        while y < roof + PARAPET + 0.2: o.append(sline((zs - 0.14, y + 0.1), (zs + 0.14, y), stroke=INK2, stroke_width=1)); y += 0.42
        for y in [PARAPET] + [v + PARAPET for v in LEVELS]: o.append(sline((BZ1, y), (zs, y), stroke=INK, stroke_width=1.2))
    # 剖到的坡道
    ym = (NB - ez0) / (ez1 - ez0) * ey1
    o.append(spoly([(ez0, 0), (NB, ym), (NB, ym - SLAB), (ez0, -SLAB)], fill=ACC)); o.append(spoly([(NB, ym), (ez1, ey1), (ez1, ey1 - SLAB), (NB, ym - SLAB)], fill=ACC))
    for r in RAMPS_CUT: o.append(spoly(ramp_poly(r), fill=ACC))
    if detail:                                                                                                                     # 坡道面上的防滑条
        for r in [RAMP_ENTRY] + RAMPS_CUT:
            z0, y0, z1, y1 = r; n = int((z1 - z0) / 0.7)
            for j in range(1, n): z = z0 + j * 0.7; y = y0 + (z - z0) / (z1 - z0) * (y1 - y0); o.append(sline((z, y), (z + 0.02, y + 0.09), stroke=ACC_D, stroke_width=1))
    o.append(scar(-79, (-79 - ez0) / (ez1 - ez0) * ey1, slope=ey1 / (ez1 - ez0), kind="wagon", flip=True)); r = RAMPS_CUT[0]; o.append(scar(-60, r[1] + (-60 - r[0]) / (r[2] - r[0]) * FH, slope=FH / (r[2] - r[0]), kind="sedan2", flip=True))
    o.append(sperson(-68, roof, kind="m1")); o.append(sperson(-57.4, roof, kind="couple"))
    return "".join(o)

def tech_section():
    o = []; top = []; rnd = random.Random(4)
    sx0, sx1, sz0, sz1 = SITE; roof = LEVELS[-1]; road0, road1 = RZ[1] - HALF, RZ[1] + HALF; rz0, rz1, rh, rfh = RESID; ez0, ey0, ez1, ey1 = RAMP_ENTRY
    alt = 90 - LATITUDE - 23.44; a = math.radians(alt); sh = (roof + PARAPET) / math.tan(a); tip = ez0 - sh            # 冬至正午的太阳高度角、影长、影子的尽头
    s1 = ey1 / (ez1 - ez0) * 100; s2 = FH / (RAMPS_CUT[0][2] - RAMPS_CUT[0][0]) * 100

    # ================= 上面一条：场地剖面，讲日照和对面住宅 =================
    use(BAND_A); left, right = -160, -27
    g0 = S(left, 0); o.append(f'<rect x="{g0[0]}" y="60" width="{S(right)[0] - g0[0]:.1f}" height="{g0[1] - 60:.1f}" fill="url(#skyl)" opacity=".8"/>')
    o.append(cloud(S(-138)[0], 150, 1.05)); o.append(cloud(S(-106)[0], 112, .7)); o.append(birds(S(-122)[0], 196, 5, 3))
    for i, (z, h, r, kd) in enumerate(((-100.5, 7.2, 2.9, "round"), (-94.6, 6.0, 2.3, "round"), (-89, 6.6, 2.0, "column"), (-39.8, 6.4, 2.6, "round"), (-36.2, 5.2, 2.1, "round"), (-30.5, 6.8, 2.0, "column"))): o.append(stree(z, gy(z), h=h, r=r, kind=kd, tone=i, seed=i))
    o.append(spoly([(tip, 0), (ez0, 0), (ez0, roof + PARAPET)], fill=SAND, fill_opacity=.42))                           # 影子的范围
    far = 37; o.append(line(S(tip, 0), S(tip + far * math.cos(a), far * math.sin(a)), stroke=ACC, stroke_width=1.6, stroke_dasharray="9 5"))
    sun = S(tip + (far + 4) * math.cos(a), (far + 4) * math.sin(a))
    o.append(f'<circle cx="{sun[0]}" cy="{sun[1]}" r="17" fill="{PAPER}" stroke="{ACC}" stroke-width="1.8"/><circle cx="{sun[0]}" cy="{sun[1]}" r="24" fill="none" stroke="{ACC}" stroke-width="5" stroke-dasharray="1.6 7.82"/>')
    o.append(_building(False, rnd)); o.append(_ground(left, right, False))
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
    top.append(label("住宅", S(-155.5, rh + 2.0), size=17, ls=0.2, weight=600)); top.append(label("停车楼", S((NB + BZ1) / 2, roof + 2.2), size=16, ls=0.2, weight=600))
    yd = S(0, -3.4)[1] + 26
    for a0, b0, t in ((rz1, road0, ""), (road0, road1, "和平路 "), (road1, sz0, ""), (sz0, ez0, "绿化缓冲 "), (ez0, BZ1, "停车楼 "), (BZ1, sz1, "")): top.append(hdim(a0, b0, yd, f"{t}{abs(b0 - a0):g} m"))
    top.append(hdim(rz1, ez0, yd + 32, f"住宅到停车楼北立面 {abs(ez0 - rz1):g} m")); top.append(hdim(tip, ez0, yd + 64, f"冬至正午影长 {sh:.1f} m"))
    top.append(marker(3, (tp[0] - 24, tp[1] - 24), r=14))
    top.append(label("场地剖面", (310, S(0, 23.5)[1]), size=16, anchor="start", ls=0.3, fill=INK2, weight=600))

    # ================= 下面一条：放大的建筑剖面，讲坡道、层高和标高 =================
    use(BAND_B); left, right = BAND_B[2], -41
    q0, q1 = S(left, roof + 7), S(right, -3.5)
    clip = f'<clipPath id="secb"><rect x="{q0[0]}" y="{q0[1]}" width="{q1[0] - q0[0]:.1f}" height="{q1[1] - q0[1]:.1f}"/></clipPath>'
    b = [stree(-89.6, gy(-89.6), h=6.6, r=2.0, kind="column", tone=1, seed=3), _building(True, rnd), _ground(left - 4, right + 4, True)]
    b.append(sperson(-90.4, gy(-90.4), kind="dog")); b.append(sperson(-44.2, 0.15, kind="w2")); b.append(sperson(-43.2, 0.15, kind="b2", flip=True))
    for i, z, kd in ((1, -50.2, "m2"), (2, -70.9, "b5"), (3, -57.5, "w3"), (4, -47.1, "shop"), (5, -61.5, "m1")): b.append(sperson(z, i * FH, fill=INK2, kind=kd, flip=bool(i % 2)))
    for nm, z in AXES: b.append(line((S(z)[0], S(0, roof + 2.6)[1]), (S(z)[0], S(0, -3.5)[1]), stroke=INK2, stroke_width=.8, stroke_dasharray="12 4 2 4"))
    o.append(clip + f'<g clip-path="url(#secb)">{"".join(b)}</g>')
    ya = S(0, -3.5)[1]
    for nm, z in AXES:                                                                                                          # 轴号
        x = S(z)[0]; top.append(line((x, ya), (x, ya + 58), stroke=INK2, stroke_width=.8, stroke_dasharray="12 4 2 4"))
        top.append(f'<circle cx="{x}" cy="{ya + 72}" r="14" fill="{PAPER}" stroke="{INK}" stroke-width="1.2"/>' + label(nm, (x, ya + 78), size=16, cls="nm", weight=600, halo=False))
    top.append(hdim(ez0, AXES[0][1], ya + 22, f"{(AXES[0][1] - ez0) * 1000:.0f}")); top.append(hdim(AXES[0][1], AXES[1][1], ya + 22, f"{(AXES[1][1] - AXES[0][1]) * 1000:.0f}")); top.append(hdim(AXES[1][1], AXES[2][1], ya + 22, f"{(AXES[2][1] - AXES[1][1]) * 1000:.0f}"))
    top.append(hdim(AXES[2][1], BZ1, ya + 22, "")); top.append(label(f"{(BZ1 - AXES[2][1]) * 1000:.0f}", (S(BZ1)[0] + 20, ya + 16), size=15, cls="nm", ls=0.03, weight=500))
    top.append(hdim(ez0, BZ1, ya + 46, f"{(BZ1 - ez0) * 1000:.0f}"))
    xv = S(left)[0] - 14
    for i, y in enumerate([0] + LEVELS[:-1]): top.append(vdim(xv, y, y + FH, f"{FH * 1000:.0f}")); top.append(label(f"{i + 1}F", S(BZ1 - 2.4, y + 1.3), size=15, cls="nm", fill=INK2, ls=0.03))
    top.append(vdim(xv - 34, 0, roof, f"{roof * 1000:.0f}"))
    for y, t in [(0, "±0.000")] + [(v, f"{v:.3f}") for v in LEVELS] + [(roof + PARAPET, f"{roof + PARAPET:.3f}")]: top.append(level_mark(right + 2.6, y, t))
    top.append(label("屋顶停车", S(-59, roof + 2.6), size=17, ls=0.12, weight=600)); top.append(label("切口（露天）", S((ez0 + NB) / 2, roof + 2.2), size=15, ls=0.1, fill=INK2))
    p = S(-80.5, 0.75); top.append(rlabel(f"入口坡道 {s1:.1f}%", (p[0], p[1] - 44), -math.degrees(math.atan(s1 / 100)), size=16, fill=ACC_D, weight=600, ls=0.04))
    r = RAMPS_CUT[1]; p = S(-56, r[1] + (-56 - r[0]) / (r[2] - r[0]) * FH); top.append(rlabel(f"直坡道 {s2:.0f}%", (p[0], p[1] - 12), -math.degrees(math.atan(s2 / 100)), size=16, fill=ACC_D, weight=600, ls=0.04))
    top.append(vdim(S(-56.3)[0], 0, FH - SLAB, f"净高 {(FH - SLAB) * 1000:.0f}", size=14, ext=6))
    c = S(BZ1 + 0.55, 10.6); top.append(line(c, (c[0] + 30, c[1] - 22), stroke=INK, stroke_width=.9) + label("金属格栅", (c[0] + 34, c[1] - 24), size=14, anchor="start", ls=0.06))
    top.append(marker(1, S(-83.6, 4.7), r=14)); r = RAMPS_CUT[0]; top.append(marker(2, S(-66.2, r[1] + 2.15), r=14))
    top.append(label("建筑剖面（放大）", (310, S(0, roof + 2.2)[1]), size=16, anchor="start", ls=0.3, fill=INK2, weight=600))
    sb = S(left - 13.6, -5.2); top.append(f'<g transform="translate({sb[0]},{sb[1]})"><rect width="{5 * T.k:.1f}" height="5" fill="{INK}"/><rect x="{5 * T.k:.1f}" width="{5 * T.k:.1f}" height="5" fill="{PAPER}" stroke="{INK}" stroke-width="1"/>'
               + "".join(f'<text x="{i * 5 * T.k:.1f}" y="-7" font-size="14" fill="{INK}" text-anchor="middle" class="nm">{t}</text>' for i, t in enumerate(("0", "5", "10 m"))) + "</g>")
    info = dict(alt=round(alt, 1), shadow=round(sh, 1), clear=round(tip - rz1, 1), gap=abs(ez0 - rz1), s1=round(s1, 1), s2=round(s2, 1), run1=ez1 - ez0, run2=RAMPS_CUT[0][2] - RAMPS_CUT[0][0])
    return wrap("sect", "".join(o) + "".join(top), "", vig="vigp"), info

def defs():
    """这一类图要用的图案，和用到的配景素材。生成完各张图之后再调用。"""
    return (f'<defs><pattern id="earth" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="14" stroke="{MID}" stroke-width="1"/><circle cx="7" cy="7" r="1" fill="{MID}"/></pattern>'
            f'<pattern id="gravel" width="9" height="7" patternUnits="userSpaceOnUse"><rect width="9" height="7" fill="{PAPER}"/><circle cx="2" cy="2" r="1.1" fill="{MID}"/><circle cx="6.500" cy="5" r=".9" fill="{MID}"/></pattern>'
            f'<pattern id="skyl" width="10" height="9" patternUnits="userSpaceOnUse"><line x1="0" y1=".5" x2="10" y2=".5" stroke="{HAIR}" stroke-width=".8"/></pattern></defs>') + E.defs()
