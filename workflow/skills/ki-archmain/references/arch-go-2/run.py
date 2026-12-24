"""KI 工作流的 Arch-Go 2.0 补充工具。直接运行看清单。"""
import csv
import json
import os
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
CATALOG = json.loads((HERE / "catalog.json").read_text(encoding="utf-8"))
TOOLS = {k: v["file"] for k, v in CATALOG.items() if "file" in v}
FORMS = {k: v for k, v in CATALOG.items() if "fields" in v}


def env():
    e = os.environ.copy()
    e.update(PYTHONUTF8="1", PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8", MPLBACKEND="Agg")
    lib = e.get("KI_ARCH_TOOLS_LIB")
    if not lib and os.name == "nt":
        base = Path(e.get("LOCALAPPDATA", Path.home() / "AppData/Local"))
        lib = base / "KiGAGA/Workflow/arch-tools" / ("py%d%d" % sys.version_info[:2])
    if lib and Path(lib).is_dir():
        e["PYTHONPATH"] = os.pathsep.join(filter(None,[str(lib),e.get("PYTHONPATH")]))
    return e


def outputs(tool, args):
    if tool == "extract_annotations" and args and args[0] not in ("-h","--help"):
        yield Path(args[0])
    if tool == "snag_report" and not any(x.startswith(("-o","--out")) for x in args):
        yield Path("snag-list.html")
    for i, arg in enumerate(args):
        flag, eq, name = arg.partition("=")
        if tool == "snag_report" and flag.startswith("-o") and len(flag)>2:
            flag, eq, name = "-o", "=", arg[2:].lstrip("=")
        if flag not in ("--out","-o","--md","--csv"):
            continue
        if flag == "--csv" and tool != "ifc_query":
            continue
        if not eq:
            if i+1 >= len(args):
                continue
            name = args[i+1]
        p = Path(name)
        yield p
        if tool == "plan_to_dxf":
            for ext in (".png",".svg",".dxf"):
                yield p.with_suffix(ext)
        if tool == "massing":
            for ext in (".glb",".obj"):
                yield p.with_suffix(ext)
            for suffix in ("_plan.png","_axo.png","_report.md"):
                yield p.with_name(p.name+suffix)
        if tool == "site_map":
            if "--dxf" in args:
                yield p.with_suffix(".dxf")
            for key in ("_context","_figure_ground"):
                for ext in (".png",".svg"):
                    yield p.with_name(p.name+key).with_suffix(ext)
                    yield p.with_name(p.name+key+ext)
        if tool == "sun_study":
            for suffix in ("_sunpath.png","_sunpath.svg","_report.md"):
                yield p.with_name(p.name+suffix)


def main(args):
    if not args or args[0] in ("--help","-h","list"):
        print("python run.py 工具名称 [参数]   ·   python run.py form 方法名称 [新表.csv]")
        for k,v in CATALOG.items():
            if v["kind"]!="复用":
                print(v["kind"], k, v["use"])
        return 0
    key,*rest=args
    if key=="form":
        if len(rest) not in (1,2) or rest[0] not in FORMS:
            raise ValueError("请指定方法和可选的新 CSV 路径。可用方法："+", ".join(FORMS))
        data=FORMS[rest[0]]
        print(data["procedure"])
        print(" / ".join(data["fields"]))
        if len(rest)==2:
            dest=Path(rest[1])
            if dest.suffix.lower()!=".csv":
                raise ValueError("工作表使用 .csv")
            with dest.open("x",encoding="utf-8-sig",newline="") as stream:
                csv.writer(stream).writerow(data["fields"])
        return 0
    if key in FORMS:
        return main(["form",key,*rest])
    if key not in TOOLS:
        if key in CATALOG:
            print("请沿用 "+CATALOG[key]["existing"])
            return 0
        raise ValueError("未知工具，使用 list 查看")
    tool=TOOLS[key]
    if not any(x in rest for x in ("--help","-h")):
        for dest in outputs(tool,rest):
            if dest.exists() or dest.is_symlink():
                raise ValueError("已有输出，请使用新路径："+str(dest))
    return subprocess.run([sys.executable,"-B","-X","utf8",str(HERE/"scripts"/(tool+".py")),*rest],env=env()).returncode


if __name__=="__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except (OSError,ValueError) as e:
        print(e,file=sys.stderr)
        sys.exit(2)
