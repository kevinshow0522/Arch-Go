# /// script
# requires-python = ">=3.10"
# dependencies = ["shapely>=2,<3", "pyproj>=3.5,<4"]
# ///
"""Compare parcel IDs, polygons and registered land areas. Never edit the inputs."""
import argparse
import csv
import hashlib
import json
import math
from pathlib import Path
from pyproj import CRS
from pyproj.exceptions import CRSError
from shapely import from_wkt, STRtree, union_all
from shapely.errors import GEOSException


def keyed(path, keys):
    rows = {}
    with path.open(encoding="utf-8-sig", newline="") as f:
        data = csv.DictReader(f)
        if not data.fieldnames or not set(keys) <= set(data.fieldnames) or len(set(data.fieldnames)) != len(data.fieldnames):
            raise ValueError(f"{path.name} 表头需包含唯一字段 {keys}")
        for row in data:
            if None in row or any(not (row[k] or "").strip() for k in keys):
                raise ValueError(f"{path.name} 第{data.line_num}行缺值或列数有误")
            key = row["id"].strip()
            if key in rows:
                raise ValueError(f"{path.name} 重复编号 {key}")
            rows[key] = {k: row[k].strip() for k in keys}
    if not rows:
        raise ValueError(f"{path.name} 没有记录")
    return rows


def run(register, shapes, crs, out):
    if crs != "LOCAL_M":
        ref = CRS.from_user_input(crs)
        if not ref.is_projected or len(ref.axis_info) < 2 or any(
                axis.unit_conversion_factor != 1 for axis in ref.axis_info[:2]):
            raise ValueError("须使用米制投影，拒绝经纬度或英尺。")
        crs = ref.to_string()
    reg = keyed(register, ["id", "name", "target_m2", "tolerance_pct"])
    geom = keyed(shapes, ["id", "wkt"])
    keys = sorted(reg.keys() | geom.keys())
    issues = {k: [] for k in keys}
    polygons = {}
    for k in keys:
        if k not in reg:
            issues[k].append("缺台账")
        else:
            a, pct = (float(reg[k][col]) for col in ("target_m2", "tolerance_pct"))
            if not (math.isfinite(a) and a > 0 and 0 <= pct <= 100):
                raise ValueError(f"{k} 面积或容差无效")
        if k not in geom:
            issues[k].append("缺边界")
            continue
        try:
            p = from_wkt(geom[k]["wkt"])
            if p.geom_type not in ("Polygon", "MultiPolygon") or p.is_empty or not p.is_valid or not math.isfinite(p.area) or p.area <= 0:
                raise ValueError
        except (ValueError, GEOSException):
            issues[k].append("无效面")
            continue
        polygons[k] = p
        if k in reg and abs(p.area - a) > a * pct / 100 + 1e-8:
            issues[k].append("面积超差")

    ids = list(polygons)
    geoms = list(polygons.values())
    tree = STRtree(geoms)
    for i, p in enumerate(geoms):
        for j in sorted(tree.query(p)):
            if j <= i:
                continue
            area = p.intersection(geoms[j]).area
            if area > 1e-8:
                for u, v in ((i, j), (j, i)):
                    issues[ids[u]].append(f"与{ids[v]}重叠{area:.6g}㎡")

    count = sum(bool(x) for x in issues.values())
    report = {"crs": crs, "registered": len(reg), "valid_polygons": len(geoms),
              "review_count": count, "measured_sum_m2": sum(p.area for p in geoms),
              "measured_union_m2": union_all(geoms).area,
              "input_sha256": {tag: hashlib.sha256(path.read_bytes()).hexdigest()
                               for tag, path in (("register", register), ("shapes", shapes))}}
    out.mkdir(parents=True, exist_ok=False)
    with (out / "join.csv").open("x", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        writer.writerow(["id","name","target_m2","measured_m2","delta_m2","tolerance_pct","status","issues","crs","wkt"])
        for k in keys:
            row = reg.get(k, {})
            area = polygons[k].area if k in polygons else None
            target = row.get("target_m2", "")
            delta = area - float(target) if area is not None and target else ""
            writer.writerow([k,row.get("name",""),target,area,delta,row.get("tolerance_pct",""),
                             "待核" if issues[k] else "通过"," / ".join(issues[k]),crs,
                             geom[k]["wkt"] if k in polygons else ""])
    (out / "summary.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"台账 {len(reg)} 条，有效面 {len(geoms)} 个，待核 {count} 项。去重面积 {report['measured_union_m2']:.2f} ㎡。")
    return 3 if count else 0


if __name__ == "__main__":
    cli = argparse.ArgumentParser(allow_abbrev=False, description=__doc__)
    cli.add_argument("register", type=Path)
    cli.add_argument("shapes", type=Path)
    cli.add_argument("--crs", required=True)
    cli.add_argument("--out", required=True, type=Path)
    args = cli.parse_args()
    try:
        raise SystemExit(run(**vars(args)))
    except (ValueError, OSError, CRSError, GEOSException, csv.Error) as exc:
        cli.error(str(exc))
