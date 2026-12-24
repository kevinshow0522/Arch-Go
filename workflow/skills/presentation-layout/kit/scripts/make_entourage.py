"""把公有领域的剪影（assets/entourage/raw/ 里的 SVG）整理成画图脚本能直接用的素材库 assets/entourage/entourage.json。

每个素材统一成：脚下（车是轮底）在原点，人按身高 1、车按车长 1 缩放；按原图的明暗分成几层。
多人的一张图按左右位置拆成单个人。需要 svgelements（pip install svgelements）；画图脚本本身不需要它。
来源都是 openclipart.org，CC0 公有领域，清单见 assets/entourage/SOURCES.md。"""
import json
from pathlib import Path as P
from svgelements import SVG, Shape, Path, Move, Line, CubicBezier, QuadraticBezier, Close, Arc

RAW = P(__file__).resolve().parent.parent / "assets" / "entourage" / "raw"
# 名字: (文件编号, 类别, 真实尺寸（人是身高、车是车长，米）, 拆成几个（0 不拆）, 取第几个)
SPEC = {
 "m1": (268051, "person", 1.78, 0, 0), "m2": (298220, "person", 1.78, 0, 0), "w1": (202072, "person", 1.68, 0, 0), "w2": (247372, "person", 1.66, 0, 0), "w3": (78061, "person", 1.66, 0, 0),
 "couple": (262183, "person", 1.76, 0, 0), "dog": (252173, "person", 1.72, 0, 0), "shop": (77239, "person", 1.66, 0, 0), "student": (77251, "person", 1.74, 0, 0),
 "b1": (226095, "person", 1.80, 5, 0), "b2": (226095, "person", 1.76, 5, 1), "b3": (226095, "person", 1.66, 5, 2), "b4": (226095, "person", 1.82, 5, 3), "b5": (226095, "person", 1.70, 5, 4),
 "women5": (307717, "person", 1.74, 0, 0),      # 五个人连成一个轮廓，拆不开，整组用
 "bike1": (249626, "person", 1.72, 0, 0), "bike2": (6934, "person", 1.78, 0, 0), "bike3": (4823, "person", 1.70, 0, 0),
 "sedan": (13824, "car", 4.75, 0, 0), "sedan2": (232991, "car", 4.7, 0, 0), "coupe": (190006, "car", 4.6, 0, 0), "wagon": (1652, "car", 4.25, 0, 0), "bus": (9799, "car", 11.5, 0, 0),
 "front": (342177, "front", 1.85, 0, 0), "front2": (345925, "front", 1.8, 0, 0), "busfront": (9801, "front", 2.55, 0, 0),
}

def lum(c):
    if c is None or c.value is None: return None
    return (0.299 * c.red + 0.587 * c.green + 0.114 * c.blue) / 255

def subpaths(svg):
    """所有有填充的子路径：(明暗, 子路径, 外框)。"""
    out = []
    for e in svg.elements():
        if not isinstance(e, Shape): continue
        t = lum(e.fill)
        if t is None: continue
        p = Path(e); p.approximate_arcs_with_cubics()
        for sp in p.as_subpaths():
            sp = Path(sp); bb = sp.bbox()
            if bb and bb[2] - bb[0] > 0 and bb[3] - bb[1] > 0: out.append((t, sp, bb))
    return out

def split(subs, n):
    """按左右位置把子路径分成 n 组：先用大的子路径定出 n 个区间，再把其余的归到中心所在的区间。"""
    big = sorted(subs, key=lambda s: -(s[2][2] - s[2][0]) * (s[2][3] - s[2][1]))
    iv = []
    for t, sp, bb in big:
        if (bb[3] - bb[1]) < 0.5 * (big[0][2][3] - big[0][2][1]): break
        for k, (a, b) in enumerate(iv):
            if min(b, bb[2]) - max(a, bb[0]) > 0.5 * min(b - a, bb[2] - bb[0]): iv[k] = (min(a, bb[0]), max(b, bb[2])); break
        else: iv.append((bb[0], bb[2]))
    iv.sort()
    if len(iv) != n: raise SystemExit(f"拆出来 {len(iv)} 个，预期 {n} 个")
    groups = [[] for _ in iv]
    for s in subs:
        cx = (s[2][0] + s[2][2]) / 2; k = min(range(len(iv)), key=lambda i: 0 if iv[i][0] <= cx <= iv[i][1] else min(abs(cx - iv[i][0]), abs(cx - iv[i][1]))); groups[k].append(s)
    return groups

def dstr(sp, f):
    o = []
    for s in sp:
        if isinstance(s, Move): o.append("M%s %s" % f(s.end))
        elif isinstance(s, Line): o.append("L%s %s" % f(s.end))
        elif isinstance(s, CubicBezier): o.append("C%s %s %s %s %s %s" % (f(s.control1) + f(s.control2) + f(s.end)))
        elif isinstance(s, QuadraticBezier): o.append("Q%s %s %s %s" % (f(s.control) + f(s.end)))
        elif isinstance(s, Close): o.append("Z")
        elif isinstance(s, Arc):
            for c in s.as_cubic_curves(): o.append("C%s %s %s %s %s %s" % (f(c.control1) + f(c.control2) + f(c.end)))
    return "".join(o)

def build():
    lib = {}; cache = {}
    for name, (fid, cat, size, n, idx) in SPEC.items():
        if fid not in cache: cache[fid] = subpaths(SVG.parse(str(RAW / f"{fid}.svg"), reify=True))
        subs = cache[fid]
        if n: subs = split(subs, n)[idx]
        if cat == "person": subs = [s for s in subs if s[0] <= 0.8]
        x0 = min(s[2][0] for s in subs); x1 = max(s[2][2] for s in subs); y0 = min(s[2][1] for s in subs); y1 = max(s[2][3] for s in subs)
        k = 1 / (y1 - y0) if cat == "person" else 1 / (x1 - x0); cx = (x0 + x1) / 2
        f = lambda p: (("%.3f" % ((p.x - cx) * k)).rstrip("0").rstrip("."), ("%.3f" % ((p.y - y1) * k)).rstrip("0").rstrip("."))
        layers = {}
        for t, sp, bb in subs:
            if cat == "person" and t > 0.8: continue                            # 人身上的白色是底板或高光，剪影里不要
            q = 0.0 if cat == "person" else round(t * 4) / 4                    # 人只要剪影，一层；车按明暗分成最多五层
            layers[q] = layers.get(q, "") + dstr(sp, f)
        lib[name] = dict(cat=cat, size=size, w=round((x1 - x0) * k, 3), h=round((y1 - y0) * k, 3), src=fid, layers=[[t, d] for t, d in layers.items()])      # 各层保持原图里出现的先后
    out = RAW.parent / "entourage.json"; out.write_text(json.dumps(lib, separators=(",", ":")))
    print("ok", len(lib), "个素材", out.stat().st_size // 1024, "KB"); [print(f"  {k:9s} {v['cat']:6s} w={v['w']} h={v['h']} layers={[t for t, _ in v['layers']]} {sum(len(d) for _, d in v['layers']) // 1024} KB") for k, v in lib.items()]

if __name__ == "__main__": build()
