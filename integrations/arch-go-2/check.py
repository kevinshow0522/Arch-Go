"""Run synthetic, offline checks from this folder or the project root."""
import csv
import json
import os
from pathlib import Path
from subprocess import run
import sys
from tempfile import TemporaryDirectory
import ezdxf
import pymupdf

HERE = Path(__file__).resolve().parent
SKILLS = HERE.parents[1] / ".agents" / "skills"
EX = HERE / "example"


def execute(skill, name, *args, expected=0):
    result = run([sys.executable, "-X", "utf8", str(SKILLS / skill / "scripts" / name), *args],
                 env={**os.environ, "PYTHONUTF8":"1"}, capture_output=True, encoding="utf-8")
    if result.returncode != expected:
        raise RuntimeError(result.stdout + result.stderr)
    return result.stdout


def verify(folder):
    def parcels(name, shapes, crs="LOCAL_M", code=0):
        path = folder / name
        execute("arch-go-2", "parcels.py", EX / "register.csv", shapes, "--crs", crs, "--out", path, expected=code)
        if code == 2:
            return
        return json.loads((path/"summary.json").read_text(encoding="utf8"))

    shapes = EX / "shapes.csv"
    ok = parcels("known", shapes)
    assert ok["review_count"] == 0 and ok["measured_union_m2"] == 2000
    parcels("known", shapes, code=2)
    parcels("degrees", shapes, "EPSG:4326", 2)
    parcels("feet", shapes, "EPSG:2263", 2)
    bad = folder / "bad.csv"
    bad.write_text('id,wkt\n001,"POLYGON ((0 0, 30 0, 30 30, 0 30, 0 0))"\n003,"POLYGON ((20 0, 40 0, 40 30, 20 30, 20 0))"\n004,POINT (0 0)\n', encoding="utf8")
    r = parcels("bad", bad, "EPSG:32648", 3)
    assert r["review_count"] == 4 and r["measured_sum_m2"] == 1500 and r["measured_union_m2"] == 1200
    data = (folder/"bad"/"join.csv").read_text(encoding="utf-8-sig")
    assert all(flag in data for flag in ["缺台账","缺边界","重叠300","面积超差","无效面"])
    bad.write_text(bad.read_text(encoding="utf8") + "001,POINT (1 1)\n",encoding="utf8")
    parcels("duplicate",bad,code=2)
    print("PASS  地块关联、坐标单位、重叠、重复编号、超差、漏项、无效面和防覆盖")
    drawing = ezdxf.new()
    drawing.units = 4
    space = drawing.modelspace()
    space.add_lwpolyline([(0,0),(12000,0),(12000,10000),(0,10000)], close=True, dxfattribs={"layer":"A-ROOM"})
    space.add_text("Hall",dxfattribs={"insert":(1000,1000)})
    dxf = folder / "plan.dxf"
    drawing.saveas(dxf)
    brief = folder / "brief.csv"
    for target,code in [(120,0),(125,3)]:
        brief.write_text(f"name,target_area,tolerance_pct\nHall,{target},1\n",encoding="utf8")
        res=execute("area-check","area_check.py","--dxf",dxf,"--room-layer","A-ROOM","--brief",brief,expected=code)
        assert "120.00" in res and ("OUTSIDE" if code else "OK") in res
    print("PASS  DXF 毫米转米、120 ㎡闭合轮廓、目标超差")
    pdf=folder/"set.pdf"
    with pymupdf.open() as doc:
        page=doc.new_page()
        page.insert_text((350,640),"Drawing No: A-101\nTitle: Layout\nRev: P01\nStatus: S1\nDate: 2026-01-01\nScale: 1:100")
        cn=doc.new_page()
        cn.insert_text((350,640),"图号：建施01\n图名：首层平面图\n版次：甲\n设计阶段：方案设计\n日期：2026年1月\n比例：百一",fontname="china-s")
        doc.new_page()
        doc.save(pdf)
    out=folder/"set.csv"
    execute("drawing-register-qa","register_qa.py",pdf,"--out",out,expected=3)
    with out.open(encoding="utf-8-sig") as f:
        rows=list(csv.DictReader(f))
    assert len(rows)==3 and rows[0]["number"]=="A-101" and "NO TEXT LAYER" in str(rows[2])
    assert rows[1]["number"].replace(" ","")=="建施01" and rows[1]["title"]=="首层平面图", rows[1]
    print("PASS  PDF 中英文图签和缺失文字层预警")
    execute("massing-study","massing.py",EX/"massing.json","--out",folder/"study")
    assert (folder/"study.glb").read_bytes()[:4]==b"glTF"
    assert (folder/"study.obj").is_file() and "1,980" in (folder/"study_report.md").read_text(encoding="utf8")
    print("PASS  1,200 ㎡模拟地块，方案楼面 1,980 ㎡，GLB、OBJ 生成")


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        verify(Path(tmp))
