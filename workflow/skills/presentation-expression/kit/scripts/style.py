"""配色。

画图脚本里写的都是“定稿配色”（砖红 · 暖灰）的颜色。换配色时不用改画图脚本：
每个颜色归到一个家族，生成页面时按家族从新配色的基准色换算过去。

    acc    强调色家族：强调色加白、加黑得到的各级深浅（新体量的三个面、坡道、色晕）
    green  绿色家族：草地、树、绿化
    flow   辅色：轴测和总平面里的车行流线
    sand   沙色：可建范围
    warm   暖中性色：地块、路面、人行道、周边建筑。warmth 控制暖的程度，1 是定稿的米色，0 是纯灰
    paper  纸色
    fixed  不随配色变：墨色的线和字、灰、影子、白

一套配色只需要给 accent，其余可选：flow、green、sand、warmth、paper。
新加颜色时，要在 FAMILY 里登记它属于哪个家族，否则生成时会报错。"""
import json, re

# ---------- 定稿配色的颜色（画图脚本直接用这些名字） ----------
PAPER = "#fcfcfa"
INK = "#2f3737"
INK2 = "#667170"
CTXL = "#a3a9a5"
HAIR = "#b7bdb8"
BLOCK = "#eae8de"
SITEF = "#f3ebd6"
PAVE = "#dfddd3"
ACC = "#d4614b"
ACC_D = "#983f30"
SAGE = "#a3bb92"
SAGE_D = "#718d63"
SAGE_L = "#cbdabd"
TEAL = "#458a92"
SAND = "#e0cf9f"
GREY = "#474d4d"
MID = "#8a908d"
OUT = "#cfd3cf"
ROAD = "#c7c4bb"
WALKC = "#eae4d7"
LOT = "#e4ddcc"
LAWN = "#c3d0a8"
ROOF = "#f2ecdf"
PAVE2 = "#e9e2d0"
TREE = ("#8fa579", "#9fb388", "#80966b")
TREE_HI = "#c6d4b0"

# ---------- 每个颜色属于哪个家族 ----------
FAMILY = {
 "acc":   "#d4614b #983f30 #c2503a #e88d72 #c06b59 #d68675 #de8f7d #ecaa9b #f5c8bd",
 "green": "#a3bb92 #718d63 #cbdabd #6c8258 #748a5f #7f946a #80966b #8aa075 #8eaa7e #8fa579 #96aa80 #9fb388 #a2b48b #a9c08f #b0c19a #b3c69a #b8cba7 #bccba6 #c3d0a8 #c4d1ae #c6d4b0 #c9d6b8 #d3dcbf #e3ebd3",
 "flow":  "#458a92 #d1e2e4",
 "sand":  "#e0cf9f #c9b27a #efe4c4",
 "warm":  "#9a968a #aeafa5 #b79f80 #b9b2a2 #c7c4bb #c9c2b2 #c9c9bf #cbc3b2 #cdcabf #d2d0c6 #d3ccbc #dad8cf #dfddd3 #dfded6 #e4ddcc #e9e2d0 #eae4d7 #eae8de #ebe4d5 #efe5d8 #efede5 #efeee7 #f1ebdd #f1ede3 #f2ecdf #f3ebd6 #f3eee2 #f4f1ea #f6f2e9 #f6f3ec #f7f4ec #fdfbf5",
 "paper": "#fcfcfa",
 "fixed": "#2f3737 #667170 #474d4d #8a908d #a3a9a5 #a6aca8 #b7bdb8 #cfd3cf #3f4638 #4a554e #bcc7c7 #cdd8d8 #cfd8d8 #dfdfda #e6eaea #e9eeee #f1f1ee #ffffff #d8b59a #b98b6e",
}
_FAM = {h: f for f, hs in FAMILY.items() for h in hs.split()}
# 页面样式和图例里也要用到的几个颜色，给个好认的变量名；其余的变量名是 k- 加色值
NAMED = {"#fcfcfa": "paper", "#2f3737": "ink", "#667170": "ink-2", "#a3a9a5": "ink-3", "#474d4d": "grey", "#d4614b": "accent", "#983f30": "accent-d",
         "#ecaa9b": "ramp", "#458a92": "flow", "#a3bb92": "green", "#718d63": "green-d", "#c3d0a8": "lawn", "#e0cf9f": "sand"}
BASE = dict(accent="#d4614b", flow="#458a92", green="#a3bb92", sand="#e0cf9f", warmth=1.0, paper="#fcfcfa")

# ---------- 预置的几套配色。色值除第一、二套外取自仓库里的日本传统色卡（见 architecture-analysis-diagrams） ----------
PALETTES = {
 "terracotta": dict(label="砖红 · 暖灰", note="定稿配色"),
 "orange":     dict(label="橙 · 中性灰", note="强调色取自用户给的两张参考图", accent="#e07b2c", flow="#3f6c8a", warmth=0.3),
 "hanada":     dict(label="縹蓝 · 冷灰", note="色卡 A 套：縹 + 金茶", accent="#006284", flow="#c7802d", warmth=0.15),
 "fuji":       dict(label="藤紫 · 淡灰", note="色卡 F 套：藤紫 + 千草", accent="#8a6bbe", flow="#3a8fb7", warmth=0.45),
 "kincha":     dict(label="金茶 · 纸本", note="色卡 E 套：金茶 + 藍，纸色偏暖", accent="#c7802d", flow="#0d5661", paper="#f2ebdd"),
}

def _rgb(h): return [int(h[i:i + 2], 16) for i in (1, 3, 5)]

def _hex(c): return "#" + "".join(f"{max(0, min(255, round(v))):02x}" for v in c)

def fit(h, base):
    """把颜色 h 表示成 a × 基准色 + b × 白，返回 (a, b)。用它把同一级深浅搬到新的基准色上。"""
    x, y = _rgb(base), _rgb(h); sxx = sum(v * v for v in x); sx = sum(x) * 255; s1 = 3 * 255 * 255; sxy = sum(p * q for p, q in zip(x, y)); sy = sum(y) * 255
    det = sxx * s1 - sx * sx
    if abs(det) < 1e-6: return 1.0, (sum(y) - sum(x)) / 3 / 255
    return (sxy * s1 - sx * sy) / det, (sxx * sy - sx * sxy) / det

def recolor(h, pal):
    """定稿配色里的颜色 h，在配色 pal 里是什么颜色。"""
    f = _FAM[h]; p = {**BASE, **{k: v for k, v in pal.items() if k in BASE}}
    if f == "fixed": return h
    if f == "paper": return p["paper"]
    if f == "warm":
        if p["warmth"] == 1.0: return h
        c = _rgb(h); luma = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]; return _hex([luma + (v - luma) * p["warmth"] for v in c])
    key = {"acc": "accent", "green": "green", "flow": "flow", "sand": "sand"}[f]
    if p[key].lower() == BASE[key]: return h
    a, b = fit(h, BASE[key]); return _hex([a * v + b * 255 for v in _rgb(p[key].lower())])

def var(h): return NAMED.get(h) or "k-" + h[1:]
_HEX = re.compile(r"#[0-9a-fA-F]{6}\b")

def to_vars(markup):
    """把生成的图里的色值换成样式变量，页面上就能切换配色。遇到没登记家族的颜色会报错。"""
    def sub(m):
        h = m.group(0).lower()
        if h not in _FAM: raise KeyError(f"颜色 {h} 没有在 style.FAMILY 里登记家族")
        return h if h == "#ffffff" else f"var(--{var(h)})"
    return _HEX.sub(sub, markup)

def to_static(markup, pal):
    """不用样式变量，直接把色值换成某一套配色的（给单张导出用）。"""
    return _HEX.sub(lambda m: recolor(m.group(0).lower(), pal), markup)

def css(palettes, default):
    """各套配色的样式变量。default 那一套写在 :root 上，其余按 data-pal 切换。"""
    def block(pal): return "".join(f"--{var(h)}:{recolor(h, pal)};" for h in _FAM if h != "#ffffff")
    out = [f":root{{{block(palettes[default])}}}"]
    out += [f':root[data-pal="{k}"]{{{block(p)}}}' for k, p in palettes.items()]
    return "\n".join(out)

def custom_table():
    """给页面上“自定颜色”用：强调色、辅色两个家族里每个变量的 (a, b)。"""
    tab = lambda fam, base: {var(h): [round(v, 4) for v in fit(h, base)] for h, f in _FAM.items() if f == fam}
    return json.dumps({"acc": tab("acc", BASE["accent"]), "flow": tab("flow", BASE["flow"])})

def load(path):
    """读用户给的配色文件：{"键名": {"label": "名字", "accent": "#……", 其余可选}}。"""
    return json.loads(open(path, encoding="utf-8").read())
