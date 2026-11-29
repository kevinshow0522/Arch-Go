"""读入项目数据。默认是 data/example_parking.py；换项目时设环境变量 DIAGRAM_PROJECT=文件名（不带 .py）。"""
import importlib, os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "data"))
_m = importlib.import_module(os.environ.get("DIAGRAM_PROJECT", "example_parking"))
globals().update({k: v for k, v in vars(_m).items() if not k.startswith("_")})
