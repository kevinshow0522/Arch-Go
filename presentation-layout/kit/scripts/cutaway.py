"""剖透视（轴测画法）：从东北上方看，顺着 A 轴把楼纵向剖开，拿掉北边一条。机位的方向和体量推演是同一个。

切法：一个朝北的剖切面 z = ZC，过 A 轴的柱和梁，和技术剖面的 B-B 纵剖面是同一个方向。剖切面后面紧挨着楼内坡道。
      一层不切，留着看车位；切口里的入口坡道是室外的，也留着。
画法：剖到的梁、柱、楼板、栏板涂黑；楼是白的，只有格栅用木色、坡道用一点强调色；
      人按上衣、裤子分色，车是淡彩的体块，脚下都有影子；地面有铺装分格。
画的顺序：一层一层从下往上画，同一层里从远到近。从上往下看时，同一条视线上高的东西一定更近，所以这样画遮挡是对的。"""
import math, random
from core import *
from project import *
from layout import *
import entourage as E
from section import tree_at, lamp_at

ZC = AXIS_A                                          # 剖切面
BN = RAMP_ENTRY[0]                                   # 北立面的位置
NB = NZ                                              # 切口的里沿
FOOT = [(BX0, NX0, BN, BZ1), (NX0, NX1, NB, BZ1), (NX1, BX1, BN, BZ1)]        # 楼的平面：整块减去北边的切口
TOP, FE, FN = "#ffffff", "#efeee7", "#dfded6"        # 白色体量的三个面：顶、朝东、朝北
FLOOR, ROOF_C, LN = "#f6f3ec", "#fdfbf5", INK2
RAMP_C, SLAT = "#f5c8bd", "#c9b27a"
CARS = [("#ffffff", "#e9eeee"), ("#f1f1ee", "#dfdfda"), ("#e9eeee", "#cdd8d8"), ("#f7f4ec", "#dad8cf"), (SAGE_L, "#b8cba7"), ("#f5c8bd", "#ecaa9b"), ("#cdd8d8", "#bcc7c7"), ("#efe4c4", SAND)]


class Cam: s = 15.5; t = Bv(50, -66, 8.5)            # 每米像素数；画面中心对着哪一点


def ax(x, z, y=0.0):
    p = Bv(x, z, y) - Cam.t; return (round(W / 2 + float(p @ RIGHT) * Cam.s, 1), round(H / 2 - float(p @ UP) * Cam.s, 1))

def dep(x, z, y=0.0): return float(x * D[0] - z * D[1] + y * D[2])          # 越大越靠近相机

def apoly(p3, **a): return poly([ax(*p) for p in p3], **a)

def aline(a, b, **k): return line(ax(*a), ax(*b), **k)

def keep(z): return z >= ZC - 1e-6                    # 没被切掉的范围

def flat(x0, x1, z0, z1, y=0.0, **a): return apoly([(x0, z0, y), (x1, z0, y), (x1, z1, y), (x0, z1, y)], **a)

def abox(x0, x1, z0, z1, y0, y1, top=TOP, e=FE, n=FN, ln=LN, lw=.7, cut=""):
    """一个盒子看得见的三个面。cut 里写 n，表示北面落在剖切面上，涂黑。"""
    f = lambda pts, c, k: apoly(pts, fill=INK if k in cut else c, stroke=INK if k in cut else ln, stroke_width=lw, stroke_linejoin="round")
    return (f([(x0, z0, y0), (x1, z0, y0), (x1, z0, y1), (x0, z0, y1)], n, "n") + f([(x1, z0, y0), (x1, z1, y0), (x1, z1, y1), (x1, z0, y1)], e, "e")
            + f([(x0, z0, y1), (x1, z0, y1), (x1, z1, y1), (x0, z1, y1)], top, "t"))

def kbox(x0, x1, z0, z1, y0, y1, **kw):
    """把盒子按剖切面裁开，只留南边的部分；落在剖切面上的北面涂黑。返回 [(远近, svg)]。"""
    if z1 <= ZC + 1e-6: return []
    za = max(z0, ZC); return [(dep((x0 + x1) / 2, (za + z1) / 2, y0), abox(x0, x1, za, z1, y0, y1, cut="n" if z0 < ZC - 1e-6 else "", **kw))]


# ---------------------------------------------------------------- 楼板：一块带洞的平板，剖切面以北切掉
def plate(y, holes=(), top=FLOOR, skip=()):
    """标高 y 的楼板。holes 是洞口；skip 是不画的洞边（坡道在那里接上楼面，或者被坡道挡住）。外沿和洞边露出梁高；剖切面上顺着 A 轴的梁切，涂黑。"""
    xs = sorted({v for r in FOOT + list(holes) for v in r[:2]}); zs = sorted({v for r in FOOT + list(holes) for v in r[2:]} | {ZC}); nx, nz = len(xs) - 1, len(zs) - 1
    def occ(i, j):
        if not (0 <= i < nx and 0 <= j < nz): return False
        cx, cz = (xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2
        return keep(cz) and not any(h[0] < cx < h[1] and h[2] < cz < h[3] for h in holes) and any(r[0] < cx < r[1] and r[2] < cz < r[3] for r in FOOT)
    o = []
    for i in range(nx):
        for j in range(nz):
            if occ(i, j): o.append(flat(xs[i], xs[i + 1], zs[j], zs[j + 1], y, fill=top, stroke=top, stroke_width=.9))
    def face(kind, a, b, c, cut):
        if any(s[0] == kind and abs(s[1] - c) < 1e-6 and s[2] - 1e-6 <= a and b <= s[3] + 1e-6 for s in skip): return
        pts = [(a, c, y - BEAM), (b, c, y - BEAM), (b, c, y), (a, c, y)] if kind == "n" else [(c, a, y - BEAM), (c, b, y - BEAM), (c, b, y), (c, a, y)]
        o.append(apoly(pts, fill=INK if cut else (FN if kind == "n" else FE), stroke=INK if cut else LN, stroke_width=.7, stroke_linejoin="round"))
    ncut = lambda j: abs(zs[j] - ZC) < 1e-6
    for j in range(nz):                                                                   # 朝北的面：北边没有楼板的那些格子
        i = 0
        while i < nx:
            if occ(i, j) and not occ(i, j - 1):
                i0 = i
                while i + 1 < nx and occ(i + 1, j) and not occ(i + 1, j - 1): i += 1
                face("n", xs[i0], xs[i + 1], zs[j], ncut(j))
            i += 1
    for i in range(nx):                                                                   # 朝东的面
        j = 0
        while j < nz:
            if occ(i, j) and not occ(i + 1, j):
                j0 = j
                while j + 1 < nz and occ(i, j + 1) and not occ(i + 1, j + 1): j += 1
                face("e", zs[j0], zs[j + 1], xs[i + 1], False)
            j += 1
    for i in range(nx):                                                                   # 板面的轮廓线；南边和西边的沿只有这一条线
        for j in range(nz):
            if not occ(i, j): continue
            if not occ(i, j + 1): o.append(aline((xs[i], zs[j + 1], y), (xs[i + 1], zs[j + 1], y), stroke=LN, stroke_width=.7))
            if not occ(i - 1, j): o.append(aline((xs[i], zs[j], y), (xs[i], zs[j + 1], y), stroke=LN, stroke_width=.7))
    return "".join(o)


# ---------------------------------------------------------------- 坡道
def lane_marks(pt, xs_, zc, east):
    """坡道面上的方向箭头。pt(x, z) 给出坡面上的点。"""
    s = 1 if east else -1
    return "".join(f'<polyline points="{pts([ax(*pt(x - s * 1.0, zc - 1.1)), ax(*pt(x, zc)), ax(*pt(x - s * 1.0, zc + 1.1))])}" fill="none" stroke="{ACC_D}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity=".7"/>' for x in xs_)

def ramps(k):
    """从第 k 层往上的两条楼内坡道，沿 x 分成几段，每段各自排远近。北边是上行道，南边是下行道，中间一道矮墙。"""
    out = []; x0, x1 = RAMP_X; n = 4; zu, zm, zd = RAMP_UP[0] + .15, RAMP_UP[1], RAMP_DN[1] - .15; h = lambda x: ramp_y(k, x); st = dict(stroke=LN, stroke_width=.6, stroke_linejoin="round")
    for i in range(n):
        xa, xb = x0 + (x1 - x0) * i / n, x0 + (x1 - x0) * (i + 1) / n; pt = lambda x, z: (x, z, h(x))
        dn = apoly([pt(xa, zm), pt(xb, zm), pt(xb, zd), pt(xa, zd)], fill=RAMP_C, **st) + lane_marks(pt, [xa + 2.4], (zm + zd) / 2, False)
        out.append((dep((xa + xb) / 2, (zm + zd) / 2, YL[k]), dn))
        up = (apoly([(xa, zm, h(xa)), (xb, zm, h(xb)), (xb, zm, h(xb) + .5), (xa, zm, h(xa) + .5)], fill=FN, **st)                                   # 两条道之间的矮墙
              + apoly([pt(xa, zu), pt(xb, zu), pt(xb, zm), pt(xa, zm)], fill=RAMP_C, **st) + lane_marks(pt, [xb - 2.4], (zu + zm) / 2, True)
              + apoly([(xa, zu, h(xa) - SLAB), (xb, zu, h(xb) - SLAB), (xb, zu, h(xb)), (xa, zu, h(xa))], fill=FN, **st))                           # 上行道朝北的侧面
        out.append((dep((xa + xb) / 2, (zu + zm) / 2, YL[k]), up))
    return out

def entry_ramp():
    """入口坡道：切口里的一段在填土上，进楼以后是板。西半边上行，东半边下行。"""
    xa, xb = ENTRY_X; z0, _, z1, _ = RAMP_ENTRY; xc = (xa + xb) / 2; out = []; st = dict(stroke=LN, stroke_width=.7, stroke_linejoin="round"); pt = lambda x, z: (x, z, entry_y(z))
    for za, zb, solid in ((z0, NB, True), (NB, z1, False)):
        s = apoly([pt(xa, za), pt(xb, za), pt(xb, zb), pt(xa, zb)], fill=RAMP_C, **st)
        s += apoly([(xb, za, 0 if solid else entry_y(za) - SLAB), (xb, zb, 0 if solid else entry_y(zb) - SLAB), (xb, zb, entry_y(zb)), (xb, za, entry_y(za))], fill=FE, **st)       # 朝东的侧面
        s += aline(pt(xc, za), pt(xc, zb), stroke=PAPER, stroke_width=1.3, stroke_dasharray="8 6")
        for z in ([za + 4, za + 9] if solid else [za + 3]):
            s += f'<polyline points="{pts([ax(*pt(xa + .7, z - 1)), ax(*pt(xa + 1.8, z)), ax(*pt(xa + 2.9, z - 1))])}" fill="none" stroke="{ACC_D}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity=".7"/>'
            s += f'<polyline points="{pts([ax(*pt(xb - 2.9, z)), ax(*pt(xb - 1.8, z - 1)), ax(*pt(xb - .7, z))])}" fill="none" stroke="{ACC_D}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity=".7"/>'
        out.append((dep(xc, (za + zb) / 2, 0), s))
    return out


# ---------------------------------------------------------------- 车和人
PROFILE = [(-2.3, .3), (-2.3, .84), (-1.74, .98), (-1.0, 1.42), (.4, 1.44), (1.04, 1.0), (2.08, .85), (2.3, .58), (2.3, .3)]      # 轿车的侧面轮廓（米）：车尾在负方向，车头在正方向

def car3(x, z, y, head, col=0, slope=0.0):
    """一辆车：侧面轮廓沿车宽拉出来的体块。x、z 是车的中心；head 是车头朝向（N、S、E、W）；slope 是顺着车头方向的坡度。"""
    ux, uz = {"N": (0, -1), "S": (0, 1), "E": (1, 0), "W": (-1, 0)}[head]; vx, vz = -uz, ux; hw = .9; body, dark = CARS[col % len(CARS)]
    P = lambda l, w, h: (x + ux * l + vx * w, z + uz * l + vz * w, y + h + slope * l)
    side = 1 if vx * D[0] - vz * D[1] > 0 else -1; st = dict(stroke=INK2, stroke_width=.55, stroke_linejoin="round")
    o = [apoly([P(-2.45, -1.05, .02), P(2.45, -1.05, .02), P(2.45, 1.05, .02), P(-2.45, 1.05, .02)], fill="#4a554e", fill_opacity=.2)]      # 贴地的影子
    faces = []
    for i in range(len(PROFILE) - 1):
        (l0, h0), (l1, h1) = PROFILE[i], PROFILE[i + 1]; nl, nh = -(h1 - h0), (l1 - l0)
        if ux * nl * D[0] - uz * nl * D[1] + nh * D[2] <= 0: continue                                    # 背对相机的面不画
        fill = "#cdd8d8" if i in (2, 4) else (body if i in (1, 3, 5) else dark)                           # 前后窗是玻璃
        faces.append((dep(*P((l0 + l1) / 2, 0, (h0 + h1) / 2)), apoly([P(l0, -hw, h0), P(l0, hw, h0), P(l1, hw, h1), P(l1, -hw, h1)], fill=fill, **st)))
    o += [s for _, s in sorted(faces)]
    o.append(apoly([P(l, side * hw, h) for l, h in PROFILE], fill=dark, **st))
    o.append(apoly([P(l, side * hw, h) for l, h in ((-1.58, 1.0), (-.98, 1.35), (.34, 1.37), (.88, 1.02))], fill="#bcc7c7", stroke=INK2, stroke_width=.45))
    o.append(aline(P(-.3, side * hw, 1.02), P(-.3, side * hw, 1.36), stroke=INK2, stroke_width=.6))
    for lc in (-1.42, 1.42):
        o.append(apoly([P(lc + .34 * math.cos(a * math.pi / 6), side * hw, .34 + .34 * math.sin(a * math.pi / 6)) for a in range(12)], fill=INK2))
        o.append(apoly([P(lc + .15 * math.cos(a * math.pi / 3), side * hw, .34 + .15 * math.sin(a * math.pi / 3)) for a in range(6)], fill=body))
    return "".join(o)

def pers(x, z, y=0.0, name=None, seed=0):
    px, py = ax(x, z, y); nm = name or E.pick(E.WALK + E.STAND, seed * 3 + 1)
    return f'<ellipse cx="{px + 3}" cy="{py + .5}" rx="6.500" ry="2.400" fill="#4a554e" fill-opacity=".25"/>' + E.put_color(nm, px, py, Cam.s * 1.2, seed=seed, flip=bool(seed % 2))

def tree(x, z, y=0.0, h=6.4, r=2.6, kind="round", tone=0, seed=0):
    px, py = ax(x, z, y); rr = r * Cam.s
    return (f'<ellipse cx="{px + rr * .25:.1f}" cy="{py + rr * .1:.1f}" rx="{rr * .95:.1f}" ry="{rr * .4:.1f}" fill="#4a554e" fill-opacity=".2"/>'
            + f'<g filter="url(#wob)">{tree_at(px, py, Cam.s * .92, h=h, r=r, kind=kind, tone=tone, seed=seed)}</g>')


# ---------------------------------------------------------------- 每一层的内容
def stalls(y, xr, zr):
    """一排车位的线：每个车位一道分隔线，两头各一道通长线。"""
    (xa, xb), (za, zb) = xr, zr; n = int((xb - xa) / STALL_W); xb = xa + n * STALL_W; o = []
    for i in range(n + 1): o.append(aline((xa + i * STALL_W, za, y), (xa + i * STALL_W, zb, y), stroke=CTXL, stroke_width=.7))
    for z in (za, zb): o.append(aline((xa, z, y), (xb, z, y), stroke=CTXL, stroke_width=.7))
    return "".join(o), [(xa + (i + .5) * STALL_W, (za + zb) / 2) for i in range(n)]

def chev(x, z, y, east):
    s = 1 if east else -1
    return f'<polyline points="{pts([ax(x - s * 1.1, z - .9, y), ax(x, z, y), ax(x - s * 1.1, z + .9, y)])}" fill="none" stroke="{TEAL}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'

def storey(k, rnd):
    """第 k 层：楼板 → 地上的线 → 柱、栏板、格栅、坡道、车、人（从远到近）。k=0 是一层，k=6 是屋顶。"""
    y = YL[k]; o = []; it = []; roof = k == 6; plan = k == 0 or roof; x0, x1 = RAMP_X
    if k == 0:
        o += [flat(*r, 0.02, fill="#efede5", stroke="#efede5", stroke_width=.8) for r in FOOT]
    else:
        skip = [("n", RAMP_ENTRY[2], *ENTRY_X)] + ([] if roof else [("n", RAMP_DN[1], x0, x1), ("e", x0, RAMP_UP[0], RAMP_DN[1])])      # 屋顶上没有再往上的坡道，井口的梁露在外面
        o.append(plate(y, slab_holes(k), top=ROOF_C if roof else FLOOR, skip=skip))
        o.append(apoly([(x0, ZC, y - BEAM), (x1, ZC, y - BEAM), (x1, ZC, y), (x0, ZC, y)], fill=INK, stroke=INK, stroke_width=.7))        # A 轴的梁在坡道井这一段照样通过
    # 车位。一层和屋顶从上面看得见整层；中间几层只看得见剖切面后面的那一排
    for xr, zr, head in row_ranges(k):
        if (k >= 1 and not keep(zr[0])) or (not plan and zr[0] != ZC): continue
        ln, cs = stalls(y + .02, xr, zr)
        if plan: o.append(ln)
        for cx, cz in cs:
            if any(abs(cx - xl) < 1.25 and zr[0] - .4 < zl < zr[1] + .4 for xl in COL_X for zl in (AXIS_N, AXIS_A, AXIS_B, AXIS_C)): continue      # 车位里有柱子的不停车
            if rnd.random() < (.8 if plan else .72): it.append((dep(cx, cz, y), car3(cx, cz, y + .02, head, col=rnd.randrange(len(CARS) - (0 if rnd.random() < .45 else 4)))))
    if plan:
        for x in range(21, 86, 13):
            for (za, zb), east in zip(AISLES, (True, False) if k else (False, True)):                      # 首层逆时针绕行，和流线平面一致；屋顶顺时针
                z = (za + zb) / 2
                if (k == 0 or keep(z)) and not (NX0 - 2 < x < NX1 + 2 and z < NB) and not any(a - 1 < x < b + 1 for a, b in CROSS): o.append(chev(x, z, y + .03, east))
    if k == 0:                                                                            # 一层被切掉的北边一条：北排的柱子剖成黑方块，外轮廓用虚线
        for xl in COL_X:
            if not NX0 < xl < NX1: o.append(flat(xl - .3, xl + .3, AXIS_N - .3, AXIS_N + .3, .04, fill=INK))
        for a, b in (((BX0, BN), (NX0, BN)), ((NX0, BN), (NX0, NB)), ((NX0, NB), (ENTRY_X[0], NB)), ((ENTRY_X[1], NB), (NX1, NB)), ((NX1, NB), (NX1, BN)), ((NX1, BN), (BX1, BN)), ((BX0, BN), (BX0, ZC)), ((BX1, BN), (BX1, ZC))):
            o.append(aline((*a, .04), (*b, .04), stroke=INK2, stroke_width=1.1, stroke_dasharray="7 5"))
        it += entry_ramp()
        it.append((dep(52.2, -78.5, 0) + 4, car3(52.2, -78.5, entry_y(-78.5) + .02, "S", col=2, slope=RAMP_SLOPE))); it.append((dep(55.8, -82, 0) + 4, car3(55.8, -82, entry_y(-82) + .02, "N", col=0, slope=-RAMP_SLOPE)))
    # 柱：A 轴的在剖切面上（北面涂黑），B、C 轴的在后面
    if not roof:
        for xl in COL_X:
            for zl in (AXIS_A, AXIS_B, AXIS_C): it += kbox(xl - .3, xl + .3, zl - .3, zl + .3, y, y + FH - BEAM, lw=.6)
        it += ramps(k)
        if k in (0, 2, 4): xcar = 23.25; it.append((dep(xcar, -68.5, y) + .5, car3(xcar, sum(RAMP_UP) / 2, ramp_y(k, xcar) + .02, "E", col=(1, 0, 4, 2, 5, 3)[k], slope=RAMP_SLOPE)))        # 上行的车
        if k in (1, 3): xcar = 28.75; it.append((dep(xcar, -63.5, y) + .5, car3(xcar, sum(RAMP_DN) / 2, ramp_y(k, xcar) + .02, "W", col=(3, 2, 0, 6, 1, 0)[k], slope=-RAMP_SLOPE)))                 # 下行的车
    # 栏板：东立面；坡道井南边每层一道；屋顶四边都有
    segs = [(BX1 - .18, BX1, BN, BZ1)]
    if k >= 1: segs.append((x0, x1, RAMP_DN[1], RAMP_DN[1] + .18))
    if roof: segs += [(BX0, BX1, BZ1 - .18, BZ1), (BX0, BX0 + .18, BN, BZ1), (x0 - .18, x0, RAMP_UP[0], RAMP_DN[1])]
    for sg in segs: it += kbox(*sg, y, y + PARAPET, lw=.6)
    if not roof:                                                                          # 东立面南边一跨的金属格栅：从栏板顶到梁底
        z = AXIS_B + .6; s = []
        while z < AXIS_C - .4: s.append(aline((BX1, z, y + PARAPET), (BX1, z, y + FH - BEAM), stroke=SLAT, stroke_width=2.1)); z += .42
        it.append((dep(BX1 + .3, (AXIS_B + AXIS_C) / 2, y), "".join(s)))
    # 人
    if 1 <= k <= 5:
        for j, px in enumerate(((11.2, 41.5), (10.2, 86.2), (12, 40.2), (86, 10.6), (39.8, 12.4))[k - 1]): it.append((dep(px, ZC + .6, y), pers(px, ZC + .7 + j * .2, y + .02, seed=k * 11 + j)))
    if k == 0:
        for x, z, hd, c in ((27.5, -74, "E", 2), (66.5, -73.6, "E", 1), (47.2, -80, "S", 3), (60.8, -78, "N", 6)): it.append((dep(x, z, 0), car3(x, z, .02, hd, col=c)))
        for j, (px, pz) in enumerate(((24.5, -75.4), (25.6, -75.8), (39.5, -72.6), (12, -74.8), (68, -76), (79.5, -72.4), (80.6, -72.8), (86.4, -75), (42.4, -74.4), (65.6, -73.6))): it.append((dep(px, pz, 0), pers(px, pz, .02, seed=40 + j)))
    if roof:
        for j, (px, pz) in enumerate(((41, -66.4), (41.9, -66), (10.6, -66.8), (47, -58.2), (53, -57.6), (54, -58.1), (82, -58.6), (30, -57.4), (60, -58.4), (86, -64))): it.append((dep(px, pz, y), pers(px, pz, y + .02, seed=70 + j)))
        for px, pz, fl in ((46.5, -60.6, False), (76.5, -60.6, True), (30, -55.6, True), (80, -55.6, False)):
            p = ax(px, pz, y); it.append((dep(px, pz, y), lamp_at(p[0], p[1], Cam.s * .92, h=4.2, flip=fl)))
        it.append((dep(sum(STAIR[:2]) / 2, sum(STAIR[2:]) / 2, y), abox(*STAIR, y, y + 2.8, lw=.7)
                   + apoly([(STAIR[1], STAIR[2] + 2.2, y), (STAIR[1], STAIR[2] + 3.8, y), (STAIR[1], STAIR[2] + 3.8, y + 2.1), (STAIR[1], STAIR[2] + 2.2, y + 2.1)], fill="#cdd8d8", stroke=LN, stroke_width=.6)))      # 楼梯间和门
        xcar = 33.5; it.append((dep(xcar, -68.5, y), car3(xcar, sum(RAMP_UP) / 2, ramp_y(5, xcar) + .02, "E", col=4, slope=RAMP_SLOPE)))                 # 从坡道开上屋顶的车
    o += [s for _, s in sorted(it, key=lambda t: t[0])]
    return "".join(o)


# ---------------------------------------------------------------- 地面
def ground():
    o = []; sx0, sx1, sz0, sz1 = SITE; rn0, rn1 = RZ[1] - HALF, RZ[1] + HALF; re0, re1 = RX[2] - HALF, RX[2] + HALF; bx0 = RX[1] + HALF
    o.append(flat(bx0 - 30, re1 + 40, rn0 - 6, rn0, fill=WALKC)); o.append(flat(re1, re1 + 6, rn0 - 40, 30, fill=WALKC))              # 路对面的人行道，只露一条边
    o.append(flat(bx0 - 30, re1 + 40, rn0, rn1, fill=ROAD)); o.append(flat(re0, re1, rn0 - 40, 30, fill=ROAD))                          # 和平路、城东大道
    o.append(flat(-70, re0, rn1, sz0, fill=WALKC, stroke="#f6f2e9", stroke_width=1.3)); o.append(flat(sx1, re0, rn1, sz1, fill=WALKC, stroke="#f6f2e9", stroke_width=1.3))      # 基地北边和东边的人行道；南边、西边留白
    for a, b in ((-90, re0 - 9), (re1 + 9, 190)):                                          # 和平路：中央绿带、车道线
        o.append(flat(a, b, RZ[1] - 1.4, RZ[1] + 1.4, fill=LAWN, stroke="#f6f2e9", stroke_width=1))
        for off in (-9, -5.5, 5.5, 9): o.append(aline((a, RZ[1] + off), (b, RZ[1] + off), stroke="#f7f4ec", stroke_width=1.2, stroke_dasharray="16 14"))
    for a, b in ((rn1 + 9, 30),):
        o.append(flat(RX[2] - 1.4, RX[2] + 1.4, a, b, fill=LAWN, stroke="#f6f2e9", stroke_width=1))
        for off in (-9, -5.5, 5.5, 9): o.append(aline((RX[2] + off, a), (RX[2] + off, b), stroke="#f7f4ec", stroke_width=1.2, stroke_dasharray="16 14"))
    for t in [v * 2.1 for v in range(-7, 8)]:                                              # 路口的斑马线
        for q in ((RX[2] + t - .55, RX[2] + t + .55, rn1 - 7, rn1 - 2.5), (re0 + 2.5, re0 + 7, RZ[1] + t - .55, RZ[1] + t + .55)): o.append(flat(*q, fill="#f7f4ec"))
    o.append(flat(sx0, sx1, sz0, sz1, fill=PAVE2))                                         # 基地：铺装分格
    for x in range(int(sx0), int(sx1) + 1, 3): o.append(aline((x, sz0), (x, sz1), stroke="#f6f3ec", stroke_width=.9))
    for z in range(int(sz0), int(sz1) + 1, 3): o.append(aline((sx0, z), (sx1, z), stroke="#f6f3ec", stroke_width=.9))
    lawn = flat(sx0 + 2, sx1 - 2, sz0 + 2, BN, fill=LAWN) + flat(BX1 + 3, sx1 - 2, BN, BZ1 + 3, fill=LAWN) + flat(sx0 + 2, sx1 - 2, BZ1 + 3, sz1 - 2, fill=LAWN)
    o.append(lawn + f'<g filter="url(#grass)" opacity=".4">{lawn}</g>')                                                                                # 草地：平涂上面叠一层淡的纹理
    for a, b in ((sx0 + 4, GATE_X - 7), (GATE_X + 7, sx1 - 4)): o.append(flat(a, b, -98.7, -96.3, fill="#f1ebdd"))                                      # 绿带里的步道
    o.append(flat(GATE_X - 4.5, GATE_X + 4.5, rn1, BN, fill=ROAD)); o.append(flat(NX0, NX1, BN, NB, fill=ROAD))                                         # 进场车道、切口里的前场
    o.append(aline((GATE_X, rn1), (GATE_X, BN), stroke="#f7f4ec", stroke_width=1.3, stroke_dasharray="9 7"))
    o.append(aline((sx0, sz0), (sx1, sz0), stroke=INK, stroke_width=1.4, stroke_dasharray="14 5 2 5")); o.append(aline((sx1, sz0), (sx1, sz1), stroke=INK, stroke_width=1.4, stroke_dasharray="14 5 2 5"))      # 用地红线
    return "".join(o)


def cutaway_scene():
    rnd = random.Random(21); o = [ground()]; top = []; sx0, sx1, sz0, sz1 = SITE; rn1 = RZ[1] + HALF; roof = YL[6]
    back = [(dep(x, -39.8), tree(x, -39.8, h=6.2 + (i % 3) * .3, r=2.5, tone=i, seed=i)) for i, x in enumerate(range(-10, 98, 9))]                          # 楼后面（南边）的一排树
    o += [s for _, s in sorted(back)]
    for k in range(7): o.append(storey(k, rnd))
    # 楼前面（北边、东边）的东西：树、路上的车、人。它们比楼更靠近相机，放在楼之后画
    f = []
    for i, x in enumerate(range(int(sx0) + 8, int(sx1) - 4, 11)):
        if abs(x - GATE_X) > 9: f.append((dep(x, -100.5), tree(x, -100.5, h=6.4 + (i % 2) * .5, r=2.6, tone=i + 1, seed=i + 30)))
    for i, x in enumerate(range(-24, 104, 14)):                                           # 行道树种在人行道上，位置和技术剖面一致
        if abs(x - GATE_X) > 8: f.append((dep(x, rn1 + 3.5), tree(x, rn1 + 3.5, h=6.6, r=2.6, tone=i, seed=i + 7)))
    for i, z in enumerate(range(-98, -24, 14)): f.append((dep(RX[2] - HALF - 3.5, z), tree(RX[2] - HALF - 3.5, z, h=6.6, r=2.6, tone=i + 1, seed=i + 17)))
    for z in range(-80, -48, 8): f.append((dep(95.5, z), tree(95.5, z, h=5.4, r=2.0, tone=z, seed=-z)))
    for x, z, hd, c in ((18, -120.5, "E", 1), (66, -117, "E", 3), (92, -120.5, "E", 6), (40, -131.5, "W", 0), (84, -135, "W", 4), (GATE_X - 2.2, -105, "S", 2), (121, -84, "S", 1), (124.5, -52, "S", 3), (134, -70, "N", 0)): f.append((dep(x, z), car3(x, z, .02, hd, col=c)))
    for j, (x, z) in enumerate(((20, -97.4), (21.2, -97.8), (33, -97.2), (72, -97.5), (73.3, -98), (86, -97.3), (-2, -97.6), (30, -106.4), (62.4, -106.6), (66, -106.6), (67.2, -106), (96, -106.4), (105.6, -92), (106.4, -78), (105.8, -62), (44, -97.6), (63.5, -97.3))):
        f.append((dep(x, z), pers(x, z, .02, seed=100 + j)))
    for x, fl in ((-10, False), (18, True), (74, False), (102, True)): p = ax(x, rn1 + .8); f.append((dep(x, rn1 + .8), lamp_at(p[0], p[1], Cam.s * .92, h=8.5, flip=fl)))      # 路灯
    sgn = (GATE_X + 6.2, -105.4); f.append((dep(*sgn), abox(sgn[0] - .12, sgn[0] + .12, sgn[1] - .12, sgn[1] + .12, 0, 2.6, lw=.5) + abox(sgn[0] - .9, sgn[0] + .9, sgn[1] - .1, sgn[1] + .1, 2.6, 4.4, top=ACC, e=ACC_D, n=ACC, ln=ACC_D, lw=.6)
              + label("P", (ax(sgn[0], sgn[1] - .1, 3.1)[0], ax(sgn[0], sgn[1] - .1, 3.1)[1]), size=19, fill=PAPER, cls="nm", weight=600, halo=False)))                                     # 入口的标志牌
    f.append((dep(12, -107), E.put("bike1", *ax(12, -107, 0), Cam.s, color=INK2))); f.append((dep(100, -117.2), E.put("bike3", *ax(100, -117.2, 0), Cam.s, color=INK2, flip=True)))
    o += [s for _, s in sorted(f, key=lambda t: t[0])]
    # 文字和编号
    for k in range(6): p = ax(BX1 + 1.6, ZC, YL[k] + 1.2); top.append(label(f"{k + 1}F", (p[0] - 6, p[1]), size=17, cls="nm", anchor="end", weight=600, ls=0.04))
    def lead(text, at, to, anchor="start"):
        a = ax(*at); return line(a, to, stroke=INK, stroke_width=1) + f'<circle cx="{a[0]}" cy="{a[1]}" r="3.200" fill="{INK}"/>' + label(text, (to[0] + (6 if anchor == "start" else -6), to[1] + 6), size=18, weight=600, ls=0.1, anchor=anchor)
    p = ax(ENTRY_X[0], -83, .4); top.append(lead("入口坡道", (ENTRY_X[0] + 1.2, -83, .5), (p[0] + 70, p[1] + 70)))
    p = ax(26, ZC, roof); top.append(lead("楼内坡道 · 上行在北，下行在南", (26, -64, roof - 1.4), (p[0] + 40, p[1] - 150)))
    top.append(label("屋顶停车", ax(66.5, -58, roof), size=18, weight=600, ls=0.14)); top.append(label("绿化缓冲", ax(79, -94.2, 0), size=18, weight=600, ls=0.14))
    for n, q in ((1, ax(ENTRY_X[0] - 1.6, -84.8, .3)), (2, ax(31.5, ZC, YL[3] + 1.5)), (3, ax(76, -80.5, .3))): top.append(marker(n, q, r=15))
    return Drawing("cut", dict(base="".join(o), labels="".join(top)))


DEFS8 = ('<defs><filter id="wob" x="-6%" y="-6%" width="112%" height="112%"><feTurbulence type="fractalNoise" baseFrequency=".07" numOctaves="2" seed="3" result="n"/>'
         '<feDisplacementMap in="SourceGraphic" in2="n" scale="4.500" xChannelSelector="R" yChannelSelector="G"/></filter></defs>')      # 树的轮廓抖一点，像手画的
