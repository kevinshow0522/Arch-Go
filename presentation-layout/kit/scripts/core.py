"""画图基础：画幅、轴测投影、平面投影、基本图元、配景、标注符号。
坐标约定：x 向东、z 向南、y 向上，单位米。轴测是平行投影，机位固定。"""
import math, random
from dataclasses import dataclass
import numpy as np
from style import *
from icons import glyph

# ---------- 画幅和轴测投影 ----------
W, H = 1800, 1200
AZ, EL, WIDTH = 38, 33, 196.0
S = W / WIDTH
_a, _e = math.radians(AZ), math.radians(EL)
D = np.array([math.sin(_a) * math.cos(_e), math.cos(_a) * math.cos(_e), math.sin(_e)])
RIGHT = np.array([-math.cos(_a), math.sin(_a), 0.0])
UP = np.cross(RIGHT, -D)

def Bv(x, z, y=0.0): return np.array([x, -z, y])
TARGET = Bv(44, -76, 7)

def pr(x, z, y=0.0):
    p = Bv(x, z, y) - TARGET
    return (round(W / 2 + float(p @ RIGHT) * S, 1), round(H / 2 - float(p @ UP) * S, 1))

def sv(dx, dz, dy=0.0):                                    # 世界方向 -> 屏幕向量（每米像素）
    w = np.array([dx, -dz, dy]); return (float(w @ RIGHT) * S, -float(w @ UP) * S)

def pts(ps): return " ".join(f"{x},{y}" for x, y in ps)

def poly(ps, **a): return f'<polygon points="{pts(ps)}"{attrs(a)}/>'

def line(p, q, **a): return f'<line x1="{p[0]}" y1="{p[1]}" x2="{q[0]}" y2="{q[1]}"{attrs(a)}/>'

def attrs(a): return "".join(f' {k.replace("_", "-")}="{v}"' for k, v in a.items())

def gpoly(xz, y=0.0, **a): return poly([pr(x, z, y) for x, z in xz], **a)

def rect(x0, x1, z0, z1): return [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]

# ---------- 面的三个明度、线宽（轴测用）；颜色都取自 style.py 的角色 ----------
T_CTX = dict(top="#ffffff", e="#efeee7", n="#dfded6", line="#a6aca8", sil=1.1, inn=0.7)
T_BLD = dict(top="#ffffff", e="#efede5", n="#dad8cf", be="#c9c9bf", bn="#aeafa5", line=INK, sil=2.6, inn=1.3)
T_NEW = dict(top="#f5c8bd", e="#ecaa9b", n="#de8f7d", be="#d68675", bn="#c06b59", line=ACC_D, sil=2.6, inn=1.3)
T_CAR = dict(top="#ffffff", e="#f1f1ee", n="#dfdfda", line=INK2, sil=0.8, inn=0.5)
SH = (-0.5, 0.13)

# ---------- 轴测里的物体：轴对齐盒子，按遮挡关系排序后从后往前画 ----------
class Obj:
    def __init__(s, x0, x1, z0, z1, y0, y1, draw): s.x0, s.x1, s.z0, s.z1, s.y0, s.y1, s.draw = x0, x1, z0, z1, y0, y1, draw
    def bbox(s):
        ps = [pr(x, z, y) for x in (s.x0, s.x1) for z in (s.z0, s.z1) for y in (s.y0, s.y1)]
        xs = [p[0] for p in ps]; ys = [p[1] for p in ps]; return min(xs), max(xs), min(ys), max(ys)
    def depth(s): return float(Bv((s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2, (s.y0 + s.y1) / 2) @ D)

def cant_hide(a, b, eps=1e-6):   # a 不可能挡住 b（a 在 b 的西 / 南 / 下方）
    return a.x1 <= b.x0 + eps or a.z0 >= b.z1 - eps or a.y1 <= b.y0 + eps

def order(objs):
    objs = [o for o in objs if (lambda b: b[1] > -60 and b[0] < W + 60 and b[3] > -60 and b[2] < H + 60)(o.bbox())]
    n = len(objs); bb = [o.bbox() for o in objs]; after = [[] for _ in range(n)]; indeg = [0] * n
    for i in range(n):
        for j in range(i + 1, n):
            a, b = bb[i], bb[j]
            if a[1] < b[0] or b[1] < a[0] or a[3] < b[2] or b[3] < a[2]: continue
            ab, ba = cant_hide(objs[i], objs[j]), cant_hide(objs[j], objs[i])
            if ab and not ba: after[i].append(j); indeg[j] += 1
            elif ba and not ab: after[j].append(i); indeg[i] += 1
    dep = [o.depth() for o in objs]; out = []; ready = sorted([i for i in range(n) if indeg[i] == 0], key=lambda i: dep[i]); left = set(range(n))
    while left:
        if not ready: ready = [min(left, key=lambda i: dep[i])]
        i = ready.pop(0)
        if i not in left: continue
        left.discard(i); out.append(objs[i])
        for j in after[i]:
            indeg[j] -= 1
            if indeg[j] == 0 and j in left: ready.append(j)
        ready.sort(key=lambda i: dep[i])
    return out

def box(x0, x1, z0, z1, y0, y1, T, hide=(), floors=None, extra=None, top_extra=None):
    def draw():
        o = []; lc = T["line"]
        top = [pr(x0, z0, y1), pr(x1, z0, y1), pr(x1, z1, y1), pr(x0, z1, y1)]
        nw = [pr(x0, z0, y0), pr(x1, z0, y0), pr(x1, z0, y1), pr(x0, z0, y1)]
        ew = [pr(x1, z0, y0), pr(x1, z1, y0), pr(x1, z1, y1), pr(x1, z0, y1)]
        o.append(poly(nw, fill=T["n"], stroke=T["n"], stroke_width=0.6)); o.append(poly(ew, fill=T["e"], stroke=T["e"], stroke_width=0.6))
        if floors:                         # 停车楼立面：每层一条深色的敞开带 + 楼板线 + 柱跨
            fh, nfl = floors
            for i in range(nfl):
                a, b = y0 + i * fh + (1.25 if i else 0.0), y0 + (i + 1) * fh - 0.5
                if i == 0: a = y0 + 0.0; b = y0 + fh - 0.5
                o.append(poly([pr(x0, z0, a), pr(x1, z0, a), pr(x1, z0, b), pr(x0, z0, b)], fill=T["bn"]))
                o.append(poly([pr(x1, z0, a), pr(x1, z1, a), pr(x1, z1, b), pr(x1, z0, b)], fill=T["be"]))
            x = x0 + 8.4
            while x < x1 - 2:
                o.append(line(pr(x, z0, y0), pr(x, z0, y1 - 0.5), stroke=T["n"], stroke_width=2.2)); x += 8.4
            z = z0 + 8.4
            while z < z1 - 2:
                o.append(line(pr(x1, z, y0), pr(x1, z, y1 - 0.5), stroke=T["e"], stroke_width=2.2)); z += 8.4
            for i in range(1, nfl):
                y = y0 + i * fh
                o.append(line(pr(x0, z0, y), pr(x1, z0, y), stroke=lc, stroke_width=0.8, stroke_opacity=0.7))
                o.append(line(pr(x1, z0, y), pr(x1, z1, y), stroke=lc, stroke_width=0.8, stroke_opacity=0.7))
        o.append(poly(top, fill=T["top"], stroke=T["top"], stroke_width=0.6))
        if top_extra: o.append(top_extra())
        E = dict(topN=(top[0], top[1], "inn"), topE=(top[1], top[2], "inn"), topS=(top[2], top[3], "sil"), topW=(top[3], top[0], "sil"),
                 vNE=(nw[1], nw[2], "inn"), vNW=(nw[0], nw[3], "sil"), vSE=(ew[1], ew[2], "sil"), botN=(nw[0], nw[1], "sil"), botE=(ew[0], ew[1], "sil"))
        for k, (p, q, w) in E.items():
            if k not in hide: o.append(line(p, q, stroke=lc, stroke_width=T[w], stroke_linecap="round"))
        if extra: o.append(extra())
        return "".join(o)
    return Obj(x0, x1, z0, z1, y0, y1, draw)

def tree(x, z, r=2.3, tone=0, h=4.6):
    fill = (SAGE, "#b8cba7", "#8eaa7e")[tone % 3]
    def draw():
        b = pr(x, z, 0); c = pr(x, z, h); rr = r * S
        return (line(b, c, stroke=INK2, stroke_width=1.1) +
                f'<circle cx="{c[0]}" cy="{c[1]}" r="{rr:.1f}" fill="{fill}" stroke="{SAGE_D}" stroke-width="0.9"/>' +
                f'<path d="M{c[0] - rr * .55:.1f} {c[1] + rr * .25:.1f}A{rr * .62:.1f} {rr * .62:.1f} 0 0 0 {c[0] + rr * .3:.1f} {c[1] + rr * .62:.1f}" fill="none" stroke="{SAGE_D}" stroke-width="0.9" stroke-linecap="round" opacity=".7"/>')
    return Obj(x - .4, x + .4, z - .4, z + .4, 0, h + r, draw)

def person(x, z, y=0.0, s=1.0, fill=INK):
    def draw():
        px, py = pr(x, z, y); h = 1.75 * S * math.cos(_e) * 1.25 * s; w = h * .28
        return (f'<g transform="translate({px},{py})" fill="{fill}"><circle cx="0" cy="{-h + w * .55:.1f}" r="{w * .5:.1f}"/>'
                f'<path d="M{-w * .55:.1f} {-h + w * 1.25:.1f}Q0 {-h + w * .95:.1f} {w * .55:.1f} {-h + w * 1.25:.1f}L{w * .42:.1f} {-h * .42:.1f}L{w * .32:.1f} 0L{w * .08:.1f} 0L0 {-h * .38:.1f}L{-w * .08:.1f} 0L{-w * .32:.1f} 0L{-w * .42:.1f} {-h * .42:.1f}Z"/></g>')
    return Obj(x - .3, x + .3, z - .3, z + .3, y, y + 1.8, draw)

def car(x, z, along="x", y=0.0, T=T_CAR, slope=0.0):
    L, Wd = 4.5, 1.8
    if along == "x": a = (x - L / 2, x + L / 2, z - Wd / 2, z + Wd / 2); c = (x - 1.3, x + 1.0, z - .8, z + .8)
    else: a = (x - Wd / 2, x + Wd / 2, z - L / 2, z + L / 2); c = (x - .8, x + .8, z - 1.3, z + 1.0)
    b1 = box(*a, y + .25, y + .95, T); b2 = box(*c, y + .95, y + 1.5, dict(T, top="#e9eeee", e="#cfd8d8", n="#bcc7c7"))
    return Obj(a[0], a[1], a[2], a[3], y, y + 1.5, lambda: b1.draw() + b2.draw())

def hull(P):
    P = sorted(set(P))
    def half(ps):
        h = []
        for p in ps:
            while len(h) >= 2 and (h[-1][0] - h[-2][0]) * (p[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (p[0] - h[-2][0]) <= 0: h.pop()
            h.append(p)
        return h
    lo, up = half(P), half(P[::-1]); return lo[:-1] + up[:-1]

def shadow_d(x0, x1, z0, z1, h):
    c = rect(x0, x1, z0, z1); ps = hull(c + [(x + SH[0] * h, z + SH[1] * h) for x, z in c])
    return "M" + "L".join(f"{p[0]} {p[1]}" for p in [pr(x, z, 0.01) for x, z in ps]) + "Z"

# ---------- 文字、编号、图标、箭头、尺寸 ----------
def gtext(t, x, z, base, size=5.2, fill=INK2, ls=0.25, anchor="middle", weight=400):
    """贴在地面上的字：base 是字的走向（'W' 沿东西向道路，'N' 沿南北向道路）。"""
    (a, b), (c, d) = (sv(-1, 0), sv(0, -1)) if base == "W" else (sv(0, -1), sv(1, 0))
    e, f = pr(x, z, 0.02)
    return (f'<text transform="matrix({a / S:.4f},{b / S:.4f},{c / S:.4f},{d / S:.4f},{e},{f})" font-size="{size * S:.1f}" fill="{fill}" '
            f'text-anchor="{anchor}" letter-spacing="{ls}em" font-weight="{weight}" class="cn">{t}</text>')

def label(t, p, size=20, fill=INK, anchor="middle", weight=500, ls=0.12, halo=True, cls="cn"):
    h = f' paint-order="stroke" stroke="{PAPER}" stroke-width="5" stroke-linejoin="round"' if halo else ""
    return f'<text x="{p[0]}" y="{p[1]}" font-size="{size}" fill="{fill}" text-anchor="{anchor}" font-weight="{weight}" letter-spacing="{ls}em" class="{cls}"{h}>{t}</text>'

def marker(n, p, r=18):
    return (f'<g transform="translate({p[0]},{p[1]})"><circle r="{r}" fill="{INK}" stroke="{PAPER}" stroke-width="2.5"/>'
            f'<text font-size="{r * 1.15:.0f}" fill="{PAPER}" text-anchor="middle" dominant-baseline="central" font-weight="600" class="nm">{n}</text></g>')
ICON = {k: (lambda k=k: glyph(k, (0, 0), 36, fg=INK, bg=PAPER)) for k in ("P", "car", "tree", "walk", "home")}          # 徽章里的图形，取自 icons.py

def badge(icon, anchor, top, ring=ACC, text=None):
    """图标徽章：从物体上的一个点引一条点线到上方的圆形徽章。"""
    o = [line(anchor, (top[0], top[1] + 30), stroke=INK, stroke_width=1.4, stroke_dasharray="0.1 6", stroke_linecap="round"),
         f'<circle cx="{anchor[0]}" cy="{anchor[1]}" r="4" fill="{INK}"/>',
         f'<g transform="translate({top[0]},{top[1]})"><circle r="29" fill="{PAPER}" stroke="{ring}" stroke-width="2.6"/>{ICON[icon]()}</g>']
    if text: o.append(label(text, (top[0] + 40, top[1] + 7), size=20, anchor="start", weight=500, ls=0.06))
    return "".join(o)

def garrow(x, z0, z1, y, w=2.6, head=5.5, hw=6.4, fill=ACC):
    """躺在某个高度平面上的箭头，从 z0 指向 z1。"""
    sg = 1 if z1 > z0 else -1; zb = z1 - sg * head
    ps = [(x - w / 2, z0), (x + w / 2, z0), (x + w / 2, zb), (x + hw / 2, zb), (x, z1), (x - hw / 2, zb), (x - w / 2, zb)]
    return poly([pr(px, pz, y) for px, pz in ps], fill=fill, stroke=PAPER, stroke_width=1.6, stroke_linejoin="round")

def dim(p, q, text, off=(0, 0), tick=7, fill=INK):
    """尺寸线：两端短斜杠 + 数字。"""
    p = (p[0] + off[0], p[1] + off[1]); q = (q[0] + off[0], q[1] + off[1]); o = [line(p, q, stroke=fill, stroke_width=1.2)]
    for e in (p, q): o.append(line((e[0] - tick * .7, e[1] + tick * .7), (e[0] + tick * .7, e[1] - tick * .7), stroke=fill, stroke_width=1.6))
    return "".join(o), ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)

# ---------- 平面投影（俯视，上北）和平面上的图元 ----------
class Plan:
    def __init__(s, cx, cz, width): s.cx, s.cz, s.k = cx, cz, W / width
    def p(s, x, z): return (round((x - s.cx) * s.k + W / 2, 1), round((z - s.cz) * s.k + H / 2, 1))
    def m(s, v): return v * s.k
    def inside(s, x, z, pad=0): px, py = s.p(x, z); return -pad < px < W + pad and -pad < py < H + pad
    def rect(s, x0, x1, z0, z1, **a):
        (ax, ay), (bx, by) = s.p(x0, z0), s.p(x1, z1)
        return f'<rect x="{ax}" y="{ay}" width="{bx - ax:.1f}" height="{by - ay:.1f}"{attrs(a)}/>'
    def poly(s, xz, **a): return poly([s.p(x, z) for x, z in xz], **a)
    def line(s, a, b, **k): return line(s.p(*a), s.p(*b), **k)
    def circle(s, x, z, r_px, **a): c = s.p(x, z); return f'<circle cx="{c[0]}" cy="{c[1]}" r="{r_px:.1f}"{attrs(a)}/>'
    def pathd(s, xz, r=0):
        P = [s.p(x, z) for x, z in xz]
        if r <= 0 or len(P) < 3: return "M" + "L".join(f"{x} {y}" for x, y in P)
        def toward(p, q, dist):
            L = math.hypot(q[0] - p[0], q[1] - p[1]) or 1; t = min(dist, L / 2) / L
            return (p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t)
        d = f"M{P[0][0]} {P[0][1]}"
        for i in range(1, len(P) - 1):
            p1 = toward(P[i], P[i - 1], r); p2 = toward(P[i], P[i + 1], r)
            d += f"L{p1[0]:.1f} {p1[1]:.1f}Q{P[i][0]} {P[i][1]} {p2[0]:.1f} {p2[1]:.1f}"
        return d + f"L{P[-1][0]} {P[-1][1]}"
    def flow(s, xz, color, w=5, dash=None, r=16, head=None, casing=4, opacity=1):
        d = s.pathd(xz, r); o = ""
        if casing: o += f'<path d="{d}" fill="none" stroke="{PAPER}" stroke-width="{w + casing}" stroke-linecap="round" stroke-linejoin="round"/>'
        o += f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{w}" stroke-linejoin="round" stroke-linecap="{"round" if dash and dash.startswith("0") else "butt"}" opacity="{opacity}"'
        if dash: o += f' stroke-dasharray="{dash}"'
        if head: o += f' marker-end="url(#ah_{head})"'
        return o + "/>"

def plen(xz): return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(xz, xz[1:]))

def rlabel(t, p, deg, **k): return f'<g transform="rotate({deg} {p[0]} {p[1]})">{label(t, p, **k)}</g>'

def north_scale(P, bar_m, x=1500, y=1080, named=False):
    b = P.m(bar_m)
    # 从靠近指北针的右端固定比例尺；放大时尺身向左增长，才不会压住指北针。
    start = (f'<g id="scale" transform="translate({x + b:.1f},{y})"><g transform="translate({-b:.1f},0)">'
             if named else f'<g transform="translate({x},{y})">')
    o = [start, f'<rect x="-22" y="-52" width="{b + (44 if named else 122):.0f}" height="72" rx="6" fill="{PAPER}" fill-opacity=".86"/>']
    o.append(f'<rect x="0" y="-5" width="{b / 2:.1f}" height="5" fill="{INK}"/><rect x="{b / 2:.1f}" y="-5" width="{b / 2:.1f}" height="5" fill="{PAPER}" stroke="{INK}" stroke-width="1"/><rect x="0" y="-5" width="{b:.1f}" height="5" fill="none" stroke="{INK}" stroke-width="1"/>')
    for i, t in enumerate(("0", f"{bar_m // 2}", f"{bar_m} m")): o.append(f'<text x="{b * i / 2:.1f}" y="-13" font-size="16" fill="{INK}" text-anchor="middle" class="nm">{t}</text>')
    nx = b + 62
    # 镜头缩放时指北针保持屏幕大小，不能嵌在随地图缩放的比例尺里。
    if named:
        o.append(f'</g></g><g id="compass" transform="translate({x + nx:.1f},{y - 14})">')
    else:
        o.append(f'<g transform="translate({nx:.1f},-14)">')
    o.append(f'<circle r="22" fill="{PAPER}" stroke="{INK}" stroke-width="1.3"/><path d="M0 -17L7 10L0 5L-7 10Z" fill="{INK}"/><text y="-28" font-size="15" font-weight="600" fill="{INK}" text-anchor="middle" class="nm">N</text></g>')
    if not named: o.append('</g>')
    return "".join(o)

def pcar(P, x, z, along, fill="#ffffff"):
    c = P.p(x, z); l, w = P.m(4.5), P.m(1.8)
    return (f'<g transform="translate({c[0]},{c[1]}) rotate({0 if along == "x" else 90})"><rect x="{-l / 2:.1f}" y="{-w / 2:.1f}" width="{l:.1f}" height="{w:.1f}" rx="{w * .3:.1f}" fill="{fill}" stroke="{INK2}" stroke-width=".9"/>'
            f'<rect x="{-l * .2:.1f}" y="{-w * .36:.1f}" width="{l * .4:.1f}" height="{w * .72:.1f}" rx="{w * .14:.1f}" fill="#cdd8d8" stroke="{INK2}" stroke-width=".5"/></g>')

def tri(P, x, z, deg, color, size=11):
    c = P.p(x, z); return f'<path d="M0 {-size}L{size * .85:.1f} {size * .7:.1f}L{-size * .85:.1f} {size * .7:.1f}Z" fill="{color}" transform="translate({c[0]},{c[1]}) rotate({deg})"/>'

def pdim(P, a, b, text, side=1, size=17):
    """平面上的尺寸线：两端短斜杠，数字写在线旁。"""
    p, q = P.p(*a), P.p(*b); o = [line(p, q, stroke=INK, stroke_width=1.1)]
    for e in (p, q): o.append(line((e[0] - 5, e[1] + 5), (e[0] + 5, e[1] - 5), stroke=INK, stroke_width=1.5))
    mx, my = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
    if abs(p[0] - q[0]) < 1: o.append(rlabel(text, (mx + 15 * side, my + 5), -90, size=size, cls="nm", ls=0.02, weight=500))
    else: o.append(label(text, (mx, my - 9 * side + (0 if side > 0 else 12)), size=size, cls="nm", ls=0.02, weight=500))
    return "".join(o)

@dataclass
class Drawing:
    sid: str
    layers: dict
    vig: str = "vigp"
    top: str = ""
    scale: tuple = ()

    def content(self, named=False):
        # 样张页把所有 symbol 放在同一文档里；独立 SVG 才能共用 base 等图层名。
        def group(name, body):
            return f'<g id="{name}">{body}</g>' if named else body
        body = "".join(group(name, parts) for name, parts in self.layers.items())
        top = group("labels", self.top) if self.top else ""
        if self.scale: top += north_scale(*self.scale, named=named)
        return (f'<rect width="{W}" height="{H}" fill="{PAPER}"/>{body}'
                f'<rect width="{W}" height="{H}" fill="url(#{self.vig})"/>{top}')

    def symbol(self):
        return f'<symbol id="{self.sid}" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid slice">{self.content()}</symbol>'

fmt = lambda d: f"{int(round(d / 10) * 10)} m" if d < 1000 else f"{d / 1000:.1f} km"
DEFS2 = ("<defs>" + "".join(f'<marker id="ah_{k}" viewBox="0 0 10 10" refX="5.5" refY="5" markerWidth="3.6" markerHeight="3.6" orient="auto-start-reverse"><path d="M0 0.600L10 5L0 9.400z" fill="{c}"/></marker>'
                             for k, c in (("t", TEAL), ("i", INK), ("a", ACC))) +
         f'<radialGradient id="vigp" cx=".5" cy=".5" r=".74"><stop offset=".66" stop-color="{PAPER}" stop-opacity="0"/><stop offset="1" stop-color="{PAPER}" stop-opacity="1"/></radialGradient></defs>')
