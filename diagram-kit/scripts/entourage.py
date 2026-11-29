"""配景素材：从真实照片和真实车型描出来的人、车剪影（公有领域），按真实尺寸放进图里。

素材库是 assets/entourage/entourage.json，由 make_entourage.py 生成。每个素材脚下在原点，人按身高、车按车长缩放。
用法：put("m1", px, py, k) 返回一个 <use>；k 是每米像素数。页面里要带上 defs() 给出的定义。"""
import json, math
from pathlib import Path
from style import *

LIB = json.loads((Path(__file__).resolve().parent.parent / "assets" / "entourage" / "entourage.json").read_text())
STAND = ("b1", "b2", "b4", "shop", "student", "w1")            # 站着的
WALK = ("m1", "m2", "w2", "w3", "b3", "b5")                    # 走着的
BIKE = ("bike1", "bike2", "bike3")
_used = set()

def pick(group, seed): return group[int(abs(seed)) % len(group)]

def put(name, px, py, k, color=INK, flip=False, rot=0.0, s=1.0, opacity=None):
    """把一个素材放到 (px, py)，脚下对齐；k 是每米像素数；color 是剪影或车身的颜色。"""
    a = LIB[name]; _used.add(name); sc = a["size"] * k * s
    t = f"translate({px:.1f},{py:.1f})" + (f" rotate({rot:.1f})" if rot else "") + f" scale({-sc if flip else sc:.2f},{sc:.2f})"
    return f'<use href="#e-{name}" transform="{t}" color="{color}"' + (f' opacity="{opacity}"' if opacity else "") + "/>"

def _tone(t, darkest):
    if t <= darkest + 1e-6: return "currentColor"
    return MID if t < 0.6 else HAIR if t < 0.9 else "#f1f1ee"

def defs():
    """用到的素材的定义。最暗的一层跟随 color，其余几层是固定的浅灰。"""
    o = []
    for name in sorted(_used):
        a = LIB[name]; dk = min(t for t, _ in a["layers"])
        o.append(f'<g id="e-{name}">' + "".join(f'<path d="{d}" fill="{_tone(t, dk)}"/>' for t, d in a["layers"]) + "</g>")
    return "<defs>" + "".join(o) + "</defs>"
