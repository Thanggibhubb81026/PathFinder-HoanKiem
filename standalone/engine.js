// Local routing engine for the single-file edition. The Flask edition uses app.py.
'use strict';
function localRouter(payload) {
  const { nodes, adj, ids } = payload;
  const n = nodes.length;
  const index = new Map(ids.map((v, i) => [v, i]));
  const edge = (u, v) => adj[u].find((a) => a[0] === v);
  const reverse = adj.map(() => []);
  adj.forEach((edges, u) => edges.forEach(([v, w]) => reverse[v].push([u, w])));
  const pathCost = (path) => path.slice(1).reduce((sum, v, i) => sum + edge(path[i], v)[1], 0);
  const rad = Math.PI / 180;
  function hav(a, b) {
    const x = Math.sin((b[0] - a[0]) * rad * 0.5),
      y = Math.sin((b[1] - a[1]) * rad * 0.5);
    return 12742000 * Math.asin(Math.sqrt(x * x + y * y * Math.cos(a[0] * rad) * Math.cos(b[0] * rad)));
  }
  function heading(a, b) {
    const lat = a[0] * rad,
      lat2 = b[0] * rad,
      d = (b[1] - a[1]) * rad;
    return (
      (Math.atan2(
        Math.sin(d) * Math.cos(lat2),
        Math.cos(lat) * Math.sin(lat2) - Math.sin(lat) * Math.cos(lat2) * Math.cos(d),
      ) /
        rad +
        360) %
      360
    );
  }
  function less(a, b) {
    return a[0] < b[0] || (a[0] === b[0] && (a[1] < b[1] || (a[1] === b[1] && a[2] < b[2])));
  }
  class Heap {
    a = [];
    push(value) {
      const a = this.a;
      let i = a.length;
      while (i) {
        const j = (i - 1) >> 1;
        if (!less(value, a[j])) break;
        a[i] = a[j];
        i = j;
      }
      a[i] = value;
    }
    pop() {
      const a = this.a,
        first = a[0],
        last = a.pop();
      if (a.length) {
        let i = 0;
        while (2 * i + 1 < a.length) {
          let child = 2 * i + 1;
          if (child + 1 < a.length && less(a[child + 1], a[child])) child++;
          if (!less(a[child], last)) break;
          a[i] = a[child];
          i = child;
        }
        a[i] = last;
      }
      return first;
    }
  }
  function reconstruct(parent, goal) {
    const path = [];
    for (let u = goal; u !== undefined; u = parent.get(u)) path.push(u);
    return path.reverse();
  }
  function search(start, goal, kind, blocked, forbidden, lower) {
    let count = 0,
      serial = 0;
    const parent = new Map();
    if (kind === 'BFS') {
      const q = [start],
        seen = new Set(q);
      for (let i = 0; i < q.length; i++) {
        count++;
        const u = q[i];
        if (u === goal) return { path: reconstruct(parent, goal), count };
        for (const [v] of adj[u])
          if (!seen.has(v)) {
            parent.set(v, u);
            seen.add(v);
            q.push(v);
          }
      }
      return null;
    }
    const distance = new Map([[start, 0]]),
      queue = new Heap();
    queue.push([0, 0, '', start, 0]);
    while (queue.a.length) {
      const [, , , u, g] = queue.pop();
      if (distance.get(u) !== g) continue;
      count++;
      if (u === goal) return { path: reconstruct(parent, goal), count };
      for (const [v, w] of adj[u]) {
        if (blocked && (blocked.has(v) || (u === start && forbidden.has(v)))) continue;
        const d = g + w;
        if (kind === 'GREEDY' ? distance.has(v) : d >= (distance.get(v) ?? Infinity)) continue;
        parent.set(v, u);
        distance.set(v, d);
        if (kind === 'GREEDY') queue.push([hav(nodes[v], nodes[goal]), ++serial, '', v, d]);
        else if (kind === 'YEN') queue.push([d + lower[v], ++serial, '', v, d]);
        else queue.push([d + (kind === 'ASTAR' ? hav(nodes[v], nodes[goal]) : 0), d, ids[v], v, d]);
      }
    }
    return null;
  }
  function yen(start, goal, exclude) {
    const lower = new Float64Array(n).fill(Infinity),
      q = new Heap();
    lower[goal] = 0;
    q.push([0, goal, 0]);
    while (q.a.length) {
      const [dist, u] = q.pop();
      if (lower[u] !== dist) continue;
      for (const [v, w] of reverse[u])
        if (dist + w < lower[v]) {
          lower[v] = dist + w;
          q.push([lower[v], v, 0]);
        }
    }
    const first = search(start, goal, 'YEN', null, null, lower).path;
    const found = [first],
      pool = new Heap(),
      seen = new Set([first.join(',')]);
    let serial = 0;
    while (found.length < 30) {
      const last = found.at(-1),
        blocked = new Set();
      let same = found.slice();
      for (let i = 0; i < last.length - 1; i++) {
        const u = last[i];
        same = same.filter((p) => p[i] === u);
        const ban = new Set(same.map((p) => p[i + 1]));
        if (adj[u].some(([v]) => !blocked.has(v) && !ban.has(v))) {
          const tail = search(u, goal, 'YEN', blocked, ban, lower);
          if (tail) {
            const full = last.slice(0, i).concat(tail.path);
            const key = full.join(',');
            if (!seen.has(key)) {
              pool.push([pathCost(full), ++serial, 0, full]);
              seen.add(key);
            }
          }
        }
        blocked.add(u);
      }
      if (!pool.a.length) break;
      found.push(pool.pop()[3]);
    }
    const choices = found
      .filter((p) => !exclude.has(p.join(',')))
      .map((path) => ({
        path,
        edges: new Set(path.slice(1).map((v, i) => path[i] * n + v)),
      }));
    const results = [];
    const overlap = (a, b) => {
      let k = 0;
      for (const e of a) if (b.has(e)) k++;
      return k / (a.size + b.size - k);
    };
    for (const threshold of [0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1]) {
      for (const item of choices) {
        if (results.includes(item) || results.some((x) => overlap(x.edges, item.edges) > threshold))
          continue;
        results.push(item);
        if (results.length === 5) break;
      }
      if (results.length === 5) break;
    }
    return results.map((x) => x.path).sort((a, b) => pathCost(a) - pathCost(b));
  }
  function directions(path) {
    const groups = [],
      steps = [];
    for (let i = 0; i < path.length - 1; i++) {
      const u = path[i],
        v = path[i + 1],
        [, len, road] = edge(u, v);
      const end = heading(nodes[u], nodes[v]),
        prev = groups.at(-1);
      if (
        prev &&
        prev.road === road &&
        Math.abs(((end - prev.end + 540) % 360) - 180) < (road ? 145 : 30)
      ) {
        prev.len += len;
        prev.end = end;
      } else groups.push({ len, road, end, start: end, i });
    }
    for (const g of groups) {
      const last = steps.at(-1);
      if (last && g.len < 15) {
        last.len += g.len;
        last.end = g.end;
      } else steps.push(g);
    }
    if (steps.length > 1 && steps[0].len < 15) {
      const first = steps.shift();
      steps[0].len += first.len;
      steps[0].start = first.start;
      steps[0].i = 0;
    }
    let at = 0;
    const result = steps.map(({ i, len, road, start }, k) => {
      const delta = k ? ((start - steps[k - 1].end + 540) % 360) - 180 : 0;
      const action = !k
        ? 'Bắt đầu'
        : Math.abs(delta) < 30
          ? 'Đi thẳng'
          : Math.abs(delta) > 150
            ? 'Quay đầu'
            : delta > 0
              ? 'Rẽ phải'
              : 'Rẽ trái';
      const distance_m = Math.round(at + len) - Math.round(at);
      at += len;
      return {
        step: k + 1,
        coord_index: i,
        coordinates: nodes[path[i]],
        distance_m,
        action,
        road,
        text: action + ' · ' + (road || 'Đường chưa có tên') + ' · ' + distance_m + ' m',
      };
    });
    result.push({
      step: result.length + 1,
      coord_index: path.length - 1,
      coordinates: nodes[path.at(-1)],
      distance_m: 0,
      action: 'Đến nơi',
      text: 'Đến nơi',
    });
    return result;
  }
  return (a, b) => {
    const start = index.get(a),
      goal = index.get(b);
    if (start === goal) throw new Error('Hãy chọn hai điểm khác nhau.');
    const found = ['BFS', 'DIJKSTRA', 'ASTAR', 'GREEDY'].map((algorithm) => {
      const time = performance.now();
      const { path, count } = search(start, goal, algorithm);
      return { algorithm, path, nodes: count, execution_ms: performance.now() - time };
    });
    const base = pathCost(found[1].path);
    function describe({ path, ...values }) {
      const meters = pathCost(path);
      return {
        ...values,
        instructions: directions(path),
        coordinates: path.map((id) => nodes[id]),
        node_count: path.length,
        distance_km: Math.round(meters) / 1000,
        duration_min: Math.round(meters * 0.24) / 100,
        excess_distance_percent: Math.max(0, ((meters - base) * 100) / base),
      };
    }
    const others = yen(start, goal, new Set(found.map((x) => x.path.join(','))));
    return {
      routes: found.map(describe),
      alternative_routes: others.map((path, i) =>
        describe({ path, algorithm: 'YEN', route_number: i + 1 }),
      ),
    };
  };
}
const routeLocal = localRouter(embedded.graph);
function insidePolygon(lat, lon, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x, y] = ring[i],
      [x2, y2] = ring[j];
    if (y > lat !== y2 > lat && lon < ((x2 - x) * (lat - y)) / (y2 - y) + x) inside = !inside;
  }
  return inside;
}
async function query(url, data, signal) {
  if (url === '/api/points') return embedded.points;
  if (url === '/api/map') return embedded.map;
  if (url === '/static/geo/landmarks.json') return embedded.landmarks;
  if (url === '/static/geo/hoankiem.geojson') return embedded.area;
  if (url === '/api/snap') {
    const [lat, lon] = data.coordinates;
    if (!insidePolygon(lat, lon, embedded.area.features[0].geometry.coordinates[0]))
      throw new Error('Vị trí nằm ngoài phạm vi Hoàn Kiếm. Hãy chọn trong đường viền bản đồ.');
    return points.reduce((a, b) =>
      map.distance(position(a), data.coordinates) < map.distance(position(b), data.coordinates) ? a : b,
    );
  }
  if (url === '/api/route') {
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    signal?.throwIfAborted();
    const node = (id) => points.find((p) => p.point_id === id).node_id;
    return routeLocal(node(data.start_id), node(data.end_id));
  }
  throw new Error('Dữ liệu không có trong bản ngoại tuyến.');
}
