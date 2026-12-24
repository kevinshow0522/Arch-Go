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

SHIRT = ("#ffffff", ACC, TEAL, SAND, SAGE_D, "#ecaa9b", GREY, MID, "#cdd8d8", "#f1f1ee"); PANTS = (INK, GREY, INK2, "#b9b2a2", MID); SKIN = ("#d8b59a", "#b98b6e")
_used_c = set()

def put_color(name, px, py, k, seed=0, flip=False, s=1.0):
    """和 put 一样放一个人，但按头发、脸、上衣、裤子分成四段上色；颜色由 seed 定。"""
    import random
    a = LIB[name]; _used_c.add(name); sc = a["size"] * k * s; r = random.Random(seed * 13 + 5)
    t = f"translate({px:.1f},{py:.1f}) scale({-sc if flip else sc:.2f},{sc:.2f})"
    return f'<use href="#ec-{name}" transform="{t}" style="--e-sh:{r.choice(SHIRT)};--e-pa:{r.choice(PANTS)};--e-sk:{r.choice(SKIN)}"/>'

def _tone(t, darkest):
    if t <= darkest + 1e-6: return "currentColor"
    return MID if t < 0.6 else HAIR if t < 0.9 else "#f1f1ee"

def defs():
    """用到的素材的定义。车：最暗的一层跟随 color，其余几层是固定的浅灰。人：一条轮廓，单色或分四段上色。"""
    o = ['<clipPath id="ecl-a"><rect x="-3" y="-1.05" width="6" height=".115"/></clipPath><clipPath id="ecl-b"><rect x="-3" y="-.935" width="6" height=".07"/></clipPath>'
         '<clipPath id="ecl-c"><rect x="-3" y="-.865" width="6" height=".395"/></clipPath><clipPath id="ecl-d"><rect x="-3" y="-.47" width="6" height=".5"/></clipPath>']
    for name in sorted(_used | _used_c):
        a = LIB[name]; dk = min(t for t, _ in a["layers"])
        if a["cat"] == "person":
            o.append(f'<path id="ep-{name}" d="{a["layers"][0][1]}"/><g id="e-{name}"><use href="#ep-{name}" fill="currentColor"/></g>')
            if name in _used_c:
                o.append(f'<g id="ec-{name}">' + "".join(f'<use href="#ep-{name}" fill="{c}" clip-path="url(#ecl-{k})"/>' for k, c in (("a", INK), ("b", "var(--e-sk)"), ("c", "var(--e-sh)"), ("d", "var(--e-pa)"))) + "</g>")
        else:
            o.append(f'<g id="e-{name}">' + "".join(f'<path d="{d}" fill="{_tone(t, dk)}"/>' for t, d in a["layers"]) + "</g>")
    return "<defs>" + "".join(o) + "</defs>"
