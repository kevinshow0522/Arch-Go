"""图标：一套自己画的图形符号。
画法：全部画在 24×24 的格子里，图形占中间 17 格；只用直线、圆弧和 45° 左右的斜线；实心为主，细节靠挖空（用底色再画一笔）。
用法：tile() 把图形反白放进实心方块；glyph() 单独用。fg 是图形的颜色，bg 是挖空的颜色（通常就是它下面那块底的颜色）。"""
from style import *


def _car(fg, bg):
    return (f'<path d="M3.5 16.5V13.6Q3.5 12.2 4.9 12.2H6.6L8.9 8.3Q9.3 7.6 10.1 7.6H15.2Q16 7.6 16.5 8.2L19.3 12.2Q20.5 12.4 20.5 13.6V16.5Z" fill="{fg}"/>'
            f'<path d="M10.3 9.2H12V12.2H8.600ZM13.2 9.2H15L17.2 12.2H13.2Z" fill="{bg}"/>'
            f'<circle cx="7.800" cy="16.5" r="2.5" fill="{fg}" stroke="{bg}" stroke-width="1.2"/><circle cx="16.4" cy="16.5" r="2.5" fill="{fg}" stroke="{bg}" stroke-width="1.2"/>')

def _ev(fg, bg): return f'<path d="M13.8 3.5L6.5 13.2H11L9.600 20.5L17.5 10.4H12.8Z" fill="{fg}"/>'

def _ramp(fg, bg): return f'<path d="M3.5 20.5H20.5V11.5Z" fill="{fg}"/><path d="M4.5 13.2L13.4 8.5" stroke="{fg}" stroke-width="2.2" fill="none"/><path d="M17.4 6.4L11.9 6.7L14.5 11.4Z" fill="{fg}"/>'

def _stair(fg, bg): return f'<path d="M3.5 20.5V16.2H7.800V12H12V7.800H16.2V3.5H20.5V20.5Z" fill="{fg}"/>'

def _lift(fg, bg): return f'<path d="M5.5 3.5H18.5V20.5H5.5Z" fill="{fg}"/><path d="M12 5.800L15.6 10.6H8.400ZM12 18.2L15.6 13.4H8.400Z" fill="{bg}"/>'

def _walk(fg, bg):
    st = f'stroke="{fg}" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"'
    return f'<circle cx="13.2" cy="5.200" r="2.3" fill="{fg}"/><path d="M12.6 9.200L11.3 14.4L8 20M11.3 14.4L14.9 16.5L15.9 20.2M8.300 12.9L12.6 9.800L15.9 12.6" {st}/>'

def _tree(fg, bg): return f'<circle cx="12" cy="9.800" r="6.300" fill="{fg}"/><path d="M10.9 14.5H13.1V20.5H10.9Z" fill="{fg}"/><path d="M12 15.6V9.200M12 12.6L14.6 10" stroke="{bg}" stroke-width="1.2" fill="none" stroke-linecap="round"/>'

def _metro(fg, bg): return f'<path d="M4.5 19.5V4.5H8L12 12.2L16 4.5H19.5V19.5H16.3V10.4L13.1 16.6H10.9L7.700 10.4V19.5Z" fill="{fg}"/>'

def _shop(fg, bg): return f'<path d="M5 8.800H19L20 20.5H4Z" fill="{fg}"/><path d="M8.900 8.800V7.400A3.100 3.100 0 0 1 15.1 7.400V8.800" stroke="{fg}" stroke-width="1.9" fill="none"/><path d="M8.900 11.2A3.100 3.100 0 0 0 15.1 11.2" stroke="{bg}" stroke-width="1.2" fill="none" stroke-linecap="round"/>'

def _stadium(fg, bg): return f'<ellipse cx="12" cy="12" rx="8.5" ry="6.200" fill="{fg}"/><ellipse cx="12" cy="12" rx="5.400" ry="3.200" fill="{bg}"/><ellipse cx="12" cy="12" rx="2.9" ry="1.3" fill="{fg}"/>'

def _train(fg, bg):
    return (f'<path d="M7 3.5H17Q19.5 3.5 19.5 6V15Q19.5 17.2 17.3 17.2H6.700Q4.5 17.2 4.5 15V6Q4.5 3.5 7 3.5Z" fill="{fg}"/><path d="M7 6.200H17V10.8H7Z" fill="{bg}"/>'
            f'<circle cx="8.300" cy="13.9" r="1.2" fill="{bg}"/><circle cx="15.7" cy="13.9" r="1.2" fill="{bg}"/><path d="M7.200 17.2H9.900L8 20.5H5.300ZM14.1 17.2H16.8L18.7 20.5H16Z" fill="{fg}"/>')

def _bus(fg, bg):
    return (f'<path d="M5 5.5Q5 3.5 7 3.5H17Q19 3.5 19 5.5V17.8H5Z" fill="{fg}"/><path d="M7 6H17V11.4H7Z" fill="{bg}"/><circle cx="8" cy="14.6" r="1.1" fill="{bg}"/><circle cx="16" cy="14.6" r="1.1" fill="{bg}"/>'
            f'<path d="M6.300 17.8H9.300V20.5H6.300ZM14.7 17.8H17.7V20.5H14.7Z" fill="{fg}"/>')

def _p(fg, bg): return f'<path d="M6.5 20.5V3.5H12.8A5.600 5.600 0 0 1 12.8 14.7H10.2V20.5Z" fill="{fg}"/><path d="M10.2 6.800V11.4H12.4A2.300 2.300 0 0 0 12.4 6.800Z" fill="{bg}"/>'

def _home(fg, bg): return f'<path d="M12 3.5L21 11.5H18.5V20.5H5.5V11.5H3Z" fill="{fg}"/><path d="M10.2 20.5V14.4H13.8V20.5Z" fill="{bg}"/>'

def _enter(fg, bg): return f'<path d="M14.5 4.600H19.4V19.4H14.5" stroke="{fg}" stroke-width="2.2" fill="none"/><path d="M3.5 12H11.5" stroke="{fg}" stroke-width="2.2" fill="none"/><path d="M15.6 12L10.4 8.200V15.8Z" fill="{fg}"/>'

G = {"car": _car, "ev": _ev, "ramp": _ramp, "stair": _stair, "lift": _lift, "walk": _walk, "tree": _tree, "metro": _metro, "shop": _shop, "stadium": _stadium, "train": _train, "bus": _bus, "P": _p, "home": _home, "enter": _enter}


def glyph(name, p, size=24, fg=INK, bg=PAPER):
    """单独的图形，中心放在 p，占 size 见方。"""
    return f'<g transform="translate({p[0] - size / 2:.1f},{p[1] - size / 2:.1f}) scale({size / 24:.3f})">{G[name](fg, bg)}</g>'

def tile(name, p, size=44, fill=INK, fg=PAPER):
    """实心方块里的反白图形，中心放在 p。"""
    return f'<rect x="{p[0] - size / 2:.1f}" y="{p[1] - size / 2:.1f}" width="{size}" height="{size}" rx="{size * .07:.1f}" fill="{fill}"/>' + glyph(name, p, size * .86, fg, fill)
