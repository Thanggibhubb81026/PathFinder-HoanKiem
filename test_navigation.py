"""Integration tests for route playback, metrics, map export and edge cases."""

import unittest
from unittest.mock import patch
import networkx as nx
import app


class NavigationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        app.load_graph()
        cls.client = app.app.test_client()

    def routes(self, first="HK0057", last="HK0529"):
        response = self.client.post("/api/route", json={"start_id": first, "end_id": last})
        self.assertEqual(response.status_code, 200)
        return response.get_json()

    def test_every_step_is_on_its_route(self):
        for pair in [("HK0057", "HK0529"), ("HK0280", "HK0529"), ("HK0015", "HK0698")]:
            data = self.routes(*pair)
            for r in data["routes"] + data["alternative_routes"]:
                coords = r["coordinates"]
                steps = r["instructions"]
                indices = [s["coord_index"] for s in steps]
                self.assertEqual(indices, sorted(set(indices)))
                self.assertEqual(indices[0], 0)
                self.assertEqual(indices[-1], len(coords) - 1)
                self.assertEqual(
                    sum(s["distance_m"] for s in steps), round(r["distance_km"] * 1000)
                )
                offsets = [0]
                for a, b in zip(coords, coords[1:]):
                    offsets.append(offsets[-1] + app.haversine(a, b))
                for s in steps:
                    self.assertEqual(coords[s["coord_index"]], s["coordinates"])
                    self.assertAlmostEqual(offsets[s["coord_index"]], s["offset_m"], delta=0.015)

    def test_metrics_and_duplicates(self):
        data = self.routes()
        algos = {r["algorithm"]: r for r in data["routes"]}
        self.assertEqual(algos["ASTAR"]["excess_distance_percent"], 0)
        self.assertEqual(algos["DIJKSTRA"]["excess_distance_percent"], 0)
        variants = data["alternative_routes"]
        self.assertEqual(len(variants), 5)
        self.assertTrue(
            all(v["coordinates"] != a["coordinates"] for v in variants for a in algos.values())
        )

    def test_optimized_yen_against_reference(self):
        graph = nx.DiGraph(app.GRAPH)
        for s, t in [("HK0086", "HK0604"), ("HK0001", "HK0303")]:
            a, b = (app.CANDIDATE_BY_ID[x]["node_id"] for x in (s, t))
            paths = app.yen_k_shortest_paths(a, b, 5)
            benchmark = nx.shortest_simple_paths(graph, a, b, weight="length")
            self.assertEqual(len(paths), 5)
            for path in paths:
                self.assertAlmostEqual(
                    app.path_length(path), app.path_length(next(benchmark)), places=6
                )

    def test_offline_requests_and_streets(self):
        with patch("socket.create_connection", side_effect=AssertionError("unexpected request")):
            data = self.routes()
            self.assertIn("HK0529", data["destination_label"])
            self.assertIn("Tràng Tiền", str(self.client.get("/api/map").get_json()["roads"]))
            self.assertTrue(
                all("roads" in p for p in self.client.get("/api/points").get_json()["points"])
            )

    def test_bad_inputs(self):
        for body in [None, [], {"coordinates": [10, 99]}, {"coordinates": ["abc", 1]}]:
            self.assertEqual(self.client.post("/api/snap", json=body).status_code, 400)
        for body in [{"start_id": "HK0057", "end_id": "HK0057"}, {"start_id": "HK9999"}, []]:
            self.assertEqual(self.client.post("/api/route", json=body).status_code, 400)


if __name__ == "__main__":
    unittest.main(verbosity=2)
