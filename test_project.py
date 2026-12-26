"""Kiem tra loi du lieu/algorithm/API ma khong can chay giao dien Windows.
Chay: python test_project.py
"""
import csv
import importlib.util
import json
import math
import random
import sys
import time
import types
import unittest
from pathlib import Path

import networkx as nx
from shapely.geometry import Point

# Fake Flask adapter for environments with Flask not installed; logic tested as-is.
try:
    import flask
except ImportError:
    m = types.ModuleType('flask')
    class FakeApp:
        def __init__(self,*a,**k): pass
        def route(self,*a,**k): return lambda fn:fn
        get=route
        post=route
    m.Flask=FakeApp
    m.render_template=lambda *a,**k: ''
    m.jsonify=lambda **data: data
    class FakeRequest:
        body={}
        def get_json(self,**kwargs):return self.body
    m.request=FakeRequest()
    sys.modules['flask']=m

import app
app.load_graph()
USE_TEST_CLIENT = hasattr(app.app, "test_client")

def call_api(method, path, data=None):
    if USE_TEST_CLIENT:
        client=app.app.test_client()
        response=(client.get(path) if method=="GET" else client.post(path,json=data))
        return response.get_json(),response.status_code
    app.request.body=data or {}
    fn={"/api/points":app.get_points,"/api/snap":app.snap_point,"/api/route":app.route}[path]
    response=fn()
    if isinstance(response,tuple): return response[0],response[1]
    return response,200

class ProjectTests(unittest.TestCase):
    def test_candidate_integrity(self):
        self.assertEqual(len(app.CANDIDATE_POINTS),600)
        self.assertEqual(len(set(p['node_id'] for p in app.CANDIDATE_POINTS)),600)
        self.assertEqual(len(set(p['point_id'] for p in app.CANDIDATE_POINTS)),600)
        for rec in app.CANDIDATE_POINTS:
            self.assertIn(rec['node_id'],app.GRAPH)
            self.assertTrue(app.DISTRICT_POLYGON.covers(Point(rec['lon'], rec['lat'])))
    def test_source_csv_match(self):
        with (Path(__file__).parent/'static/geo/candidate_points_600.csv').open(encoding='utf-8-sig') as f:
            rows=list(csv.DictReader(f))
        ids=set(r['node_id'] for r in rows)
        self.assertEqual(len(ids),600)
        selected=set(p['node_id'] for p in app.CANDIDATE_POINTS)
        self.assertTrue(ids & selected)
        # Nhung nut ngoai SCC duoc thay the bang cac nut noi bo hop le.
        self.assertEqual(len(selected),600)
        self.assertEqual(len(ids-selected),3)
    def test_nearest_restricted_to_600(self):
        random.seed(22)
        for record in random.sample(app.CANDIDATE_POINTS,30):
            node=app.nearest_node([record['lat'],record['lon']])
            self.assertEqual(node,record['node_id'])
        for rec in random.sample(list(app.NODE_COORDS.values()),20):
            node=app.nearest_node(rec)
            self.assertIn(node,app.CANDIDATE_BY_NODE)
    def test_outside_polygon(self):
        self.assertIsNone(app.nearest_node([10, 100]))
        with self.assertRaises(ValueError):
            app.nearest_node([21,105,2])
    def test_algorithm_reference(self):
        random.seed(2026)
        points=random.sample(app.CANDIDATE_POINTS,45)
        for i in range(0,40,2):
            a,b=points[i]['node_id'],points[i+1]['node_id']
            bfs_path,bfs_exp=app.bfs(a,b)
            dj_path,dj_exp=app.dijkstra(a,b)
            ast_path,ast_exp=app.astar(a,b)
            self.assertEqual(len(bfs_path)-1,nx.shortest_path_length(app.GRAPH,a,b))
            gold=nx.shortest_path_length(app.GRAPH,a,b,weight='length')
            self.assertTrue(math.isclose(app.path_length(dj_path),gold,rel_tol=1e-9,abs_tol=1e-6))
            self.assertTrue(math.isclose(app.path_length(ast_path),gold,rel_tol=1e-9,abs_tol=1e-6))
            self.assertEqual((dj_path[0],dj_path[-1]),(a,b))
    def test_greedy_and_directions(self):
        a,b=[p['node_id'] for p in (app.CANDIDATE_POINTS[25],app.CANDIDATE_POINTS[300])]
        path, expanded=app.greedy_best_first(a,b)
        self.assertTrue(path)
        self.assertEqual((path[0],path[-1]),(a,b))
        self.assertGreater(expanded,0)
        directions=app.route_directions(path)
        self.assertGreaterEqual(len(directions),2)
        self.assertEqual(directions[-1]['action'],'Đến nơi')
        self.assertEqual(len(directions[-1]['coordinates']), 2)
        self.assertEqual(directions[-1]['coordinates'], list(app.NODE_COORDS[path[-1]]))
        for step in directions:
            self.assertEqual(len(step['coordinates']), 2)
            self.assertIn(step['action'], {'Bắt đầu', 'Đi thẳng', 'Rẽ trái', 'Rẽ phải', 'Quay đầu', 'Đến nơi'})
        # Không tạo một bước rẽ riêng cho đoạn nối quá ngắn.
        self.assertTrue(all(step['distance_m'] >= 15 for step in directions[:-1]))

    def test_geometry_and_yen(self):
        a,b=[p['node_id'] for p in (app.CANDIDATE_POINTS[0],app.CANDIDATE_POINTS[220])]
        paths=app.yen_k_shortest_paths(a,b,k=5)
        self.assertGreaterEqual(len(paths),1)
        self.assertEqual(len({tuple(x) for x in paths}),len(paths))
        self.assertEqual(sorted(app.path_length(x) for x in paths),[app.path_length(x) for x in paths])
        self.assertTrue(all(len(p)==len(set(p)) for p in paths))
        for path in paths:
            self.assertEqual(len(app.route_coordinates(path))>=2,True)
    def test_api_points_and_snapping(self):
        pts,status=call_api('GET','/api/points')
        self.assertEqual(status,200)
        self.assertEqual(pts['count'],600)
        rec=app.CANDIDATE_POINTS[100]
        r,status=call_api('POST','/api/snap',{'coordinates':[rec['lat'],rec['lon']]})
        self.assertEqual(status,200)
        self.assertEqual(r['point_id'],rec['point_id'])
        bad,status=call_api('POST','/api/snap',{'coordinates':[10,100]})
        self.assertEqual(status,400)
    def test_api_route(self):
        a,b=app.CANDIDATE_POINTS[50],app.CANDIDATE_POINTS[470]
        result,status=call_api('POST','/api/route',{'start_id':a['point_id'],'end_id':b['point_id']})
        self.assertEqual(status,200)
        self.assertIsInstance(result,dict,str(result))
        self.assertEqual(result['snapped_start_id'],a['point_id'])
        self.assertEqual(result['snapped_end_id'],b['point_id'])
        self.assertEqual({r['algorithm'] for r in result['routes']},{'BFS','DIJKSTRA','ASTAR','GREEDY'})
        for route in result['routes']:
            self.assertGreaterEqual(len(route['instructions']), 2)
            self.assertIn('excess_distance_percent', route)
        self.assertIn('criteria', result['evaluation'])
        self.assertLessEqual(len(result['alternative_routes']),5)
        for route in result['alternative_routes']:
            self.assertGreaterEqual(len(route['instructions']), 2)
        self.assertEqual(len({tuple(map(tuple,r['coordinates'])) for r in result['alternative_routes']}),len(result['alternative_routes']))

if __name__=='__main__':unittest.main(verbosity=2)
