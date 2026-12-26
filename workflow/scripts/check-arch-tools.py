"""Exercise the KI extensions only with synthetic inputs. No project or network access."""
from math import isclose
from pathlib import Path
import csv, json, os, struct, subprocess, sys, tempfile
from xml.etree import ElementTree as ET

SKILLS = Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[1]/'skills'
KIT = SKILLS/'ki-archmain/references/arch-go-2'
sys.path.insert(0,str(KIT))
import run as tools

settings=tools.env()
if "KI_ARCH_TOOLS_TEST" not in os.environ:
    raise SystemExit(subprocess.call([sys.executable,'-B','-X','utf8',*sys.argv],
                                    env={**settings,"KI_ARCH_TOOLS_TEST":"1"}))
import ezdxf
import ifcopenshell
import pymupdf
import trimesh

def check(path):
    def call(*args,code=0,refusal=None):
        r=subprocess.run([sys.executable,'-B','-X','utf8',str(KIT/'run.py'),*map(str,args)],
                         cwd=path,capture_output=True,encoding='utf8',env=settings,timeout=75)
        assert r.returncode==code,(args,r.returncode,r.stdout[-500:],r.stderr[-800:])
        if refusal:
            assert 'REFUSED:' in r.stderr and refusal in r.stderr,(args,r.stderr)
        return r.stdout
    def put(f,data):
        (path/f).write_text(data if isinstance(data,str) else json.dumps(data),encoding='utf8')
        return f
    def content(f):return (path/f).read_text(encoding='utf-8-sig')
    assert len(tools.CATALOG)==47 and len(tools.TOOLS)==13 and len(tools.FORMS)==20
    assert not list(KIT.rglob('SKILL.md'))
    for name,data in tools.FORMS.items():
        call('form',name,name+'.csv')
        assert next(csv.reader(content(name+'.csv').splitlines()))==data['fields']
    call('form','meeting-minutes','meeting-minutes.csv',code=2)
    print('PASS 20 CSV templates and existing file protection',flush=True)
    ex=KIT/'examples'
    call('arch-go-2',ex/'register.csv',ex/'shapes.csv','--crs','LOCAL_M','--out','ok')
    assert json.loads(content('ok/summary.json'))['measured_union_m2']==2000
    call('arch-go-2',ex/'register.csv',ex/'shapes.csv','--crs','EPSG:4326','--out','invalid',code=2)
    bad=put('bad.csv','id,wkt\n001,"POLYGON ((0 0, 30 0, 30 30, 0 30, 0 0))"\n003,"POLYGON ((20 0, 40 0, 40 30, 20 30, 20 0))"\n004,POINT (0 0)\n')
    call('arch-go-2',ex/'register.csv',bad,'--crs','EPSG:32648','--out','issues',code=3)
    assert json.loads(content('issues/summary.json'))['measured_union_m2']==1200
    assert all(x in content('issues/join.csv') for x in ['缺台账','重叠300','缺边界','面积超差','无效面'])
    print('PASS parcels / CRS / overlap',flush=True)
    call('massing-study',ex/'massing.json','--out','study')
    raw=(path/'study.glb').read_bytes()
    n=struct.unpack_from('<I',raw,12)[0]
    scene=json.loads(raw[20:20+n])
    assert [node['name'] for node in scene['nodes'] if 'mesh' in node]==['F01','F02','F03']
    assert 'Buildable footprint after setbacks = 714.0 m2' in content('study_report.md')
    assert '1,980' in content('study_report.md') and (path/'study.obj').exists()
    call('massing-study',ex/'massing.json','--out','study',code=2)
    subprocess.run([sys.executable,'-B','-X','utf8',str(SKILLS/'ki-web-graphics/scripts/build.py'),
                    'model.html','--glb','study.glb','--title','Synthetic trial'],cwd=path,check=True)
    assert (path/'model.html').stat().st_size>len(raw)
    print('PASS massing / named GLB floors / viewer',flush=True)

    base=dict(max_height=18,floor_to_floor=dict(ground=4.5,typical=3.3),efficiency=0.8)
    small=[[0,0],[40,0],[40,10],[10,10],[10,40],[0,40]]
    large=[[0,0],[60,0],[60,25],[25,25],[25,60],[0,60]]
    clockwise=[[0,0],[0,30],[40,30],[40,0]]
    for tag,site,setbacks,area in [
        ('zero',small,{},700),  # 40 x 10 + 10 x 30
        ('uniform',large,{'default':3,'edges':{'1':3}},1691),  # 54 x 19 + 19 x 35
        ('clockwise',clockwise,{'default':3,'edges':{'0':6}},744),  # 31 x 24
    ]:
        spec=put(tag+'.json',dict(base,site=site,setbacks=setbacks))
        call('massing-study',spec,'--out',tag)
        report=content(tag+'_report.md')
        assert f'GFA = footprint {area:,.1f} x 5 storeys = {5*area:,.1f} m2' in report,report
        assert f"efficiency 80% (architect's assumption) = {4*area:,.1f} m2" in report
        model=trimesh.load(path/(tag+'.glb'),force='scene')
        floors=sorted(model.graph.nodes_geometry)
        assert floors==['F01','F02','F03','F04','F05']
        for level in floors:
            mesh=model.geometry[model.graph[level][1]]
            height=4.2 if level=='F01' else 3.0
            assert isclose(mesh.extents[1],height,rel_tol=1e-6)
            assert isclose(mesh.volume,area*height,rel_tol=1e-6)
        obj=trimesh.load(path/(tag+'.obj'),force='mesh')
        assert isclose(obj.volume,area*16.2,rel_tol=1e-6)
        if tag=='clockwise':
            assert obj.bounds[:,:2].tolist()==[[6,3],[37,27]]

    # A 2 m neck connects two 20 m squares. A 2 m inset or a 50% cap splits the plate.
    neck=[[0,0],[20,0],[20,9],[30,9],[30,0],[50,0],[50,20],[30,20],[30,11],[20,11],[20,20],[0,20]]
    spec=put('neck.json',dict(base,site=neck,coverage_max=0.9))
    assert 'GFA = footprint 738.0 x 5 storeys' in call('massing-study',spec,'--out','connected')
    for site,options,reason in [
        (small,dict(setbacks={'edges':{'0':1}}),'uniform'),
        (small,dict(setbacks={'default':6}),'no buildable area'),
        (neck,dict(setbacks={'default':2}),'multiple'),
        (neck,dict(coverage_max=0.5),'multiple'),
        (small,dict(setbacks={'default':-1}),'non-negative'),
        (small,dict(setbacks={'default':'NaN'}),'finite'),
        (small,dict(setbacks={'edges':{'6':1}}),'edge index'),
        ([small[0],*small],{},'zero-length'),
    ]:
        spec=put('invalid.json',dict(base,site=site,**options))
        call('massing-study',spec,'--out','refused/model',code=1,refusal=reason)
        assert not (path/'refused').exists()
    print('PASS L-shaped / clockwise footprints, floor volumes and refusal before output',flush=True)

    dxf=put('plan.json',dict(units='mm',rooms=[dict(name='Hall',polygon=[[0,0],[12000,0],[12000,10000],[0,10000]],expected_area=120000000)]))
    call('dxf-drawing',dxf,'--out','plan.dxf')
    assert (path/'plan.png').is_file() and ET.parse(path/'plan.svg').getroot().tag.endswith('svg')
    for target,expected in [(120,0),(125,3)]:
        put('brief.csv',f'name,target_area,tolerance_pct\nHall,{target},1\n')
        result=call('area-check','--dxf','plan.dxf','--units','mm','--brief','brief.csv',code=expected)
        assert '120.00' in result and ('OUTSIDE' if expected else 'OK') in result
    print('PASS DXF / area / tolerance',flush=True)

    doc=ezdxf.new(units=ezdxf.units.MM)
    msp=doc.modelspace()
    labels=[('001','12,000,000.00 mm²'),('101','16 ㎡'),('会议室A','20 平方米')]
    for i,(name,annotation) in enumerate(labels):
        x,w=6000*i,3000+1000*i
        msp.add_lwpolyline([(x,0),(x+w,0),(x+w,4000),(x,4000)],close=True,dxfattribs={'layer':'A-ROOM'})
        label=msp.add_mtext if i==1 else msp.add_text
        label(name,dxfattribs={'insert':(x+1000,2500)})
        msp.add_mtext(annotation,dxfattribs={'insert':(x+1000,1000)})
    doc.saveas(path/'rooms.dxf')
    put('rooms.csv','name,target_area,tolerance_pct\n001,12,1\n101,16,1\n会议室A,20,1\n')
    call('area-check','--dxf','rooms.dxf','--brief','rooms.csv','--md','rooms.md')
    report=content('rooms.md')
    for name,area in [('001',12),('101',16),('会议室A',20)]:
        assert f'| {name} | {area:.2f} | {area:.2f} | +0.00 (+0.0%) | OK +/-1% |' in report,report
    put('other.csv','name,target_area,tolerance_pct\n1,12,1\n101,17,1\n')
    result=call('area-check','--dxf','rooms.dxf','--brief','other.csv',code=3)
    assert '| 1 | 12.00 | not found | - | MISSING |' in result
    assert '| 101 | 17.00 | 16.00 |' in result and 'OUTSIDE +/-1%' in result
    print('PASS numeric TEXT / MTEXT room IDs, Chinese names and area units',flush=True)

    with pymupdf.open() as pdf:
        page=pdf.new_page()
        page.insert_text((350,640),"Drawing No: A-101\nTitle: Layout\nRev: P01\nStatus: S1\nDate: 2026-01-01\nScale: 1:100")
        page.add_text_annot((100,100),"核对入口")
        page=pdf.new_page()
        page.insert_text((350,640),"图号：建施01\n图名：首层平面图\n版次：甲\n设计阶段：方案设计\n日期：2026年1月\n比例：百一",fontname="china-s")
        pdf.new_page()
        pdf.save(path/'set.pdf')
    call('drawing-register-qa','set.pdf','--out','sheets.csv',code=3)
    assert '建施01' in content('sheets.csv').replace(' ','') and 'NO TEXT LAYER' in content('sheets.csv')
    call('markup-review','comments.csv','set.pdf')
    assert '核对入口' in content('comments.csv')
    print('PASS PDF register / annotations',flush=True)
    model=ifcopenshell.file(schema='IFC4')
    model.create_entity('IfcWall',GlobalId=ifcopenshell.guid.new(),Name='Wall-A')
    model.write(str(path/'test.ifc'))
    assert 'IFC4' in call('ifc-query','test.ifc','summary')
    call('ifc-query','test.ifc','schedule','IfcWall','--props','Name','--csv','walls.csv')
    assert 'Wall-A' in content('walls.csv')
    print('PASS IFC read-only schedule',flush=True)
    spec=put('spaces.json',{'title':'Test','spaces':[{'name':'A','area':40,'level':0,'zone':'Z'},{'name':'B','area':80,'level':1,'zone':'Y'}],'adjacencies':[{'a':'A','b':'B','strength':'required'}]})
    for mode in ['bubble','stack']:
        call('design-diagram',spec,'--out',mode+'.svg','--mode',mode)
        assert ET.parse(path/(mode+'.svg')).getroot().tag.endswith('svg')
    print('PASS adjacency and stacking',flush=True)
    call('carbon-estimate',put('q.csv','element,material,quantity,unit\nSlab,X,5,m3\n'),put('f.csv','material,factor,factor_unit,stages,source\nX,100,m3,A1-A3,Synthetic\n'),'--out','carbon.csv')
    assert '500' in content('carbon.csv')
    call('practice-pulse',put('hours.csv','date,person,project,hours\n2026-09-01,A,P,8\n'),put('fee.csv','project,fee,percent_complete\nP,4000,30\n'),put('staff.csv','person,cost_rate,weekly_capacity_hours\nA,100,40\n'))
    call('snag-list',put('items.csv','ref,area,description,status\nA1,Hall,门缝检查,open\n'),'-o','list.html')
    assert '门缝检查' in content('list.html')
    print('PASS carbon / fee burn / snag register',flush=True)
    call('sun-study','--lat','34','--lon','108','--tz','Asia/Shanghai','--year','2026','--height','12','--out','solar')
    assert (path/'solar_sunpath.svg').exists() and (path/'solar_report.md').is_file()
    print('PASS sun path',flush=True)
    g={'type':'FeatureCollection','features':[{'type':'Feature','properties':{'building':'yes','height':'12'},'geometry':{'type':'Polygon','coordinates':[[[0,0],[.001,0],[.001,.001],[0,.001],[0,0]]]}},{'type':'Feature','properties':{'highway':'service'},'geometry':{'type':'LineString','coordinates':[[-.001,-.001],[.002,-.001]]}}]}
    call('site-map','--geojson',put('geometry.geojson',g),'--out','context','--dxf')
    assert (path/'context.dxf').exists() and (path/'context_figure_ground.svg').is_file()
    print('PASS offline GeoJSON / DXF / SVG',flush=True)

if __name__=='__main__':
    with tempfile.TemporaryDirectory(prefix='ki-tools-') as temp:
        check(Path(temp))
