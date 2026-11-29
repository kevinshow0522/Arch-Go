"""功能分区和流线平面。
上面一张首层平面：色块讲分区，三种线型讲车进、车出、人行。
下面三张标准层小图，底图完全相同，每张只画一种流线（同底多联）。
楼内布置取自 layout.py，和总平面、剖面、剖透视是同一套。"""
import math, random
from core import *
from project import *
from layout import *
from siteplan import blob
from maps import arrowhead, nmark, _unit

BN = RAMP_ENTRY[0]                                                    # 北立面
K1 = 10.5; FX0, FY0 = 215, 104; XW, XE, ZN, ZS = -22, 104, -114.5, -41   # 首层平面：每米像素数、画框左上角、画到哪里为止
FX1, FY1 = FX0 + (XE - XW) * K1, FY0 + (ZS - ZN) * K1
PM = Plan(XW + (W / 2 - FX0) / K1, ZN + (H / 2 - FY0) / K1, W / K1)
K2 = 4.2; SY = 924; SX = (223, 760, 1297)                             # 三张小图：每米像素数、北立面的纵坐标、各自西墙的横坐标
Z_STALL, Z_EV, Z_RAMP, Z_CORE, STALL_LN = "#e4ddcc", "#d1e2e4", "#f5c8bd", "#efe4c4", "#b9b2a2"
OUTLINE = [(BX0, BN), (NX0, BN), (NX0, NZ), (NX1, NZ), (NX1, BN), (BX1, BN), (BX1, BZ1), (BX0, BZ1)]
AXES = (AXIS_N, AXIS_A, AXIS_B, AXIS_C)


def _pd(px, r):
    """折线转成带圆角的路径。"""
    if len(px) < 3 or r <= 0: return "M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in px)
    def toward(p, q, dist):
        L = math.hypot(q[0] - p[0], q[1] - p[1]) or 1; t = min(dist, L / 2) / L; return (p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t)
    d = f"M{px[0][0]:.1f} {px[0][1]:.1f}"
    for i in range(1, len(px) - 1):
        a = toward(px[i], px[i - 1], r); b = toward(px[i], px[i + 1], r); d += f"L{a[0]:.1f} {a[1]:.1f}Q{px[i][0]:.1f} {px[i][1]:.1f} {b[0]:.1f} {b[1]:.1f}"
    return d + f"L{px[-1][0]:.1f} {px[-1][1]:.1f}"

def flow(P, xz, color, w=6.5, kind="solid", r=13, head=(17, 15), chev=True, tail=True):
    """一条流线。kind：solid 实线（进）、dash 虚线（出）、dots 点线（人行）。白边垫底，头部是带缺口的箭头，起点一个小圆环。"""
    px = [P.p(*q) for q in xz]; (u, _) = _unit(px[-2], px[-1]); hl, hw = head or (0, 0)
    d = _pd(px[:-1] + [(px[-1][0] - u[0] * hl * .6, px[-1][1] - u[1] * hl * .6)], r); cap = "round" if kind == "dots" else "butt"
    dash = {"solid": "", "dash": f' stroke-dasharray="{w * 1.9:.1f} {w * 1.1:.1f}"', "dots": f' stroke-dasharray="0.1 {w * 1.9:.1f}"'}[kind]
    o = [f'<path d="{d}" fill="none" stroke="{PAPER}" stroke-width="{w + 4.5}" stroke-linejoin="round" stroke-linecap="{cap}"/>',
         f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{w}" stroke-linejoin="round" stroke-linecap="{cap}"{dash}/>']
    if chev and kind == "solid":                                       # 实线色带里的方向小尖角
        for a, b in zip(px, px[1:]):
            (v, L) = _unit(a, b); t = 40
            while t < L - 34:
                c = (a[0] + v[0] * t, a[1] + v[1] * t); ang = math.degrees(math.atan2(v[1], v[0]))
                o.append(f'<path d="M-2.600 {-w * .27:.1f}L1 0L-2.600 {w * .27:.1f}" fill="none" stroke="{PAPER}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" transform="translate({c[0]:.1f},{c[1]:.1f}) rotate({ang:.1f})"/>'); t += 56
    if tail: o.append(f'<circle cx="{px[0][0]}" cy="{px[0][1]}" r="{w * .78:.1f}" fill="{PAPER}" stroke="{color}" stroke-width="{max(1.6, w * .34):.1f}"/>')
    if head: o.append(arrowhead(px[-1], u, hl, hw, fill=color))
    return "".join(o)


def floor(P, k, detail, rnd=None, clear=()):
    """第 k 层的平面底图（0 是首层）。detail 为真时画车位线、柱、车、楼梯的细部；为假时只画色块，给小图用。clear 是不放车的范围，留给文字。"""
    o = [P.poly(OUTLINE, fill="#ffffff")]; x0, x1 = RAMP_X
    for (xa, xb), (z0, z1), hd in row_ranges(k):
        n = int((xb - xa) / STALL_W); xb = xa + n * STALL_W; ev = k == 0 and z1 <= AXIS_A and xb < NX0            # 首层西北一排是充电车位
        o.append(P.rect(xa, xb, z0, z1, fill=Z_EV if ev else Z_STALL))
        if not detail: continue
        for j in range(n + 1): o.append(P.line((xa + j * STALL_W, z0), (xa + j * STALL_W, z1), stroke=STALL_LN, stroke_width=.9))
        zc = z0 if hd == "N" else z1; o.append(P.line((xa, zc), (xb, zc), stroke=STALL_LN, stroke_width=.9))
        for j in range(n):
            cx, cz = xa + (j + .5) * STALL_W, (z0 + z1) / 2
            if any(abs(cx - xl) < 1.25 and z0 - .4 < zl < z1 + .4 for xl in COL_X for zl in AXES) or any(a <= cx <= b and c <= cz <= d for a, b, c, d in clear): continue
            if rnd.random() < .76: o.append(pcar(P, cx, cz, "z", fill=rnd.choice(["#ffffff", "#f6f3ec", "#e6eaea", "#efe5d8", "#ffffff"])))
    # 楼内坡道：上行在北，下行在南
    o.append(P.rect(x0, x1, RAMP_UP[0], RAMP_DN[1], fill=Z_RAMP, stroke=ACC_D, stroke_width=1.2 if detail else .9))
    o.append(P.line((x0, RAMP_UP[1]), (x1, RAMP_UP[1]), stroke=ACC_D, stroke_width=.9))
    if detail:
        for x in (19, 24.5, 30): o.append(_chev(P, x, sum(RAMP_UP) / 2, 0)); o.append(_chev(P, x + 3, sum(RAMP_DN) / 2, 180))
    if k == 0:                                                          # 入口坡道：切口里的一段在地面上，进楼以后在头顶，用虚线
        xa, xb = ENTRY_X
        o.append(P.rect(xa, xb, NZ, RAMP_ENTRY[2], fill=Z_RAMP, fill_opacity=.45, stroke=ACC_D, stroke_width=1, stroke_dasharray="5 4"))
        o.append(P.rect(xa, xb, BN, NZ, fill=Z_RAMP, stroke=ACC_D, stroke_width=1.2))
        o.append(P.line(((xa + xb) / 2, BN), ((xa + xb) / 2, RAMP_ENTRY[2]), stroke=PAPER, stroke_width=1.4, stroke_dasharray="7 5"))
    # 交通核：楼梯和两部电梯
    sa, sb, sc, sd = STAIR; o.append(P.rect(sa, sb, sc, sd, fill=Z_CORE, stroke=INK, stroke_width=1.5 if detail else 1))
    if detail:
        xm = sa + 4.4; z = sc + .6
        while z < sd - .5: o.append(P.line((sa + .5, z), (xm, z), stroke=INK2, stroke_width=.7)); z += .62
        o.append(P.line((sa + .5 + (xm - sa - .5) / 2, sc + .6), (sa + .5 + (xm - sa - .5) / 2, sd - .6), stroke=INK2, stroke_width=.7)); o.append(P.line((xm, sc), (xm, sd), stroke=INK, stroke_width=1))
        for za, zb in ((sc + .7, sc + 3.5), (sd - 3.5, sd - .7)):
            o.append(P.rect(xm + .6, sb - .6, za, zb, fill="#ffffff", stroke=INK, stroke_width=.9)); o.append(P.line((xm + .6, za), (sb - .6, zb), stroke=INK2, stroke_width=.7)); o.append(P.line((sb - .6, za), (xm + .6, zb), stroke=INK2, stroke_width=.7))
        for xl in COL_X:                                               # 柱
            for zl in AXES:
                if zl == AXIS_N and NX0 < xl < NX1: continue
                o.append(P.rect(xl - .32, xl + .32, zl - .32, zl + .32, fill=INK))
    # 外墙：首层在切口的南沿和西侧人行入口开口
    pts_ = OUTLINE + [OUTLINE[0]]; lw = 2.5 if detail else 1.5
    for a, b in zip(pts_, pts_[1:]):
        if k == 0 and a[1] == NZ and b[1] == NZ: o.append(P.line(a, b, stroke=INK2, stroke_width=.9, stroke_dasharray="5 4")); continue
        if k == 0 and a[0] == BX0 and b[0] == BX0: o.append(P.line((BX0, BZ1), (BX0, -64), stroke=INK, stroke_width=lw, stroke_linecap="square")); o.append(P.line((BX0, -68), (BX0, BN), stroke=INK, stroke_width=lw, stroke_linecap="square")); continue
        o.append(P.line(a, b, stroke=INK, stroke_width=lw, stroke_linecap="square"))
    return "".join(o)

def _chev(P, x, z, deg, col=None, s=1.0):
    p = P.p(x, z); return f'<path d="M{-6 * s:.1f} {-5 * s:.1f}L0 0L{-6 * s:.1f} {5 * s:.1f}" fill="none" stroke="{col or ACC_D}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" transform="translate({p[0]},{p[1]}) rotate({deg})"/>'


def _ground(P, rnd):
    """首层平面的场地：路、人行道、绿化缓冲、西侧小广场、树。"""
    sx0, sx1, sz0, sz1 = SITE; rn1 = RZ[1] + HALF; g0, g1 = GATE_X - 4.5, GATE_X + 4.5; o = []
    o.append(P.rect(XW - 5, XE + 5, ZN - 5, rn1, fill=ROAD)); o.append(P.rect(XW - 5, XE + 5, rn1, ZS + 5, fill=WALKC))
    o.append(P.rect(sx0, sx1, sz0, ZS + 5, fill=PAVE2))
    for x in range(int(sx0) + 3, int(BX0) - 1, 3): o.append(P.line((x, BN - .6), (x, ZS + 5), stroke="#f6f2e9", stroke_width=1))        # 西侧小广场的铺装分格
    z = BN + 2.4
    while z < ZS + 5: o.append(P.line((sx0, z), (BX0 - 1, z), stroke="#f6f2e9", stroke_width=1)); z += 3
    for a, b, c, d in ((sx0, g0, sz0, BN - .6), (g1, sx1, sz0, BN - .6), (BX1 + 3.5, sx1, BN - .6, ZS + 5), (BX0 - 1, BX1 + 3.5, BZ1 + 3, ZS + 5)): o.append(P.rect(a, b, c, d, fill=LAWN))
    for a, b in ((sx0 + 5, g0 - 3), (g1 + 3, sx1 - 5)): o.append(P.rect(a, b, -98.4, -96.6, fill=WALKC, rx=4))                           # 绿带里的小路
    o.append(P.rect(g0, g1, rn1, BN, fill=ROAD)); o.append(P.rect(NX0, NX1, BN - .6, NZ, fill=ROAD))
    o.append(P.line((GATE_X, rn1 + 1), (GATE_X, BN), stroke="#f7f4ec", stroke_width=1.3, stroke_dasharray="9 7"))
    trees = [(x, -105.6, 2.5) for x in range(-16, 104, 14) if abs(x - GATE_X) > 8]
    trees += [(x, -101.2, 2.7) for x in range(int(sx0) + 7, int(sx1) - 3, 11) if abs(x - GATE_X) > 9] + [(x + 5.5, -90.8, 2.5) for x in range(int(sx0) + 7, int(sx1) - 8, 11) if abs(x + 5.5 - GATE_X) > 13 and not 12 < x + 5.5 < 34]      # 留一块空地写字
    trees += [(95.6, z, 2.2) for z in range(-80, -40, 8)] + [(x, -40.4, 2.5) for x in range(2, 90, 9)]
    o.append('<g filter="url(#leaf)" opacity=".95">' + "".join(blob(P, x, z, r * 1.3, rnd, i) for i, (x, z, r) in enumerate(trees)) + "</g>")
    for x, z in ((-8, -106.2), (30, -106.5), (33, -106), (70, -106.4), (96, -106.6), (16, -97.5), (17.4, -97.2), (72, -97.4), (73.2, -98), (-9, -74), (-7.8, -73), (-12, -58), (-3, -50), (-5, -64.5)): o.append(P.circle(x, z, P.m(.42), fill=INK))
    for x, z in ((-12, -113), (22, -113), (84, -112.6)): o.append(pcar(P, x, z, "x"))
    return "".join(o)


def _north_scale(x, y, bar_m):
    """画框右边的指北针和比例尺。"""
    b = bar_m * K1; o = [f'<g transform="translate({x},{y})"><g transform="translate(24,0)"><circle r="22" fill="{PAPER}" stroke="{INK}" stroke-width="1.3"/><path d="M0 -17L7 10L0 5L-7 10Z" fill="{INK}"/></g>'
                         f'<text x="58" y="6" font-size="16" font-weight="600" fill="{INK}" class="nm">N</text>']
    o.append(f'<g transform="translate(2,74)"><rect x="0" y="-5" width="{b / 2:.1f}" height="5" fill="{INK}"/><rect x="0" y="-5" width="{b:.1f}" height="5" fill="none" stroke="{INK}" stroke-width="1"/>')
    for i, t in enumerate(("0", f"{bar_m // 2}", f"{bar_m} m")): o.append(f'<text x="{b * i / 2:.1f}" y="-13" font-size="15" fill="{INK}" text-anchor="{"start" if i == 0 else "middle" if i == 1 else "end"}" class="nm">{t}</text>')
    return "".join(o) + "</g></g>"


def flow_scene():
    rnd = random.Random(11); P = PM; sx0, sx1, sz0, sz1 = SITE; o = []; top = []
    clip = f'<clipPath id="fpc"><rect x="{FX0}" y="{FY0}" width="{FX1 - FX0:.0f}" height="{FY1 - FY0:.0f}" rx="8"/></clipPath>'
    # ---- 首层平面 ----
    g = [_ground(P, rnd), floor(P, 0, True, rnd, clear=((19, 30, -82, -77), (44, 60, -55, -50)))]
    g.append(P.rect(sx0, sx1, sz0, ZS + 9, fill="none", stroke=ACC, stroke_width=1.8, stroke_dasharray="16 6 2 6"))
    g.append(label("充电车位", P.p(24.5, -78.9), size=15, fill=INK, weight=600, ls=0.12)); g.append(label("普通车位", P.p(52, -51.9), size=15, fill=INK2, weight=600, ls=0.12))
    g.append(label("和平路", (P.p(-13, 0)[0], P.p(0, -110.4)[1]), size=16, fill="#f4f1ea", ls=0.5, halo=False)); g.append(label("绿化缓冲 17 m", P.p(23, -90.4), size=15, fill="#4a554e", ls=0.14, weight=600, halo=False))
    g.append(rlabel("人行广场", P.p(-12.6, -47), -90, size=15, fill="#9a968a", ls=0.3, halo=False))
    car, ped = TEAL, ACC
    # 车进：从和平路右转进门，一路上入口坡道去二层，一路贴着坡道西侧进首层，逆时针绕行
    g.append(flow(P, [(XW - 2, -112.6), (52.2, -112.6), (52.2, -70.5)], car, tail=False))
    g.append(flow(P, [(52.2, -96), (47.2, -89.5), (47.2, -74), (11.5, -74), (11.5, -58), (86, -58), (86, -74), (67.5, -74)], car, tail=False))
    g.append(flow(P, [(11.5, -70.6), (13.4, -68.5), (33.5, -68.5)], car, w=5, head=(14, 12), tail=False, r=8))               # 上楼内坡道
    # 车出：首层从坡道东侧出，二层以上从入口坡道下来，出门右转
    g.append(flow(P, [(33.5, -63.5), (14.5, -63.5)], car, w=5, kind="dash", head=(14, 12), tail=False))                        # 楼内坡道下来
    g.append(flow(P, [(55.8, -70.5), (55.8, -95.6)], car, kind="dash", head=None, tail=False))
    g.append(flow(P, [(66, -74), (60.8, -74), (60.8, -89.5), (55.8, -96), (55.8, -112.6), (XE + 2, -112.6)], car, kind="dash", tail=False))
    # 人行：从西侧小广场进楼，到西南角的交通核；停好车的人沿南车道走到交通核
    g.append(flow(P, [(XW - 2, -66), (8.3, -66), (8.3, -55.6)], ped, w=4.6, kind="dots", head=(13, 11), tail=False))
    g.append(flow(P, [(-9, -105), (-9, -67.2)], ped, w=4.6, kind="dots", head=None, tail=False))
    g.append(flow(P, [(80, -55.9), (16.6, -55.9)], ped, w=4.6, kind="dots", head=(13, 11), tail=False))
    g.append(tri(P, GATE_X, sz0 - 3.2, 180, ACC, 12)); g.append(tri(P, BX0 - 2.6, -66, 90, INK, 10))
    for n, p, a in ((1, (40.5, -107), (51.4, -104.5)), (2, (54, -67.4), None), (3, (26, -66), None), (4, (1.6, -44.2), (8.6, -48.4)), (5, (-6.2, -60.4), (2.2, -65.4))):
        g.append(nmark(n, P.p(*p), P.p(*a) if a else None))
    o.append(clip + f'<g clip-path="url(#fpc)">{"".join(g)}</g>' + f'<rect x="{FX0}" y="{FY0}" width="{FX1 - FX0:.0f}" height="{FY1 - FY0:.0f}" rx="8" fill="none" stroke="#cfd3cf" stroke-width="1.2"/>')
    top.append(label("首层平面 · 分区和进出流线", (FX0 + 2, FY0 - 14), size=16, anchor="start", fill=INK2, ls=0.14, halo=False))
    top.append(_north_scale(FX1 + 30, FY0 + 34, 20))
    # ---- 标准层：同一个底，每张一种流线 ----
    # 标准层上切口是空的，北车道在那里断开，所以两个圈都只绕坡道井，人从东翼走南车道
    loop_up = [(29, -68.5), (40.5, -68.5), (40.5, -58), (11.5, -58), (11.5, -68.5), (24, -68.5)]
    loop_dn = [(22, -63.5), (11.5, -63.5), (11.5, -74), (40.5, -74), (40.5, -63.5), (30.5, -63.5)]
    walks = ([(86, -79.5), (86, -56.4), (16.4, -56.4)], [(30, -74), (11.5, -74), (11.5, -56.2)])
    far = round(sum(abs(b[0] - a[0]) + abs(b[1] - a[1]) for a, b in zip(walks[0], walks[0][1:])) / 5) * 5
    caps = (("标准层 · 车上行", "绕坡道井南半圈，回到西端接着上坡"), ("标准层 · 车下行", "绕坡道井北半圈，接着下坡"), ("标准层 · 人行", f"沿车道走到西南角的交通核，最远约 {far} m"))
    for i, x0 in enumerate(SX):
        Q = Plan(BX0 + (W / 2 - x0) / K2, BN + (H / 2 - SY) / K2, W / K2); s = [floor(Q, 3, False)]
        if i == 0: s.append(flow(Q, loop_up, car, w=4.2, r=7, head=(12, 10.5), chev=False))
        if i == 1: s.append(flow(Q, loop_dn, car, w=4.2, r=7, kind="dash", head=(12, 10.5)))
        if i == 2:
            for wk in walks: s.append(flow(Q, wk, ped, w=3.6, r=7, kind="dots", head=(11, 9.5)))
        o.append("".join(s))
        top.append(label(caps[i][0], (x0, SY - 16), size=15.5, anchor="start", weight=600, ls=0.1, halo=False)); top.append(label(caps[i][1], (x0, SY + (BZ1 - BN) * K2 + 25), size=14.5, anchor="start", fill=INK2, ls=0.06, weight=400, halo=False))
    ev = int((NX0 - 2.5 - BX0 - 2.5) / STALL_W)
    return wrap("flow", "".join(o), "".join(top), vig="vigp"), dict(n1=stall_count(0), ev=ev, far=far)
