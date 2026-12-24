"""Exercise the KI extensions only with synthetic inputs. No project or network access."""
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
import pymupdf
import ifcopenshell

def check(path):
    def call(*args,code=0):
        r=subprocess.run([sys.executable,'-B','-X','utf8',str(KIT/'run.py'),*map(str,args)],
                         cwd=path,capture_output=True,encoding='utf8',env=settings,timeout=75)
        assert r.returncode==code,(args,r.returncode,r.stdout[-500:],r.stderr[-800:])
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
    assert '1,980' in content('study_report.md') and (path/'study.obj').exists()
    call('massing-study',ex/'massing.json','--out','study',code=2)
    subprocess.run([sys.executable,'-B','-X','utf8',str(SKILLS/'ki-web-graphics/scripts/build.py'),
                    'model.html','--glb','study.glb','--title','Synthetic trial'],cwd=path,check=True)
    assert (path/'model.html').stat().st_size>len(raw)
    print('PASS massing / named GLB floors / viewer',flush=True)
    dxf=put('plan.json',dict(units='mm',rooms=[dict(name='Hall',polygon=[[0,0],[12000,0],[12000,10000],[0,10000]],expected_area=120000000)]))
    call('dxf-drawing',dxf,'--out','plan.dxf')
    assert (path/'plan.png').is_file() and ET.parse(path/'plan.svg').getroot().tag.endswith('svg')
    for target,expected in [(120,0),(125,3)]:
        put('brief.csv',f'name,target_area,tolerance_pct\nHall,{target},1\n')
        result=call('area-check','--dxf','plan.dxf','--units','mm','--brief','brief.csv',code=expected)
        assert '120.00' in result and ('OUTSIDE' if expected else 'OK') in result
    print('PASS DXF / area / tolerance',flush=True)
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
