#!/usr/bin/env python3
"""把一份内容文件生成一个能直接打开的展示文件（单个 HTML，断网能开）。

用法：
  python3 build_deck.py 内容.json 输出.html [--fonts 字体包目录] [--style mono|navy|bw|frame] [--accent #色值]
  python3 build_deck.py --fetch-fonts 字体包目录        # 第一次用：用 npm 取开源字体包

内容文件的写法见 ../references/content-format.md。图是 SVG 文件，路径相对内容文件。
--style、--accent 只用来临时换一套看，不改内容文件。
找不到字体包时照样生成，字体改从 Google Fonts 联网加载，并给出提示。
只用 Python 标准库；嵌字体要 fontTools 和 brotli（pip install fonttools brotli）。
"""
import argparse, base64, glob, html, io, json, os, re, shutil, subprocess, sys, tarfile, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.normpath(os.path.join(HERE, '..', 'assets'))

STYLES = {'mono': '单色', 'navy': '藏青', 'bw': '黑白', 'frame': '细框'}
DEEP = {'navy': '#2a3859', 'moss': '#23463c', 'brick': '#6f3027', 'coal': '#2c2d31'}
TYPES = ['cover', 'toc', 'chapter', 'figure', 'steps', 'table', 'text', 'conclusion']

# ---------------------------------------------------------------- 字体
# 字体全部是 SIL Open Font License；只嵌页面用到的字。
FONT_PACKAGES = {
    'glow': '@fontpkg/glow-sans-sc@0.93.2',
    'noto-sans-sc': '@fontsource/noto-sans-sc@5.3.1',
    'noto-serif-sc': '@fontsource/noto-serif-sc@5.3.1',
    'anton': '@fontsource/anton@5.3.0',
    'barlow-condensed': '@fontsource/barlow-condensed@5.3.0',
    'inter-tight': '@fontsource/inter-tight@5.3.0',
    'jost': '@fontsource/jost@5.3.0',
}
def _fs(pkg, name, w):
    return f'{pkg}/package/files/{name}-*-{w}-normal.woff2'
FAMILIES = {
    'GlowB': [(500, 'glow/package/GlowSansSC-Normal-Medium.otf'), (700, 'glow/package/GlowSansSC-Normal-Bold.otf')],
    'Noto Sans SC': [(w, _fs('noto-sans-sc', 'noto-sans-sc', w)) for w in (400, 500, 700, 900)],
    'Noto Serif SC': [(w, _fs('noto-serif-sc', 'noto-serif-sc', w)) for w in (400, 600, 900)],
    'Anton': [(400, _fs('anton', 'anton', 400))],
    'Barlow Condensed': [(w, _fs('barlow-condensed', 'barlow-condensed', w)) for w in (600, 700)],
    'Inter Tight': [(w, _fs('inter-tight', 'inter-tight', w)) for w in (500, 600, 800)],
    'Jost': [(w, _fs('jost', 'jost', w)) for w in (300, 400, 500)],
}
# 每套版式用哪两族字；分析图上的字固定用思源黑体（Noto Sans SC）。
STYLE_FONTS = {'mono': ['GlowB', 'Barlow Condensed'], 'navy': ['Noto Sans SC', 'Anton'],
               'bw': ['Noto Sans SC', 'Inter Tight'], 'frame': ['Noto Serif SC', 'Jost']}
GOOGLE = ('https://fonts.googleapis.com/css2?family=Anton&family=Barlow+Condensed:wght@600;700'
          '&family=Inter+Tight:wght@500;600;800&family=Jost:wght@300;400;500'
          '&family=Noto+Sans+SC:wght@400;500;700;900&family=Noto+Serif+SC:wght@400;600;900&display=swap')


def fetch_fonts(dest):
    """用 npm pack 取字体包，解到 dest/<名字>/package/。只解普通文件，不跟随链接。"""
    if not shutil.which('npm'):
        sys.exit('没有找到 npm。先装 Node.js，或者手动把字体包解到这个目录。')
    os.makedirs(dest, exist_ok=True)
    for name, spec in FONT_PACKAGES.items():
        target = os.path.join(dest, name)
        if os.path.isdir(os.path.join(target, 'package')):
            print('已有', name); continue
        with tempfile.TemporaryDirectory() as tmp:
            subprocess.run(['npm', 'pack', '-q', spec], cwd=tmp, check=True, stdout=subprocess.DEVNULL)
            tgz = glob.glob(os.path.join(tmp, '*.tgz'))[0]
            with tarfile.open(tgz) as tf:
                members = [m for m in tf.getmembers() if m.isfile() and m.name.startswith('package/')
                           and '..' not in m.name.split('/')]
                tf.extractall(target, members=members, filter='data') if hasattr(tarfile, 'data_filter') \
                    else tf.extractall(target, members=members)
        print('已取', name, spec)


def font_faces(fontdir, families, text):
    """按用到的字给每族字取子集，返回 @font-face 和缺了哪些族。"""
    try:
        from fontTools.ttLib import TTFont
        from fontTools import subset
    except ImportError:
        return '', list(families)
    need = {ord(c) for c in text if not c.isspace()} | set(range(0x20, 0x7f))
    css, missing = [], []
    for fam in families:
        got = False
        for weight, pattern in FAMILIES[fam]:
            files = sorted(glob.glob(os.path.join(fontdir, pattern)))
            left = set(need)
            for f in files:
                if not left: break
                font = TTFont(f)
                have = left & set(font.getBestCmap() or {})
                if not have: continue
                opts = subset.Options(); opts.flavor = 'woff2'; opts.layout_features = ['*']; opts.name_IDs = ['*']
                sub = subset.Subsetter(opts); sub.populate(unicodes=have); sub.subset(font)
                buf = io.BytesIO(); font.flavor = 'woff2'; font.save(buf)
                b64 = base64.b64encode(buf.getvalue()).decode()
                css.append(f"@font-face{{font-family:'{fam}';font-weight:{weight};font-style:normal;font-display:swap;"
                           f"src:url(data:font/woff2;base64,{b64}) format('woff2');unicode-range:{_ranges(have)}}}")
                left -= have; got = True
        if not got: missing.append(fam)
    return '\n'.join(css), missing


def _ranges(cps):
    cps = sorted(cps); out = []; s = p = cps[0]
    for c in cps[1:]:
        if c == p + 1: p = c; continue
        out.append((s, p)); s = p = c
    out.append((s, p))
    return ','.join(f'U+{a:X}' if a == b else f'U+{a:X}-{b:X}' for a, b in out)


# ---------------------------------------------------------------- 小工具
def esc(s):
    return html.escape(str(s if s is not None else ''), quote=True)

def br(s):
    """文字里的换行写成 \\n，排成 <br>。"""
    return '<br>'.join(esc(x) for x in str(s or '').split('\n'))

def plain(s):
    return re.sub(r'\s+', '', str(s or ''))

def paras(t):
    if t is None: return []
    return [t] if isinstance(t, str) else list(t)

CN = '〇一二三四五六七八九十'
CAP = '零壹贰叁肆伍陆柒捌玖拾'
def cn_num(n, caps=False):
    d = CAP if caps else CN
    n = int(n)
    if n <= 10: return d[n]
    if n < 20: return d[10] + d[n - 10]
    return d[n // 10] + d[10] + (d[n % 10] if n % 10 else '')

def short(title):
    """目录和扉页列表里用的短标题：标题的第一行，去掉句尾标点。"""
    return re.sub(r'[，。、；：,.;:]+$', '', str(title or '').split('\n')[0])


# ---------------------------------------------------------------- 图
class Figures:
    """读 SVG 文件，插进页面时每次另起一套 id，不互相串；按内容文件给图层加 data-step。"""
    def __init__(self, base, mapping, errors):
        self.items, self.n, self.errors = {}, 0, errors
        for name, rel in (mapping or {}).items():
            path = os.path.join(base, rel)
            if not os.path.isfile(path):
                errors.append(f'图 {name}：找不到文件 {rel}'); continue
            text = open(path, encoding='utf-8').read()
            m = re.search(r'<svg\b[^>]*>', text)
            if not m:
                errors.append(f'图 {name}：{rel} 不是 SVG'); continue
            vb = re.search(r'viewBox="([^"]+)"', m.group(0))
            inner = text[m.end():text.rindex('</svg>')]
            inner = re.sub(r'<title>.*?</title>', '', inner, flags=re.S)
            if re.search(r'<script|\son\w+\s*=', inner, flags=re.I):
                errors.append(f'图 {name}：SVG 里不能有脚本'); continue
            self.items[name] = {'view': vb.group(1) if vb else '0 0 960 540', 'inner': inner}

    @staticmethod
    def spec(s):
        if s is None: return None
        return {'src': s} if isinstance(s, str) else dict(s)

    def steps_of(self, s):
        s = self.spec(s)
        if not s: return 1
        return max(1, len(s.get('steps') or []), len(s.get('views') or []))

    def svg(self, s, cls='', label='', fit='meet', state=None):
        s = self.spec(s)
        if not s: return ''
        f = self.items.get(s.get('src'))
        if not f:
            self.errors.append(f'页面引用了没有登记的图：{s.get("src")}'); return ''
        self.n += 1
        p = f'f{self.n}-'
        inner = re.sub(r'\bid="([^"]+)"', lambda m: f'id="{p}{m.group(1)}"', f['inner'])
        inner = re.sub(r'url\(#([^)]+)\)', lambda m: f'url(#{p}{m.group(1)})', inner)
        inner = re.sub(r'href="#([^"]+)"', lambda m: f'href="#{p}{m.group(1)}"', inner)
        for k, ids in enumerate(s.get('steps') or []):
            for gid in ([ids] if isinstance(ids, str) else ids):
                pat = f'id="{p}{gid}"'
                if pat not in inner:
                    self.errors.append(f'图 {s["src"]} 里没有图层 {gid}（steps 第 {k+1} 步）'); continue
                inner = inner.replace(pat, f'{pat} data-step="{k}"', 1)
        views = s.get('views') or []
        base_v = s.get('view') or (views[0] if views else f['view'])
        for gid, corner in (s.get('pin') or {}).items():
            pat = f'id="{p}{gid}"'
            if pat not in inner:
                self.errors.append(f'图 {s["src"]} 里没有图层 {gid}（pin）'); continue
            inner = inner.replace(pat, f'{pat} data-pin="{corner}"', 1)
            if state is not None and views:
                inner = pin_at(inner, pat, corner, base_v, views[min(state, len(views) - 1)])
        if state is None:
            v0 = s.get('view') or (views[0] if views else f['view'])
        else:
            v0 = views[min(state, len(views) - 1)] if views else (s.get('view') or f['view'])
        dv = (" data-views='" + esc(json.dumps(views)) + "' data-base='" + esc(base_v) + "'") if views and state is None else ''
        fitv = s.get('fit', fit)
        lab = s.get('label') or label
        par = 'slice' if fitv == 'slice' else 'meet'
        return (f'<svg class="figsvg {cls}" viewBox="{esc(v0)}" preserveAspectRatio="xMidYMid {par}"'
                f' role="img" aria-label="{esc(lab)}"{dv}>{inner}</svg>')


def pin_at(inner, pat, corner, base, view):
    """打印用的定格：把钉在角上的图层（指北针、比例尺）摆到这个取景的同一个角。指北针跟着缩放保持大小不变，比例尺不缩放，长度仍是真的。"""
    import re as _re
    m = _re.search(_re.escape(pat) + r'[^>]*?transform="translate\(([-\d.]+)[ ,]+([-\d.]+)\)"', inner)
    if not m:
        return inner
    tx, ty = float(m.group(1)), float(m.group(2))
    bx, by, bw, bh = [float(x) for x in base.split()]
    vx, vy, vw, vh = [float(x) for x in view.split()]
    z = vw / bw
    nx = vx + (tx - bx) * z if 'l' in corner else vx + vw - (bx + bw - tx) * z
    ny = vy + (ty - by) * z if 't' in corner else vy + vh - (by + bh - ty) * z
    sc = f' scale({z:.4f})' if 'compass' in pat else ''
    old = m.group(0)
    return inner.replace(old, old[:old.index('transform=')] + f'transform="translate({nx:.2f},{ny:.2f}){sc}"', 1)


# ---------------------------------------------------------------- 内容
def load(path, style=None, accent=None):
    errors, warns = [], []
    try:
        d = json.load(open(path, encoding='utf-8'))
    except (OSError, ValueError) as e:
        sys.exit(f'内容文件读不了：{e}')
    if style: d['style'] = style
    if accent: d['accent'] = accent
    if d.get('style') not in STYLES:
        errors.append(f'style 要写 {"、".join(STYLES)} 中的一个（{"、".join(STYLES.values())}）')
    if not re.fullmatch(r'#[0-9a-fA-F]{6}', str(d.get('accent', ''))):
        errors.append('accent 要写项目强调色，如 #1e50a2')
    if not d.get('project'): errors.append('project（项目名）没写')
    pages = d.get('pages') or []
    if not pages: errors.append('pages 是空的')
    chapter = None
    for i, pg in enumerate(pages, 1):
        t = pg.get('type')
        if t not in TYPES:
            errors.append(f'第 {i} 页：type 要写 {"、".join(TYPES)} 中的一个'); continue
        pg['_n'] = i
        if t == 'chapter':
            chapter = pg
            if not pg.get('no') or not pg.get('title'): errors.append(f'第 {i} 页扉页：no 和 title 都要写')
        pg['_ch'] = chapter
        if t in ('figure', 'steps', 'table', 'text') and not pg.get('title'):
            errors.append(f'第 {i} 页：title（一句结论）没写')
        if t == 'steps' and not (2 <= len(pg.get('steps') or []) <= 4):
            errors.append(f'第 {i} 页推演：steps 要 2–4 步')
        if t == 'table' and not (pg.get('table') or {}).get('rows'):
            errors.append(f'第 {i} 页表：table.rows 没写')
        if len(plain(pg.get('title'))) > 30: warns.append(f'第 {i} 页：标题 {len(plain(pg.get("title")))} 字，超过 30 字会挤')
        if len(pg.get('stats') or []) > 3: warns.append(f'第 {i} 页：大数字最多放 3 个，多的不显示')
        if sum(len(plain(x)) for x in paras(pg.get('text'))) > 220: warns.append(f'第 {i} 页：正文超过 220 字会挤')
    d['_chapters'] = [p for p in pages if p.get('type') == 'chapter']
    if len(d['_chapters']) > 8: warns.append('章超过 8 个，目录排不下')
    for ch in d['_chapters']:
        if 'items' not in ch:
            ch['items'] = [{'text': short(p.get('title')), 'page': p['_n']} for p in pages
                           if p.get('_ch') is ch and p.get('type') in ('figure', 'steps', 'table', 'text')]
        else:
            ch['items'] = [x if isinstance(x, dict) else {'text': x} for x in ch['items']]
    return d, errors, warns


# ---------------------------------------------------------------- 四套版式
class Deck:
    def __init__(self, d, figs):
        self.d, self.F = d, figs
        self.s = d['style']
        self.state = None

    # 通用小件
    def fig(self, spec, cls='', label='', fit='meet'):
        return self.F.svg(spec, cls, label, fit, self.state)
    def num(self, v):
        return f'<b class="cnt">{esc(v)}</b>'
    def stats(self, pg, n=3):
        return (pg.get('stats') or [])[:n]
    def text_html(self, pg, tag='p'):
        return ''.join(f'<{tag}>{br(x)}</{tag}>' for x in paras(pg.get('text')))
    def chapter_of(self, pg):
        return pg.get('_ch') or {}
    def table_html(self, t):
        head = t.get('head') or []
        rows = t.get('rows') or []
        right = lambda c: ' class="r"' if re.fullmatch(r'[-+]?[\d,.]+\s*[%％]?', str(c).strip()) else ''
        h = ''.join(f'<th{right(rows[0][j]) if rows and j < len(rows[0]) else ""}>{esc(c)}</th>' for j, c in enumerate(head))
        body = []
        for k, r in enumerate(rows):
            cls = ' class="sum"' if t.get('sum') and k == len(rows) - 1 else ''
            body.append(f'<tr{cls}>' + ''.join(f'<td{right(c)}>{esc(c)}</td>' for c in r) + '</tr>')
        return f'<table>{"<thead><tr>" + h + "</tr></thead>" if head else ""}<tbody>{"".join(body)}</tbody></table>'
    def logo(self, cls='logo'):
        return f'<svg class="{cls}" viewBox="0 0 32 32" aria-hidden="true"><use href="#logo"/></svg>'
    def dark(self, pg, default):
        t = pg.get('tone')
        return default if t not in ('dark', 'light') else t == 'dark'
    def toc_goto(self, ch):
        return f' data-goto="{ch["_n"]}"'

    def render(self, pg):
        if pg.get('figure_' + self.s):
            pg = dict(pg, figure=pg['figure_' + self.s])
        return getattr(self, self.s + '_' + pg['type'])(pg)

    # ======================= 单色 =======================
    def mono_cover(self, pg):
        d = self.d
        return ('<div class="slide mo mo-a mo-cover">'
                f'<dl class="abs info"><div><dt>项目</dt><dd>{esc(d["project"])}</dd></div>'
                f'<div><dt>阶段</dt><dd>{esc(d.get("stage", ""))}</dd></div><div><dt>编制</dt><dd>{esc(d.get("org", ""))}</dd></div></dl>'
                f'{self.logo("mark")}<h3 class="abs fitw" data-max="8.6">{br(pg.get("title") or d["project"])}</h3>'
                f'<div class="row3"><span>{esc(d.get("stage", ""))}</span><span>{esc(d.get("kind", ""))}</span><span class="bc">{esc(d.get("date", ""))}</span></div>'
                f'<span class="abs tag">{esc(d.get("edition", ""))}</span></div>')
    def mono_toc(self, pg):
        chs = self.d['_chapters']
        lis = ''.join(f'<li{self.toc_goto(c)}><b class="bc">{esc(c["no"])}</b><strong>{esc(short(c["title"]))}</strong><span>{esc(short(c.get("lead")))}</span></li>' for c in chs)
        rows = max(3, (len(chs) + 1) // 2)
        f = pg.get('figure') or self.d.get('toc_figure')
        note = pg.get('note') or f'{cn_num(len(chs))}章，\n每章开头先给一句结论。'
        return (f'<div class="slide mo mo-toc"><div class="tt">{br(pg.get("title") or "目录")}</div>'
                f'<ol class="abs" style="grid-template-rows:repeat({rows},auto)">{lis}</ol>'
                f'<div class="abs blk"><p>{br(note)}</p><div class="pl">{self.fig(f, label="封面画面") if f else self.logo("mark2")}</div></div></div>')
    def mono_chapter(self, pg):
        lst = ''.join(f'<li><span>{esc(x["text"])}</span><em class="bc">{esc(x.get("page", ""))}</em></li>' for x in pg['items'][:5])
        return (f'<div class="slide mo mo-a mo-ch"><b class="abs no bc">{esc(pg["no"])}</b>'
                f'<div class="abs q"><i>“</i><p>{br(pg.get("lead"))}</p></div><h3 class="abs fitw" data-max="8.6">{br(pg["title"])}</h3>'
                f'<div class="row3"><span>第{cn_num(pg["no"])}章</span><span>{esc(short(pg["title"]))}</span></div>'
                f'<ol class="abs lst">{lst}</ol></div>')
    def mono_head(self, pg, extra='', title=True):
        q = pg.get('strategy') or pg.get('note') or ''
        return ((f'<div class="tt">{br(pg["title"])}</div>' if title else '') + (f'<div class="qt">“{br(q)}”</div>' if q else '') +
                (f'<span class="pill">{esc(pg["fig_no"])}</span>' if pg.get('fig_no') else '') +
                f'<span class="pgn bc">{pg["_n"]:02d}</span>' + extra)
    def mono_stats(self, pg):
        return '<div class="st">' + ''.join(f'<div>{self.num(x["value"])}<span>{esc(x.get("label", ""))}</span></div>' for x in self.stats(pg)) + '</div>'
    def mono_figure(self, pg):
        return (f'<div class="slide mo mo-page">{self.mono_head(pg, title=False)}<div class="abs col"><div class="tt">{br(pg["title"])}</div><div class="tx">{self.text_html(pg)}</div></div>'
                f'{self.mono_stats(pg)}<div class="fig">{self.fig(pg.get("figure"), label=short(pg["title"]))}</div></div>')
    def mono_steps(self, pg):
        dots = ['k', 'a', 'g', 'k']
        lis = ''.join(f'<li><div class="dr">{self.fig(st.get("figure"), label=st.get("title", ""))}</div><b class="dot {dots[i]} bc">{i+1}</b>'
                      f'<strong>{esc(st.get("title", ""))}</strong><p>{br(st.get("text"))}</p></li>' for i, st in enumerate(pg['steps']))
        return f'<div class="slide mo mo-steps">{self.mono_head(pg)}<ol class="abs cols" style="grid-template-columns:repeat({len(pg["steps"])},1fr)">{lis}</ol></div>'
    def mono_table(self, pg):
        return (f'<div class="slide mo mo-page mo-tab">{self.mono_head(pg, title=False)}<div class="abs col"><div class="tt">{br(pg["title"])}</div><div class="tx">{self.table_html(pg["table"])}{self.text_html(pg)}</div></div>'
                f'{self.mono_stats(pg)}<div class="fig">{self.fig(pg.get("figure"), label=short(pg["title"]))}</div></div>')
    def mono_text(self, pg):
        if pg.get('figure'): return self.mono_figure(pg)
        return (f'<div class="slide mo mo-text">{self.mono_head(pg)}<div class="abs cols2">{self.text_html(pg)}</div>{self.mono_stats(pg)}</div>')
    def mono_conclusion(self, pg):
        pts = ''.join(f'<li><b class="bc">{esc(x.get("no", f"{i+1:02d}"))}</b><strong>{esc(x.get("title", ""))}</strong><span>{br(x.get("text"))}</span></li>'
                      for i, x in enumerate((pg.get('points') or [])[:6]))
        st = ''.join(f'<div>{self.num(x["value"])}<span>{esc(x.get("label", ""))}</span></div>' for x in self.stats(pg))
        return (f'<div class="slide mo mo-a mo-end"><h3 class="abs">{br(pg.get("title") or "结论")}</h3>'
                f'<ol class="abs pts">{pts}</ol><div class="abs big">{st}</div><span class="pgn bc">{pg["_n"]:02d}</span></div>')

    # ======================= 藏青 =======================
    def nv_hd(self, right):
        return f'<div class="hd"><span>{esc(self.d["project"])}</span><span>{esc(right)}</span></div>'
    def nv_ft(self, pg):
        return f'<div class="ft"><span>{esc(self.d.get("org", ""))}</span><span>{pg["_n"]:02d}</span></div>'
    def nv_pts(self, items):
        return '<ol class="abs pts">' + ''.join(f'<li><b class="an">{i+1:02d}</b><span>{br(x)}</span></li>' for i, x in enumerate(items[:4])) + '</ol>'
    def nv_points_of(self, pg):
        if pg.get('points'):
            return [f'{x.get("title", "")}\n{x.get("text", "")}' for x in pg['points']]
        return [f'{x.get("label", "")}\n{x["value"]}' for x in self.stats(pg, 4)]
    def navy_cover(self, pg):
        d = self.d
        f = pg.get('figure') or d.get('cover_figure')
        date = esc(d.get('date', '')).replace('.', '\\<br>', 1)
        tag = ' · '.join(re.split(r'[、，,]', d.get('tagline', '')))
        return (f'<div class="slide nv nv-d nv-cover"><div class="hd"><span>{esc(d.get("org", ""))}</span><span>{esc(d.get("kind", ""))}</span></div>'
                f'<div class="abs orb">{self.fig(f, label="封面画面", fit="slice") if f else self.logo("mark")}</div>'
                f'<div class="abs date an">{date}</div><div class="abs tag">{esc(tag)}</div>'
                f'<h3 class="abs fit" data-pad="3">{esc(pg.get("title") or d["project"])}</h3></div>')
    def navy_toc(self, pg):
        lis = []
        for i, c in enumerate(self.d['_chapters']):
            f = c.get('strip') or c.get('figure')
            lis.append(f'<li{self.toc_goto(c)}><div class="strip">{self.fig(f, fit="slice") if f else ""}<b class="an">{i+1}</b></div>'
                       f'<strong>{esc(short(c["title"]))}</strong><span>{br(c.get("lead_short") or short(c.get("lead")))}</span></li>')
        n = max(len(lis), 4)
        return (f'<div class="slide nv nv-l nv-toc">{self.nv_hd(self.d.get("kind", ""))}<h3 class="abs"><span>目 录</span></h3>'
                f'<ol class="abs" style="grid-template-columns:repeat({n},1fr)">{"".join(lis)}</ol></div>')
    def navy_chapter(self, pg):
        f = pg.get('figure')
        return (f'<div class="slide nv nv-d nv-ch">{self.nv_hd(self.d.get("kind", ""))}<div class="abs no an">{esc(pg["no"])}</div>'
                f'<h3 class="abs" data-w="{43 if pg.get("figure") else 88}"><span class="tall">{br(pg["title"])}</span></h3>{self.nv_pts([x["text"] for x in pg["items"]])}'
                + (f'<div class="abs plate onc">{self.fig(f, fit="slice", label=short(pg["title"]))}</div>' if f else '')
                + f'<p class="abs say">{br(pg.get("lead"))}</p>{self.nv_ft(pg)}</div>')
    def nv_page(self, pg, dark, body, figure_html):
        ch = self.chapter_of(pg)
        right = f'{ch.get("no", "")} {short(ch.get("title"))}'.strip()
        cap = '　'.join(x for x in [pg.get('fig_no'), pg.get('source')] if x)
        return (f'<div class="slide nv {"nv-d" if dark else "nv-l"} nv-page">{self.nv_hd(right)}'
                f'<h3 class="abs" data-w="32"><span class="tall">{br(pg["title"])}</span></h3>{body}'
                f'<div class="abs fig">{figure_html}' + (f'<p>{esc(cap)}</p>' if cap else '') + f'</div>{self.nv_ft(pg)}</div>')
    def navy_figure(self, pg):
        dark = self.dark(pg, False)
        fh = self.fig(pg.get('figure'), label=short(pg['title']))
        return self.nv_page(pg, dark, self.nv_pts(self.nv_points_of(pg)), f'<div class="onc">{fh}</div>' if dark else fh)
    def navy_steps(self, pg):
        dark = self.dark(pg, True)
        row = ''.join(f'<div class="cell">{self.fig(st.get("figure"), label=st.get("title", ""))}<span><b class="an">{i+1}</b>{esc(st.get("title", ""))}</span></div>'
                      for i, st in enumerate(pg['steps']))
        pts = self.nv_pts([f'{st.get("title", "")}\n{st.get("text", "")}' for st in pg['steps']])
        return self.nv_page(pg, dark, pts, f'<div class="onc row" style="grid-template-columns:repeat({len(pg["steps"])},1fr)">{row}</div>')
    def navy_table(self, pg):
        dark = self.dark(pg, False)
        fh = self.fig(pg.get('figure'), label=short(pg['title'])) if pg.get('figure') else ''
        body = f'<div class="abs tbl">{self.table_html(pg["table"])}{self.text_html(pg)}</div>'
        return self.nv_page(pg, dark, body, f'<div class="onc">{fh}</div>' if dark and fh else fh)
    def navy_text(self, pg):
        dark = self.dark(pg, False)
        st = ''.join(f'<div>{self.num(x["value"])}<span>{esc(x.get("label", ""))}</span></div>' for x in self.stats(pg))
        body = f'<div class="abs prose">{self.text_html(pg)}</div>' + (f'<div class="abs kpi an">{st}</div>' if st else '')
        if pg.get('figure'):
            return self.nv_page(pg, dark, f'<div class="abs prose narrow">{self.text_html(pg)}</div>', self.fig(pg['figure'], label=short(pg['title'])))
        return (f'<div class="slide nv {"nv-d" if dark else "nv-l"} nv-page nv-text">{self.nv_hd(short(self.chapter_of(pg).get("title")))}'
                f'<h3 class="abs" data-w="38"><span class="tall">{br(pg["title"])}</span></h3>{body}{self.nv_ft(pg)}</div>')
    def navy_conclusion(self, pg):
        pts = [f'{x.get("title", "")}\n{x.get("text", "")}' for x in (pg.get('points') or [])]
        st = ''.join(f'<div>{self.num(x["value"])}<span>{esc(x.get("label", ""))}</span></div>' for x in self.stats(pg))
        return (f'<div class="slide nv nv-d nv-end">{self.nv_hd(self.d.get("kind", ""))}<h3 class="abs"><span class="tall">{br(pg.get("title") or "结论")}</span></h3>'
                f'{self.nv_pts(pts)}<div class="abs kpi an">{st}</div>{self.nv_ft(pg)}</div>')

    # ======================= 黑白 =======================
    def bw_meta(self, top, a, b, c):
        return f'<div class="meta" style="top:{top}cqw"><span>{br(a)}</span><span>{br(b)}</span><span>{br(c)}</span></div>'
    def bw_cover(self, pg):
        d = self.d
        return (f'<div class="slide bw"><h3 class="big fit" data-pad="1.6"><i>[</i>{esc(pg.get("title") or d["project"])}<i>]</i></h3>'
                + self.bw_meta(20.4, f'{d.get("org", "")}\n编制', f'{d.get("stage", "")}\n{d.get("kind", "")}', f'{d.get("date", "")}\n{d.get("edition", "")}')
                + f'<div class="sub">{br(d.get("tagline_lines") or d.get("tagline", ""))}</div><div class="fine">{br(d.get("note", ""))}</div></div>')
    def bw_toc(self, pg):
        lis = ''.join(f'<li{self.toc_goto(c)}><b>{esc(c["no"])}</b><strong>{esc(short(c["title"]))}</strong><span>{esc(short(c.get("lead")))}</span><em>{c["_n"]:02d}</em></li>'
                      for c in self.d['_chapters'])
        n = len(self.d['_chapters'])
        return (f'<div class="slide bw bw-toc"><h3 class="big" style="font-size:9.4cqw"><i>[</i>目录<i>]</i></h3>'
                + self.bw_meta(11.6, f'{cn_num(n)}章', '每章开头先给一句结论', f'第 {pg["_n"]} 页') + f'<ol class="list">{lis}</ol></div>')
    def bw_chapter(self, pg):
        n = len(self.d['_chapters'])
        idx = self.d['_chapters'].index(pg) + 1
        items = '、'.join(x['text'] for x in pg['items'][:4])
        return (f'<div class="slide bw"><h3 class="big fit" data-pad="1.6"><i>[</i>{esc(short(pg["title"]))}<i>]</i></h3>'
                + self.bw_meta(24.4, f'第{cn_num(pg["no"])}章', f'本章：{items}' if items else '', f'第 {pg["_n"]} 页')
                + f'<div class="sub">{br(pg.get("lead"))}</div><div class="fine">{idx:02d} / {n:02d}</div></div>')
    def bw_page(self, pg, txt, blk, cls=''):
        st = self.stats(pg, 1)
        kn = f'<div class="kn">{self.num(st[0]["value"])}<span>{br(st[0].get("label", ""))}</span></div>' if st else ''
        ch = self.chapter_of(pg)
        foot = '　'.join(x for x in [pg.get('kicker') or pg.get('fig_no'), short(ch.get('title')), f'第 {pg["_n"]} 页'] if x)
        return (f'<div class="slide bw bw-page {cls}"><div class="col"><div class="hd2">{br(pg["title"])}</div><div class="txt">{txt}</div></div>{kn}'
                f'<div class="pgn">{esc(foot)}</div>' + (f'<div class="blk">{blk}</div>' if blk is not None else '') + '</div>')
    def bw_figure(self, pg):
        return self.bw_page(pg, self.text_html(pg), self.fig(pg.get('figure'), label=short(pg['title'])))
    def bw_steps(self, pg):
        row = ''.join(f'<div class="cell">{self.fig(st.get("figure"), label=st.get("title", ""))}<p><b>{i+1:02d}</b>{esc(st.get("title", ""))}<span>{br(st.get("text"))}</span></p></div>'
                      for i, st in enumerate(pg['steps']))
        return self.bw_page(pg, self.text_html(pg) or f'<p>{br(pg.get("note"))}</p>', f'<div class="row" style="grid-template-columns:repeat({len(pg["steps"])},1fr)">{row}</div>')
    def bw_table(self, pg):
        if not pg.get('figure'):
            return self.bw_page(pg, self.table_html(pg['table']) + self.text_html(pg), None, 'bw-wide')
        return self.bw_page(pg, self.table_html(pg['table']) + self.text_html(pg), self.fig(pg['figure'], label=short(pg['title'])))
    def bw_text(self, pg):
        if pg.get('figure'): return self.bw_figure(pg)
        return self.bw_page(pg, self.text_html(pg), None, 'bw-text')
    def bw_conclusion(self, pg):
        lis = ''.join(f'<li><b>{esc(x.get("no", f"{i+1:02d}"))}</b><strong>{esc(x.get("title", ""))}</strong><span>{br(x.get("text"))}</span></li>'
                      for i, x in enumerate((pg.get('points') or [])[:6]))
        st = '　'.join(f'{x["value"]} {x.get("label", "")}' for x in self.stats(pg))
        return (f'<div class="slide bw bw-toc bw-end"><h3 class="big" style="font-size:9.4cqw"><i>[</i>{esc(pg.get("title") or "结论")}<i>]</i></h3>'
                + self.bw_meta(11.6, '结论与建议', st, f'第 {pg["_n"]} 页') + f'<ol class="list">{lis}</ol></div>')

    # ======================= 细框 =======================
    def fr_chrome(self, right):
        d = self.d
        return (f'<i class="frame"></i><div class="tp"><span>{esc(d.get("org", ""))}<br>{esc(d.get("stage", ""))}</span>'
                f'<span class="jo">{esc(d.get("mark", "KI"))}</span><span>{self.logo()}</span></div>'
                f'<span class="vl">{esc(d["project"])}　{esc(d.get("kind", ""))}</span><span class="vr">{esc(right)}</span>')
    def fr_bt(self, left, num):
        return f'<div class="bt"><div>{br(left)}</div><b>{esc(num)}</b></div>'
    def frame_cover(self, pg):
        d = self.d
        title = pg.get('title') or d.get('title_lines') or d['project']
        f = pg.get('figure') or d.get('cover_figure')
        seal = ''.join(f'<span>{esc(c)}</span>' for c in plain(d['project'])[:4])
        year = (re.findall(r'\d{4}', d.get('date', '')) or [''])[0]
        return (f'<div class="slide fr fr-cover">{self.fr_chrome(d.get("date", ""))}'
                f'<div class="abs ttl"><h3>{br(title)}</h3><p>{esc(d.get("kind", ""))}</p></div>'
                f'<div class="abs art"><i class="off"></i><div class="pan">{self.fig(f, fit="slice", label="封面画面") if f else ""}</div><i class="sq">{seal}</i></div>'
                f'<div class="bt"><div>{esc(d.get("stage", ""))}<br>{esc(d.get("edition", ""))}</div><div>{br(d.get("note", ""))}</div><b>{esc(year)}</b></div></div>')
    def frame_toc(self, pg):
        lis = ''.join(f'<li{self.toc_goto(c)}><b class="jo">{esc(c["no"])}</b><strong>{esc(short(c["title"]))}</strong><span>{esc(short(c.get("lead")))}</span><em class="jo">P.{c["_n"]:02d}</em></li>'
                      for c in self.d['_chapters'])
        n = len(self.d['_chapters'])
        return (f'<div class="slide fr fr-toc">{self.fr_chrome("目录")}<h3 class="abs">目录</h3><ol class="abs">{lis}</ol>'
                + self.fr_bt(f'{cn_num(n)}章\n每章先给结论', f'{pg["_n"]:02d}') + '</div>')
    def frame_chapter(self, pg):
        items = ' · '.join(x['text'] for x in pg['items'][:3])
        chn = '第' + cn_num(pg['no']) + '章'
        return (f'<div class="slide fr fr-ch">{self.fr_chrome(chn)}'
                f'<div class="abs seal"><i class="off"></i><div class="in">{cn_num(pg["no"], True)}</div><i class="sq">{esc(pg["no"])}</i></div>'
                f'<div class="abs txt"><small>第{cn_num(pg["no"])}章</small><h3>{br(pg["title"])}</h3><p>{br(pg.get("lead"))}</p></div>'
                + self.fr_bt(f'本章\n{items}' if items else '', f'{pg["_n"]:02d}') + '</div>')
    def fr_kn(self, pg):
        st = self.stats(pg, 1)
        if not st: return ''
        return ('<div class="kn"><b class="cnt jo">' + esc(st[0]['value']) + '</b><span>' + br(st[0].get('label', '')) + '</span></div>')
    def fr_page(self, pg, txt, art):
        ch = self.chapter_of(pg)
        cap = pg.get('caption') or ' '.join(x for x in [pg.get('fig_no'), short(pg['title'])] if x)
        left = pg.get('source') or ''
        return (f'<div class="slide fr fr-page">{self.fr_chrome(short(ch.get("title")))}'
                f'<div class="abs txt"><small>{esc(pg.get("kicker", ""))}</small><h3>{br(pg["title"])}</h3>{txt}</div>'
                + (f'<figure class="abs art"><div class="pw"><i class="off"></i><div class="pan">{art}</div></div><figcaption>{esc(cap)}</figcaption></figure>' if art else '')
                + self.fr_bt(left, f'{pg["_n"]:02d}') + '</div>')
    def frame_figure(self, pg):
        return self.fr_page(pg, self.text_html(pg) + self.fr_kn(pg), self.fig(pg.get('figure'), label=short(pg['title'])))
    def frame_steps(self, pg):
        row = ''.join(f'<div class="cell">{self.fig(st.get("figure"), label=st.get("title", ""))}<span><b class="jo">{i+1}</b>{esc(st.get("title", ""))}</span></div>'
                      for i, st in enumerate(pg['steps']))
        txt = self.text_html(pg) or f'<p>{br(pg.get("note"))}</p>'
        return self.fr_page(pg, txt, f'<div class="row" style="grid-template-columns:repeat({len(pg["steps"])},1fr)">{row}</div>')
    def frame_table(self, pg):
        return self.fr_page(pg, self.table_html(pg['table']) + self.text_html(pg) + self.fr_kn(pg),
                            self.fig(pg.get('figure'), label=short(pg['title'])) if pg.get('figure') else '')
    def frame_text(self, pg):
        if pg.get('figure'): return self.frame_figure(pg)
        h = self.fr_page(pg, f'<div class="cols2">{self.text_html(pg)}</div>' + self.fr_kn(pg), '')
        return h.replace('fr-page', 'fr-page fr-text', 1)
    def frame_conclusion(self, pg):
        lis = ''.join(f'<li><b class="jo">{esc(x.get("no", f"{i+1:02d}"))}</b><strong>{esc(x.get("title", ""))}</strong><span>{br(x.get("text"))}</span></li>'
                      for i, x in enumerate((pg.get('points') or [])[:6]))
        st = ''.join('<div><b class="cnt jo">' + esc(x['value']) + '</b><span>' + esc(x.get('label', '')) + '</span></div>' for x in self.stats(pg))
        return (f'<div class="slide fr fr-toc fr-end">{self.fr_chrome("结论")}<h3 class="abs">{br(pg.get("title") or "结论")}</h3>'
                f'<ol class="abs">{lis}</ol><div class="abs kpi">{st}</div>' + self.fr_bt('结论与建议', f'{pg["_n"]:02d}') + '</div>')



PAGE_NAMES = {'cover': '封面', 'toc': '目录', 'chapter': '扉页', 'figure': '内容页 · 图', 'steps': '内容页 · 推演',
              'table': '内容页 · 表', 'text': '内容页 · 文字', 'conclusion': '结论页'}


def build(content_path, out_path, fontdir=None, style=None, accent=None):
    d, errors, warns = load(content_path, style, accent)
    figs = Figures(os.path.dirname(os.path.abspath(content_path)), d.get('figures'), errors)
    if errors:
        print('内容文件有错，没有生成：', *errors, sep='\n  - ', file=sys.stderr)
        return 1
    deck = Deck(d, figs)
    slots = []
    for pg in d['pages']:
        n = figs.steps_of(pg.get('figure'))
        if pg['type'] == 'steps': n = 1
        deck.state = None
        body = deck.render(pg)
        label = PAGE_NAMES[pg['type']]
        edge = edge_html(d, pg)
        copies = ''
        if n > 1:
            for k in range(n):
                deck.state = k
                copies += f'<div class="slot print-only" data-print-of="{pg["_n"]}"><b>{label} · 第 {k+1}/{n} 个取景</b>{add_class(deck.render(pg), f"s{k}")}{edge}</div>'
            deck.state = None
        slots.append(f'<div class="slot{" has-copies" if n > 1 else ""}" id="p{pg["_n"]}" data-steps="{n}" data-type="{pg["type"]}">'
                     f'<b>{pg["_n"]:02d} {label}</b>{add_class(body, "s-all")}{edge}</div>{copies}')
    if figs.errors:
        print('内容文件有错，没有生成：', *dict.fromkeys(figs.errors), sep='\n  - ', file=sys.stderr)
        return 1

    shell = open(os.path.join(ASSETS, 'deck.html'), encoding='utf-8').read()
    css = open(os.path.join(ASSETS, 'deck.css'), encoding='utf-8').read()
    js = open(os.path.join(ASSETS, 'deck.js'), encoding='utf-8').read()
    slots_html = '\n'.join(slots)
    text = re.sub(r'<[^>]+>', ' ', slots_html) + json.dumps({k: v for k, v in d.items() if not k.startswith('_') and k != 'pages'}, ensure_ascii=False) + '目录结论第章页放映打印退出上一页下一页'
    s = d['style']
    fams = list(dict.fromkeys(STYLE_FONTS[s] + ['Noto Sans SC']))
    faces, missing = ('', fams)
    if fontdir:
        faces, missing = font_faces(fontdir, fams, html.unescape(text))
    link = ''
    if missing:
        link = f'<link rel="stylesheet" href="{GOOGLE}">'
        warns.append(f'没有嵌入的字体：{"、".join(missing)}。'
                     + ('先运行 --fetch-fonts 取字体包，再用 --fonts 指过去。' if not fontdir else '字体包目录里没找到它们，或没有装 fontTools / brotli。')
                     + '这次改成联网加载，断网时会用系统字体。')
    deep = d.get('deep', 'navy')
    deep = DEEP.get(deep, deep) if deep != 'accent' else 'color-mix(in srgb,var(--accent) 50%,#15161b)'
    root = f':root{{--accent:{d["accent"]};--navy:{deep}}}'
    steps_css = '\n'.join('.slide.s%d :is(%s){opacity:0;visibility:hidden}' % (k, ','.join('[data-step="%d"]' % j for j in range(k + 1, 10))) for k in range(9))
    logo = logo_symbol(d, os.path.dirname(os.path.abspath(content_path)))
    page = (shell.replace('{{TITLE}}', esc(f'{d["project"]} · {d.get("kind", "")}'.strip(' ·')))
            .replace('{{FONTLINK}}', link).replace('{{FONTFACES}}', faces)
            .replace('{{CSS}}', css + '\n' + root + '\n' + steps_css)
            .replace('{{LOGO}}', logo).replace('{{PROJECT}}', esc(d['project']))
            .replace('{{STYLE}}', esc(f'{STYLES[s]}版式')).replace('{{SLOTS}}', slots_html)
            .replace('{{DATA}}', esc(json.dumps({'project': d['project'], 'style': s}, ensure_ascii=False)))
            .replace('{{JS}}', js))
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    open(out_path, 'w', encoding='utf-8').write(page)
    for w in warns: print('提示：', w, file=sys.stderr)
    print(f'已生成 {out_path}：{len(d["pages"])} 页，{STYLES[s]}版式，{len(page) // 1024} KB')
    return 0


def add_class(slide_html, cls):
    return slide_html.replace('class="slide ', f'class="slide {cls} ', 1)


def edge_html(d, pg):
    """页边信息：项目名、页码、来源、免责声明。只在打印时排在 A3 下留边。"""
    bits = [d['project'], d.get('kind', ''), f'第 {pg["_n"]} 页', pg.get('source', ''), d.get('note', '')]
    return '<p class="edge">' + '　'.join(esc(b.replace('\n', '')) for b in bits if b) + '</p>'


def logo_symbol(d, base):
    rel = d.get('logo')
    if rel:
        p = os.path.join(base, rel)
        t = open(p, encoding='utf-8').read()
        vb = re.search(r'viewBox="([^"]+)"', t)
        inner = t[re.search(r'<svg\b[^>]*>', t).end():t.rindex('</svg>')]
        return f'<symbol id="logo" viewBox="{vb.group(1) if vb else "0 0 32 32"}">{inner}</symbol>'
    return ('<symbol id="logo" viewBox="0 0 32 32"><rect x="2" y="17" width="19" height="12" fill="currentColor"/>'
            '<rect x="22" y="5" width="8" height="24" fill="currentColor"/><rect x="2" y="12.5" width="19" height="2.2" fill="currentColor"/></symbol>')


def main():
    ap = argparse.ArgumentParser(description='内容文件 → 展示文件（单个 HTML）')
    ap.add_argument('content', nargs='?')
    ap.add_argument('out', nargs='?')
    ap.add_argument('--fonts', help='字体包目录（--fetch-fonts 取到的那个）')
    ap.add_argument('--style', choices=list(STYLES), help='临时换一套版式看')
    ap.add_argument('--accent', help='临时换一个强调色看，如 #007b43')
    ap.add_argument('--fetch-fonts', metavar='目录', help='用 npm 取开源字体包到这个目录')
    a = ap.parse_args()
    if a.fetch_fonts:
        fetch_fonts(a.fetch_fonts); return 0
    if not a.content or not a.out:
        ap.error('要写内容文件和输出文件')
    return build(a.content, a.out, a.fonts, a.style, a.accent)


if __name__ == '__main__':
    sys.exit(main())
