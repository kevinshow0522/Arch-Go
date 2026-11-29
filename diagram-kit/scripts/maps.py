"""地图类分析图：区位、交通。
底图是提亮去色的影像，按几块矩形拼贴出不规则的边，拼贴之外只留细的路网线。
颜色只用一个强调色，集中在基地、节点和联系箭头上；道路、铁路、地铁用深灰。"""
import math
from core import *
from project import *

# ---------- 底图的拼贴范围 ----------
MOS = [(-1650, 1150, -1050, 700), (-1930, 600, -800, 450), (-900, 1250, -1190, -300), (-1300, 300, 300, 800), (200, 1235, -500, 770)]
P0 = Plan(-430, -190, 3400)

def _r(a): (x0, y0), (x1, y1) = P0.p(a[0], a[2]), P0.p(a[1], a[3]); return f'x="{x0}" y="{y0}" width="{x1 - x0:.1f}" height="{y1 - y0:.1f}"'
DEFS4 = ('<defs><clipPath id="mosin">' + "".join(f"<rect {_r(a)}/>" for a in MOS) + '</clipPath>'
         f'<mask id="mosout" maskUnits="userSpaceOnUse" x="0" y="0" width="{W}" height="{H}"><rect width="{W}" height="{H}" fill="#fff"/>' + "".join(f'<rect {_r(a)} fill="#000"/>' for a in MOS) + '</mask>'
         f'<marker id="ah_a2" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0.400L10 5L0 9.600z" fill="{ACC}"/></marker>'
         f'<marker id="ah_a3" viewBox="0 0 10 10" refX="4" refY="5" markerWidth="3.300" markerHeight="3.300" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="{ACC}"/></marker>'
         f'<radialGradient id="siteglow"><stop offset="0" stop-color="{ACC}" stop-opacity=".62"/><stop offset=".3" stop-color="{ACC}" stop-opacity=".42"/><stop offset=".62" stop-color="{ACC}" stop-opacity=".14"/><stop offset="1" stop-color="{ACC}" stop-opacity="0"/></radialGradient>'
         f'<radialGradient id="sitedisc" cx=".42" cy=".36" r=".72"><stop offset="0" stop-color="#e88d72"/><stop offset=".6" stop-color="{ACC}"/><stop offset="1" stop-color="#c2503a"/></radialGradient></defs>')
PT = Plan(118, -138, 1010)
MOS_T = [(-330, 560, -430, 160), (-387, 300, -300, 110), (-200, 600, -475, -150), (-100, 600, -200, 199), (-300, 220, 60, 199)]

def _rt(a): (x0, y0), (x1, y1) = PT.p(a[0], a[2]), PT.p(a[1], a[3]); return f'x="{x0}" y="{y0}" width="{x1 - x0:.1f}" height="{y1 - y0:.1f}"'
DEFS6 = ('<defs><clipPath id="mosin2">' + "".join(f"<rect {_rt(a)}/>" for a in MOS_T) + '</clipPath>'
         f'<mask id="mosout2" maskUnits="userSpaceOnUse" x="0" y="0" width="{W}" height="{H}"><rect width="{W}" height="{H}" fill="#fff"/>' + "".join(f'<rect {_rt(a)} fill="#000"/>' for a in MOS_T) + '</mask></defs>')

# ---------- 箭头：色带分粗细，头部带缺口 ----------
def cased(P, xz, color, w, casing, r=16, dash=None, **extra):
    d = P.pathd(xz, r); a = "".join(f' {k.replace("_", "-")}="{v}"' for k, v in extra.items())
    return (f'<path d="{d}" fill="none" stroke="{PAPER}" stroke-width="{w + casing}" stroke-linejoin="round"/>'
            f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{w}" stroke-linejoin="round"' + (f' stroke-dasharray="{dash}"' if dash else "") + a + "/>")

def _unit(a, b):
    d = math.hypot(b[0] - a[0], b[1] - a[1]) or 1; return ((b[0] - a[0]) / d, (b[1] - a[1]) / d), d

def arrowhead(tip, u, L, Wd, fill=ACC):
    """带缺口的箭头头部。"""
    ux, uy = u; nx, ny = -uy, ux
    ps = [tip, (tip[0] - ux * L + nx * Wd / 2, tip[1] - uy * L + ny * Wd / 2), (tip[0] - ux * L * .66, tip[1] - uy * L * .66), (tip[0] - ux * L - nx * Wd / 2, tip[1] - uy * L - ny * Wd / 2)]
    return f'<polygon points="{pts([(round(x, 1), round(y, 1)) for x, y in ps])}" fill="{fill}" stroke="{PAPER}" stroke-width="1.6" stroke-linejoin="round"/>'

def ribbon(P, xz, w, uid, dash=None, fade=120, chev=False, head=(17, 15), r=16):
    """一条流线：白边 + 细暗边 + 色带，尾部渐隐，可带内部方向小尖角；头部是带缺口的箭头。"""
    px = [P.p(*q) for q in xz]; (ul, dl) = _unit(px[-2], px[-1]); hl, hw = head or (0, 0)
    last = (xz[-1][0] - (xz[-1][0] - xz[-2][0]) / (dl / P.k) * hl * .6 / P.k, xz[-1][1] - (xz[-1][1] - xz[-2][1]) / (dl / P.k) * hl * .6 / P.k)
    d = P.pathd(list(xz[:-1]) + [last], r); o = []; pre = ""
    if fade:
        (u0, _) = _unit(px[0], px[1]); s = px[0]
        pre = (f'<linearGradient id="fg{uid}" gradientUnits="userSpaceOnUse" x1="{s[0]}" y1="{s[1]}" x2="{s[0] + u0[0] * fade:.1f}" y2="{s[1] + u0[1] * fade:.1f}"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>'
               f'<mask id="fm{uid}" maskUnits="userSpaceOnUse" x="0" y="0" width="{W}" height="{H}"><rect width="{W}" height="{H}" fill="url(#fg{uid})"/></mask>')
    o.append(f'<path d="{d}" fill="none" stroke="{PAPER}" stroke-width="{w + 5.5}" stroke-linejoin="round" stroke-linecap="butt"/>')
    if not dash: o.append(f'<path d="{d}" fill="none" stroke="{GREY}" stroke-opacity=".5" stroke-width="{w + 1.5}" stroke-linejoin="round"/>')
    o.append(f'<path d="{d}" fill="none" stroke="{ACC}" stroke-width="{w}" stroke-linejoin="round"' + (f' stroke-dasharray="{dash}"' if dash else "") + "/>")
    if chev:                                                     # 色带里的方向小尖角
        for a, b in zip(px, px[1:]):
            (u, L) = _unit(a, b); t = 46
            while t < L - 40:
                c = (a[0] + u[0] * t, a[1] + u[1] * t); ang = math.degrees(math.atan2(u[1], u[0]))
                o.append(f'<path d="M-2.800 {-w * .27:.1f}L1 0L-2.800 {w * .27:.1f}" fill="none" stroke="{PAPER}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" transform="translate({c[0]:.1f},{c[1]:.1f}) rotate({ang:.1f})"/>'); t += 58
    body = pre + (f'<g mask="url(#fm{uid})">' if fade else "<g>") + "".join(o) + "</g>"
    return body + (arrowhead(px[-1], ul, hl, hw) if head else "")

def pill(p, text, solid=True, anchor="middle"):
    w = sum(17 if not ch.isascii() else 9.2 for ch in text) + 22; h = 27; x = p[0] - w / 2 if anchor == "middle" else p[0]
    return (f'<rect x="{x:.1f}" y="{p[1] - h / 2:.1f}" width="{w:.0f}" height="{h}" rx="{h / 2}" fill="{ACC if solid else PAPER}" stroke="{ACC}" stroke-width="1.5"/>'
            f'<text x="{x + w / 2:.1f}" y="{p[1] + 5.700:.1f}" font-size="16" font-weight="600" fill="{PAPER if solid else ACC_D}" text-anchor="middle" letter-spacing=".06em" class="cn">{text}</text>')

# ---------- 节点和标注点 ----------
def name(t, p, sub=None, anchor="middle", size=20, sub_size=16):
    s = label(t, p, size=size, weight=700, ls=0.12, anchor=anchor)
    if sub: s += label(sub, (p[0], p[1] + size + 3), size=sub_size, cls="nm", ls=0.03, fill=ACC_D, anchor=anchor, weight=600)
    return s
KIND = {"商业中心": "shop", "体育馆": "stadium", "公园": "tree", "火车站": "train"}
PICT = {
 "shop": f'<path d="M-8 -8.500h16l2.200 6.200h-20.400z" fill="{PAPER}"/><path d="M-7.600 -.600h15.200v9.400h-15.200z" fill="{PAPER}"/><rect x="-2.300" y="3" width="4.600" height="5.800" fill="{ACC}"/>',
 "stadium": f'<ellipse rx="10" ry="6.800" fill="none" stroke="{PAPER}" stroke-width="2.200"/><ellipse rx="4.800" ry="2.800" fill="{PAPER}"/>',
 "tree": f'<circle cy="-3.200" r="6.800" fill="{PAPER}"/><rect x="-1.400" y="2" width="2.800" height="7.500" rx=".8" fill="{PAPER}"/>',
 "train": f'<rect x="-6.500" y="-9" width="13" height="13.500" rx="3.200" fill="{PAPER}"/><rect x="-4.300" y="-6.300" width="8.600" height="4.800" rx="1.200" fill="{ACC}"/><circle cx="-3.200" cy="1.400" r="1.200" fill="{ACC}"/><circle cx="3.200" cy="1.400" r="1.200" fill="{ACC}"/><path d="M-4 5.500l-2.600 4M4 5.500l2.600 4" stroke="{PAPER}" stroke-width="2" stroke-linecap="round"/>',
}

def dest_node(p, kind, r=19):
    """目的地节点：淡晕 + 细环 + 白色间隙 + 实心圆，圆里是表示类型的图形。"""
    return (f'<g transform="translate({p[0]},{p[1]})"><circle r="{r * 2:.0f}" fill="{ACC}" fill-opacity=".13"/><circle r="{r * 1.45:.1f}" fill="{PAPER}" fill-opacity=".92" stroke="{ACC}" stroke-width="1.900"/>'
            f'<circle r="{r}" fill="{ACC}"/><g transform="scale({r / 19:.2f})">{PICT[kind]}</g></g>')

def hub2(p, r=23):
    """交通枢纽节点：比目的地大一档，外面多一圈放射短线。"""
    return (f'<g transform="translate({p[0]},{p[1]})"><circle r="{r * 2.2:.0f}" fill="{ACC}" fill-opacity=".12"/><circle r="{r * 1.72:.1f}" fill="none" stroke="{ACC}" stroke-width="6" stroke-dasharray="1.700 8.650"/>'
            f'<circle r="{r * 1.36:.1f}" fill="{PAPER}" fill-opacity=".94" stroke="{ACC}" stroke-width="2.200"/><circle r="{r}" fill="{ACC}"/>'
            f'<text font-size="{r * 1.12:.0f}" font-weight="700" fill="{PAPER}" text-anchor="middle" dominant-baseline="central" class="nm" y="1">M</text></g>')

def minor_node(p, kind, r=15):
    """次一级的点（公交站）：深灰实心圆 + 白隙 + 细环，圆里是图形。"""
    g = {"bus": f'<rect x="-5.200" y="-6.200" width="10.400" height="11.400" rx="2.200" fill="{PAPER}"/><rect x="-3.700" y="-4.400" width="7.400" height="4.200" rx=".8" fill="{GREY}"/><circle cx="-2.800" cy="2.600" r="1.100" fill="{GREY}"/><circle cx="2.800" cy="2.600" r="1.100" fill="{GREY}"/>'}[kind]
    return (f'<g transform="translate({p[0]},{p[1]})"><circle r="{r * 1.42:.1f}" fill="{PAPER}" fill-opacity=".92" stroke="{GREY}" stroke-width="1.300"/><circle r="{r}" fill="{GREY}"/><g transform="scale({r / 10.5:.2f})">{g}</g></g>')

def nmark(n, p, anchor=None, k=1.0):
    """编号点：双环，带一条引线指到确切位置。"""
    o = ""
    if anchor:
        (u, L) = _unit(anchor, p); e = (p[0] - u[0] * 17.5 * k, p[1] - u[1] * 17.5 * k)
        o += f'<path d="M{anchor[0]} {anchor[1]}L{e[0]:.1f} {e[1]:.1f}" stroke="{INK}" stroke-width="1.1"/><circle cx="{anchor[0]}" cy="{anchor[1]}" r="3.600" fill="{INK}" stroke="{PAPER}" stroke-width="1.6"/>'
    return (o + f'<g transform="translate({p[0]},{p[1]}) scale({k})"><circle r="17.500" fill="{PAPER}" stroke="{INK}" stroke-width="1"/><circle r="13" fill="{INK}"/>'
            f'<text font-size="16" fill="{PAPER}" text-anchor="middle" dominant-baseline="central" font-weight="600" class="nm">{n}</text></g>')

def badge_icon(p, kind, r=13, ring=ACC):
    g = {"walk": f'<circle cy="-6.200" r="2" fill="{INK}"/><path d="M-1.800 -3.600h3.400l1.400 5-1.500.500-.900-3-.300 3.300 2.200 5.600-1.700.600-2-5-1.200 5-1.700-.400L-2.200 3z" fill="{INK}"/>',
         "bus": f'<rect x="-5.200" y="-6.200" width="10.400" height="11.400" rx="2.200" fill="{PAPER}"/><rect x="-3.700" y="-4.400" width="7.400" height="4.200" rx=".8" fill="{INK}"/><circle cx="-2.800" cy="2.600" r="1.100" fill="{INK}"/><circle cx="2.800" cy="2.600" r="1.100" fill="{INK}"/>'}[kind]
    fill, st = (INK, PAPER) if kind == "bus" else (PAPER, ring)
    return f'<g transform="translate({p[0]},{p[1]})"><circle r="{r}" fill="{fill}" stroke="{st}" stroke-width="2.200"/><g transform="scale({r / 12:.2f})">{g}</g></g>'

# ---------- 区位 ----------
def location_scene():
    P = P0; o = []; top = []
    sx0, sx1, sz0, sz1 = SITE; c0 = ((sx0 + sx1) / 2, (sz0 + sz1) / 2); dist = lambda q: math.hypot(q[0] - c0[0], q[1] - c0[1]); c = P.p(*c0)
    # 拼贴之外：只留路网细线
    out = "".join(P.line((x, -1600), (x, 1300), stroke=OUT, stroke_width=1) for x in GX) + "".join(P.line((-2300, z), (1500, z), stroke=OUT, stroke_width=1) for z in GZ)
    o.append(f'<g mask="url(#mosout)">{out}</g>')
    # 拼贴之内：浅灰影像，几块深浅略有差别，绿地带一点淡绿
    i0 = P.p(-2000, -2000)
    inn = [f'<image href="base/city.jpg" x="{i0[0]}" y="{i0[1]}" width="{P.m(4000):.1f}" height="{P.m(4000):.1f}" preserveAspectRatio="none" style="mix-blend-mode:multiply"/>']
    for a, op in (((-1930, -1650, -800, 450), .34), ((-1300, 300, 700, 800), .30), ((1150, 1250, -1190, 770), .26), ((-900, 1150, -1190, -1050), .22), ((-1650, -900, -1050, -800), .16)): inn.append(P.rect(*a, fill=PAPER, fill_opacity=op))
    for a in ((-829, -600, -320, -138), (617 + 11, 862 - 11, 360 + 17, 605 - 11)): inn.append(P.rect(*a, fill="#a9c08f", fill_opacity=.34, style="mix-blend-mode:multiply"))
    o.append(f'<g clip-path="url(#mosin)">{"".join(inn)}</g>')
    # 道路等级：快速路、主干路深灰带白边；次干路细灰；铁路点划线；地铁虚线
    for xz in ([(-853, -1500), (-853, 1300)], [(863, -1500), (863, 1300)], [(-2300, -860), (1500, -860)], [(-2300, 605), (1500, 605)], [(-2300, 115), (1500, 115)], [(-118, -1500), (-118, 1300)]):
        o.append(P.flow(xz, MID, w=1.5, casing=0))
    rail = [(-1420, -1500), (-1415, -400), (-1400, 300), (-1330, 900), (-1200, 1300)]
    o.append(cased(P, rail, GREY, 1.8, 3, r=60, dash="11 4 2 4"))
    o.append(cased(P, FREEWAY, GREY, 4.6, 5, r=60)); o.append(cased(P, [(-1745, 218), (-1560, 160), (-1343, 118)], GREY, 2.4, 3, r=30))
    for xz in ([(-2300, -126), (1500, -126)], [(128, -1500), (128, 1300)]): o.append(cased(P, xz, GREY, 2.8, 3.5))
    for xz in ([(372, -1500), (372, 1300)], [(-2300, -370), (1500, -370)]): o.append(cased(P, xz, GREY, 2, 3, dash="9 6"))
    for x, z in ((372, -860), (372, 115), (372, 600), (-850, -370), (-363, -370), (860, -370), (-1343, -370)): o.append(P.circle(x, z, 8.5, fill=PAPER, stroke=GREY, stroke_width=2.2) + P.circle(x, z, 3, fill=GREY))
    # 500 m / 1 km
    for r, t in ((500, "500 m"), (1000, "1 km")):
        rr = P.m(r); o.append(f'<circle cx="{c[0]}" cy="{c[1]}" r="{rr:.1f}" fill="none" stroke="{GREY}" stroke-width="1.1" stroke-dasharray="6 6" opacity=".7"/>')
        top.append(label(t, (c[0] + rr * .94 + 8, c[1] - rr * .342 - 4), size=17, cls="nm", ls=0.04, anchor="start", fill=ACC_D, weight=600))
    # —— 以下是全图仅有的颜色 ——
    R = 44                                                         # 基地实心圆的半径（像素）
    def arc(r, a0, a1):                                            # 以基地为圆心的一段弧，角度按屏幕顺时针
        x0, y0 = c[0] + r * math.cos(math.radians(a0)), c[1] + r * math.sin(math.radians(a0)); x1, y1 = c[0] + r * math.cos(math.radians(a1)), c[1] + r * math.sin(math.radians(a1))
        return f"M{x0:.1f} {y0:.1f}A{r:.1f} {r:.1f} 0 {1 if (a1 - a0) % 360 > 180 else 0} 1 {x1:.1f} {y1:.1f}"
    # 基地的色晕和细同心线：画在箭头下面
    o.append(f'<circle cx="{c[0]}" cy="{c[1]}" r="{R * 3.5:.0f}" fill="url(#siteglow)" style="mix-blend-mode:multiply"/>')
    for rr, col, op, w in ((1.62, PAPER, .9, 1.7), (2.0, ACC, .55, 1.1), (2.5, PAPER, .75, 1.3), (3.1, ACC, .32, 1), (3.75, PAPER, .5, 1)):
        o.append(f'<circle cx="{c[0]}" cy="{c[1]}" r="{R * rr:.1f}" fill="none" stroke="{col}" stroke-opacity="{op}" stroke-width="{w}"/>')
    for a0, a1 in ((300, 75), (165, 250)): o.append(f'<path d="{arc(R * 1.42, a0, a1)}" fill="none" stroke="{ACC}" stroke-opacity=".3" stroke-width="9"/>')
    def edge(q, off):                                              # 从基地圆环边缘到 q 方向的一点
        b = P.p(*q); L = math.hypot(b[0] - c[0], b[1] - c[1]); return (c[0] + (b[0] - c[0]) / L * off, c[1] + (b[1] - c[1]) / L * off), b, L
    # 次要联系：虚线双向箭头，连到四个目的地
    dests = [("商业中心", (-240, -860), "start", (42, -12)), ("体育馆", (-730, -982), "end", (-42, -6)), ("公园", (-714, -229), "end", (-42, -20)), ("火车站", (-1220, -248), "end", (-42, -6))]
    PX = Plan(W / 2, H / 2, W)                                    # 像素坐标下用同一套流线画法
    for di, (nm, q, anc, off) in enumerate(dests):
        s, b, L = edge(q, R + 20); e = (b[0] - (b[0] - c[0]) / L * 34, b[1] - (b[1] - c[1]) / L * 34)
        o.append(ribbon(PX, [s, e], 3.4, f"d{di}", dash="11 6", fade=0, head=(22, 18)))
        top.append(dest_node(b, KIND[nm])); top.append(name(nm, (b[0] + off[0], b[1] + off[1]), fmt(dist(q)), anchor=anc, size=22, sub_size=18))
    # 步行联系：点线，到地铁换乘站
    st = P.p(372, -370); s, b, L = edge((372, -370), R + 18); e = (b[0] - (b[0] - c[0]) / L * 47, b[1] - (b[1] - c[1]) / L * 47); dm = dist((372, -370))
    (uw, _) = _unit(s, e); e2 = (e[0] - uw[0] * 12, e[1] - uw[1] * 12)
    o.append(f'<path d="M{s[0]:.1f} {s[1]:.1f}L{e2[0]:.1f} {e2[1]:.1f}" fill="none" stroke="{PAPER}" stroke-width="8"  stroke-linecap="round"/>'
             f'<path d="M{s[0]:.1f} {s[1]:.1f}L{e2[0]:.1f} {e2[1]:.1f}" fill="none" stroke="{ACC}" stroke-width="4.200" stroke-dasharray="0.1 8.500" stroke-linecap="round"/>')
    o.append(arrowhead(e, uw, 20, 17)); top.append(badge_icon((s[0] + uw[0] * 14, s[1] + uw[1] * 14), "walk", r=17))
    top.append(hub2(st)); top.append(name("地铁换乘站", (st[0] + 52, st[1] - 6), fmt(dm), anchor="start", size=22, sub_size=18))
    # 主要联系：从快速路出口到基地，粗实线双向箭头
    car = [(-1690, 205), (-1560, 160), (-1343, 118), (-113, 118), (-113, -14)]
    d = P.pathd(car, 18)
    o.append(ribbon(P, car, 8, "lp", fade=150, chev=True, head=(34, 29), r=18))
    a = P.p(-700, 118); top.append(pill((a[0], a[1] - 24), "车行"))
    drive = plen([(-1343, 118), (-113, 118), (-113, -121), (GATE_X - 2, -121), (GATE_X - 2, -98)])
    # 基地：实心圆 + 白字，圆外两段断开的白弧
    for a0, a1 in ((150, 350), (25, 112)): top.append(f'<path d="{arc(R * 1.19, a0, a1)}" fill="none" stroke="{PAPER}" stroke-opacity=".93" stroke-width="5.500"/>')
    top.append(f'<circle cx="{c[0]}" cy="{c[1]}" r="{R}" fill="url(#sitedisc)"/>')
    top.append(f'<text x="{c[0] + 1.800}" y="{c[1] + 1}" font-size="27" font-weight="700" fill="{PAPER}" text-anchor="middle" dominant-baseline="central" letter-spacing=".12em" class="cn">基地</text>')
    # 黑色的字：片区名、路名
    for t, q in (("老城商业区", (-560, -600)), ("居住区", (760, 250)), ("居住区", (-380, 560)), ("工业仓储区", (-1130, 420))): top.append(label(t, P.p(*q), size=19, weight=700, ls=0.22, fill=INK))
    f = P.p(-1590, 470); top.append(rlabel("快速路", f, 68, size=18, fill=INK, ls=0.35, weight=700))
    e = P.p(-1343, 118); top.append(label("快速路出口", (e[0] + 6, e[1] + 34), size=18, weight=700, ls=0.1))
    top.append(label("和平路", P.p(930, -147), size=17, fill=INK, ls=0.35, weight=600)); top.append(rlabel("城东大道", P.p(104, 500), -90, size=17, fill=INK, ls=0.35, weight=600))
    top.append(label("地铁线", P.p(-1700, -390), size=15, fill=INK2, ls=0.2, weight=600, anchor="start")); top.append(rlabel("铁路", P.p(-1436, -700), -90, size=15, fill=INK2, ls=0.3, weight=600))
    mq = P.p(-240, -860)
    top.append(f'<circle cx="{e[0]}" cy="{e[1]}" r="11" fill="{PAPER}" stroke="{ACC}" stroke-width="3.200"/><circle cx="{e[0]}" cy="{e[1]}" r="4.200" fill="{ACC}"/>')
    for i, (an, off) in enumerate((((st[0] + 8, st[1] - 38), (22, -36)), ((mq[0] - 22, mq[1] + 20), (-30, 30)), ((e[0] - 9, e[1] - 9), (-30, -36)))): top.append(nmark(i + 1, (an[0] + off[0], an[1] + off[1]), an, k=1.2))
    top.append(north_scale(P, 500, x=1380, y=1068))
    return wrap("loc", "".join(o) + "".join(top[:-1]), top[-1], vig="vigp"), dict(metro=int(round(dm / 10) * 10), drive=round(drive / 1000, 1), dests={n: fmt(dist(q)) for n, q, _, _ in dests})

# ---------- 交通 ----------
def traffic_scene():
    P = PT; o = []; top = []
    sx0, sx1, sz0, sz1 = SITE; n = -86
    # 拼贴之外：只留路网细线
    out = "".join(P.line((x, -800), (x, 600), stroke=OUT, stroke_width=1) for x in GX) + "".join(P.line((-800, z), (1000, z), stroke=OUT, stroke_width=1) for z in GZ)
    o.append(f'<g mask="url(#mosout2)">{out}</g>')
    # 拼贴之内：浅灰影像；街道再用半透明的白提亮，街区边界才清楚
    i0 = P.p(-600, -600)
    inn = [f'<image href="base/dist.jpg" x="{i0[0]}" y="{i0[1]}" width="{P.m(1200):.1f}" height="{P.m(1200):.1f}" preserveAspectRatio="none" style="mix-blend-mode:multiply"/>']
    for r in RZ: inn.append(P.rect(-800, 800, r - HALF, r + HALF, fill=PAPER, fill_opacity=.42))
    for r in RX: inn.append(P.rect(r - HALF, r + HALF, -800, 800, fill=PAPER, fill_opacity=.42))
    for a, op in (((-387, -330, -300, 110), .30), ((-300, 220, 160, 199), .28), ((560, 600, -475, 199), .26), ((-200, 560, -475, -430), .20)): inn.append(P.rect(*a, fill=PAPER, fill_opacity=op))
    o.append(f'<g clip-path="url(#mosin2)">{"".join(inn)}</g>')
    # 基地
    o.append(P.rect(sx0, sx1, sz0, sz1, fill=PAPER, fill_opacity=.55)); o.append(P.rect(sx0, sx1, sz0, sz1, fill=ACC, fill_opacity=.14))
    o.append(P.poly([(BX0, n), (NX0, n), (NX0, NZ), (NX1, NZ), (NX1, n), (BX1, n), (BX1, BZ1), (BX0, BZ1)], fill=ACC, stroke=ACC_D, stroke_width=1.6))
    o.append(P.rect(sx0, sx1, sz0, sz1, fill="none", stroke=GREY, stroke_width=1.6, stroke_dasharray="10 4 2 4"))
    for xz in ([(372, -480), (372, 200)], [(-400, -370), (640, -370)]): o.append(cased(P, xz, GREY, 2.2, 3.5, dash="10 6"))
    g_in, g_out = GATE_X - 1.9, GATE_X + 1.9
    for k, xz in enumerate(([(104, -117), (300, -117)], [(100, -117), (123, -117), (123, 44)], [(100, -117), (118, -117), (133, -131), (133, -300)])):
        o.append(ribbon(P, xz, 4.6, f"o{k}", dash="13 7", fade=0, head=(24, 20), r=12))
    o.append(ribbon(P, [(g_out, -93), (g_out, -117), (108, -117)], 4.6, "om", dash="13 7", fade=0, head=None, r=10))
    o.append(ribbon(P, [(-330, -121), (-146, -121)], 5.8, "iw", fade=150, head=(26, 22)))
    o.append(ribbon(P, [(-123, -440), (-123, -150)], 5.8, "in", fade=150, head=(26, 22)))
    o.append(ribbon(P, [(-113, 150), (-113, -121), (g_in, -121), (g_in, -93)], 9.5, "im", fade=170, chev=True, head=(34, 29), r=16))
    walk = [(BX1 + 3, -86), (95, -97.5), (106, -106), (106, -146), (150, -146), (150, -350), (332, -350)]; dw = P.pathd(walk, 10)
    o.append(f'<path d="{dw}" fill="none" stroke="{PAPER}" stroke-width="8.500" stroke-linecap="round"/><path d="{dw}" fill="none" stroke="{ACC}" stroke-width="4.600" stroke-dasharray="0.1 9.500" stroke-linecap="round"/>')
    e = P.p(*walk[-1]); o.append(arrowhead((e[0] + 16, e[1]), (1, 0), 22, 18))
    for x, z in ((106, -109), (106, -143), (112, -146), (144, -146)): o.append(P.circle(x, z, 6.5, fill=PAPER, stroke=ACC, stroke_width=2.4))
    Lw = plen(walk[:-1] + [(350, -350)]); Lr = int(round(Lw / 10) * 10); mins = int(round(Lw / 75))
    # 点和文字：和区位图同一档大小
    st = P.p(372, -370); top.append(hub2(st)); top.append(name("地铁换乘站", (st[0] + 52, st[1] - 6), anchor="start", size=22))
    for x, z in ((-46, -110.5), (26, -141.5)): top.append(minor_node(P.p(x, z), "bus"))
    top.append(label("公交站", (P.p(26, -141.5)[0], P.p(26, -141.5)[1] - 30), size=18, fill=INK, ls=0.08, weight=700))
    top.append(badge_icon(P.p(BX1 + 3, -86), "walk", r=17))
    top.append(label("停车楼", P.p(47, -56), size=22, fill=PAPER, weight=700, ls=0.14, halo=False))
    top.append(label("和平路", P.p(-250, -137), size=20, fill=INK, ls=0.4, weight=700)); top.append(rlabel("城东大道", P.p(117, 110), -90, size=20, fill=INK, ls=0.4, weight=700))
    top.append(label("居住区", P.p(74, -235), size=20, fill=INK, ls=0.3, weight=700))
    a = P.p(-30, -121); top.append(pill((a[0], a[1] - 24), "进场")); a = P.p(215, -117); top.append(pill((a[0], a[1] + 24), "出场", solid=False))
    a = P.p(150, -250); top.append(pill((a[0] + 16, a[1]), f"步行 {Lr} m · 约 {mins} 分钟", solid=False, anchor="start"))
    for i, (an, off) in enumerate((((-113, -121), (-40, 40)), ((123, -117), (44, 38)), ((106, -126), (-46, -34)))):
        q = P.p(*an); top.append(nmark(i + 1, (q[0] + off[0], q[1] + off[1]), q, k=1.2))
    top.append(north_scale(P, 200, x=1290, y=1068))
    return wrap("tra", "".join(o) + "".join(top[:-1]), top[-1], vig="vigp"), dict(walk=Lr, mins=mins)
