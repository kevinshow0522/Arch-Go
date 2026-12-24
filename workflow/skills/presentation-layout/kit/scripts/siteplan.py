"""总平面：满铺淡彩底。路浅灰、人行道米色、周边建筑米色带屋顶细节和柔影，主体建筑最白、轮廓最重，树冠成团带纹理。"""
import math, random
from core import *
from project import *
from layout import *

KS = (0.40, -0.36)

def blob(P, x, z, r, rnd, tone):
    """成团的树冠：一个底圆加一圈小圆，左下角提亮。"""
    c = P.p(x, z); R = P.m(r); a0 = rnd.uniform(0, 6.28); o = [f'<circle cx="{c[0]}" cy="{c[1]}" r="{R * .8:.1f}"/>']
    for k in range(6):
        a = a0 + k * 1.047 + rnd.uniform(-.25, .25); d = R * rnd.uniform(.5, .62)
        o.append(f'<circle cx="{c[0] + d * math.cos(a):.1f}" cy="{c[1] + d * math.sin(a):.1f}" r="{R * rnd.uniform(.42, .56):.1f}"/>')
    return f'<g fill="url(#cn{tone % 3})">{"".join(o)}</g>'

def shadow_s(P, x0, x1, z0, z1, h):
    c = rect(x0, x1, z0, z1); ps = hull(c + [(x + KS[0] * h, z + KS[1] * h) for x, z in c]); return "M" + "L".join(f"{a} {b}" for a, b in [P.p(x, z) for x, z in ps]) + "Z"

def circ(P, x, z, r):
    c = P.p(x, z); rr = P.m(r); return f"M{c[0] - rr:.1f} {c[1]}a{rr:.1f} {rr:.1f} 0 1 0 {2 * rr:.1f} 0a{rr:.1f} {rr:.1f} 0 1 0 {-2 * rr:.1f} 0Z"

def plan_scene():
    P = Plan(30, -84, 252); rnd = random.Random(5); o = [f'<rect width="{W}" height="{H}" fill="{ROAD}"/>']; sh = []
    sx0, sx1, sz0, sz1 = SITE; n = -86; xs = [-800] + RX + [800]; zs = [-800] + RZ + [800]
    ctx = [c for c in CTX if P.inside((c[0] + c[1]) / 2, (c[2] + c[3]) / 2, 260)]
    # 街区：人行道一圈米色，里面是地块
    for i in range(len(xs) - 1):
        for j in range(len(zs) - 1):
            x0 = xs[i] + (HALF if i else 0); x1 = xs[i + 1] - (HALF if i < len(xs) - 2 else 0); z0 = zs[j] + (HALF if j else 0); z1 = zs[j + 1] - (HALF if j < len(zs) - 2 else 0)
            o.append(P.rect(x0, x1, z0, z1, fill=WALKC, stroke="#f6f2e9", stroke_width=1.4)); o.append(P.rect(x0 + 6, x1 - 6, z0 + 6, z1 - 6, fill=LOT))
    # 路面：中央绿带、白色车道线、斑马线、停止线
    seg = lambda c: ((-800, c[0] - 26), (c[0] + 26, c[1] - 26), (c[1] + 26, c[2] - 26), (c[2] + 26, c[3] - 26), (c[3] + 26, 800))
    for r in RZ:
        for a, b in seg(RX):
            o.append(P.rect(a, b, r - 1.4, r + 1.4, fill=LAWN, stroke="#f6f2e9", stroke_width=1))
            for off in (-9, -5.5, 5.5, 9): o.append(P.line((a, r + off), (b, r + off), stroke="#f7f4ec", stroke_width=1.2, stroke_dasharray="18 16"))
    for r in RX:
        for a, b in seg(RZ):
            o.append(P.rect(r - 1.4, r + 1.4, a, b, fill=LAWN, stroke="#f6f2e9", stroke_width=1))
            for off in (-9, -5.5, 5.5, 9): o.append(P.line((r + off, a), (r + off, b), stroke="#f7f4ec", stroke_width=1.2, stroke_dasharray="18 16"))
    for cx in RX:
        for cz in RZ:
            if not P.inside(cx, cz, 200): continue
            for k in range(-7, 8):
                t = k * 2.1
                for a in ((cx + t - .55, cx + t + .55, cz - 24, cz - 19.5), (cx + t - .55, cx + t + .55, cz + 19.5, cz + 24), (cx - 24, cx - 19.5, cz + t - .55, cz + t + .55), (cx + 19.5, cx + 24, cz + t - .55, cz + t + .55)): o.append(P.rect(*a, fill="#f7f4ec"))
    # 周边地块里的草地和散树
    trees = []
    for c in ctx:
        if rnd.random() < .75:
            d = rnd.uniform(9, 15); s = rnd.choice([0, 1]); o.append(P.rect(c[0] - 3, c[1] + 3, (c[3] + 2) if s else (c[2] - 2 - d), (c[3] + 2 + d) if s else (c[2] - 2), fill="#d3dcbf"))
    def free(x, z, pad=3):
        if sx0 - 4 < x < sx1 + 4 and sz0 - 4 < z < sz1 + 4: return False
        return not any(c[0] - pad < x < c[1] + pad and c[2] - pad < z < c[3] + pad for c in ctx)
    for i in range(len(xs) - 1):
        for j in range(len(zs) - 1):
            x0, x1, z0, z1 = xs[i] + HALF + 9, xs[i + 1] - HALF - 9, zs[j] + HALF + 9, zs[j + 1] - HALF - 9
            for _ in range(80):
                x, z = rnd.uniform(max(x0, -120), min(x1, 190)), rnd.uniform(max(z0, -190), min(z1, 30))
                if x0 < x < x1 and z0 < z < z1 and free(x, z): trees.append((x, z, rnd.uniform(1.8, 3.0)))
    # 场地：铺装、草地、步道、车道
    o.append(P.rect(sx0, sx1, sz0, sz1, fill=PAVE2))
    o.append('<g filter="url(#grass)">' + "".join(P.rect(*a, fill=LAWN) for a in ((sx0 + 2, sx1 - 2, sz0 + 2, n), (sx0 + 2, sx1 - 2, BZ1 + 3, sz1 - 2), (BX1 + 3, sx1 - 2, n, BZ1 + 3))) + "</g>")
    o.append(P.rect(sx0 + 2, sx1 - 2, sz0 + 2, n, fill="url(#lawn)")); o.append(P.rect(sx0 + 2, sx1 - 2, BZ1 + 3, sz1 - 2, fill="url(#lawn)"))
    o.append(P.rect(BX0, BX1, -92, n, fill="#b3c69a"))
    for a, b in ((sx0 + 4, GATE_X - 7), (GATE_X + 7, sx1 - 4)):
        o.append(P.line((a, -97.5), (b, -97.5), stroke="#f1ebdd", stroke_width=round(P.m(2.4), 1), stroke_linecap="round"))
        for x in range(int(a) + 8, int(b) - 4, 17): o.append(P.rect(x, x + 2.2, -99.9, -99.2, fill="#b79f80"))
    for z in range(-88, BZ1, 4): o.append(P.line((sx0 + 3, z), (BX0 - 3, z), stroke="#f3eee2", stroke_width=1))
    for x in range(sx0 + 7, BX0 - 3, 4): o.append(P.line((x, -92), (x, BZ1), stroke="#f3eee2", stroke_width=1))
    o.append(P.rect(GATE_X - 4.5, GATE_X + 4.5, RZ[1] + HALF, n, fill=ROAD)); o.append(P.rect(NX0, NX1, n, NZ, fill=ROAD))
    o.append(P.line((GATE_X, RZ[1] + HALF), (GATE_X, n), stroke="#f7f4ec", stroke_width=1.4, stroke_dasharray="9 7"))
    for x, z, rot in ((GATE_X - 2.2, -105, 180), (GATE_X + 2.2, -92.5, 0)):
        p = P.p(x, z); o.append(f'<path d="M0 -9L4.500 -2H1.400V8H-1.400V-2H-4.500Z" fill="#f7f4ec" transform="translate({p[0]},{p[1]}) rotate({rot})"/>')
    # 树：行道树、缓冲带两排、小广场、南侧一排、东侧一排
    for x, z in STREET_TREES:
        if P.inside(x, z, 40): trees.append((x + rnd.uniform(-.4, .4), z + rnd.uniform(-.4, .4), rnd.uniform(2.3, 2.9)))
    for x in range(BX0 + 4, BX1 - 2, 8):
        if not NX0 - 3 < x < NX1 + 3: trees.append((x + rnd.uniform(-.5, .5), -89, rnd.uniform(2.0, 2.5)))
    for x in range(sx0 + 8, sx1 - 4, 9):
        if abs(x - GATE_X) > 9: trees.append((x + rnd.uniform(-.8, .8), -101 + rnd.uniform(-.5, .5), rnd.uniform(2.4, 3.1)))
    for x, z in ((-11, -84), (-3, -78), (-11, -70), (-3, -62), (-11, -54)): trees.append((x, z, 2.4))
    for x in range(-11, 98, 9): trees.append((x + rnd.uniform(-.8, .8), -39.8 + rnd.uniform(-.6, .6), rnd.uniform(2.2, 3.0)))
    for z in range(-80, -48, 8): trees.append((95.5, z + rnd.uniform(-.6, .6), rnd.uniform(2.0, 2.5)))
    # 影子：周边建筑、停车楼、树，合成一层，边缘略虚
    for c in ctx: sh.append(shadow_s(P, *c[:4], c[4]))
    for b in ((BX0, NX0, n, NZ), (NX1, BX1, n, NZ), (BX0, BX1, NZ, BZ1)): sh.append(shadow_s(P, *b, HB))
    for x, z, r in trees: sh.append(circ(P, x + KS[0] * 6.5, z + KS[1] * 6.5, r * 1.36))
    o.append(f'<path d="{"".join(sh)}" fill="#3f4638" fill-opacity=".36" filter="url(#soft)" style="mix-blend-mode:multiply"/>')
    # 周边建筑：米白屋顶 + 女儿墙线 + 高出的一块 + 屋顶小间
    for c in ctx:
        x0, x1, z0, z1 = c[:4]; w, d = x1 - x0, z1 - z0
        o.append(P.rect(x0, x1, z0, z1, fill=ROOF, stroke="#cbc3b2", stroke_width=.8))
        if min(w, d) > 22:
            a = rnd.uniform(.28, .5)
            if w > d: xa = x0 + w * rnd.uniform(.1, .5); o.append(P.rect(xa, xa + w * a, z0 + 3, z1 - 3, fill="#fdfbf5", stroke="#c9c2b2", stroke_width=.8))
            else: za = z0 + d * rnd.uniform(.1, .5); o.append(P.rect(x0 + 3, x1 - 3, za, za + d * a, fill="#fdfbf5", stroke="#c9c2b2", stroke_width=.8))
        o.append(P.rect(x0 + 1.4, x1 - 1.4, z0 + 1.4, z1 - 1.4, fill="none", stroke="#d3ccbc", stroke_width=.7))
        bx, bz = x0 + w * rnd.uniform(.15, .7), z0 + d * rnd.uniform(.15, .7); o.append(P.rect(bx, bx + 4.5, bz, bz + 4.5, fill="#ebe4d5", stroke="#b9b2a2", stroke_width=.7))
    # 路上的车和人
    for x, z, al in ((-74, -133, "x"), (-6, -130, "x"), (96, -130, "x"), (-48, -120, "x"), (8, -117, "x"), (84, -121, "x"), (121, -84, "z"), (124, -30, "z"), (133, -96, "z"), (136, -20, "z"), (121, -150, "z"), (133, -60, "z")): o.append(pcar(P, x, z, al))
    for x, z in ((30, -106.5), (33, -106), (70, -106.4), (96, -106.6), (-8, -106.2), (107, -60), (107.6, -57), (16, -97.5), (17.4, -97.2), (30, -97.8), (72, -97.4), (73.2, -98),
                 (84, -97.6), (-8, -97.4), (-7, -74), (-5.8, -73), (-9, -60), (0, -50), (-4, -66), (40, -36)): o.append(P.circle(x, z, P.m(.42), fill=INK))
    o.append('<g filter="url(#leaf)" opacity=".95">' + "".join(blob(P, x, z, r * 1.38, rnd, i) for i, (x, z, r) in enumerate(trees)) + "</g>")
    ground, o = "".join(o), []
    # 停车楼：最白的屋顶、最重的轮廓
    roof = [(BX0, n), (NX0, n), (NX0, NZ), (NX1, NZ), (NX1, n), (BX1, n), (BX1, BZ1), (BX0, BZ1)]; i = 1.2
    o.append(P.poly(roof, fill="#ffffff", stroke=INK, stroke_width=2, stroke_linejoin="miter"))
    o.append(P.poly([(BX0 + i, n + i), (NX0 - i, n + i), (NX0 - i, NZ + i), (NX1 + i, NZ + i), (NX1 + i, n + i), (BX1 - i, n + i), (BX1 - i, BZ1 - i), (BX0 + i, BZ1 - i)], fill="none", stroke=INK, stroke_width=.8, stroke_opacity=.45))
    stalls = []
    for (xa, xb), (z0, z1), _ in row_ranges(6):                                             # 屋顶的车位：和楼内每层是同一套布置
        k = int((xb - xa) / STALL_W); xb = xa + k * STALL_W
        for j in range(k + 1): o.append(P.line((xa + j * STALL_W, z0), (xa + j * STALL_W, z1), stroke="#cdcabf", stroke_width=.8))
        for z in (z0, z1): o.append(P.line((xa, z), (xb, z), stroke="#cdcabf", stroke_width=.8))
        stalls += [(xa + (j + .5) * STALL_W, (z0 + z1) / 2) for j in range(k)]
    for x, z in rnd.sample(stalls, 26): o.append(pcar(P, x, z, "z", fill=rnd.choice(["#ffffff", "#f6f3ec", "#e6eaea", "#efe5d8"])))
    def chev(x, z, dx, col=TEAL):
        p = P.p(x, z); return f'<path d="M{-7 * dx} -5L0 0L{-7 * dx} 5" fill="none" stroke="{col}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" transform="translate({p[0]},{p[1]})"/>'
    o.append(P.rect(RAMP_X[0], RAMP_X[1], RAMP_UP[0], RAMP_DN[1], fill="#ecaa9b", stroke=ACC_D, stroke_width=1.3))          # 坡道井：上行在北，下行在南，西低东高
    o.append(P.line((RAMP_X[0], RAMP_UP[1]), (RAMP_X[1], RAMP_UP[1]), stroke=ACC_D, stroke_width=1))
    for x in (20, 26, 32): o.append(chev(x, sum(RAMP_UP) / 2, 1, ACC_D)); o.append(chev(x, sum(RAMP_DN) / 2, -1, ACC_D))
    for x in (22, 32, 70, 78): o.append(chev(x, sum(AISLES[0]) / 2, 1))                                                       # 车道的主要方向：北车道向东，南车道向西
    for x in (24, 50, 74): o.append(chev(x, sum(AISLES[1]) / 2, -1))
    o.append(P.rect(*STAIR, fill="#f1ede3", stroke=INK, stroke_width=1.4))
    o.append(P.line((STAIR[0], STAIR[2]), (STAIR[1], STAIR[3]), stroke=INK, stroke_width=.8)); o.append(P.line((STAIR[1], STAIR[2]), (STAIR[0], STAIR[3]), stroke=INK, stroke_width=.8))
    o.append(P.rect(GATE_X - 3.6, GATE_X + 3.6, n, NZ, fill="#ecaa9b", stroke=ACC_D, stroke_width=1.3))
    for z in (-83, -79.5, -76):
        p = P.p(GATE_X, z); o.append(f'<path d="M-8 -5L0 4L8 -5" fill="none" stroke="{ACC_D}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" transform="translate({p[0]},{p[1]})"/>')
    for x, z in ((GATE_X - 2.2, -113), (GATE_X - 2.2, -99), (GATE_X + 2.2, -99.5)): o.append(pcar(P, x, z, "z"))
    building, o = "".join(o), []
    # 红线、出入口、尺寸、文字
    o.append(P.rect(sx0, sx1, sz0, sz1, fill="none", stroke=ACC, stroke_width=1.9, stroke_dasharray="18 6 2 6"))
    o.append(tri(P, GATE_X, sz0 - 3.4, 180, ACC, 12)); o.append(tri(P, BX0 - 2.4, -66, 90, INK, 10))
    o.append(label("车行出入口", (P.p(GATE_X + 7, 0)[0], P.p(0, sz0 - 2.6)[1] + 6), size=16, fill=ACC_D, anchor="start", ls=0.08, weight=600))
    o.append(label("人行入口", (P.p(sx0 - 3, 0)[0], P.p(0, -66)[1] + 6), size=16, anchor="end", ls=0.08))
    o.append(label("停车楼 · 6 层", P.p(47, -57.4), size=17, weight=500, ls=0.16, fill=INK2))
    o.append(label("坡道", (P.p(GATE_X + 8, 0)[0] + 8, P.p(0, -79)[1] + 6), size=16, fill=ACC_D, anchor="start", ls=0.1))
    o.append(label("和平路", P.p(-40, -131.6), size=19, fill="#f4f1ea", ls=0.6, weight=500, halo=False)); o.append(rlabel("城东大道", P.p(121.2, -58), -90, size=19, fill="#f4f1ea", ls=0.6, weight=500, halo=False))
    o.append(label("居住区", P.p(74, -160), size=17, fill="#9a968a", ls=0.4, halo=False))
    for i, p in enumerate((P.p(GATE_X - 11, -108.5), P.p(34, -94.6), P.p(-6.5, -58))): o.append(marker(i + 1, p, r=14))
    pic = Drawing("plan", dict(base=ground, building=building, labels="".join(o)), scale=(P, 50, 330, 1092))
    area = (sx1 - sx0) * (sz1 - sz0); base = (BX1 - BX0) * (BZ1 - n) - (NX1 - NX0) * (NZ - n)
    return pic, dict(area=area, base=base, density=round(base / area * 100))

DEFS3 = ('<defs>'
         '<filter id="soft" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="2.2"/></filter>'
         + "".join(f'<radialGradient id="cn{i}" cx=".36" cy=".66" r=".78"><stop offset="0" stop-color="{a}"/><stop offset=".55" stop-color="{b}"/><stop offset="1" stop-color="{c}"/></radialGradient>'
                   for i, (a, b, c) in enumerate((("#bccba6", "#96aa80", "#748a5f"), ("#c4d1ae", "#a2b48b", "#7f946a"), ("#b0c19a", "#8aa075", "#6c8258")))) +
         '<filter id="leaf" x="-3%" y="-3%" width="106%" height="106%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".2" numOctaves="2" seed="4" result="n1"/>'
         '<feDisplacementMap in="SourceGraphic" in2="n1" scale="7" xChannelSelector="R" yChannelSelector="G" result="shape"/>'
         '<feTurbulence type="fractalNoise" baseFrequency=".7" numOctaves="2" seed="9" result="n2"/>'
         '<feColorMatrix in="n2" type="matrix" values="0 0 0 0 .30  0 0 0 0 .38  0 0 0 0 .24  2.6 0 0 0 -1.28" result="dk"/><feComposite in="dk" in2="shape" operator="in" result="dk2"/>'
         '<feColorMatrix in="n2" type="matrix" values="0 0 0 0 .84  0 0 0 0 .89  0 0 0 0 .74  -2.6 0 0 0 1.02" result="lt"/><feComposite in="lt" in2="shape" operator="in" result="lt2"/>'
         '<feMerge><feMergeNode in="shape"/><feMergeNode in="lt2"/><feMergeNode in="dk2"/></feMerge></filter>'
         '<filter id="grass" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="2" result="g1"/>'
         '<feColorMatrix in="g1" type="matrix" values="0 0 0 0 .52  0 0 0 0 .62  0 0 0 0 .42  2.2 0 0 0 -1.05" result="gd"/><feComposite in="gd" in2="SourceGraphic" operator="in" result="gd2"/>'
         '<feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="2" seed="6" result="g2"/><feColorMatrix in="g2" type="matrix" values="0 0 0 0 .92  0 0 0 0 .95  0 0 0 0 .82  -2 0 0 0 1.05" result="gl"/><feComposite in="gl" in2="SourceGraphic" operator="in" result="gl2"/>'
         '<feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="gl2"/><feMergeNode in="gd2"/></feMerge></filter>'
         '<pattern id="lawn" width="11" height="11" patternUnits="userSpaceOnUse"><circle cx="2.500" cy="3" r=".9" fill="#9fb388" opacity=".5"/><circle cx="8" cy="8.500" r=".8" fill="#9fb388" opacity=".4"/><circle cx="7" cy="2" r=".6" fill="#e3ebd3" opacity=".8"/></pattern></defs>')
