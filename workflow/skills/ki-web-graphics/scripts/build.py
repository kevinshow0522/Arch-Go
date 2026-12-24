"""Pack a standalone viewer with an optional self-contained static GLB. Python 3.9+."""
import argparse, base64, html, json, re, struct, math
from pathlib import Path

ASSETS = Path(__file__).resolve().parents[1] / 'assets'


def check_glb(data):
    if len(data) < 20 or data[:4] != b'glTF':
        raise ValueError('GLB 文件头无效')
    version, size, n, tag = struct.unpack_from('<III4s', data, 4)
    if version != 2 or size != len(data) or tag != b'JSON' or n > size - 20 or n % 4:
        raise ValueError('文件不完整或不是 GLB 2.0')
    doc = json.loads(data[20:20 + n].decode('utf-8'))
    if doc.get('asset', {}).get('version') != '2.0' or not doc.get('meshes') or not doc.get('scenes'):
        raise ValueError('需要含网格和场景的 GLB 2.0')
    for entry in doc.get('images', []) + doc.get('buffers', []):
        if 'uri' in entry and not entry['uri'].startswith('data:'):
            raise ValueError('存在外部引用，请把贴图和缓冲区嵌入 GLB')
    unsupported = {'KHR_draco_mesh_compression', 'EXT_meshopt_compression',
                   'KHR_meshopt_compression', 'KHR_texture_basisu'}
    if unsupported.intersection(doc.get('extensionsUsed', [])):
        raise ValueError('请导出无 Draco、Meshopt、KTX2 压缩的 GLB')
    if doc.get('animations'):
        print('提示：此查看器仅展示模型的默认姿态。')


def read_pattern(path):
    # Parse just our metadata, without reading or evaluating embedded SVG code.
    with path.open("rb") as stream:
        header = stream.read(4096)
    meta = re.search(rb'<metadata>([^<]{1,512})</metadata>', header)
    if not meta:
        raise ValueError('未找到本工具导出的 SVG 参数')
    v = json.loads(meta[1])
    if (not isinstance(v, dict) or v.get("version") != 1 or
            any(type(v.get(k)) is not int for k in ("seed", "cols", "form")) or
            not 0 <= v["seed"] <= 999 or v["cols"] not in range(24, 163, 3) or
            v["form"] not in (0, 1) or type(v.get("phase")) not in (float, int) or
            not 0 <= v["phase"] < 1e9 or not math.isfinite(v["phase"])):
        raise ValueError('SVG 的版本或取值超出范围')
    return json.dumps({k:v[k] for k in ("cols", "seed", "form", "phase")})


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('out', type=Path, help='新 HTML 路径')
    ap.add_argument('--glb', type=Path, help='省略时生成虚构示例')
    ap.add_argument('--title')
    ap.add_argument('--pattern-only', action='store_true', help='仅输出生成图形工具')
    ap.add_argument('--from-svg', type=Path, help='从本工具导出的 SVG 参数恢复图案')
    args = ap.parse_args()
    if args.from_svg:
        args.pattern_only = True
    if args.out.suffix.lower() != '.html' or (args.glb and args.pattern_only):
        ap.error('输出请用 .html，图形专用模式不接收模型')
    data = b''
    if args.glb:
        data = args.glb.read_bytes()
        check_glb(data)
    read = lambda f: (ASSETS / f).read_text(encoding='utf-8')
    title = args.title or (args.glb.stem if args.glb else ('生成图形' if args.pattern_only else '层叠展亭'))
    mode = 'glb' if args.glb else ('pattern' if args.pattern_only else 'demo')
    codes = {'TITLE': html.escape(title), 'DATA': base64.b64encode(data).decode('ascii'),
             'MODE': mode, 'LIB': read('three-188.min.js'), 'SOURCE': read('viewer.js'),
             'LICENSE': html.escape(read('three-LICENSE.txt'))}
    codes['PARAMS'] = read_pattern(args.from_svg) if args.from_svg else 'null'
    for key in ['LIB', 'SOURCE']:
        codes[key] = codes[key].replace('</script', r'<\/script')
    out = re.sub(r'@@([A-Z]+)@@', lambda m: codes[m[1]], read('layout.html'))
    with args.out.open('x', encoding='utf-8', newline='\n') as dest:
        dest.write(out)
    print(args.out.resolve())


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, KeyError, TypeError, AttributeError) as e:
        raise SystemExit(str(e))
