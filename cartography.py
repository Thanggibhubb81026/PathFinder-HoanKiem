"""Prepare the simplified street layer from the *same* OSM file as the router."""

import json
from collections import defaultdict
from functools import lru_cache

from shapely.geometry import LineString
from shapely.ops import linemerge, polygonize

# Width hierarchy for drawing, independent of routing costs.
MAIN = set(
    """Trần Hưng Đạo|Lý Thường Kiệt|Hai Bà Trưng|Tràng Tiền|Tràng Thi|Hàng Khay|Lê Thái Tổ|Đinh Tiên Hoàng|Hàng Bài|Bà Triệu|Lê Duẩn|Phan Chu Trinh|Trần Khánh Dư|Trần Quang Khải|Trần Nhật Duật|Trần Phú|Lý Thái Tổ|Chương Dương|Hàng Bông|Phan Đình Phùng|Điện Biên Phủ|Nguyễn Hữu Huân|Hàng Gai|Hàng Đào|Hàng Ngang|Hàng Đường|Đồng Xuân|Phùng Hưng|Hàng Đậu|Quang Trung""".split(
        "|"
    )
)


def road_class(name):
    if not name or name.startswith(("Ngõ", "Ngách", "Hướng đi", "Vòng xoay")):
        return 0
    if name.startswith("Cầu ") or name.removeprefix("Phố ").removeprefix("Đường ") in MAIN:
        return 2
    return 1


def latlon(coords):
    return [[round(y, 7), round(x, 7)] for x, y in coords]


@lru_cache(maxsize=1)
def map_data(path):
    with open(path, encoding="utf-8") as f:
        graph = json.load(f)
    by_name = defaultdict(list)
    unique = set()
    for e in graph["edges"]:
        pts = tuple(map(tuple, e["geometry"]))
        if len(pts) < 2 or pts in unique or pts[::-1] in unique:
            continue
        unique.add(pts)
        by_name[e.get("road_name") or ""].append(pts)

    roads = []
    for name, parts in by_name.items():
        collection = linemerge(parts)
        lines = getattr(collection, "geoms", [collection])
        for line in lines:
            roads.append([road_class(name), name, latlon(line.coords)])
    # Soft block insets show the street grid. They are not building footprints.
    blocks = []
    for polygon in polygonize([LineString(c) for c in unique]):
        if not 0.00000024 < polygon.area < 0.000006:
            continue
        inset = polygon.buffer(-0.000105, join_style=2).simplify(0.000018)
        for part in getattr(inset, "geoms", [inset]):
            if part.area > 0.00000009:
                blocks.append(latlon(part.exterior.coords))
    return {"roads": roads, "blocks": blocks}
