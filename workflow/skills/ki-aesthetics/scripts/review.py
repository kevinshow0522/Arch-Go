"""Read-only checks for the local KI skills and presentation-layout output. Python 3.9+."""
import argparse
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ROUTES = ('ki-archmain', 'concept-scheme', 'presentation-layout',
          'architecture-analysis-diagrams', 'urban-design-analysis')


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def doctor():
    issues = []
    def check(condition, label):
        if not condition:
            issues.append(label)
    optional = ('impeccable', 'ui-ux-pro-max', 'frontend-design')
    missing = [name for name in optional if not (ROOT / name).exists()]
    for name in ('ki-aesthetics', 'ki-web-graphics', 'ki-design') + ROUTES + optional:
        if name in missing:
            continue
        f = ROOT / name / 'SKILL.md'
        check(f.is_file() and re.search(r'(?m)^name:\s*["\']?' + re.escape(name) + r'["\']?\s*$',
                                         f.read_text(encoding='utf-8-sig')), name + ' 未找到有效入口')
    for name in ROUTES:
        f = ROOT / name / 'SKILL.md'
        check(f.is_file() and f.read_text(encoding='utf-8-sig').count('../ki-aesthetics/SKILL.md') == 1,
              name + ' 本机入口缺失或重复')
    for path in ('ki-web-graphics/scripts/build.py', 'ki-web-graphics/assets/layout.html',
                 'ki-web-graphics/assets/viewer.js', 'ki-web-graphics/assets/three-188.min.js',
                 'ki-web-graphics/assets/three-LICENSE.txt', 'presentation-layout/scripts/build_deck.py',
                 'presentation-layout/kit/scripts/build.py', 'ui-ux-pro-max/scripts/search.py',
                 'ui-ux-pro-max/data/typography.csv', 'impeccable/reference/polish.md'):
        if path.split('/')[0] not in missing:
            check((ROOT / path).is_file(), '缺少 ' + path)
    for f in [*(ROOT / 'ki-aesthetics').rglob('*.md'), *(ROOT / 'ki-web-graphics').rglob('*.md')]:
        for link in re.findall(r'\]\(([^)#]+)(?:#[^)]*)?\)', f.read_text(encoding='utf-8')):
            if '://' not in link:
                target = (f.parent / link).resolve()
                if not any((ROOT / name) in target.parents for name in missing):
                    check(target.is_file(), f.name + ' 缺失链接 ' + link)
    main = ROOT / 'ki-archmain'
    index = main / 'references/framework-catalog.json'
    if index.exists() and (main / 'SKILL.md').is_file():
        check(json.loads(index.read_text(encoding='utf-8-sig'))['source_sha256'] == sha(main / 'SKILL.md'),
              '主流程与框架目录哈希不符')
    else:
        issues.append('缺少主流程或本机框架目录')
    if sys.platform == 'win32' and 'impeccable' not in missing:
        scripts = ROOT / 'impeccable/scripts'
        binary = scripts / 'bin/windows-x64/impeccable.exe'
        if binary.is_file() and (scripts / 'engine-checksums.txt').is_file() and (scripts / 'VERSION').is_file():
            row = (scripts / 'VERSION').read_text().strip() + ' impeccable-windows-x64.exe ' + sha(binary)
            check(row in (scripts / 'engine-checksums.txt').read_text().splitlines(), 'Impeccable 引擎校验不符')
        else:
            issues.append('未发现本机预置的 Windows x64 引擎，需单独核验可用性')
    return {'范围': '本机技能文件、链接、五处工作流入口和版本校验，不含宿主调用', '未安装的可选界面工具': missing, '复核项': issues}


def luminance(color):
    if not re.fullmatch(r'#[A-Fa-f0-9]{6}', color):
        raise ValueError('请输入 #RRGGBB 格式的纯色')
    parts = [int(color[i:i+2], 16) / 255 for i in (1, 3, 5)]
    rgb = [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in parts]
    return sum(v * weight for v, weight in zip(rgb, (.2126, .7152, .0722)))


def contrast(a, b):
    lo, hi = sorted((luminance(a), luminance(b)))
    ratio = (hi + .05) / (lo + .05)
    return {'纯色对比度': round(ratio, 4), '达到4.5': ratio >= 4.5,
            '达到3': ratio >= 3, '说明': '不含透明叠加、照片或实际字号，不代表整体合规。'}


def norm(value):
    return re.sub(r'\s+', '', str(value))


class Slides(HTMLParser):
    """Only projectable slide text. Ignore print-only duplicates, slide edges and SVG markup."""
    def __init__(self):
        super().__init__()
        self.depth = self.skip = 0
        self.slot = self.slide = self.number = None
        self.text = {}
        self.kinds = {}

    def handle_starttag(self, tag, attrs):
        if tag in ('script', 'style', 'svg'):
            self.skip += 1
        if self.skip or tag != 'div':
            return
        self.depth += 1
        at = dict(attrs)
        classes = (at.get('class') or '').split()
        if 'slot' in classes:
            m = re.fullmatch(r'p([1-9][0-9]*)', at.get('id') or '')
            if m and 'print-only' not in classes:
                self.slot, self.number = self.depth, int(m[1])
                self.kinds[self.number] = at.get('data-type')
        elif 'slide' in classes and self.slot:
            if self.number in self.text:
                raise ValueError('重复的正片页码 ' + str(self.number))
            self.slide = self.depth
            self.text[self.number] = []

    def handle_endtag(self, tag):
        if tag in ('script', 'style', 'svg'):
            self.skip = max(0, self.skip - 1)
            return
        if self.skip or tag != 'div':
            return
        if self.depth == self.slide:
            self.slide = None
        if self.depth == self.slot:
            self.slot = self.number = None
        self.depth -= 1

    def handle_data(self, data):
        if self.slide and not self.skip:
            self.text[self.number].append(data)


def deck(source, output):
    d = json.loads(Path(source).read_text(encoding='utf-8-sig'))
    pages = d['pages']
    if not isinstance(pages, list) or not pages:
        raise ValueError('内容文件无有效 pages')
    reader = Slides()
    reader.feed(Path(output).read_text(encoding='utf-8-sig'))
    reader.close()
    if not reader.text:
        raise ValueError('未找到 build_deck.py 正片，请检查 HTML 是否为原版式输出')
    issues = []
    if set(reader.text) != set(range(1, len(pages)+1)):
        issues.append('页数或顺序编号不符，请核内容版本和漏页')
    for i, pg in enumerate(pages, 1):
        prefix = (f'第 {i} 页 ' + str(pg.get('fig_no', ''))).strip() + ' '
        if i not in reader.text or reader.kinds.get(i) != pg['type']:
            issues.append(prefix + '正片缺失或页型不一致')
            continue
        text = norm(''.join(reader.text[i]))
        def match(label, value):
            if value and norm(value) not in text:
                issues.append(prefix + label + '未匹配「' + str(value).replace('\n', ' ')[:60] + '」')
        if pg['type'] in ('figure', 'text', 'table', 'steps', 'conclusion'):
            match('标题', pg.get('title'))
        for x in pg.get('stats') or []:
            v, label = norm(x['value']), norm(x.get('label', ''))
            if v + label not in text and label + v not in text:
                note = '，同页有相同数字，核单位和含义' if v and v in text else '，检查图内或等价表述'
                issues.append(prefix + '未匹配成组指标「' + v + ' ' + label + '」' + note)
        for j, x in enumerate(pg.get('steps') or [], 1):
            match(f'步骤{j}标题', x.get('title'))
            match(f'步骤{j}说明', x.get('text'))
        if pg['type'] == 'conclusion':
            for x in pg.get('points') or []:
                match('结论', x.get('title'))
                match('说明', x.get('text'))
        table = pg.get('table') or {}
        for row in [table.get('head') or []] + (table.get('rows') or []):
            match('表格行', ' '.join(map(str, row)))
        body = pg.get('text') or []
        for part in body if isinstance(body, list) else [body]:
            match('正文', part)
    return {'内容页数': len(pages), '正片数': len(reader.text), '复核项': issues,
            '说明': '仅对照正片文字。需另查改写、图层、来源、裁切、字体、打印与真实显示。'}


def build(a):
    """Call the existing builder unchanged, then check and save a new output only."""
    source = Path(a.source).resolve(strict=True)
    out = Path(a.html).absolute()
    if out.suffix.lower() not in ('.html', '.htm') or out.exists():
        raise ValueError('请给新稿使用尚未占用的 HTML 文件名')
    package = ROOT / 'presentation-layout'
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as temp:
        draft = Path(temp) / 'draft.html'
        command = [sys.executable, '-X', 'utf8', str(package / 'scripts/build_deck.py'), str(source), str(draft)]
        for key in ('fonts', 'style', 'accent'):
            if getattr(a, key):
                command.extend(['--' + key, getattr(a, key)])
        run = subprocess.run(command, stdout=subprocess.PIPE, text=True, encoding='utf-8')
        if run.returncode != 0:
            raise ValueError('原版式脚本未生成有效内容，请查前面的提示')
        result = deck(source, draft)
        original = (package / 'assets/deck.js').read_text(encoding='utf-8')
        html = draft.read_text(encoding='utf-8')
        old = 'step--; setStep(slots[cur],step,true);'
        msg = '模板与原验证版本不同，保留原脚本，请检查前进和后退时的取景编号'
        if (hashlib.sha256(original.encode()).hexdigest() ==
                'f87e470d790d04075f0bcdb98e6999f96b9da10140e878b4a7b92f5db3dc7015'
                and html.count(original) == 1 and original.count(old) == 1):
            hint = " hint.textContent=(cur+1)+' / '+slots.length+'　取景 '+(step+1)+' / '+nsteps(slots[cur]);"
            html = html.replace(original, original.replace(old, old + hint))
            msg = '新稿已同步后退取景编号，原模板未改'
        with out.open('x', encoding='utf-8', newline='') as handle:
            handle.write(html)
        return {'生成': str(out), '放映': msg, **result}


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cmds = cli.add_subparsers(dest='task', required=True)
    cmds.add_parser('doctor')
    c = cmds.add_parser('contrast')
    c.add_argument('foreground')
    c.add_argument('background')
    for task in ('deck', 'build'):
        c = cmds.add_parser(task)
        c.add_argument('source')
        c.add_argument('html')
        if task == 'build':
            c.add_argument('--fonts')
            c.add_argument('--style', choices=['mono', 'navy', 'bw', 'frame'])
            c.add_argument('--accent')
    a = cli.parse_args()
    try:
        if a.task == 'doctor':
            result = doctor()
        elif a.task == 'contrast':
            result = contrast(a.foreground, a.background)
        elif a.task == 'build':
            result = build(a)
        else:
            result = deck(a.source, a.html)
    except (OSError, ValueError, KeyError, AttributeError, TypeError) as e:
        cli.error(str(e))
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return int(bool(result.get('复核项')))


if __name__ == '__main__':
    sys.exit(main())
