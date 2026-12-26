"""Export the local browser edition. Run 'python build_offline.py' from the app folder."""

import json
import re
import base64
import sys
from pathlib import Path
import app

ROOT = Path(__file__).resolve().parent


def read(path):
    return (ROOT / path).read_text(encoding="utf8")


def uri(path, kind):
    return "data:" + kind + ";base64," + base64.b64encode((ROOT / path).read_bytes()).decode()


def build(output):
    app.load_graph()
    ids = list(app.GRAPH)
    idx = {u: i for i, u in enumerate(ids)}
    edges = []
    for u in ids:
        line = []
        for v, w in app.neighbors(u):
            if app.edge_coordinates(u, v) != [app.NODE_COORDS[u], app.NODE_COORDS[v]]:
                raise ValueError("Browser export requires straight two-coordinate edges.")
            edge = min(app.GRAPH[u][v].values(), key=lambda d: d["length"])
            line.append([idx[v], w, edge["road_name"]])
        edges.append(line)
    data = {
        "graph": {"ids": ids, "nodes": [app.NODE_COORDS[u] for u in ids], "adj": edges},
        "points": {"points": app.CANDIDATE_POINTS},
        "map": app.map_data(app.GRAPH_FILE),
        "landmarks": json.loads(read("static/geo/landmarks.json")),
        "area": json.loads(read("static/geo/hoankiem.geojson")),
    }
    with app.app.test_client() as client:
        html = client.get("/").get_data(as_text=True)
    html = html.replace("/static/icon.svg", uri("static/icon.svg", "image/svg+xml"))
    html = re.sub(r'<link rel="preload".*?>', "", html)
    leaflet = read("static/vendor/leaflet/leaflet.css")
    leaflet = re.sub(
        r"url\(images/([^)]*)\)",
        lambda m: "url(" + uri("static/vendor/leaflet/images/" + m[1], "image/png") + ")",
        leaflet,
    )
    style = read("static/css/style.css").replace(
        "../vendor/fonts/Inter.woff2", uri("static/vendor/fonts/Inter.woff2", "font/woff2")
    )
    html = re.sub(r'<link rel="stylesheet".*?>', "", html).replace(
        "</head>", "<style>" + leaflet + "\n" + style + "</style></head>"
    )
    html = html[: html.index("<script src=")]
    html = html.replace(
        "<h3>Chọn hai điểm</h3>",
        '<p class="note">Bản HTML chạy thuật toán bằng JavaScript ngay trong trình duyệt. Bản đồ mặc định hoạt động ngoại tuyến.</p><h3>Chọn hai điểm</h3>',
    )
    licenses = "\n".join(
        read("static/vendor/" + file)
        for file in ("leaflet/LICENSE", "fonts/OFL.txt", "lucide/LICENSE")
    )
    html += "\n<!-- " + licenses.replace("--", "- -") + " -->\n"
    scripts = [
        read("static/vendor/leaflet/leaflet.js").split("//# sourceMappingURL")[0],
        "const embedded=" + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";",
        read("static/js/atlas.js"),
        read("static/js/navigation.js"),
        read("standalone/engine.js"),
    ]
    main = read("static/js/app.js")
    scripts.append(main)
    for js in scripts:
        html += "<script>\n" + js.replace("</script", r"<\/script") + "\n</script>\n"
    output.write_text(html + "</body></html>\n", encoding="utf8")
    print("Exported", output)


if __name__ == "__main__":
    build(Path(sys.argv[1] if len(sys.argv) > 1 else "PathFinder_Offline.html"))
