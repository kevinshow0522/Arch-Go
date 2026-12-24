"""把一张影像处理成区位、交通图用的浅灰底图。

用法：python3 make_base.py 输入影像 输出.jpg [--size 1800] [--native 像素数]
  --size    输出的边长（像素），默认 1800。输入应是正方形、上北。
  --native  影像真实的分辨率不够、放大后有马赛克时用：先缩到这个边长（影像真实的像素数），再平滑放大并锐化。

处理步骤：去色 → 拉开对比 → 整体提亮成很浅的灰 → 略带一点纸的暖色。底图要淡，颜色留给分析的内容。
需要 Pillow。影像的来源和使用许可由使用者自己确认。"""
import argparse
from PIL import Image, ImageFilter, ImageOps

ap = argparse.ArgumentParser(); ap.add_argument("src"); ap.add_argument("dst"); ap.add_argument("--size", type=int, default=1800); ap.add_argument("--native", type=int)
a = ap.parse_args()
im = Image.open(a.src).convert("L")
if a.native:
    im = im.resize((a.native, a.native), Image.LANCZOS).resize((a.size, a.size), Image.LANCZOS)
    im = im.filter(ImageFilter.GaussianBlur(0.6)).filter(ImageFilter.UnsharpMask(radius=3, percent=140, threshold=2))
else:
    im = im.resize((a.size, a.size), Image.LANCZOS)
im = ImageOps.autocontrast(im, cutoff=0.5).point([int(255 * (0.66 + 0.34 * (i / 255) ** 0.75)) for i in range(256)])      # 最暗处也只到中浅灰
ImageOps.colorize(im, black=(160, 162, 158), white=(253, 253, 251), blackpoint=168, whitepoint=255).save(a.dst, quality=82, optimize=True, progressive=True)
print(a.dst, im.size)
