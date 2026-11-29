"""生成样张（第六轮）：把四张示意图填进模板。
用法：python3 生成样张-v6.py <模板.html> <输出.html>
模板里的占位：{{MAP_BASE}} {{MAP_COMPASS}} {{MAP_SCALE}} {{FIG_AXON}} {{FIG_ELEV}} {{FIG_POSTER}}
图是示意几何，只用来看版式。"""
import random, sys
random.seed(7)
INK='var(--ink)'; MID='var(--mid)'; HAIR='var(--hair)'; ACC='var(--accent)'; RED='var(--redline)'

# ---------- 地图：底图、指北针、比例尺分开，各个取景自己摆 ----------
def map_parts():
    o=[f'<rect x="0" y="0" width="960" height="540" fill="var(--paper)"/>']
    cols=[(24+i*152,24+i*152+136) for i in range(6)]
    rows=[(14+j*104,14+j*104+88) for j in range(5)]
    site=(4,2)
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
    mx=(cols[1][1]+cols[2][0])/2; ry=(rows[2][1]+rows[3][0])/2
    sx0,sx1=cols[4]; sy0,sy1=rows[2]
    ex=mx+210  # 420 m，1 px = 2 m
    o.append(f'<circle cx="{mx}" cy="{ry}" r="250" fill="{ACC}" fill-opacity=".07" stroke="{ACC}" stroke-opacity=".55" stroke-width="1" stroke-dasharray="3 5"/>')
    o.append(f'<rect x="{sx0}" y="{sy0}" width="{sx1-sx0}" height="{sy1-sy0}" fill="{ACC}" fill-opacity=".9"/>')
    o.append(f'<rect x="{sx0}" y="{sy0}" width="{sx1-sx0}" height="{sy1-sy0}" fill="none" stroke="{RED}" stroke-width="2" stroke-dasharray="12 4 2 4"/>')
    o.append(f'<path d="M{mx} {ry} H{ex-14}" fill="none" stroke="{ACC}" stroke-width="7" stroke-opacity=".35"/>')
    o.append(f'<path class="flow" d="M{mx} {ry} H{ex-14}" fill="none" stroke="{ACC}" stroke-width="3" stroke-dasharray="10 8"/>')
    o.append(f'<path d="M{ex} {ry} l-16 -9 v18 z" fill="{ACC}"/>')
    o.append(f'<path d="M{ex+2} {sy1+2} l9 15 h-18 z" fill="{INK}"/>')
    o.append(f'<circle class="halo" cx="{mx}" cy="{ry}" r="15" fill="{ACC}" fill-opacity=".25"/>')
    o.append(f'<circle cx="{mx}" cy="{ry}" r="6.5" fill="{INK}"/>')
    def lab(x,y,t,anchor='start',w=600,fill=INK,halo=True):
        h=' stroke="var(--paper)" stroke-width="4" paint-order="stroke"' if halo else ''
        return f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-size="17" font-weight="{w}" fill="{fill}"{h}>{t}</text>'
    o.append(lab(mx,ry+36,'地铁站','middle'))
    o.append(lab((sx0+sx1)/2,sy0+40,'场地','middle',700,'var(--on-accent)',False))
    o.append(lab(ex+16,sy1+34,'人行入口'))
    o.append(lab((mx+ex)/2,ry-12,'步行 420 m ◐','middle'))
    o.append(lab(mx-150,ry-168,'500 m 步行圈','middle',500,MID))
    compass=(f'<circle r="19" fill="var(--paper)" stroke="{INK}" stroke-width="1"/><path d="M0 -14 L7 10 L0 5 L-7 10 Z" fill="{INK}"/>'
             f'<text y="-23" text-anchor="middle" font-size="13" font-weight="700" fill="{INK}" stroke="var(--paper)" stroke-width="3" paint-order="stroke">N</text>')
    scale=(f'<rect x="-8" y="-24" width="136" height="38" fill="var(--paper)"/><rect x="0" y="0" width="50" height="5" fill="{INK}"/>'
           f'<rect x="50" y="0" width="50" height="5" fill="var(--paper)" stroke="{INK}" stroke-width="1"/>'
           f'<text x="0" y="-7" font-size="13" fill="{INK}">0</text><text x="50" y="-7" text-anchor="middle" font-size="13" fill="{INK}">100</text>'
           f'<text x="100" y="-7" text-anchor="middle" font-size="13" fill="{INK}">200 m</text>')
    return '\n'.join(o), compass, scale

# ---------- 轴测：体量推演三步 ----------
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
    if mode=='wire': return ''.join(poly(f,'none',HAIR,0.9) for f in (top,rt,lf))
    if mode=='acc': return (poly(lf,ACC,extra='fill-opacity=".78"')+poly(rt,ACC,extra='fill-opacity=".9"')+poly(top,ACC,extra='fill-opacity=".62"'))
    return ''.join(poly(f,'var(--paper)') for f in (lf,rt,top))
def ground(ox,oy,x0,y0,x1,y1,fill='none',stroke=RED,dash='10 4 2 4',sw=1.6,op=''):
    pts=[P(ox,oy,*p) for p in [(x0,y0,0),(x1,y0,0),(x1,y1,0),(x0,y1,0)]]
    return poly(pts,fill,stroke,sw,f'stroke-dasharray="{dash}" {op}')
def fig_axon():
    o=[f'<rect x="0" y="0" width="960" height="540" fill="var(--paper)"/>']
    steps=['① 按容量放满','② 南侧退出广场','③ 加棚，东端拔高成楼']
    for i,t in enumerate(steps):
        ox=170+i*308; oy=250; g=[]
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
    return '\n'.join(o)

# ---------- 大图占位：南立面的平涂示意（正式项目里这个位置放效果图或照片） ----------
def fig_elev():
    G=836; o=[]
    o.append('<rect x="0" y="0" width="1600" height="900" fill="var(--sky)"/>')
    o.append('<circle cx="800" cy="250" r="150" fill="var(--sky2)"/>')
    # 车库：五层，栏板和开敞层交替
    gx0,gx1,gt=120,960,G-440
    o.append(f'<rect x="{gx0}" y="{gt}" width="{gx1-gx0}" height="440" fill="var(--conc)"/>')
    for i in range(5):
        top=G-(i+1)*88
        if i==0: o.append(f'<rect x="{gx0}" y="{top+8}" width="{gx1-gx0}" height="80" fill="var(--void)"/>')
        else:    o.append(f'<rect x="{gx0}" y="{top+8}" width="{gx1-gx0}" height="48" fill="var(--void)"/>')
    for k in range(9):
        o.append(f'<rect x="{gx0+k*103}" y="{gt}" width="16" height="440" fill="var(--conc)"/>')
    # 楼：强调色，竖向格栅
    tx0,tx1,tt=960,1360,G-800
    o.append(f'<rect x="{tx0}" y="{tt}" width="{tx1-tx0}" height="800" fill="{ACC}"/>')
    for x in range(tx0+22,tx1-10,42):
        o.append(f'<rect x="{x}" y="{tt+56}" width="10" height="{800-56-124}" fill="#000" fill-opacity=".14"/>')
    o.append(f'<rect x="{tx0}" y="{G-110}" width="{tx1-tx0}" height="110" fill="var(--void)"/>')
    o.append(f'<rect x="{tx0+150}" y="{G-84}" width="100" height="84" fill="var(--glass)"/>')
    # 棚：一条薄板，细柱
    o.append(f'<rect x="60" y="{G-264}" width="{tx1-60+30}" height="20" fill="var(--ink)"/>')
    for x in range(100,tx1+10,210):
        o.append(f'<rect x="{x}" y="{G-244}" width="7" height="244" fill="var(--ink)"/>')
    # 地面
    o.append(f'<rect x="0" y="{G}" width="1600" height="{900-G}" fill="var(--gnd)"/>')
    o.append(f'<rect x="0" y="{G}" width="1600" height="3" fill="var(--ink)" fill-opacity=".5"/>')
    # 树和人
    for x,r,trunk in [(262,66,74),(430,50,60),(1196,58,70),(1500,72,80),(20,60,70)]:
        cy=G-trunk-r
        o.append(f'<rect x="{x-2}" y="{cy}" width="4" height="{G-cy}" fill="var(--ink)" fill-opacity=".7"/>')
        o.append(f'<circle cx="{x}" cy="{cy}" r="{r}" fill="var(--tree)"/>')
    for x in [338,360,612,704,902,1058,1084,1296,1432]:
        o.append(f'<circle cx="{x}" cy="{G-33}" r="5" fill="var(--ink)"/><rect x="{x-4.5}" y="{G-27}" width="9" height="27" rx="3" fill="var(--ink)"/>')
    return '\n'.join(o)

# ---------- 封面画面：体量的两色平涂（南面强调色，其余黑），照参考 20 的沙丘海报 ----------
def fig_poster():
    c=5.2; k=5.6; ox=258; oy=398; BK='var(--bk)'
    def Q(x,y,z): return (ox+(x-y)*c, oy+(x+y)*c*0.5-z*k)
    def face(pts,fill):
        d=' '.join(f'{a:.1f},{b:.1f}' for a,b in pts)
        return f'<polygon points="{d}" fill="{fill}"/>'
    def prism(b,south,east,top):
        x0,y0,z0,x1,y1,z1=b
        return (face([Q(x0,y0,z1),Q(x1,y0,z1),Q(x1,y1,z1),Q(x0,y1,z1)],top)
               +face([Q(x1,y0,z0),Q(x1,y1,z0),Q(x1,y1,z1),Q(x1,y0,z1)],east)
               +face([Q(x0,y1,z0),Q(x1,y1,z0),Q(x1,y1,z1),Q(x0,y1,z1)],south))
    o=['<rect width="600" height="760" fill="var(--po-sky)"/>',f'<circle cx="300" cy="150" r="42" fill="{ACC}"/>']
    g1=Q(-60,34,0); g2=Q(66,34,0); g3=Q(66,-40,0)
    o.append(face([g1,g2,g3,(700,800),(-300,800)],BK))                     # 地面：一整片黑
    o.append(prism((4,4,0,46,34,22),ACC,BK,BK))                            # 车库
    o.append(prism((46,4,0,66,34,40),ACC,BK,BK))                           # 楼
    o.append(prism((4,34,12,66,50,13.2),ACC,BK,BK))                        # 棚
    o.append('<circle cx="150" cy="676" r="4.5" fill="var(--po-sky)"/><rect x="146" y="681" width="8" height="22" rx="3" fill="var(--po-sky)"/>')
    return '\n'.join(o)

base,compass,scale=map_parts()
tpl=open(sys.argv[1],encoding='utf-8').read()
for k,v in {'{{MAP_BASE}}':base,'{{MAP_COMPASS}}':compass,'{{MAP_SCALE}}':scale,'{{FIG_AXON}}':fig_axon(),'{{FIG_ELEV}}':fig_elev(),'{{FIG_POSTER}}':fig_poster()}.items():
    assert k in tpl, k
    tpl=tpl.replace(k,v)
open(sys.argv[2],'w',encoding='utf-8').write(tpl)
