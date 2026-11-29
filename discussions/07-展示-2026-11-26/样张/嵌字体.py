"""把开源中文字体（按字符分块的 woff2）按页面用到的字取子集，嵌成 data URI。
用法：python3 -I fontembed.py <页面.html> <输出.html>
页面里用 {{FONTFACES}} 占位；<!--font:族名--> ... <!--/font--> 之间的文字决定取哪些字（几个族用逗号隔开）。
"""
import sys, re, glob, base64, io, os
from fontTools.ttLib import TTFont
from fontTools import subset

PKG = os.path.join(os.path.dirname(os.path.abspath(sys.argv[0])), 'fontpkg')
def chunks(pat):
    return sorted(glob.glob(os.path.join(PKG, pat)))
FONTS = {
    # 族名: [(字重, 字体文件：整份的 otf，或按字符分块的 woff2)]
    'DYH': [(400, chunks('dyh/package/dist/SmileySans-Oblique/*.woff2'))],
    'WenKai': [(400, chunks('wk/package/files/lxgwwenkai-regular-subset-*.woff2')),
               (700, chunks('wk/package/files/lxgwwenkai-bold-subset-*.woff2'))],
    'Glow': [(300, chunks('glow/package/GlowSansSC-Normal-Light.otf')),
             (500, chunks('glow/package/GlowSansSC-Normal-Medium.otf'))],
    'ZQFS': [(400, chunks('zqfs/package/dist/ZhuqueFangsong-Regular/*.woff2'))],
    'GlowB': [(500, chunks('glow/package/GlowSansSC-Normal-Medium.otf')),
              (700, chunks('glow/package/GlowSansSC-Normal-Bold.otf'))],
    'HWMC': [(400, chunks('hwmct/package/dist/*/*.woff2'))],
}

def text_of(html):
    t = re.sub(r'<style.*?</style>|<script.*?</script>', '', html, flags=re.S)
    t = re.sub(r'<[^>]+>', ' ', t)
    return t

def ranges(cps):
    cps = sorted(cps); out = []; s = p = cps[0]
    for c in cps[1:]:
        if c == p + 1: p = c; continue
        out.append((s, p)); s = p = c
    out.append((s, p))
    return ','.join(f'U+{a:X}' if a == b else f'U+{a:X}-{b:X}' for a, b in out)

def faces(family, chars):
    css = []
    need = {ord(c) for c in chars if not c.isspace()} | set(range(0x20, 0x7f))
    for weight, files in FONTS[family]:
        left = set(need)
        for f in files:
            if not left: break
            font = TTFont(f)
            cmap = font.getBestCmap() or {}
            have = left & set(cmap)
            if not have: continue
            opts = subset.Options(); opts.flavor = 'woff2'; opts.layout_features = ['*']; opts.name_IDs = ['*']
            sub = subset.Subsetter(opts); sub.populate(unicodes=have); sub.subset(font)
            buf = io.BytesIO(); font.flavor = 'woff2'; font.save(buf)
            b64 = base64.b64encode(buf.getvalue()).decode()
            css.append(f"@font-face{{font-family:'{family}';font-weight:{weight};font-style:normal;font-display:swap;"
                       f"src:url(data:font/woff2;base64,{b64}) format('woff2');unicode-range:{ranges(have)}}}")
            left -= have
    return '\n'.join(css)

html = open(sys.argv[1], encoding='utf-8').read()
blocks = {}
for fams, body in re.findall(r'<!--font:([\w,]+)-->(.*?)<!--/font-->', html, flags=re.S):
    for fam in fams.split(','):
        blocks[fam] = blocks.get(fam, '') + text_of(body)
css = '\n'.join(faces(f, t) for f, t in blocks.items())
open(sys.argv[2], 'w', encoding='utf-8').write(html.replace('{{FONTFACES}}', css))
print({f: len(set(t)) for f, t in blocks.items()}, 'css bytes', len(css))
