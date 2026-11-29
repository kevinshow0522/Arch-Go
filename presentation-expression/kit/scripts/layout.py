"""楼内布置的几条推导：每层的车位排、楼板上的洞口、坡道的标高。总平面、技术剖面、剖透视都从这里取，三张图才对得上。"""
from project import *

YL = [0.0] + LEVELS                                  # 各层楼面标高；YL[6] 是屋顶

def row_ranges(k):
    """第 k 层（0 是一层，6 是屋顶）每排车位的范围：[((x0, x1), (z0, z1), 车头朝向)]。"""
    out = []
    for z0, z1, head in ROWS:
        if z0 < NZ: spans = [(BX0 + 2.5, NX0 - 2.5), (NX1 + 2.5, BX1 - 2.5)]                 # 北边一排：只在两翼，让开切口
        elif z0 < AXIS_B:                                                                   # 中间两排：西翼是坡道和横向通道，只排在中部通道以东
            if k == 0: spans = [(NX1, CROSS[2][0])]                                         # 一层给进楼的车道让路
            elif k == 1: spans = [(CROSS[1][1], ENTRY_X[0]), (ENTRY_X[1], CROSS[2][0])]     # 二层让开入口坡道
            else: spans = [(CROSS[1][1], CROSS[2][0])]
        else: spans = [(BX0 + 12, BX1 - 2.5)]                                               # 南边一排：西南角是楼梯间
        out += [(s, (z0, z1), head) for s in spans]
    return out

def stall_count(k):
    return sum(int((s[1] - s[0]) / STALL_W) for s, _, _ in row_ranges(k))

def slab_holes(k):
    """标高 YL[k] 的楼板上的洞口（x0, x1, z0, z1）：每层都有坡道井，二层另有入口坡道的洞口。"""
    h = [(RAMP_X[0], RAMP_X[1], RAMP_UP[0], RAMP_DN[1])]
    if k == 1: h.append((ENTRY_X[0], ENTRY_X[1], NZ, RAMP_ENTRY[2]))
    return h

def ramp_y(k, x):
    """从第 k 层往上的楼内坡道在 x 处的标高。"""
    return YL[k] + (x - RAMP_X[0]) * RAMP_SLOPE

def entry_y(z):
    """入口坡道在 z 处的标高；过了坡顶是二层楼面。"""
    return max(0.0, min(FH, (z - RAMP_ENTRY[0]) * RAMP_SLOPE))
