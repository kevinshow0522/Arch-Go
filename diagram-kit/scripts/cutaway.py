"""剖轴测：从东北上方看，把楼的东北角切掉。机位的方向和体量推演是同一个。

切法：两个剖切面成 L 形。朝东的 x = XC 和技术剖面是同一个位置（入口坡道的中线）；朝北的 z = ZC 过 B 轴，剖到柱和梁。
      一层不切，留着看车位。
画法：剖到的楼板、梁、柱、栏板、坡道涂黑；楼是白的，只有格栅用木色、坡道用一点强调色；
      人按上衣、裤子分色，车是淡彩，脚下都有影子；地面有铺装分格。
画的顺序：一层一层从下往上画，同一层里从远到近。从上往下看时，同一条视线上高的东西一定更近，所以这样画遮挡是对的。"""
import math, random
from core import *
from project import *
import entourage as E
from section import tree_at, lamp_at, NB

XC, ZC = SEC_X, AXIS_B                               # 两个剖切面
BN = RAMP_ENTRY[0]                                   # 北立面的位置
YL = [0.0] + LEVELS                                  # 各层楼面标高；YL[6] 是屋顶
RMP0, RMP1 = RAMPS_CUT[0][0], RAMPS_CUT[0][2]        # 楼内坡道的起止
FOOT = [(BX0, NX0, BN, BZ1), (NX0, NX1, NB, BZ1), (NX1, BX1, BN, BZ1)]        # 楼的平面：整块减去北边的切口
BEAM = 0.75                                          # 梁高（含板厚）
TOP, FE, FN = "#ffffff", "#efeee7", "#dfded6"        # 白色体量的三个面：顶、朝东、朝北
FLOOR, ROOF_C, LN = "#f6f3ec", "#fdfbf5", INK2
RAMP_C, SLAT = "#f5c8bd", "#c9b27a"
CARS = [("#ffffff", "#e9eeee"), ("#f1f1ee", "#dfdfda"), ("#e9eeee", "#cdd8d8"), ("#f7f4ec", "#dad8cf"), (SAGE_L, "#b8cba7"), ("#f5c8bd", "#ecaa9b"), ("#cdd8d8", "#bcc7c7"), ("#efe4c4", SAND)]


class Cam: s = 15.5; t = Bv(52, -61, 9.0)            # 每米像素数；画面中心对着哪一点


def ax(x, z, y=0.0):
    p = Bv(x, z, y) - Cam.t; return (round(W / 2 + float(p @ RIGHT) * Cam.s, 1), round(H / 2 - float(p @ UP) * Cam.s, 1))

def dep(x, z, y=0.0): return float(x * D[0] - z * D[1] + y * D[2])          # 越大越靠近相机

def apoly(p3, **a): return poly([ax(*p) for p in p3], **a)

def aline(a, b, **k): return line(ax(*a), ax(*b), **k)

def keep(x, z): return x <= XC or z >= ZC             # 没被切掉的范围

def flat(x0, x1, z0, z1, y=0.0, **a): return apoly([(x0, z0, y), (x1, z0, y), (x1, z1, y), (x0, z1, y)], **a)

def abox(x0, x1, z0, z1, y0, y1, top=TOP, e=FE, n=FN, ln=LN, lw=.7, cut=""):
    """一个盒子看得见的三个面。cut 里写 n 或 e，表示那个面落在剖切面上，涂黑。"""
    f = lambda pts, c, k: apoly(pts, fill=INK if k in cut else c, stroke=INK if k in cut else ln, stroke_width=lw, stroke_linejoin="round")
    return (f([(x0, z0, y0), (x1, z0, y0), (x1, z0, y1), (x0, z0, y1)], n, "n") + f([(x1, z0, y0), (x1, z1, y0), (x1, z1, y1), (x1, z0, y1)], e, "e")
            + f([(x0, z0, y1), (x1, z0, y1), (x1, z1, y1), (x0, z1, y1)], top, "t"))

def kbox(x0, x1, z0, z1, y0, y1, **kw):
    """把盒子按两个剖切面裁开，只留没被切掉的部分；落在剖切面上的面涂黑。返回 [(远近, svg)]。"""
    out = []
    for xa, xb in ((x0, min(x1, XC)), (max(x0, XC), x1)):
        for za, zb in ((z0, min(z1, ZC)), (max(z0, ZC), z1)):
            if xb - xa < 1e-6 or zb - za < 1e-6 or not keep((xa + xb) / 2, (za + zb) / 2): continue
            west, north = xb <= XC + 1e-6, zb <= ZC + 1e-6
            cut = ("e" if west and north and x1 > XC + 1e-6 else "") + ("n" if not west and not north and z0 < ZC - 1e-6 else "")
            s = abox(xa, xb, za, zb, y0, y1, cut=cut, **kw)
            out.append((dep((xa + xb) / 2, (za + zb) / 2, y0), s))
    return out


# ---------------------------------------------------------------- 楼板：一块带洞的平板，按剖切面裁掉一角
def plate(y, holes=(), top=FLOOR, skip=()):
    """标高 y 的楼板。holes 是坡道的洞口；skip 是不画的洞边（坡道在那里接上楼面）。外沿和洞边露出梁高，剖切面上涂黑。"""
    xs = sorted({v for r in FOOT + list(holes) for v in r[:2]} | {XC}); zs = sorted({v for r in FOOT + list(holes) for v in r[2:]} | {ZC}); nx, nz = len(xs) - 1, len(zs) - 1
    def occ(i, j):
        if not (0 <= i < nx and 0 <= j < nz): return False
        cx, cz = (xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2
        return keep(cx, cz) and not any(h[0] < cx < h[1] and h[2] < cz < h[3] for h in holes) and any(r[0] < cx < r[1] and r[2] < cz < r[3] for r in FOOT)
    o = []
    for i in range(nx):
        for j in range(nz):
            if occ(i, j): o.append(flat(xs[i], xs[i + 1], zs[j], zs[j + 1], y, fill=top, stroke=top, stroke_width=.9))
    def face(kind, a, b, c, cut):
        if any(s[0] == kind and abs(s[1] - c) < 1e-6 and s[2] - 1e-6 <= a and b <= s[3] + 1e-6 for s in skip): return
        t = BEAM if (kind == "n" or not cut) else SLAB                                    # 朝北的剖切面顺着 B 轴的梁切，黑带是梁高；朝东的只切到板
        pts = [(a, c, y - t), (b, c, y - t), (b, c, y), (a, c, y)] if kind == "n" else [(c, a, y - t), (c, b, y - t), (c, b, y), (c, a, y)]
        o.append(apoly(pts, fill=INK if cut else (FN if kind == "n" else FE), stroke=INK if cut else LN, stroke_width=.7, stroke_linejoin="round"))
    ncut = lambda i, j: abs(zs[j] - ZC) < 1e-6 and xs[i] >= XC - 1e-6
    ecut = lambda i, j: abs(xs[i + 1] - XC) < 1e-6 and zs[j + 1] <= ZC + 1e-6
    for j in range(nz):                                                                   # 朝北的面：北边没有楼板的那些格子
        i = 0
        while i < nx:
            if occ(i, j) and not occ(i, j - 1):
                i0 = i; c = ncut(i, j)
                while i + 1 < nx and occ(i + 1, j) and not occ(i + 1, j - 1) and ncut(i + 1, j) == c: i += 1
                face("n", xs[i0], xs[i + 1], zs[j], c)
            i += 1
    for i in range(nx):                                                                   # 朝东的面
        j = 0
        while j < nz:
            if occ(i, j) and not occ(i + 1, j):
                j0 = j; c = ecut(i, j)
                while j + 1 < nz and occ(i, j + 1) and not occ(i + 1, j + 1) and ecut(i, j + 1) == c: j += 1
                face("e", zs[j0], zs[j + 1], xs[i + 1], c)
            j += 1
    for i in range(nx):                                                                   # 板面的轮廓线；南边和西边的沿只有这一条线
        for j in range(nz):
            if not occ(i, j): continue
            if not occ(i, j + 1): o.append(aline((xs[i], zs[j + 1], y), (xs[i + 1], zs[j + 1], y), stroke=LN, stroke_width=.7))
            if not occ(i - 1, j): o.append(aline((xs[i], zs[j], y), (xs[i], zs[j + 1], y), stroke=LN, stroke_width=.7))
    for za, zb in ((NB, NB + 0.3), (AXIS_A - 0.15, AXIS_A + 0.15)):                       # 朝东的剖切面上，东西向的梁露出断面
        if any(r[0] < XC - 0.1 < r[1] and r[2] < (za + zb) / 2 < r[3] for r in FOOT) and not any(h[0] < XC - 0.1 < h[1] and h[2] < (za + zb) / 2 < h[3] for h in holes):
            o.append(apoly([(XC, za, y - BEAM), (XC, zb, y - BEAM), (XC, zb, y - SLAB), (XC, za, y - SLAB)], fill=INK, stroke=INK, stroke_width=.7))
    return "".join(o)


# ---------------------------------------------------------------- 坡道
def ramp_piece(r, xa, xb, za, zb, cut="", solid_to=None):
    """坡道的一段。cut 里写 e 或 n 表示东侧面或北端面落在剖切面上；solid_to 之前的一段下面是实心的（填土起坡）。"""
    z0, y0, z1, y1 = r; h = lambda z: y0 + (z - z0) / (z1 - z0) * (y1 - y0); o = []
    o.append(apoly([(xa, za, h(za)), (xb, za, h(za)), (xb, zb, h(zb)), (xa, zb, h(zb))], fill=RAMP_C, stroke=LN, stroke_width=.7))
    for j in range(1, int((zb - za) / 1.1) + 1):                                          # 防滑条
        z = za + j * 1.1
        if z < zb: o.append(aline((xa + .25, z, h(z)), (xb - .25, z, h(z)), stroke=ACC_D, stroke_width=.6, stroke_opacity=.4))
    if "e" in cut or cut == "" or "E" in cut:                                             # 东侧面
        zc = min(zb, ZC) if "e" in cut else zb; col = INK if "e" in cut else FE; zs_ = za
        if solid_to is not None and "e" in cut:
            o.append(apoly([(xb, za, 0), (xb, solid_to, 0), (xb, solid_to, h(solid_to)), (xb, za, h(za))], fill=INK, stroke=INK, stroke_width=.7)); zs_ = solid_to
        if zc > zs_: o.append(apoly([(xb, zs_, h(zs_) - SLAB), (xb, zc, h(zc) - SLAB), (xb, zc, h(zc)), (xb, zs_, h(zs_))], fill=col, stroke=INK if "e" in cut else LN, stroke_width=.7))
    if "n" in cut: o.append(apoly([(xa, za, h(za) - SLAB), (xb, za, h(za) - SLAB), (xb, za, h(za)), (xa, za, h(za))], fill=INK, stroke=INK, stroke_width=.7))
    return "".join(o)

def ramp_of(j):
    """从第 j 层楼面往上的那条坡道：(起止和标高, 所在的坡道带)。j=0 是入口坡道。"""
    if j == 0: return RAMP_ENTRY, STRIP_A
    return (RAMPS_BEYOND[(j - 1) // 2], STRIP_B) if j % 2 else (RAMPS_CUT[j // 2 - 1], STRIP_A)

def ramp_obj(j):
    r, st = ramp_of(j); o = []
    if st is STRIP_A:
        o.append(ramp_piece(r, st[0], XC, r[0], r[2], cut="e", solid_to=NB if j == 0 else None))       # 西半条：东侧面在剖切面上
        o.append(ramp_piece(r, XC, st[1], ZC, r[2], cut="nE"))                                          # 东半条只剩剖切面以南的一段
    else: o.append(ramp_piece(r, st[0], st[1], ZC, r[2], cut="nE"))
    return "".join(o)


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

def row_ranges(k):
    """第 k 层每排车位的 x 范围。北边一排要让开切口，中间和南边要让开坡道带；一层的中间两排还要给进楼的车道让路。"""
    out = []
    for z0, z1, head in ROWS:
        gap = (NX0 - 2.5, NX1 + 2.5) if z0 < NB else ((NX0, STRIP_B[1]) if k == 0 and z0 < AXIS_B else (STRIP_A[0], STRIP_B[1]))
        out += [((BX0 + 12, gap[0]), (z0, z1), head), ((gap[1], BX1 - 4), (z0, z1), head)]
    return out

def storey(k, rnd):
    """第 k 层：楼板 → 地上的线 → 柱、栏板、格栅、坡道、车、人（从远到近）。k=0 是一层，k=6 是屋顶。"""
    y = YL[k]; o = []; it = []; roof = k == 6
    if k == 0:
        o += [flat(*r, 0.02, fill="#efede5", stroke="#efede5", stroke_width=.8) for r in FOOT]
    else:
        holes = [(STRIP_A[0], STRIP_A[1], NB, RAMP_ENTRY[2])] if k == 1 else [((STRIP_B if k % 2 == 0 else STRIP_A) + (RMP0, RMP1))]
        skip = [("n", holes[0][3], holes[0][0], holes[0][1])]
        o.append(plate(y, holes, top=ROOF_C if roof else FLOOR, skip=skip))
    plan = k == 0 or roof                                                              # 一层和屋顶从上面看得见整层；中间几层只看得见北立面后面的一排
    for xr, zr, head in row_ranges(k):
        if k >= 1 and zr[0] < ZC: xr = (xr[0], min(xr[1], XC))                            # 剖切面以北，只留西边没切掉的一段
        if xr[1] - xr[0] < STALL_W or (not plan and zr[0] > BN + 6): continue
        ln, cs = stalls(y + .02, xr, zr)
        if plan: o.append(ln)
        for cx, cz in cs:
            if any(abs(cx - xl) < 1.5 and zr[0] - .4 < zl < zr[1] + .4 for xl in COL_X for zl in (AXIS_N, AXIS_A, AXIS_B, AXIS_C)): continue      # 车位里有柱子的不停车
            if rnd.random() < (.8 if plan else .7): it.append((dep(cx, cz, y), car3(cx, cz, y + .02, head, col=rnd.randrange(len(CARS) - (0 if rnd.random() < .45 else 4)))))
    if k == 0 or roof:
        for x in range(22, 86, 13):
            for z, east in ((-74, True), (-58, False)):
                if (k == 0 or keep(x, z)) and not (NX0 - 2 < x < NX1 + 2 and z < NB) and not (STRIP_A[0] - 1 < x < STRIP_B[1] + 1): o.append(chev(x, z, y + .03, east))
    if k == 0:                                                                            # 一层被切掉的那一角：柱子剖成黑方块，外轮廓用虚线
        for xl in COL_X:
            for zl in (AXIS_N, AXIS_A):
                if xl > XC and (zl > NB or xl > NX1): o.append(flat(xl - .3, xl + .3, zl - .3, zl + .3, .04, fill=INK))
        for a, b in (((NX1, BN), (BX1, BN)), ((BX1, BN), (BX1, ZC)), ((NX1, BN), (NX1, NB)), ((XC, NB), (NX1, NB))): o.append(aline((*a, .04), (*b, .04), stroke=INK2, stroke_width=1.1, stroke_dasharray="7 5"))
    # 柱
    if not roof:
        for xl in COL_X:
            for zl in (AXIS_N, AXIS_A, AXIS_B, AXIS_C):
                if (zl < NB and NX0 < xl < NX1) or not keep(xl, zl + (.2 if zl == AXIS_B else 0)): continue
                if STRIP_A[0] < xl < STRIP_B[1] and RMP0 < zl < RMP1 and xl not in (STRIP_A[1],): continue
                it += kbox(xl - .3, xl + .3, zl - .3, zl + .3, y, y + FH - BEAM, lw=.6)
    # 栏板：看得见的几条边；屋顶四边都有
    segs = []
    for a, b in zip(COL_X, COL_X[1:]):
        if b <= NX0 + .1: segs.append((a - .3 if a == COL_X[0] else a, b if b < NX0 - 1 else NX0, BN, BN + .18))
    segs += [(NX0 - .18, NX0, BN, NB), (BX1 - .18, BX1, BN, BZ1)]
    if k >= 1: segs += [(NX0, STRIP_A[0], NB, NB + .18), (STRIP_A[1], NX1, NB, NB + .18)] + ([(STRIP_A[0], STRIP_A[1], NB, NB + .18)] if k >= 2 else [])
    if roof: segs += [(BX0, BX1, BZ1 - .18, BZ1), (BX0, BX0 + .18, BN, BZ1), (STRIP_B[0] - .18, STRIP_B[0], RMP0, RMP1), (STRIP_B[1], STRIP_B[1] + .18, RMP0, RMP1), (STRIP_B[0], STRIP_B[1], RMP0 - .18, RMP0)]
    for sg in segs: it += kbox(*sg, y, y + PARAPET, lw=.6)
    # 北立面的金属格栅：隔一跨一片，从栏板顶到梁底
    if not roof:
        for i, (a, b) in enumerate(zip(COL_X, COL_X[1:])):
            if b > NX0 or i % 2: continue
            x = a + .5; s = []
            while x < b - .3: s.append(aline((x, BN, y + PARAPET), (x, BN, y + FH - BEAM), stroke=SLAT, stroke_width=2.1)); x += .42
            it.append((dep((a + b) / 2, BN - .3, y), "".join(s)))
    # 往上一层的坡道，和坡道上的车
    if not roof:
        r, st = ramp_of(k); zc = r[0] + (6.5 if k else 9); xc = st[0] + 1.8
        car = car3(xc, zc, r[1] + (zc - r[0]) / (r[2] - r[0]) * (r[3] - r[1]) + .02, "S", col=5 if k == 0 else rnd.randrange(4), slope=(r[3] - r[1]) / (r[2] - r[0])) if st is STRIP_A else ""
        it.append((dep(XC, max(r[0], BN) + 4, y), ramp_obj(k) + car))
    # 车道上的车和人
    if 1 <= k <= 5:                                                                       # 朝北的剖切面后面是车道
        x = (70, 80, 68.6, 84, 73)[k - 1]; it.append((dep(x, -59.4, y), car3(x, -59.4, y + .02, "W", col=rnd.randrange(len(CARS)))))
        for j, px in enumerate(((77.5, 86), (68.5,), (76, 86.2), (67.5,), (80.5, 85.6))[k - 1]): it.append((dep(px, -61.0, y), pers(px, -61.05 + j * .25, y + .02, seed=k * 11 + j)))
        if k >= 2: it.append((dep(52.6, -70.9, y), pers(52.6, -71.0, y + .02, seed=k * 5 + 2)))       # 二层这里是入口坡道的洞口，不站人
    if k == 0:
        it.append((dep(69, -74, 0), car3(69, -74, .02, "E", col=2))); it.append((dep(60.6, -80, 0), car3(60.6, -80, .02, "N", col=0)))
        for j, (px, pz) in enumerate(((66.5, -75.8), (67.4, -76), (79, -72.2), (86.2, -75.4), (61.8, -66), (75.5, -73.2), (83, -72))): it.append((dep(px, pz, 0), pers(px, pz, .02, seed=40 + j)))
    if roof:
        for j, (px, pz) in enumerate(((30, -74.4), (31, -74.8), (40.5, -58.6), (22, -57.4), (70, -57.6), (71, -58), (82, -58.4), (52.4, -58), (36, -58.2))):
            if keep(px, pz): it.append((dep(px, pz, y), pers(px, pz, y + .02, seed=70 + j)))
        for px, pz, fl in ((20, -76.6, False), (36, -76.6, True), (26, -60.4, False), (46, -55.6, True), (76, -55.6, False)):
            p = ax(px, pz, y); it.append((dep(px, pz, y), lamp_at(p[0], p[1], Cam.s * .92, h=4.2, flip=fl)))
        it += [(dep(11, -54.5, y), abox(BX0 + 2, BX0 + 10, BZ1 - 14, BZ1 - 3, y, y + 2.8, lw=.7) + apoly([(BX0 + 10, BZ1 - 10.5, y), (BX0 + 10, BZ1 - 8.9, y), (BX0 + 10, BZ1 - 8.9, y + 2.1), (BX0 + 10, BZ1 - 10.5, y + 2.1)], fill="#cdd8d8", stroke=LN, stroke_width=.6))]                 # 楼梯间
        r, st = ramp_of(5); zc = -52.5; it.append((dep(st[0] + 3.6, zc, y), car3(st[0] + 3.6, zc, r[1] + (zc - r[0]) / (r[2] - r[0]) * FH + .02, "S", col=4, slope=FH / (r[2] - r[0]))))      # 从坡道开上屋顶的车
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
        if abs(x - GATE_X) > 9 and not 60 < x < 96: f.append((dep(x, -100.5), tree(x, -100.5, h=6.8 + (i % 2) * .5, r=2.8, tone=i + 1, seed=i + 30)))
    for i, x in enumerate(range(BX0 + 4, NX0 - 6, 8)): f.append((dep(x, -89.2), tree(x, -89.2, h=5.6, r=1.9, kind="column", tone=i, seed=i + 50)))
    for i, x in enumerate(range(-24, 104, 14)):                                           # 行道树种在人行道上，位置和技术剖面一致
        if abs(x - GATE_X) > 8: f.append((dep(x, rn1 + 3.5), tree(x, rn1 + 3.5, h=6.6, r=2.6, tone=i, seed=i + 7)))
    for i, z in enumerate(range(-98, -24, 14)): f.append((dep(RX[2] - HALF - 3.5, z), tree(RX[2] - HALF - 3.5, z, h=6.6, r=2.6, tone=i + 1, seed=i + 17)))
    for z in range(-80, -48, 8): f.append((dep(95.5, z), tree(95.5, z, h=5.4, r=2.0, tone=z, seed=-z)))
    for x, z, hd, c in ((18, -120.5, "E", 1), (66, -117, "E", 3), (92, -120.5, "E", 6), (40, -131.5, "W", 0), (84, -135, "W", 4), (GATE_X - 2.2, -105, "S", 2), (121, -84, "S", 1), (124.5, -52, "S", 3), (134, -70, "N", 0)): f.append((dep(x, z), car3(x, z, .02, hd, col=c)))
    for j, (x, z) in enumerate(((20, -97.4), (21.2, -97.8), (33, -97.2), (72, -97.5), (73.3, -98), (86, -97.3), (-2, -97.6), (30, -106.4), (58.5, -106.2), (66, -106.6), (67.2, -106), (96, -106.4), (105.6, -92), (106.4, -78), (105.8, -62), (40.5, -92.5), (47, -89), (62.5, -90.5))):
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
    p = ax(STRIP_A[0], -82, .5); top.append(lead("入口坡道", (STRIP_A[0] + 1.2, -82, .6), (p[0] + 74, p[1] + 64)))
    p = ax(32, -64, roof); top.append(label("屋顶停车", p, size=18, weight=600, ls=0.14))
    p = ax(79, -94.2, 0); top.append(label("绿化缓冲", p, size=18, weight=600, ls=0.14))
    for n, q in ((1, ax(STRIP_A[0] - 1.6, -84.6, .3)), (2, ax(BX1 - 4.2, ZC, YL[3] + 1.5)), (3, ax(78, -79.4, .3))): top.append(marker(n, q, r=15))
    return wrap("cut", "".join(o) + "".join(top), "", vig="vigp")


DEFS8 = ('<defs><filter id="wob" x="-6%" y="-6%" width="112%" height="112%"><feTurbulence type="fractalNoise" baseFrequency=".07" numOctaves="2" seed="3" result="n"/>'
         '<feDisplacementMap in="SourceGraphic" in2="n" scale="4.500" xChannelSelector="R" yChannelSelector="G"/></filter></defs>')      # 树的轮廓抖一点，像手画的
