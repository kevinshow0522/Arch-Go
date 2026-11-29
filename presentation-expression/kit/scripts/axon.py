"""轴测类分析图：体量推演。扁平矢量画法，由体块数据直接生成，不渲染。目前只会画轴对齐的盒子。"""
import math, random
from core import *
from project import *
from layout import *

def scene(step):
    st = STATE[step]; n = st.get("n"); G = []; O = []; TOP = []; shadows = []
    # ----- 地面层 -----
    xs = [-800] + RX + [800]; zs = [-800] + RZ + [800]
    for i in range(len(xs) - 1):
        for j in range(len(zs) - 1):
            x0 = xs[i] + (HALF if i else 0); x1 = xs[i + 1] - (HALF if i < len(xs) - 2 else 0)
            z0 = zs[j] + (HALF if j else 0); z1 = zs[j + 1] - (HALF if j < len(zs) - 2 else 0)
            G.append(gpoly(rect(x0, x1, z0, z1), fill=BLOCK))
            G.append(gpoly(rect(x0 + 6, x1 - 6, z0 + 6, z1 - 6), fill="none", stroke=HAIR, stroke_width=0.8))      # 人行道内沿
    for r in (RZ[1], RZ[2]):                                   # 东西向道路：中央绿带 + 车道线
        for a, b in ((-340, RX[1] - 26), (RX[1] + 26, RX[2] - 26), (RX[2] + 26, 340)):
            G.append(gpoly(rect(a, b, r - 1.3, r + 1.3), fill=SAGE_L, stroke=SAGE, stroke_width=0.6))
            for off in (-9, 9): G.append(line(pr(a, r + off), pr(b, r + off), stroke=HAIR, stroke_width=1, stroke_dasharray="14 12"))
    for r in (RX[1], RX[2]):
        for a, b in ((-340, RZ[1] - 26), (RZ[1] + 26, RZ[2] - 26), (RZ[2] + 26, 340)):
            G.append(gpoly(rect(r - 1.3, r + 1.3, a, b), fill=SAGE_L, stroke=SAGE, stroke_width=0.6))
            for off in (-9, 9): G.append(line(pr(r + off, a), pr(r + off, b), stroke=HAIR, stroke_width=1, stroke_dasharray="14 12"))
    for cx in (RX[1], RX[2]):                                  # 路口斑马线
        for cz in (RZ[1], RZ[2]):
            for k in range(-7, 8):
                t = k * 2.1
                G.append(gpoly(rect(cx + t - .55, cx + t + .55, cz - 24, cz - 19), fill="#d2d0c6")); G.append(gpoly(rect(cx + t - .55, cx + t + .55, cz + 19, cz + 24), fill="#d2d0c6"))
                G.append(gpoly(rect(cx - 24, cx - 19, cz + t - .55, cz + t + .55), fill="#d2d0c6")); G.append(gpoly(rect(cx + 19, cx + 24, cz + t - .55, cz + t + .55), fill="#d2d0c6"))
    sx0, sx1, sz0, sz1 = SITE
    G.append(gpoly(rect(sx0, sx1, sz0, sz1), fill=SITEF))
    # 车行口（各步都在）：路缘开口 + 进场车道
    G.append(gpoly(rect(GATE_X - 4.5, GATE_X + 4.5, RZ[1] + HALF, sz0), fill=PAVE))
    if st.get("buf"):                                          # 北侧绿化缓冲：草地 + 步道
        G.append(gpoly(rect(sx0 + 2, sx1 - 2, sz0 + 2, n), fill=SAGE_L))
        G.append(gpoly(rect(BX0, BX1, -92, n), fill=SAGE, opacity=0.75))
        G.append(line(pr(sx0 + 4, -97.5), pr(GATE_X - 7, -97.5), stroke=PAPER, stroke_width=2.2 * S * 0.5, stroke_linecap="round"))
        G.append(line(pr(GATE_X + 7, -97.5), pr(sx1 - 4, -97.5), stroke=PAPER, stroke_width=2.2 * S * 0.5, stroke_linecap="round"))
        G.append(gpoly(rect(GATE_X - 4.5, GATE_X + 4.5, sz0, n), fill=PAVE))
    if st.get("vol"):                                          # 西侧小广场铺装
        G.append(gpoly(rect(sx0 + 3, BX0 - 3, -92, BZ1), fill=PAVE))
        for z in range(-88, BZ1, 4): G.append(line(pr(sx0 + 3, z), pr(BX0 - 3, z), stroke=PAPER, stroke_width=1))
    # ----- 影子（合成一条路径，深浅一致） -----
    for c in CTX: shadows.append(shadow_d(c[0], c[1], c[2], c[3], c[4]))
    trees = [(x, z, 2.3) for x, z in STREET_TREES]
    if st.get("buf"):
        for x in range(BX0 + 4, BX1 - 2, 8):
            if not (st.get("notch") and NX0 - 3 < x < NX1 + 3): trees.append((x, -89, 2.0))
        for x in range(sx0 + 8, sx1 - 4, 11):
            if abs(x - GATE_X) > 9: trees.append((x, -100.5, 2.4))
    if st.get("vol"):
        for x, z in ((-11, -84), (-3, -78), (-11, -70), (-3, -62), (-11, -54)): trees.append((x, z, 2.2))
        for x in range(12, 90, 12): trees.append((x, -39.5, 2.2))
    for x, z, r in trees:
        k = 8; c = [(x + SH[0] * 4.6 + r * .9 * math.cos(i * 2 * math.pi / k), z + SH[1] * 4.6 + r * .9 * math.sin(i * 2 * math.pi / k)) for i in range(k)]
        shadows.append("M" + "L".join(f"{p[0]} {p[1]}" for p in [pr(a, b, 0.01) for a, b in c]) + "Z")
    if st.get("vol"):
        if st.get("notch"):
            for b in ((BX0, NX0, n, NZ), (NX1, BX1, n, NZ), (BX0, BX1, NZ, BZ1)): shadows.append(shadow_d(*b, HB))
        else: shadows.append(shadow_d(BX0, BX1, n, BZ1, HB))
    G.append(f'<path d="{"".join(shadows)}" fill="#4a554e" fill-opacity=".2" style="mix-blend-mode:multiply"/>')
    # 红线、车行口符号、路名
    G.append(gpoly(rect(sx0, sx1, sz0, sz1), fill="none", stroke=INK, stroke_width=1.8, stroke_dasharray="16 5 2 5"))
    g = pr(GATE_X, sz0 - 1.5); G.append(f'<path d="M{g[0] - 9} {g[1] + 9}L{g[0]} {g[1] - 7}L{g[0] + 9} {g[1] + 9}Z" fill="{ACC}" transform="rotate(205 {g[0]} {g[1]})"/>')
    G.append(gtext("和平路", 12, RZ[1] - 5.0, "W", size=4.6)); G.append(gtext("城东大道", RX[2] + 5.0, -70, "N", size=4.6))
    # ----- 三维物体 -----
    for c in CTX: O.append(box(c[0], c[1], c[2], c[3], 0, c[4], T_CTX))
    for i, (x, z, r) in enumerate(trees): O.append(tree(x, z, r, tone=i))
    for x, z, al in ((-70, -133, "x"), (-28, -130, "x"), (96, -130, "x"), (-48, -120, "x"), (8, -117, "x"), (84, -121, "x"),
                     (121, -84, "z"), (124, -30, "z"), (121, 10, "z"), (133, -96, "z"), (136, -20, "z"), (133, 40, "z"), (121, -170, "z"), (134, -190, "z")):
        O.append(car(x, z, al))
    for x, z in ((30, -112), (33, -111.2), (70, -111.5), (96, -112.5), (-8, -111.6), (108, -60), (107.2, -57), (106.5, -100)): O.append(person(x, z))
    T = T_NEW if st.get("new") else T_BLD
    if st.get("vol"):
        def roof(xa, xb, za, zb):
            def f():
                o = []; ins = 1.2
                o.append(gpoly(rect(xa + ins, xb - ins, za + ins, zb - ins), HB, fill="none", stroke=T["line"], stroke_width=0.7, stroke_opacity=0.55))
                return "".join(o)
            return f
        def stalls(xa, xb, zc):                              # 屋顶停车位线
            o = []
            x = xa
            while x <= xb + 0.01:
                o.append(line(pr(x, zc - 5, HB), pr(x, zc + 5, HB), stroke=T["line"], stroke_width=0.7, stroke_opacity=0.45)); x += 2.6
            o.append(line(pr(xa, zc, HB), pr(xb, zc, HB), stroke=T["line"], stroke_width=0.7, stroke_opacity=0.45)); return "".join(o)
        if st.get("notch"):
            O.append(box(BX0, BX1, NZ, BZ1, 0, HB, T, hide=("topN", "vNE", "vNW", "botN"), floors=(FH, 6),
                         top_extra=lambda: roof(BX0, BX1, n, BZ1)() + stalls(CROSS[1][1] + 2, BX1 - 5, -66) + stalls(BX0 + 14, BX1 - 5, -54)
                         + gpoly(rect(RAMP_X[0], RAMP_X[1], RAMP_UP[0], RAMP_DN[1]), HB, fill="#ecaa9b", stroke=ACC_D, stroke_width=1) + line(pr(RAMP_X[0], RAMP_UP[1], HB), pr(RAMP_X[1], RAMP_UP[1], HB), stroke=ACC_D, stroke_width=.8),      # 屋顶的坡道井
                         extra=lambda: line(pr(NX0, NZ, HB), pr(NX1, NZ, HB), stroke=T["line"], stroke_width=T["inn"]) + line(pr(NX0, NZ, 0), pr(NX1, NZ, 0), stroke=T["line"], stroke_width=T["sil"])))
            O.append(box(BX0, NX0, n, NZ, 0, HB, T, hide=("topS",), floors=(FH, 6), top_extra=lambda: stalls(BX0 + 14, NX0 - 4, -79)))
            O.append(box(NX1, BX1, n, NZ, 0, HB, T, hide=("topS", "vSE"), floors=(FH, 6), top_extra=lambda: stalls(NX1 + 4, BX1 - 5, -79)))
        else:
            zc = [n + 9, (n + BZ1) / 2 + 2, BZ1 - 8]
            O.append(box(BX0, BX1, n, BZ1, 0, HB, T, floors=(FH, 6), top_extra=lambda: roof(BX0, BX1, n, BZ1)() + "".join(stalls(BX0 + 14, BX1 - 5, z) for z in zc)))
        O.append(box(*STAIR, HB, HB + 2.8, dict(T, be=T["e"], bn=T["n"])))          # 楼梯间
        for x, z in ((27.5, -62), (35.3, -62), (48.3, -62), (66.5, -62), (74.3, -62), (30.1, -50), (53.5, -50), (69.1, -50), (79.5, -50)):
            if st.get("notch") and RAMP_X[0] - 2 < x < RAMP_X[1] + 2 and z < AXIS_B: continue                  # 定了方案以后，坡道井上不停车
            O.append(car(x, z + (2.6 if step < 4 else 0), "z", y=HB))
        for x, z in (((11, -66), (12.2, -65.2), (60, -57)) if st.get("notch") else ((18, -70), (19.2, -69.2), (60, -57))): O.append(person(x, z, HB))
        for x, z in ((-7, -74), (-6, -73), (-9, -60), (0, -50), (40, -36.5)): O.append(person(x, z))
    if st.get("buf"):
        for x, z in ((16, -97.5), (17.2, -97.2), (30, -97.8), (72, -97.4), (73, -98), (84, -97.6), (-8, -97.4)): O.append(person(x, z))
    if st.get("notch"):                                       # 坡道 + 上坡的车
        rx0, rx1 = ENTRY_X; rh = RAMP_SLOPE * (NZ - n)                         # 切口里这一段坡道升多高
        def ramp():
            o = [poly([pr(rx0, n, 0), pr(rx1, n, 0), pr(rx1, NZ, rh), pr(rx0, NZ, rh)], fill="#ecaa9b", stroke=ACC_D, stroke_width=1.2),
                 poly([pr(rx1, n, 0), pr(rx1, NZ, 0), pr(rx1, NZ, rh)], fill="#de8f7d", stroke=ACC_D, stroke_width=1.2)]
            for z in (-83, -79.5, -76):
                t = (z - n) / (NZ - n) * rh
                o.append(f'<polyline points="{pts([pr(GATE_X - 1.6, z - 1.2, t - .14), pr(GATE_X, z, t), pr(GATE_X + 1.6, z - 1.2, t - .14)])}" fill="none" stroke="{ACC_D}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>')
            return "".join(o)
        O.append(Obj(rx0, rx1, n, NZ, 0, rh, ramp))
        for z in (-112, -99.5): O.append(car(GATE_X - 1.9, z, "z"))
        O.append(car(GATE_X + 1.9, -95, "z"))
    else:
        O.append(car(GATE_X - 1.9, -112, "z"))
    # ----- 叠在最上面的：范围盒子、拿掉的部分、箭头、尺寸、徽章、编号 -----
    ex0, ex1, ez0, ez1 = sx0 + 6, sx1 - 6, sz0 + 6, sz1 - 6
    def edges(x0, x1, z0, z1, y0, y1, **a):
        vis = [((x0, z0, y1), (x1, z0, y1)), ((x1, z0, y1), (x1, z1, y1)), ((x1, z1, y1), (x0, z1, y1)), ((x0, z1, y1), (x0, z0, y1)),
               ((x1, z0, y0), (x1, z0, y1)), ((x0, z0, y0), (x0, z0, y1)), ((x1, z1, y0), (x1, z1, y1)), ((x0, z0, y0), (x1, z0, y0)), ((x1, z0, y0), (x1, z1, y0))]
        return "".join(line(pr(*p), pr(*q), **a) for p, q in vis)
    def faces(x0, x1, z0, z1, y0, y1, fills):
        return (poly([pr(x0, z0, y0), pr(x1, z0, y0), pr(x1, z0, y1), pr(x0, z0, y1)], **fills[2]) + poly([pr(x1, z0, y0), pr(x1, z1, y0), pr(x1, z1, y1), pr(x1, z0, y1)], **fills[1]) +
                poly([pr(x0, z0, y1), pr(x1, z0, y1), pr(x1, z1, y1), pr(x0, z1, y1)], **fills[0]))
    mk = []
    if step == 1:
        G.append(gpoly(rect(ex0, ex1, ez0, ez1), fill="none", stroke=INK2, stroke_width=1.1, stroke_dasharray="5 5"))
        TOP.append(faces(ex0, ex1, ez0, ez1, 0, ENV_H, [dict(fill=SAND, fill_opacity=.30), dict(fill=SAND, fill_opacity=.42), dict(fill=SAND, fill_opacity=.56)]))
        hid = [((ex0, ez1, 0), (ex0, ez1, ENV_H)), ((ex0, ez1, 0), (ex1, ez1, 0)), ((ex0, ez1, 0), (ex0, ez0, 0))]
        TOP.append("".join(line(pr(*p), pr(*q), stroke=INK2, stroke_width=0.9, stroke_dasharray="2 5") for p, q in hid))
        TOP.append(edges(ex0, ex1, ez0, ez1, 0, ENV_H, stroke=INK, stroke_width=1.5, stroke_dasharray="9 6", stroke_linecap="round"))
        d, m = dim(pr(ex1, ez1, 0), pr(ex1, ez1, ENV_H), "24 m", off=(-22, 0)); TOP.append(d + label("24 m", (m[0] - 14, m[1] + 6), size=22, anchor="end", cls="nm", ls=0.02))
        d, m = dim(pr(sx1, sz0 + 14), pr(ex1, sz0 + 14), "6 m"); TOP.append(d + label("6 m", (m[0] - 4, m[1] - 14), size=20, cls="nm", ls=0.02))
        d, m = dim(pr(sx0 + 30, sz0), pr(sx0 + 30, ez0), "6 m"); TOP.append(d + label("6 m", (m[0] + 34, m[1] + 4), size=20, cls="nm", ls=0.02))
        mk = [pr(sx0 + 44, sz0 + 3), pr(ex0 + 40, ez0, ENV_H)]
    if step == 2:
        TOP.append(edges(ex0, ex1, ez0, ez1, 0, ENV_H, stroke=INK2, stroke_width=1.1, stroke_dasharray="3 7", stroke_linecap="round"))
        TOP.append(badge("P", pr(58, -70, HB), (pr(58, -70, HB)[0], pr(58, -70, HB)[1] - 190), text="600 个车位"))
        d, m = dim(pr(BX1, BZ1, 0), pr(BX1, BZ1, HB), "", off=(-22, 0)); TOP.append(d + label("19.8 m", (m[0] - 14, m[1] + 6), size=22, anchor="end", cls="nm", ls=0.02))
        d, m = dim(pr(BX1, BZ1, HB), pr(BX1, BZ1, ENV_H), "", off=(-22, 0), fill=INK2); TOP.append(d + label("余 4.2 m", (m[0] - 14, m[1] + 6), size=18, anchor="end", fill=INK2, ls=0.02))
        mk = [pr(BX1, -64, FH * 3.5), (m[0] + 34, m[1] - 2)]
    if step == 3:
        hz = dict(fill="url(#hz)")
        TOP.append(faces(BX0, BX1, -92, -86, 0, HB, [hz, hz, dict(fill=ACC, fill_opacity=.07)]) + edges(BX0, BX1, -92, -86, 0, HB, stroke=ACC, stroke_width=1.7, stroke_dasharray="8 5", stroke_linecap="round"))
        for x in (26, 68): TOP.append(garrow(x, -98, -84.5, HB))
        d, m = dim(pr(BX1 + 5, -92), pr(BX1 + 5, -86), ""); TOP.append(d + label("6 m", (m[0] - 30, m[1] + 16), size=20, cls="nm", ls=0.02))
        mk = [pr(68, -99, HB), pr(20, -89, 6.5)]
    if step == 4:
        hz = dict(fill="url(#hz)")
        TOP.append(edges(NX0, NX1, n, NZ, 0, HB, stroke=ACC, stroke_width=1.7, stroke_dasharray="8 5", stroke_linecap="round"))
        TOP.append(poly([pr(NX0, n, HB), pr(NX1, n, HB), pr(NX1, NZ, HB), pr(NX0, NZ, HB)], **hz))
        # 车行流线：实线带白边（车行），从和平路转进车行口、上坡道
        path = [pr(GATE_X - 34, -121.5), pr(GATE_X - 9, -121.5), pr(GATE_X - 1.9, -115), pr(GATE_X - 1.9, -88)]
        dpath = f"M{path[0][0]} {path[0][1]}L{path[1][0]} {path[1][1]}Q{pr(GATE_X - 1.9, -121.5)[0]} {pr(GATE_X - 1.9, -121.5)[1]} {path[2][0]} {path[2][1]}L{path[3][0]} {path[3][1]}"
        TOP.append(f'<path d="{dpath}" fill="none" stroke="{PAPER}" stroke-width="8" stroke-linecap="round"/><path d="{dpath}" fill="none" stroke="{TEAL}" stroke-width="4" stroke-linecap="round" marker-end="url(#ah)"/>')
        TOP.append(badge("car", pr(GATE_X, -79, 2.2), (pr(GATE_X, -79, 2.2)[0] - 150, pr(GATE_X, -79, 2.2)[1] - 345), ring=TEAL, text="车进门就上坡"))
        mk = [pr(GATE_X - 6, -84, 0.5), pr(NX0 + 5, n, HB)]
    TOP.append(label("车行口", (g[0] + 70, g[1] + 4), size=18, fill=ACC_D, ls=0.1))
    TOP.append(label("居住区", pr(74, -168, 12), size=22, ls=0.3, fill=INK2))
    for i, p in enumerate(mk): TOP.append(marker(i + 1, p))
    body = "".join(G) + "".join(o.draw() for o in order(O)) + "".join(TOP)
    return f'<symbol id="s{step}" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid slice"><rect width="{W}" height="{H}" fill="{PAPER}"/>{body}<rect width="{W}" height="{H}" fill="url(#vig)"/></symbol>'

DEFS = (f'<defs><pattern id="hz" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(40)"><rect width="9" height="9" fill="{ACC}" fill-opacity=".07"/><line x1="0" y1="0" x2="0" y2="9" stroke="{ACC}" stroke-width="1.5" stroke-opacity=".7"/></pattern>'
        f'<radialGradient id="vig" cx=".5" cy=".5" r=".7"><stop offset=".5" stop-color="{PAPER}" stop-opacity="0"/><stop offset="1" stop-color="{PAPER}" stop-opacity="1"/></radialGradient>'
        f'<marker id="ah" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="{TEAL}"/></marker></defs>')
