import random, sys
random.seed(7)
INK='var(--ink)'; MID='var(--mid)'; HAIR='var(--hair)'; ACC='var(--accent)'; RED='var(--redline)'

# ---------- 图 A：地图类 ----------
def fig_map():
    o=[]
    o.append(f'<rect x="0" y="0" width="960" height="540" fill="var(--paper)"/>')
    cols=[(24+i*152,24+i*152+136) for i in range(6)]
    rows=[(118+j*104,118+j*104+88) for j in range(4)]
    site=(4,1)
    for i,(x0,x1) in enumerate(cols):
        for j,(y0,y1) in enumerate(rows):
            if (i,j)==site: continue
            o.append(f'<rect x="{x0}" y="{y0}" width="{x1-x0}" height="{y1-y0}" fill="var(--block)"/>')
            n=random.randint(2,4); x=x0+8
            for k in range(n):
                w=random.randint(20,34); h=random.randint(22,60)
                if x+w>x1-8: break
                o.append(f'<rect x="{x}" y="{y0+8+random.randint(0,max(0,72-h))}" width="{w}" height="{h}" fill="var(--bldg)"/>')
                x+=w+random.randint(6,12)
    # 地铁站在第 2、3 列之间的竖路与第 1、2 行之间的横路交点
    mx=(cols[1][1]+cols[2][0])/2; ry=(rows[1][1]+rows[2][0])/2
    sx0,sx1=cols[4]; sy0,sy1=rows[1]
    ex=mx+210  # 420 m，1 px = 2 m
    # 步行圈
    o.append(f'<circle cx="{mx}" cy="{ry}" r="250" fill="{ACC}" fill-opacity=".07" stroke="{ACC}" stroke-opacity=".55" stroke-width="1" stroke-dasharray="3 5"/>')
    # 场地
    o.append(f'<rect x="{sx0}" y="{sy0}" width="{sx1-sx0}" height="{sy1-sy0}" fill="{ACC}" fill-opacity=".9"/>')
    o.append(f'<rect x="{sx0}" y="{sy0}" width="{sx1-sx0}" height="{sy1-sy0}" fill="none" stroke="{RED}" stroke-width="2" stroke-dasharray="12 4 2 4"/>')
    # 人行色带
    o.append(f'<path d="M{mx} {ry} H{ex-14}" fill="none" stroke="{ACC}" stroke-width="7" stroke-opacity=".35"/>')
    o.append(f'<path class="flow" d="M{mx} {ry} H{ex-14}" fill="none" stroke="{ACC}" stroke-width="3" stroke-dasharray="10 8"/>')
    o.append(f'<path d="M{ex} {ry} l-16 -9 v18 z" fill="{ACC}"/>')
    # 入口三角
    o.append(f'<path d="M{ex+2} {sy1+2} l9 15 h-18 z" fill="{INK}"/>')
    # 地铁站
    o.append(f'<circle class="halo" cx="{mx}" cy="{ry}" r="15" fill="{ACC}" fill-opacity=".25"/>')
    o.append(f'<circle cx="{mx}" cy="{ry}" r="6.5" fill="{INK}"/>')
    # 标签
    def lab(x,y,t,anchor='start',w=600,fill=INK):
        return f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-size="17" font-weight="{w}" fill="{fill}" stroke="var(--paper)" stroke-width="4" paint-order="stroke">{t}</text>'
    o.append(lab(mx,ry+36,'地铁站','middle'))
    o.append(lab((sx0+sx1)/2,sy0+40,'场地','middle',700,'var(--on-accent)').replace('stroke="var(--paper)" stroke-width="4" paint-order="stroke"',''))
    o.append(lab(ex+16,sy1+34,'人行入口'))
    o.append(lab((mx+ex)/2,ry-12,'步行 420 m ◐','middle'))
    o.append(lab(mx-150,ry-168,'500 m 步行圈','middle',500,MID))
    # 标题区
    o.append(f'<rect x="0" y="0" width="960" height="104" fill="var(--paper)"/>')
    o.append(f'<text x="24" y="50" font-size="30" font-weight="900" fill="{INK}">从地铁站走到场地只要 6 分钟</text>')
    o.append(f'<text x="24" y="84" font-size="15" font-weight="500" fill="{MID}">图 03-02</text>')
    o.append(f'<text x="936" y="72" text-anchor="end" class="num" font-size="64" font-weight="600" fill="{ACC}">6<tspan font-size="24" dx="6" font-weight="500">分钟 ◐</tspan></text>')
    # 指北针、比例尺
    o.append(f'<g transform="translate(908,494)"><circle r="19" fill="var(--paper)" stroke="{INK}" stroke-width="1"/><path d="M0 -14 L7 10 L0 5 L-7 10 Z" fill="{INK}"/><text y="-23" text-anchor="middle" font-size="13" font-weight="700" fill="{INK}" stroke="var(--paper)" stroke-width="3" paint-order="stroke">N</text></g>')
    o.append(f'<g transform="translate(24,508)"><rect x="-8" y="-24" width="136" height="38" fill="var(--paper)"/><rect x="0" y="0" width="50" height="5" fill="{INK}"/><rect x="50" y="0" width="50" height="5" fill="var(--paper)" stroke="{INK}" stroke-width="1"/><text x="0" y="-7" font-size="13" fill="{INK}">0</text><text x="50" y="-7" text-anchor="middle" font-size="13" fill="{INK}">100</text><text x="100" y="-7" text-anchor="middle" font-size="13" fill="{INK}">200 m</text></g>')
    return '\n'.join(o)

# ---------- 图 B：模型类 ----------
C=1.75
def P(ox,oy,x,y,z): return (ox+(x-y)*C, oy+(x+y)*C*0.5-z*1.9)
def poly(pts,fill,stroke=INK,sw=1.4,extra=''):
    d=' '.join(f'{a:.1f},{b:.1f}' for a,b in pts)
    return f'<polygon points="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" stroke-linejoin="round" {extra}/>'
def box(ox,oy,b,mode='white'):
    x0,y0,z0,x1,y1,z1=b
    top=[P(ox,oy,*p) for p in [(x0,y0,z1),(x1,y0,z1),(x1,y1,z1),(x0,y1,z1)]]
    rt=[P(ox,oy,*p) for p in [(x1,y0,z0),(x1,y1,z0),(x1,y1,z1),(x1,y0,z1)]]
    lf=[P(ox,oy,*p) for p in [(x0,y1,z0),(x1,y1,z0),(x1,y1,z1),(x0,y1,z1)]]
    if mode=='wire':
        return ''.join(poly(f,'none',HAIR,0.9) for f in (top,rt,lf))
    if mode=='acc':
        return (poly(lf,ACC,extra='fill-opacity=".78"')+poly(rt,ACC,extra='fill-opacity=".9"')+poly(top,ACC,extra='fill-opacity=".62"'))
    return ''.join(poly(f,'var(--paper)') for f in (lf,rt,top))
def ground(ox,oy,x0,y0,x1,y1,fill='none',stroke=RED,dash='10 4 2 4',sw=1.6,op=''):
    pts=[P(ox,oy,*p) for p in [(x0,y0,0),(x1,y0,0),(x1,y1,0),(x0,y1,0)]]
    return poly(pts,fill,stroke,sw,f'stroke-dasharray="{dash}" {op}')
def fig_axon():
    o=[f'<rect x="0" y="0" width="960" height="540" fill="var(--paper)"/>']
    o.append(f'<text x="24" y="50" font-size="30" font-weight="900" fill="{INK}">南侧退出一个广场，再用一个棚把楼和车库连起来</text>')
    o.append(f'<text x="24" y="84" font-size="15" font-weight="500" fill="{MID}">图 05-03</text>')
    steps=['① 按容量放满','② 南侧退出广场','③ 加棚，东端拔高成楼']
    for i,t in enumerate(steps):
        ox=170+i*308; oy=250
        g=[]
        # 周边：只画细线框
        g.append(box(ox,oy,(-34,6,0,-10,40,22),'wire'))
        g.append(box(ox,oy,(8,-40,0,52,-14,16),'wire'))
        g.append(ground(ox,oy,0,0,70,54))
        if i==0:
            g.append(box(ox,oy,(4,4,0,66,50,22),'acc'))
        elif i==1:
            g.append(ground(ox,oy,4,34,66,50,ACC,'none','',0,'fill-opacity=".28"'))
            g.append(box(ox,oy,(4,4,0,66,34,22),'white'))
            a=P(ox,oy,35,58,0); b=P(ox,oy,35,40,0)
            g.append(f'<path d="M{a[0]:.1f} {a[1]:.1f} L{b[0]:.1f} {b[1]:.1f}" stroke="{INK}" stroke-width="6" fill="none"/>')
            g.append(f'<path d="M{b[0]:.1f} {b[1]:.1f} m10 -1 l5 14 l-21 -4 z" fill="{INK}"/>')
        else:
            g.append(box(ox,oy,(4,4,0,46,34,22),'white'))
            g.append(box(ox,oy,(46,4,0,66,34,40),'acc'))
            for (px,py) in [(8,48),(62,48),(8,36),(62,36)]:
                a=P(ox,oy,px,py,0); b=P(ox,oy,px,py,12)
                g.append(f'<path d="M{a[0]:.1f} {a[1]:.1f} L{b[0]:.1f} {b[1]:.1f}" stroke="{INK}" stroke-width="1.4"/>')
            g.append(box(ox,oy,(4,34,12,66,50,13.2),'acc'))
        o.append('<g>'+''.join(g)+'</g>')
        o.append(f'<text x="{ox+18}" y="468" text-anchor="middle" font-size="18" font-weight="700" fill="{INK}">{t}</text>')
    o.append(f'<path d="M24 494 H936" stroke="{HAIR}" stroke-width="1" fill="none"/>')
    o.append(f'<text x="24" y="520" font-size="14" fill="{MID}">同机位、同比例；每一步只给改动的部分上色。示意几何，正式出图叠在模型导出线稿上。</text>')
    return '\n'.join(o)

tpl=open(sys.argv[1],encoding='utf-8').read()
open(sys.argv[2],'w',encoding='utf-8').write(tpl.replace('{{FIG_MAP}}',fig_map()).replace('{{FIG_AXON}}',fig_axon()))
