import csv
import json
from shapely.geometry import shape, Point
import networkx as nx
from shapely.geometry import shape, Point, LineString

GRAPH_FILE = "static/geo/graph_normalized.json"
POLYGON_FILE = "static/geo/hoankiem.geojson"

with open(GRAPH_FILE, encoding="utf-8") as f:
    graph = json.load(f)

with open(POLYGON_FILE, encoding="utf-8") as f:
    geojson = json.load(f)

polygon = shape(geojson["features"][0]["geometry"])


nodes = graph["nodes"]
edges = graph["edges"]

# 1. Lay cac node nam trong polygon
valid_nodes = {
    node["node_id"]: node
    for node in nodes
    if polygon.covers(
        Point(node["lon"], node["lat"])
    )
}

# 2. Tao graph moi chi gom node trong polygon
G = nx.MultiDiGraph()

for node_id, node in valid_nodes.items():
    G.add_node(node_id)

# 3. Chi giu canh co toan bo hinh hoc nam trong polygon
for edge in edges:

    u = edge["u"]
    v = edge["v"]

    if u not in valid_nodes or v not in valid_nodes:
        continue

    geometry = edge.get("geometry")

    if geometry:
        line = LineString(geometry)
    else:
        node_u = valid_nodes[u]
        node_v = valid_nodes[v]

        line = LineString([
            (node_u["lon"], node_u["lat"]),
            (node_v["lon"], node_v["lat"])
        ])

    if polygon.covers(line):
        G.add_edge(u, v)

# 4. Tim thanh phan lien thong manh lon nhat
components = list(
    nx.strongly_connected_components(G)
)

if components:
    largest_scc = max(components, key=len)
else:
    largest_scc = set()

print("\n===== KIEM TRA GRAPH SAU KHI LOC =====")

print("Node graph goc:", len(nodes))
print("Node trong polygon:", len(valid_nodes))
print("Node ngoai polygon:", len(nodes) - len(valid_nodes))

print("Canh graph goc:", len(edges))
print("Node graph sau loc:", G.number_of_nodes())
print("Canh graph sau loc:", G.number_of_edges())

print("So thanh phan lien thong:", len(components))
print("Node trong SCC lon nhat:", len(largest_scc))

print("=====================================")


# 5. Kiem tra 600 diem CSV
CSV_FILE = "static/geo/candidate_points_600.csv"

csv_ids = []

with open(CSV_FILE, encoding="utf-8-sig") as f:
    reader = csv.DictReader(f)

    print("\nCac cot CSV:", reader.fieldnames)

    for row in reader:
        csv_ids.append(int(row["node_id"]))

csv_set = set(csv_ids)

outside_polygon = 0
outside_scc = 0
missing_graph = 0

for node_id in csv_set:

    if node_id not in valid_nodes:
        outside_polygon += 1
        continue

    if node_id not in largest_scc:
        outside_scc += 1

    if node_id not in G:
        missing_graph += 1

print("\n===== KIEM TRA 600 DIEM =====")
print("Tong dong CSV:", len(csv_ids))
print("ID khong trung:", len(csv_set))
print("Diem ngoai polygon:", outside_polygon)
print("Diem ngoai SCC:", outside_scc)
print("ID khong co trong graph:", missing_graph)
print("=============================")

