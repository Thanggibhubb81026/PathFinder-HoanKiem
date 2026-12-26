from flask import Flask, render_template, request, jsonify
import math
import heapq
import time
import json
import os
import csv
from cartography import map_data
from collections import deque

import networkx as nx
from shapely.geometry import shape, LineString, Point

app = Flask(__name__)

# ========================================
# 1. CAU HINH DU LIEU
# ========================================

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

GRAPH_FILE = os.path.join(BASE_DIR, "static", "geo", "graph_normalized.json")

CANDIDATE_FILE = os.path.join(BASE_DIR, "static", "geo", "candidate_points_600.csv")

POLYGON_FILE = os.path.join(BASE_DIR, "static", "geo", "hoankiem.geojson")

CANDIDATE_POINTS = []
CANDIDATE_BY_ID = {}
CANDIDATE_BY_NODE = {}

GRAPH = None
NODE_COORDS = {}
DISTRICT_POLYGON = None


# ========================================
# 2. CHUAN HOA NODE ID
# ========================================


def normalize_id(node_id):
    return str(node_id)


# ========================================
# 3. DOC DU LIEU GRAPH JSON
# ========================================
def load_graph():
    global GRAPH, NODE_COORDS, CANDIDATE_POINTS, CANDIDATE_BY_ID, CANDIDATE_BY_NODE, DISTRICT_POLYGON

    if GRAPH is not None:
        return

    print("Dang doc du lieu PathFinder AI...")

    # 1. Kiem tra cac file
    for file_path in [GRAPH_FILE, CANDIDATE_FILE, POLYGON_FILE]:
        if not os.path.exists(file_path):
            raise FileNotFoundError(f"Khong tim thay file: {file_path}")

    # 2. Doc polygon Hoan Kiem
    with open(POLYGON_FILE, "r", encoding="utf-8") as file:
        geojson_data = json.load(file)

    features = geojson_data.get("features", [])

    if not features:
        raise ValueError("File GeoJSON khong co polygon.")

    polygon = shape(features[0]["geometry"])

    if not polygon.is_valid:
        polygon = polygon.buffer(0)

    if polygon.is_empty:
        raise ValueError("Polygon Hoan Kiem khong hop le.")

    DISTRICT_POLYGON = polygon

    print("Da doc polygon Hoan Kiem.")

    # 3. Doc graph goc
    with open(GRAPH_FILE, "r", encoding="utf-8") as file:
        data = json.load(file)

    nodes = data.get("nodes", [])
    edges = data.get("edges", [])

    if isinstance(nodes, dict):
        nodes = [dict(value, node_id=key) for key, value in nodes.items()]

    if isinstance(edges, dict):
        edges = list(edges.values())

    # 4. Chi giu node nam trong polygon
    all_coords = {}
    valid_nodes = {}

    for node in nodes:
        node_id = normalize_id(node.get("node_id", node.get("id")))

        lat = float(node["lat"])
        lon = float(node["lon"])

        point = Point(lon, lat)

        if polygon.covers(point):
            all_coords[node_id] = (lat, lon)
            valid_nodes[node_id] = node

    print("So node nam trong Hoan Kiem:", len(valid_nodes))

    # 5. Tao graph moi
    filtered_graph = nx.MultiDiGraph()

    for node_id, node in valid_nodes.items():
        lat, lon = all_coords[node_id]

        filtered_graph.add_node(node_id, lat=lat, lon=lon)

    # 6. Chi giu canh co toan bo hinh hoc nam trong polygon
    valid_edge_count = 0

    for edge in edges:
        u = normalize_id(edge["u"])
        v = normalize_id(edge["v"])

        if u not in valid_nodes or v not in valid_nodes:
            continue

        geometry = edge.get("geometry")

        if isinstance(geometry, dict):
            geometry = geometry.get("coordinates", [])

        coords = []

        if isinstance(geometry, list):
            for point in geometry:
                if isinstance(point, (list, tuple)) and len(point) >= 2:
                    coords.append((float(point[0]), float(point[1])))

        # Neu khong co geometry, dung toa do hai node
        if len(coords) < 2:
            lat1, lon1 = all_coords[u]
            lat2, lon2 = all_coords[v]

            coords = [(lon1, lat1), (lon2, lat2)]
        line = LineString(coords)

        if not polygon.covers(line):
            continue

        weight = float(edge.get("length_m", edge.get("length", 1)))

        tags = edge.get("tags") or {}

        if not isinstance(tags, dict):
            tags = {}

        road_name = (
            edge.get("road_name")
            or edge.get("name")
            or edge.get("street")
            or edge.get("ref")
            or tags.get("name")
            or tags.get("name:vi")
            or tags.get("ref")
            or ""
        )

        if isinstance(road_name, list):
            road_name = ", ".join(str(name) for name in road_name)

        filtered_graph.add_edge(u, v, length=weight, geometry=coords, road_name=str(road_name))

        valid_edge_count += 1

    print("So canh nam hoan toan trong polygon:", valid_edge_count)

    # 7. Lay thanh phan lien thong manh lon nhat
    if filtered_graph.number_of_nodes() == 0:
        raise ValueError("Khong co node hop le trong polygon.")

    components = list(nx.strongly_connected_components(filtered_graph))

    if not components:
        raise ValueError("Khong tim thay thanh phan lien thong.")

    largest_component = max(components, key=len)

    GRAPH = filtered_graph.subgraph(largest_component).copy()

    NODE_COORDS = {node_id: all_coords[node_id] for node_id in GRAPH.nodes()}

    print("So node SCC lon nhat:", GRAPH.number_of_nodes())
    print("So canh SCC lon nhat:", GRAPH.number_of_edges())

    # 8. Nap danh sach diem duoc phep chon lam diem di / den.
    # Chi nhan cac diem nam trong SCC; giu ma HK cua CSV ban dau.
    candidate_rows = []
    seen_node_ids = set()
    seen_point_ids = set()
    with open(CANDIDATE_FILE, "r", encoding="utf-8-sig", newline="") as file:
        for row in csv.DictReader(file):
            node_id = normalize_id(row["node_id"])
            point_id = row.get("point_id", "").strip()
            if (
                node_id not in GRAPH
                or node_id in seen_node_ids
                or not point_id
                or point_id in seen_point_ids
            ):
                continue
            candidate_rows.append((point_id, node_id))
            seen_node_ids.add(node_id)
            seen_point_ids.add(point_id)
            if len(candidate_rows) >= 600:
                break

    # Neu nguon co it hon 600 diem hop le, bo sung tu SCC va dat ma rieng.
    # Bo sung theo farthest-point de tranh cac diem tap trung tai mot cho.
    if len(candidate_rows) < 600:
        available_nodes = sorted(set(GRAPH.nodes()) - seen_node_ids)
        center_lat = sum(NODE_COORDS[n][0] for n in GRAPH.nodes()) / len(GRAPH)
        cos_lat = math.cos(math.radians(center_lat))
        xy = {
            node_id: (lat_lon[1] * cos_lat, lat_lon[0]) for node_id, lat_lon in NODE_COORDS.items()
        }
        distances = {}
        for node_id in available_nodes:
            x, y = xy[node_id]
            distances[node_id] = min(
                ((x - xy[n][0]) ** 2 + (y - xy[n][1]) ** 2 for _, n in candidate_rows),
                default=float("inf"),
            )
        fallback_num = 601
        while len(candidate_rows) < 600 and distances:
            best_node = max(distances, key=distances.get)
            while f"HK{fallback_num:04d}" in seen_point_ids:
                fallback_num += 1
            point_id = f"HK{fallback_num:04d}"
            fallback_num += 1
            candidate_rows.append((point_id, best_node))
            seen_node_ids.add(best_node)
            seen_point_ids.add(point_id)
            del distances[best_node]
            bx, by = xy[best_node]
            for node_id in distances:
                x, y = xy[node_id]
                dist = (x - bx) ** 2 + (y - by) ** 2
                if dist < distances[node_id]:
                    distances[node_id] = dist

    CANDIDATE_POINTS = []
    CANDIDATE_BY_ID = {}
    CANDIDATE_BY_NODE = {}
    for point_id, node_id in candidate_rows:
        lat, lon = NODE_COORDS[node_id]
        roads = sorted(
            {
                data["road_name"]
                for edges in (
                    GRAPH.in_edges(node_id, data=True),
                    GRAPH.out_edges(node_id, data=True),
                )
                for _, _, data in edges
                if data["road_name"]
            }
        )
        record = {"point_id": point_id, "node_id": node_id, "roads": roads, "lat": lat, "lon": lon}
        CANDIDATE_POINTS.append(record)
        CANDIDATE_BY_ID[point_id] = record
        CANDIDATE_BY_NODE[node_id] = record

    print("\n========== KET QUA LOC DU LIEU ==========")
    print("So node:", GRAPH.number_of_nodes())
    print("So edge:", GRAPH.number_of_edges())
    print("So thanh phan lien thong:", len(components))
    print("So diem lua chon:", len(CANDIDATE_POINTS))
    print("=========================================\n")


# ========================================
# 4. TIM NODE GAN NHAT
# ========================================


def haversine(a, b):

    R = 6371000

    lat1 = math.radians(a[0])
    lat2 = math.radians(b[0])

    dlat = math.radians(b[0] - a[0])
    dlon = math.radians(b[1] - a[1])

    value = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2

    return 2 * R * math.asin(math.sqrt(value))


def validate_coordinate_pair(point):
    """Nhan [lat, lon] hop le; bao loi co y nghia neu sai du lieu."""
    if not isinstance(point, (list, tuple)) or len(point) != 2:
        raise ValueError("Tọa độ cần có dạng [vĩ độ, kinh độ].")
    try:
        lat, lon = float(point[0]), float(point[1])
    except (ValueError, TypeError):
        raise ValueError("Vĩ độ và kinh độ phải là số.") from None
    if not (math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180):
        raise ValueError("Tọa độ không hợp lệ.")
    return lat, lon


def nearest_node(point):
    """Quy toa do ve diem gan nhat TRONG danh sach 600 diem da chon."""
    if GRAPH is None or DISTRICT_POLYGON is None:
        return None
    lat, lon = validate_coordinate_pair(point)
    if not DISTRICT_POLYGON.covers(Point(lon, lat)):
        return None
    best = min(
        CANDIDATE_POINTS, key=lambda r: haversine((lat, lon), (r["lat"], r["lon"])), default=None
    )
    return best["node_id"] if best else None


def resolve_endpoint(body, name):
    """Cho phep chon ID chinh xac hoac toa do nhap tu ban do."""
    key = f"{name}_id"
    if key in body:
        record = CANDIDATE_BY_ID.get(str(body[key]))
        if record is None:
            raise ValueError(f"Mã điểm {name} nằm ngoài danh sách 600 điểm.")
        return record["node_id"]
    if name not in body:
        raise ValueError(f"Thiếu điểm {name}.")
    return nearest_node(body[name])


# ========================================
# 5. TRONG SO CANH
# ========================================


def edge_weight(u, v, data=None):

    if data is None:
        data = GRAPH.get_edge_data(u, v)

    if not data:
        return float("inf")

    return min(float(edge.get("length", 1)) for edge in data.values())


def neighbors(u):

    for v, edge_data in GRAPH[u].items():

        weight = edge_weight(u, v, edge_data)

        yield v, weight


# ========================================
# 6. HEURISTIC A*
# ========================================


def heuristic(node, goal):

    return haversine(NODE_COORDS[node], NODE_COORDS[goal])


# ========================================
# 7. TRUY VET DUONG
# ========================================


def reconstruct(parent, goal):

    path = [goal]

    while path[-1] in parent:

        path.append(parent[path[-1]])

    path.reverse()

    return path


# ========================================
# 8. TINH KHOANG CACH
# ========================================


def path_length(path):

    total = 0

    for u, v in zip(path, path[1:]):

        total += edge_weight(u, v)

    return total


# ========================================
# 8.1 YEN - TIM K TUYEN DUONG NGAN NHAT
# TOI UU: KHONG COPY TOAN BO GRAPH
# ========================================


def yen_k_shortest_paths(start, goal, k=8):

    # 1. Xay dung danh sach ke va trong so
    adjacency = {}

    for u, neighbors_data in GRAPH.adj.items():

        adjacency[u] = []

        for v, parallel_edges in neighbors_data.items():

            weight = min(float(edge.get("length", 1)) for edge in parallel_edges.values())

            adjacency[u].append((v, weight))

    # Luu trong so de tinh chi phi nhanh va nhat quan
    edge_weights = {}

    for u, neighbors_data in adjacency.items():

        for v, weight in neighbors_data:
            edge_weights[(u, v)] = weight

    # Dijkstra ngược tính một lần cho đích. Đây là cận dưới hợp lệ cả
    # khi cấm thêm cạnh/nút của mỗi nhánh Yen.
    incoming = {node: [] for node in adjacency}
    for (u, v), cost in edge_weights.items():
        incoming[v].append((u, cost))
    lower = {goal: 0.0}
    queue = [(0.0, goal)]
    while queue:
        cost, node = heapq.heappop(queue)
        if cost != lower[node]:
            continue
        for source, weight in incoming[node]:
            value = cost + weight
            if value < lower.get(source, math.inf):
                lower[source] = value
                heapq.heappush(queue, (value, source))

    # 2. A* với các cạnh/nút bị cấm
    def shortest_path(source, target, banned_nodes=None, banned_edges=None):

        if banned_nodes is None:
            banned_nodes = set()

        if banned_edges is None:
            banned_edges = set()

        if source in banned_nodes or target in banned_nodes:
            return None

        distances = {source: 0.0}
        previous = {}

        priority_queue = []
        serial = 0

        heapq.heappush(priority_queue, (lower.get(source, 0), serial, 0.0, source))

        while priority_queue:

            _, _, current_distance, u = heapq.heappop(priority_queue)

            if current_distance > distances.get(u, float("inf")):
                continue

            if u == target:
                break

            for v, weight in adjacency.get(u, []):

                if v in banned_nodes:
                    continue

                if (u, v) in banned_edges:
                    continue

                new_distance = current_distance + weight

                if new_distance < distances.get(v, float("inf")):

                    distances[v] = new_distance
                    previous[v] = u

                    serial += 1

                    heapq.heappush(
                        priority_queue, (new_distance + lower.get(v, 0), serial, new_distance, v)
                    )

        if target not in distances:
            return None

        # Truy vet duong di
        path = []
        current = target

        while current != source:

            if current not in previous:
                return None

            path.append(current)
            current = previous[current]

        path.append(source)
        path.reverse()

        return path

    # 3. Tinh tong trong so cua tuyen
    def path_cost(path):

        total = 0.0

        for u, v in zip(path, path[1:]):
            total += edge_weights[(u, v)]

        return total

    # 4. Tim tuyen ngan nhat dau tien
    shortest = shortest_path(start, goal)

    if shortest is None:
        return []

    A = [shortest]
    B = []

    candidate_set = set()
    serial = 0

    # 5. Thuat toan Yen
    while len(A) < k:

        previous_path = A[-1]

        for i in range(len(previous_path) - 1):

            root_path = previous_path[: i + 1]
            spur_node = previous_path[i]

            banned_edges = set()
            banned_nodes = set(root_path[:-1])

            # Loai bo canh da xuat hien trong cac tuyen
            # co cung doan root
            for path in A:

                if len(path) > i + 1 and path[: i + 1] == root_path:

                    banned_edges.add((path[i], path[i + 1]))

            if not any(
                n not in banned_nodes and (spur_node, n) not in banned_edges
                for n, _ in adjacency[spur_node]
            ):
                continue
            # Tim spur path tren danh sach ke goc
            spur_path = shortest_path(spur_node, goal, banned_nodes, banned_edges)

            if spur_path is None:
                continue

            total_path = root_path[:-1] + spur_path
            path_key = tuple(total_path)

            if path_key not in candidate_set and total_path not in A:

                total_cost = path_cost(total_path)

                serial += 1

                heapq.heappush(B, (total_cost, serial, path_key))

                candidate_set.add(path_key)

        if not B:
            break

        cost, _, best_path = heapq.heappop(B)

        A.append(list(best_path))

    return A


# ========================================
# 9. BFS
# ========================================


def bfs(start, goal):

    queue = deque([start])

    visited = {start}
    parent = {}

    expanded = 0

    while queue:

        u = queue.popleft()
        expanded += 1

        if u == goal:

            return reconstruct(parent, goal), expanded

        for v, weight in neighbors(u):

            if v not in visited:

                visited.add(v)
                parent[v] = u

                queue.append(v)

    return [], expanded


# ========================================
# 10. DIJKSTRA
# ========================================


def dijkstra(start, goal):

    distance = {start: 0.0}
    parent = {}

    priority_queue = [(0.0, start)]

    expanded = 0

    while priority_queue:

        cost, u = heapq.heappop(priority_queue)

        if cost != distance.get(u, float("inf")):
            continue

        expanded += 1

        if u == goal:

            return reconstruct(parent, goal), expanded

        for v, weight in neighbors(u):

            new_cost = cost + weight

            if new_cost < distance.get(v, float("inf")):

                distance[v] = new_cost
                parent[v] = u

                heapq.heappush(priority_queue, (new_cost, v))

    return [], expanded


# ========================================
# 11. A*
# ========================================


def astar(start, goal):

    g_score = {start: 0.0}
    parent = {}

    priority_queue = [(heuristic(start, goal), 0.0, start)]

    expanded = 0

    while priority_queue:

        f_score, cost, u = heapq.heappop(priority_queue)

        if cost != g_score.get(u, float("inf")):
            continue

        expanded += 1

        if u == goal:

            return reconstruct(parent, goal), expanded

        for v, weight in neighbors(u):

            new_cost = cost + weight

            if new_cost < g_score.get(v, float("inf")):

                g_score[v] = new_cost
                parent[v] = u

                new_f = new_cost + heuristic(v, goal)

                heapq.heappush(priority_queue, (new_f, new_cost, v))

    return [], expanded


# ========================================
# 11. GREEDY BEST-FIRST SEARCH
# Uu tien nut gan dich theo heuristic, khong dam bao toi uu
# ========================================


def greedy_best_first(start, goal):
    frontier = [(heuristic(start, goal), 0, start)]
    parent = {}
    discovered = {start}
    serial = 0
    expanded = 0

    while frontier:
        _, _, u = heapq.heappop(frontier)
        expanded += 1

        if u == goal:
            return reconstruct(parent, goal), expanded

        for v, _weight in neighbors(u):
            if v not in discovered:
                discovered.add(v)
                parent[v] = u
                serial += 1
                heapq.heappush(frontier, (heuristic(v, goal), serial, v))

    return [], expanded


def destination_name(node):
    record = CANDIDATE_BY_NODE[node]
    street = " – ".join(record["roads"])
    return f"{street} ({record['point_id']})" if street else record["point_id"]


def route_directions(path, destination_label=None):
    """Sinh chỉ dẫn rẽ theo tuyến thực tế; tọa độ từng bước dùng để đánh dấu trên bản đồ."""
    if len(path) < 2:
        return []

    def edge_info(u, v):
        data = GRAPH.get_edge_data(u, v) or {}
        if not data:
            return "", edge_weight(u, v)
        edge = min(data.values(), key=lambda item: float(item.get("length", 1)))
        tags = edge.get("tags") or {}
        if not isinstance(tags, dict):
            tags = {}
        road = (
            edge.get("road_name")
            or edge.get("name")
            or edge.get("street")
            or edge.get("ref")
            or tags.get("name")
            or tags.get("name:vi")
            or tags.get("ref")
            or ""
        )
        if isinstance(road, list):
            road = ", ".join(str(x) for x in road)
        return str(road).strip(), float(edge.get("length", edge_weight(u, v)))

    def bearing(a, b):
        lat1, lon1 = map(math.radians, NODE_COORDS[a])
        lat2, lon2 = map(math.radians, NODE_COORDS[b])
        dlon = lon2 - lon1
        y = math.sin(dlon) * math.cos(lat2)
        x = math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(dlon)
        return (math.degrees(math.atan2(y, x)) + 360) % 360

    # Gộp các cạnh liên tiếp cùng tên đường; không gộp tất cả đường vô danh thành một phố.
    segments = []
    coord_index = 0
    for u, v in zip(path, path[1:]):
        road, length = edge_info(u, v)
        heading = bearing(u, v)
        key = road.casefold()
        delta = (heading - segments[-1]["last_bearing"] + 540) % 360 - 180 if segments else 0
        if segments and segments[-1]["key"] == key and abs(delta) < (145 if road else 30):
            segments[-1]["distance_m"] += length
            segments[-1]["last_bearing"] = heading
            segments[-1]["end_node"] = v
        else:
            segments.append(
                {
                    "key": key,
                    "road": road,
                    "distance_m": length,
                    "first_bearing": heading,
                    "last_bearing": heading,
                    "start_node": u,
                    "end_node": v,
                    "coord_index": coord_index,
                }
            )
        coord_index += len(edge_coordinates(u, v)) - 1

    # Loại bỏ chỉ dẫn rẽ giả do các đoạn nối rất ngắn ở nút giao/điểm cuối.
    # Các đoạn dưới 15 m được gộp vào chặng liền trước (hoặc chặng kế tiếp nếu ở đầu tuyến).
    compact_segments = []
    for segment in segments:
        if segment["distance_m"] < 15 and compact_segments:
            previous = compact_segments[-1]
            previous["distance_m"] += segment["distance_m"]
            previous["last_bearing"] = segment["last_bearing"]
            previous["end_node"] = segment["end_node"]
        else:
            compact_segments.append(segment)
    if len(compact_segments) > 1 and compact_segments[0]["distance_m"] < 15:
        first = compact_segments.pop(0)
        compact_segments[0]["distance_m"] += first["distance_m"]
        compact_segments[0]["first_bearing"] = first["first_bearing"]
        compact_segments[0]["start_node"] = first["start_node"]
        compact_segments[0]["coord_index"] = 0
    segments = compact_segments

    instructions = []
    offset = 0.0
    for index, segment in enumerate(segments):
        if index == 0:
            action = "Bắt đầu"
        else:
            previous = segments[index - 1]
            delta = (segment["first_bearing"] - previous["last_bearing"] + 540) % 360 - 180
            if abs(delta) < 30:
                action = "Đi thẳng"
            elif abs(delta) > 150:
                action = "Quay đầu"
            elif delta > 0:
                action = "Rẽ phải"
            else:
                action = "Rẽ trái"

        road_label = segment["road"] or "đoạn đường chưa có tên trong dữ liệu OpenStreetMap"
        distance = round(offset + segment["distance_m"]) - round(offset)
        if action == "Bắt đầu":
            text = f"Bắt đầu đi theo {road_label}, đi khoảng {distance} m"
        elif action == "Đi thẳng":
            text = f"Đi thẳng theo {road_label}, đi khoảng {distance} m"
        else:
            text = f"{action} vào {road_label}, đi khoảng {distance} m"

        lat, lon = NODE_COORDS[segment["start_node"]]
        instructions.append(
            {
                "step": index + 1,
                "coord_index": segment["coord_index"],
                "offset_m": round(offset, 5),
                "action": action,
                "road": segment["road"] or None,
                "distance_m": distance,
                "node_id": segment["start_node"],
                "coordinates": [lat, lon],
                "text": text,
            }
        )

        offset += segment["distance_m"]

    end_lat, end_lon = NODE_COORDS[path[-1]]
    instructions.append(
        {
            "step": len(instructions) + 1,
            "coord_index": coord_index,
            "offset_m": round(offset, 5),
            "action": "Đến nơi",
            "road": None,
            "distance_m": 0,
            "node_id": path[-1],
            "coordinates": [end_lat, end_lon],
            "text": f"Đã đến {destination_label or ('nút ' + str(path[-1]))}.",
            "destination_name": destination_label or ("nút " + str(path[-1])),
        }
    )
    return instructions


# ========================================
# 12. LAY HINH DANG CANH DE VE DUONG
# ========================================
def edge_coordinates(u, v):

    edge_data = GRAPH.get_edge_data(u, v)

    if not edge_data:
        return [NODE_COORDS[u], NODE_COORDS[v]]

    # Chon canh co trong so nho nhat
    best_edge = min(edge_data.values(), key=lambda edge: float(edge.get("length", 1)))

    geometry = best_edge.get("geometry")

    if not geometry:
        return [NODE_COORDS[u], NODE_COORDS[v]]

    # Geometry da duoc chuan hoa thanh (lon, lat)
    coords = [
        (float(point[1]), float(point[0]))
        for point in geometry
        if isinstance(point, (list, tuple)) and len(point) >= 2
    ]

    if len(coords) < 2:
        return [NODE_COORDS[u], NODE_COORDS[v]]

    # Dam bao chieu tu u den v
    start_distance = haversine(coords[0], NODE_COORDS[u])
    end_distance = haversine(coords[-1], NODE_COORDS[u])

    if start_distance > end_distance:
        coords.reverse()

    return coords


def route_coordinates(path):

    coordinates = []

    for u, v in zip(path, path[1:]):

        segment = edge_coordinates(u, v)

        if coordinates:
            segment = segment[1:]

        coordinates.extend(segment)

    if not coordinates and path:

        coordinates = [NODE_COORDS[node] for node in path]

    return coordinates


# ========================================
# 13. TRANG CHU
# ========================================


@app.route("/")
def home():

    return render_template("index.html")


# ========================================
# 14. API TIM DUONG
# ========================================


@app.get("/api/map")
def map_view():
    return jsonify(**map_data(GRAPH_FILE))


@app.get("/api/points")
def get_points():
    load_graph()
    return jsonify(
        points=CANDIDATE_POINTS,
        count=len(CANDIDATE_POINTS),
        graph_nodes=GRAPH.number_of_nodes(),
        graph_edges=GRAPH.number_of_edges(),
        boundary_note="Ranh gioi lich su quan Hoan Kiem, ket thuc 30/06/2025",
    )


@app.post("/api/snap")
def snap_point():
    load_graph()
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify(error="Cần gửi tọa độ hợp lệ."), 400
    try:
        node_id = nearest_node(body.get("coordinates"))
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    if node_id is None:
        return (
            jsonify(error="Vị trí nằm ngoài phạm vi Hoàn Kiếm. Hãy chọn trong đường viền bản đồ."),
            400,
        )
    return jsonify(**CANDIDATE_BY_NODE[node_id])


@app.post("/api/route")
def route():

    try:

        load_graph()

        body = request.get_json(silent=True)
        if not isinstance(body, dict):
            return jsonify(error="Cần gửi dữ liệu JSON hợp lệ."), 400
        try:
            sn = resolve_endpoint(body, "start")
            tn = resolve_endpoint(body, "end")
        except ValueError as exc:
            return jsonify(error=str(exc)), 400
        if sn is None or tn is None:
            return jsonify(error="Điểm đi hoặc đến nằm ngoài phạm vi nghiên cứu."), 400

        if sn == tn:
            return jsonify(error="Hai vị trí cùng quy về một điểm. Vui lòng chọn xa hơn."), 400

        # Toa do node thuc te duoc dung de tinh duong
        snapped_start = NODE_COORDS[sn]
        snapped_end = NODE_COORDS[tn]
        destination_label = destination_name(tn)

        # ========================================
        # 1. CHAY 4 THUAT TOAN
        # ========================================

        algorithms = [
            ("BFS", bfs),
            ("DIJKSTRA", dijkstra),
            ("ASTAR", astar),
            ("GREEDY", greedy_best_first),
        ]

        result = []
        raw_distances = {}
        algorithm_paths = set()

        for name, fn in algorithms:

            begin = time.perf_counter()

            path, expanded = fn(sn, tn)

            elapsed = (time.perf_counter() - begin) * 1000

            if not path:
                continue

            algorithm_paths.add(tuple(path))

            length = path_length(path)

            raw_distances[name] = length

            coords = route_coordinates(path)

            result.append(
                {
                    "coordinates": coords,
                    "instructions": route_directions(path, destination_label),
                    "node_count": len(path),
                    "distance_km": round(length / 1000, 3),
                    "duration_min": round(length / 1000 / 25 * 60, 2),
                    "nodes": expanded,
                    "algorithm": name,
                    "execution_ms": round(elapsed, 3),
                }
            )

        if not result:
            return jsonify(error="Không tìm thấy đường đi."), 404

        # So sanh chat luong moi tuyen voi Dijkstra (moc toi uu theo trong so do dai).
        reference_distance = raw_distances.get("DIJKSTRA")
        for route_item in result:
            route_distance = raw_distances[route_item["algorithm"]]
            route_item["excess_distance_percent"] = (
                round(max(0.0, (route_distance - reference_distance) / reference_distance * 100), 2)
                if reference_distance
                else None
            )

        # ========================================
        # 2. Chọn tối đa 5 lộ trình từ 30 đường ngắn nhất của Yen.
        yen_paths = yen_k_shortest_paths(sn, tn, k=30)

        candidate_paths = []
        seen_path_keys = set()

        # Loại các tuyến đã có trong kết quả của 4 thuật toán
        for path in yen_paths:
            path_key = tuple(path)

            if path_key in algorithm_paths:
                continue

            if path_key in seen_path_keys:
                continue

            seen_path_keys.add(path_key)
            candidate_paths.append(path)

        alternative_paths = []

        # Nguong trung lap tang dan neu chua du 5 tuyen
        similarity_thresholds = [0.70, 0.75, 0.80, 0.85, 0.90, 0.95, 1.00]

        for threshold in similarity_thresholds:

            if len(alternative_paths) >= 5:
                break

            for path in candidate_paths:

                if len(alternative_paths) >= 5:
                    break

                if path in alternative_paths:
                    continue

                edges_new = set(zip(path, path[1:]))

                is_too_similar = False

                for selected_path in alternative_paths:

                    edges_selected = set(zip(selected_path, selected_path[1:]))

                    common = len(edges_new & edges_selected)
                    total = len(edges_new | edges_selected)

                    similarity = common / total if total > 0 else 1

                    # Bo qua neu trung lap vuot nguong
                    if similarity > threshold:
                        is_too_similar = True
                        break

                if not is_too_similar:
                    alternative_paths.append(path)

        # ========================================
        # TAO DU LIEU 5 TUYEN DE HIEN THI
        # ========================================

        alternative_routes = []

        alternative_paths.sort(key=path_length)
        for route_number, path in enumerate(alternative_paths, 1):
            length = path_length(path)
            alternative_routes.append(
                {
                    "route_number": route_number,
                    "coordinates": route_coordinates(path),
                    "instructions": route_directions(path, destination_label),
                    "node_count": len(path),
                    "excess_distance_percent": (
                        round(
                            max(
                                0.0,
                                (length - raw_distances.get("DIJKSTRA", length))
                                / raw_distances.get("DIJKSTRA", length)
                                * 100,
                            ),
                            2,
                        )
                        if raw_distances.get("DIJKSTRA", length)
                        else 0
                    ),
                    "distance_km": round(length / 1000, 3),
                    "duration_min": round(length / 1000 / 25 * 60, 2),
                    "algorithm": "YEN",
                    "name": f"Tuyen lua chon {route_number}",
                }
            )

        # ========================================
        return jsonify(
            routes=result,
            alternative_routes=alternative_routes,
            evaluation={
                "criteria": [
                    "quang_duong_km",
                    "thoi_gian_uoc_tinh_phut",
                    "so_nut_tren_duong_di",
                    "so_nut_mo_rong",
                    "thoi_gian_thuc_thi_ms",
                    "chenh_lech_so_voi_Dijkstra_percent",
                ],
                "reference_algorithm": "DIJKSTRA",
                "note": "Thoi gian di chuyen la uoc tinh theo toc do 25 km/h; khong phai du lieu giao thong thoi gian thuc.",
            },
            snapped_start=list(snapped_start),
            snapped_end=list(snapped_end),
            snapped_start_id=CANDIDATE_BY_NODE[sn]["point_id"],
            snapped_end_id=CANDIDATE_BY_NODE[tn]["point_id"],
            destination_label=destination_label,
        )

    except Exception:
        app.logger.exception("Lỗi khi tính tuyến")

        return jsonify(error="Có lỗi khi tính tuyến đường. Hãy thử lại."), 500


# ========================================
# 15. CHAY FLASK
# ========================================

if __name__ == "__main__":

    print("PathFinder AI - Hoan Kiem")
    print("Dang khoi dong Flask...")

    load_graph()
    app.run(host="127.0.0.1", port=5000, debug=False)
