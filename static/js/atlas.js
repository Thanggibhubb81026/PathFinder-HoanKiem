'use strict';
const $ = (id) => document.getElementById(id);
const svg = (name) => '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
const escapeText = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const position = (p) => [p.lat, p.lon];
const km = (meters) => (meters / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' km';
const lengthText = (meters) => (meters >= 1000 ? km(meters) : Math.round(meters) + ' m');
const timeText = (minutes) =>
  minutes < 1 ? Math.max(1, Math.round(minutes * 60)) + ' giây' : Math.round(minutes) + ' phút';
const routeName = (r) =>
  ({ BFS: 'BFS', DIJKSTRA: 'Dijkstra', ASTAR: 'A*', GREEDY: 'Greedy', YEN: 'Yen ' + r.route_number })[
    r.algorithm
  ];
const colors = { BFS: '#1474d8', DIJKSTRA: '#ed7616', ASTAR: '#8635ce', GREEDY: '#00916e' };
const map = L.map('map', {
  center: [21.029, 105.8525],
  zoom: 16,
  minZoom: 13,
  maxZoom: 19,
  zoomSnap: 0.25,
  zoomDelta: 0.5,
  zoomControl: false,
  attributionControl: false,
  zoomAnimation: false,
  markerZoomAnimation: false,
  preferCanvas: true,
  doubleClickZoom: false,
  wheelPxPerZoomLevel: 100,
});
L.control.scale({ imperial: false, maxWidth: 105 }).addTo(map);
const detailed = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 });
const paths = L.layerGroup().addTo(map),
  pins = L.layerGroup().addTo(map),
  numbers = L.layerGroup().addTo(map);
const stops = { start: null, end: null };
const isMobile = () => map.getSize().x < 540;
let overviewRoute = null,
  comparing = null,
  points = [],
  places = [],
  focusIndex = -1;
let simple = true,
  atlas = null,
  geographic = null,
  bounds = null;
const layer = (name, z) => {
  const el = map.createPane(name);
  el.style.zIndex = z;
  el.style.pointerEvents = 'none';
  return el;
};
const baseCanvas = L.DomUtil.create('canvas', '', layer('paper', 240));
const labels = layer('landmarkPane', 380);
const arrowCanvas = L.DomUtil.create('canvas', '', layer('arrows', 440));
const tags = layer('stopLabels', 585);
const project = (c) => map.project(c, 0);
const pt = (coords) => coords.map(project);
let activeTraveller = false,
  covered = 0;
const zones = {
  // Generalized outlines for orientation, not used for routing.
  water: [
    [3161, 5153],
    [3157, 5209],
    [3137, 5253],
    [3139, 5309],
    [3104, 5310],
    [3084, 5322],
    [3054, 5356],
    [3013, 5360],
    [2979, 5350],
    [2944, 5354],
    [2915, 5349],
    [2853, 5346],
    [2815, 5331],
    [2780, 5326],
    [2729, 5316],
    [2692, 5314],
    [2631, 5318],
    [2601, 5308],
    [2592, 5289],
    [2591, 5257],
    [2603, 5216],
    [2620, 5193],
    [2663, 5181],
    [2740, 5162],
    [2792, 5152],
    [2840, 5167],
    [2882, 5171],
    [2940, 5162],
    [3006, 5147],
    [3049, 5132],
    [3090, 5124],
    [3124, 5132],
  ],
  park: [
    [3174, 5139],
    [3154, 5313],
    [3032, 5381],
    [2942, 5375],
    [2570, 5323],
    [2602, 5175],
    [2780, 5135],
    [2900, 5149],
    [3110, 5105],
  ],
  temple: [
    [3101, 5220],
    [3106, 5243],
    [3084, 5265],
    [3050, 5265],
    [3041, 5235],
    [3062, 5211],
    [3082, 5209],
  ],
  island: [
    [2798, 5220],
    [2801, 5233],
    [2784, 5241],
    [2775, 5224],
  ],
  garden: [
    [2771, 5375],
    [2750, 5469],
    [2720, 5479],
    [2695, 5467],
    [2717, 5364],
  ],
  theatre: [
    [2371, 5689],
    [2362, 5710],
    [2336, 5743],
    [2320, 5728],
    [2344, 5683],
  ],
  river: [
    [5200, 4730],
    [4370, 5230],
    [3950, 5575],
    [3600, 5820],
    [3200, 6000],
    [2880, 6260],
    [2440, 6350],
    [2090, 6470],
    [1430, 6700],
    [950, 6890],
    [900, 7550],
    [2200, 7130],
    [2800, 6940],
    [3400, 6615],
    [3750, 6420],
    [3970, 6100],
    [4450, 5950],
    [5200, 5410],
  ],
  bridge: [
    [3087, 5255],
    [3082, 5293],
    [3091, 5337],
  ],
};
for (const [key, value] of Object.entries(zones))
  zones[key] = pt(value.map(([y, x]) => [21 + y / 1e5, 105.8 + x / 1e5]));
function initMapData(data, area) {
  bounds = L.geoJSON(area).getBounds();
  map.setMaxBounds(bounds.pad(0.16));
  function minimumZoom() {
    const small = map.getSize().y < 520;
    const margin = small ? L.point(52, 128) : L.point(70, 100);
    map.setMinZoom(Math.max(12, Math.min(14.5, map.getBoundsZoom(bounds, false, margin))));
  }
  minimumZoom();
  map.on('resize', minimumZoom);
  geographic = area.features[0].geometry.coordinates.map((ring) => pt(ring.map(([x, y]) => [y, x])));
  atlas = {
    roads: data.roads.map(([tier, name, line]) => ({ tier, name, coords: pt(line) })),
    blocks: data.blocks.map(pt),
  };
  map.on('moveend resize', renderAtlas);
  // Extend the canvas during long drags, even before the pointer is released.
  map.on('move', () => {
    const last = L.DomUtil.getPosition(baseCanvas);
    if (last && last.distanceTo(map.containerPointToLayerPoint([-160, -160])) > 125) renderAtlas();
  });
  document.fonts.ready.then(renderAtlas);
  renderAtlas();
}
function initCanvas(canvas, pad, w, h) {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = w + pad * 2,
    height = h + pad * 2;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
  }
  const ctx = canvas.getContext('2d');
  L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([-pad, -pad]));
  ctx.setTransform(ratio, 0, 0, ratio, pad * ratio, pad * ratio);
  ctx.clearRect(-pad, -pad, width, height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  return ctx;
}
function renderAtlas() {
  if (!atlas) return;
  const { x: w, y: h } = map.getSize(),
    z = map.getZoom(),
    pad = 160;
  const origin = map.getPixelOrigin().add(map.containerPointToLayerPoint([0, 0]));
  const scale = 2 ** z;
  const xy = (p) => [p.x * scale - origin.x, p.y * scale - origin.y];
  const ctx = initCanvas(baseCanvas, pad, w, h);
  const arrows = initCanvas(arrowCanvas, pad, w, h);
  const visible = ([x, y], margin = 0) =>
    x >= -margin && y >= -margin && x <= w + margin && y <= h + margin;
  const transform = (path) => path.map(xy);
  const line = (pts, close = false) => {
    ctx.moveTo(...pts[0]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(...pts[i]);
    if (close) ctx.closePath();
  };
  function area(path, color, smooth = false, stroke = null, width = 1) {
    const a = transform(path);
    ctx.beginPath();
    if (smooth) {
      const last = a.at(-1);
      ctx.moveTo((a[0][0] + last[0]) / 2, (a[0][1] + last[1]) / 2);
      a.forEach(([x, y], i) => {
        const next = a[(i + 1) % a.length];
        ctx.quadraticCurveTo(x, y, (x + next[0]) / 2, (y + next[1]) / 2);
      });
      ctx.closePath();
    } else line(a, true);
    ctx.fillStyle = color;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.stroke();
    }
  }
  const roads = [];
  if (simple) {
    const size = Math.max(0.65, Math.min(3.6, 2 ** ((z - 16) * 0.62)));
    ctx.fillStyle = '#f3f2ed';
    ctx.fillRect(-pad, -pad, w + pad * 2, h + pad * 2);
    ctx.beginPath();
    for (const shape of atlas.blocks) line(transform(shape), true);
    ctx.fillStyle = '#eaeae4';
    ctx.fill('evenodd');
    area(zones.river, '#acdbee', true, '#9fd4e8', 1);
    area(zones.park, '#c0e6c6', true);
    area(zones.garden, '#c3e7cc');
    area(zones.theatre, '#c3e7cc');
    area(zones.water, '#93d4f2', true, '#78c7e6', 1.3);
    area(zones.temple, '#a5d5a9', true, '#f4f4e7', 1.3);
    area(zones.island, '#a6d6ab', true, '#f4f4e7', 1);
    ctx.beginPath();
    line(transform(zones.bridge));
    ctx.strokeStyle = '#d58e83';
    ctx.lineWidth = 2 * size;
    ctx.stroke();
    for (const road of atlas.roads) {
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
      const a = transform(road.coords);
      for (const [x, y] of a) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
      if (x1 < -pad || x0 > w + pad || y1 < -pad || y0 > h + pad) continue;
      roads.push({ ...road, pts: a, span: Math.hypot(x1 - x0, y1 - y0) });
    }
    for (const outline of [true, false]) {
      for (const tier of [0, 1, 2]) {
        ctx.beginPath();
        for (const r of roads) if (r.tier === tier) line(r.pts);
        ctx.strokeStyle = outline
          ? ['#e0e2df', '#d5d7d6', '#e0d0a8'][tier]
          : ['#fffefd', '#ffffff', '#fff1c9'][tier];
        ctx.lineWidth = [3.4, 7.4, 10.4][tier] * size + (outline ? 1.65 : 0);
        ctx.stroke();
      }
    }
  }
  if ($('boundary').checked) {
    ctx.beginPath();
    ctx.rect(-pad, -pad, w + 2 * pad, h + 2 * pad);
    for (const ring of geographic) line(transform(ring), true);
    ctx.fillStyle = '#e5ecf7a8';
    ctx.fill('evenodd');
    ctx.beginPath();
    for (const ring of geographic) line(transform(ring), true);
    ctx.setLineDash([5, 6]);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#7295bc';
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if ($('points').checked) {
    ctx.beginPath();
    for (const p of points) {
      const [x, y] = xy(project(position(p)));
      ctx.moveTo(x + 3.2, y);
      ctx.arc(x, y, 3.2, 0, Math.PI * 2);
    }
    ctx.fillStyle = '#4e74bec9';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'white';
    ctx.stroke();
  }
  // Draw labels in order of importance. Reserve the route and endpoints first.
  labels.replaceChildren();
  tags.replaceChildren();
  const taken = [],
    reserved = [];
  const originRect = $('map').getBoundingClientRect();
  for (const ui of document.querySelectorAll(
    '.map-search,#layerButton,#mapControls,.transport,.turn,#mapHint,.attribution,.leaflet-control-scale',
  )) {
    const b = ui.getBoundingClientRect();
    if (!b.width || !b.height) continue;
    taken.push([
      b.left - originRect.left - 4,
      b.top - originRect.top - 3,
      b.right - originRect.left + 4,
      b.bottom - originRect.top + 4,
    ]);
  }
  const rect = (x, y, dx, dy) => [x - dx, y - dy, x + dx, y + dy];
  const collision = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const free = (box, avoid = true) =>
    !taken.some((b) => collision(box, b)) && (!avoid || !reserved.some((b) => collision(box, b)));
  const inside = (b) => b[0] > 4 && b[1] > 5 && b[2] < w - 4 && b[3] < h - 5;
  const addLabel = (node, x, y, pane) => {
    const p = map.containerPointToLayerPoint([x, y]);
    node.style.left = p.x + 'px';
    node.style.top = p.y + 'px';
    node.style.pointerEvents = 'auto';
    L.DomEvent.disableClickPropagation(node);
    L.DomEvent.disableScrollPropagation(node);
    pane.appendChild(node);
  };
  if (comparing)
    for (const r of comparing) {
      const line = transform(r.projected);
      for (let i = 1; i < line.length; i++) {
        const [x, y] = line[i - 1],
          dx = line[i][0] - x,
          dy = line[i][1] - y,
          n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 12));
        for (let j = 0; j < n; j++) {
          const p = [x + (dx * j) / n, y + (dy * j) / n];
          if (visible(p, 20)) reserved.push(rect(...p, 8, 8));
        }
      }
    }
  if (overviewRoute && !comparing) {
    const a = transform(overviewRoute.projected);
    let previous = 0,
      until = 48;
    for (let i = 1; i < a.length; i++) {
      const [x0, y0] = a[i - 1],
        [x1, y1] = a[i],
        dx = x1 - x0,
        dy = y1 - y0,
        d = Math.hypot(dx, dy);
      if (!d) continue;
      for (let j = 0; j < d; j += 12) {
        const x = x0 + (dx * j) / d,
          y = y0 + (dy * j) / d;
        if (visible([x, y], 20)) reserved.push(rect(x, y, 8, 8));
      }
      while (until <= previous + d) {
        const f = (until - previous) / d;
        const x = x0 + f * dx,
          y = y0 + f * dy,
          offset = overviewRoute.cum[i - 1] + f * (overviewRoute.cum[i] - overviewRoute.cum[i - 1]);
        if (visible([x, y], pad) && (!activeTraveller || offset > covered + 12) && previous + d > 10) {
          arrows.save();
          arrows.translate(x, y);
          arrows.rotate(Math.atan2(dy, dx));
          arrows.beginPath();
          arrows.moveTo(-3, -2.6);
          arrows.lineTo(0.7, 0);
          arrows.lineTo(-3, 2.6);
          arrows.lineWidth = 2;
          arrows.strokeStyle = 'white';
          arrows.stroke();
          arrows.restore();
        }
        until += 78;
      }
      previous += d;
    }
  }
  for (const [key, p] of Object.entries(stops)) {
    if (!p) continue;
    const [x, y] = xy(project(position(p))),
      end = key === 'end';
    taken.push(rect(x, y - (end ? 18 : 0), 15, end ? 22 : 14));
    if (!visible([x, y], 10) || activeTraveller) continue;
    const tag = document.createElement('span');
    tag.className = 'marker-label';
    tag.textContent = p.name;
    tag.onclick = () => showPlace(p);
    ctx.font = '680 ' + (isMobile() ? 11 : 12) + 'px Inter, sans-serif';
    const width = Math.min(isMobile() ? 145 : 198, Math.ceil(ctx.measureText(p.name).width + 21));
    const left = [x - width - 20, y - (end ? 38 : 15)],
      right = [x + 19, y - (end ? 38 : 15)];
    const cx = Math.max(8, Math.min(w - width - 10, x - width / 2));
    const choices = [
      ...(x < w / 2 ? [left, right] : [right, left]),
      [cx, y - (end ? 75 : 50)],
      [cx, y + 20],
      [Math.min(w - width - 9, x + 13), y + 14],
      [Math.max(9, x - width - 15), y - (end ? 78 : 50)],
      [Math.max(9, x - width - 16), y + 18],
    ];
    for (const [lx, ly] of choices) {
      const b = [lx - 3, ly - 3, lx + width + 3, ly + 32];
      if (!inside(b) || !free(b)) continue;
      addLabel(tag, lx, ly, tags);
      taken.push(b);
      break;
    }
  }
  if (simple && $('landmarks').checked) {
    const [x, y] = xy(project([21.02888, 105.85237]));
    if (z >= 15 && visible([x, y]) && free(rect(x, y, 13, 30))) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-1.36);
      ctx.font = 'italic 560 ' + (z >= 16.5 ? 14 : z < 16 ? 10.5 : 12) + 'px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#226996';
      ctx.fillText('Hồ Hoàn Kiếm', 0, 0);
      ctx.restore();
      taken.push(rect(x, y, 16, z < 16 ? 36 : 44));
    }
    const [rx, ry] = xy(project([21.03185, 105.86255]));
    if (visible([rx, ry]) && free(rect(rx, ry, 30, 44))) {
      ctx.save();
      ctx.translate(rx, ry);
      ctx.rotate(-1.05);
      ctx.font = 'italic 530 15px Inter';
      ctx.fillStyle = '#588fab';
      ctx.fillText('Sông Hồng', -43, 0);
      ctx.restore();
      taken.push(rect(rx, ry, 33, 50));
    }
    for (const place of places) {
      if (
        place.icon === 'waves' ||
        z < (place.minZoom || 14) ||
        Object.values(stops).some((s) => s?.point_id === place.point_id)
      )
        continue;
      const [x, y] = xy(project(place.site));
      if (!inside(rect(x, y, 10, 10)) || !free(rect(x, y, 13, 13))) continue;
      const color = { store: '#c37726', 'train-front': '#3573a8' }[place.icon] || '#8058b5';
      const name = place.short || place.name;
      ctx.font = '620 12px Inter, sans-serif';
      const width = ctx.measureText(name).width + 5;
      const tag = document.createElement('span');
      tag.className = 'poi';
      tag.style.setProperty('--poi', color);
      tag.style.color = color;
      const choices = [
        [16, -10],
        [-16 - width, -10],
        [-width / 2, 14],
        [-width / 2, -33],
      ];
      let label;
      for (const [dx, dy] of choices) {
        const box = [x + dx - 2, y + dy - 2, x + dx + width + 2, y + dy + 21];
        if (!inside(box) || !free(box)) continue;
        label = [dx, dy];
        taken.push(box);
        break;
      }
      if (!label && z < 16) continue;
      tag.innerHTML = '<span class="poi-icon">' + svg(place.icon) + '</span>';
      if (label) {
        const txt = document.createElement('span');
        txt.textContent = name;
        txt.style.cssText =
          'position:absolute;left:' + (label[0] + 11.5) + 'px;top:' + (label[1] + 12.5) + 'px';
        tag.appendChild(txt);
      }
      tag.title = place.name;
      tag.onclick = () => showPlace(place);
      taken.push(rect(x, y, 14, 14));
      addLabel(tag, x - 11.5, y - 11.5, labels);
    }
  }
  if (simple && $('streets').checked) {
    if (overviewRoute && !comparing) drawRouteNames(ctx, overviewRoute, xy, z, free, taken, inside);
    drawStreets(ctx, roads, free, taken, z, w, h);
  }
}
function drawRouteNames(ctx, route, xy, z, free, taken, inside) {
  if (z < 15.5) return;
  const choices = route.instructions
    .slice(0, -1)
    .filter((step) => step.road)
    .sort((a, b) => b.distance_m - a.distance_m);
  let count = 0;
  for (const step of choices) {
    if (count >= 4) break;
    const mid = step.at + step.distance_m / 2;
    const name = step.road.replace(/^(Phố|Đường) /, '');
    ctx.font = '580 ' + (z > 16 ? 12 : 11) + 'px Inter, sans-serif';
    const width = ctx.measureText(name).width + 5;
    const ratio = (2 ** z * 256) / 37400000;
    if (step.distance_m * ratio < width + 18) continue;
    const [x, y] = xy(project(sampleAt(route, mid).point));
    const [a, b] = xy(project(sampleAt(route, mid - width / ratio / 2).point));
    const [c, d] = xy(project(sampleAt(route, mid + width / ratio / 2).point));
    if (Math.hypot(c - a, d - b) < width * 0.94) continue;
    let angle = Math.atan2(d - b, c - a);
    if (Math.abs(angle) > Math.PI / 2) angle += Math.PI;
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    for (const side of [1, -1]) {
      const lx = x - side * 18 * sin,
        ly = y + side * 18 * cos;
      const box = [
        lx - Math.abs((width * cos) / 2) - 7,
        ly - Math.abs((width * sin) / 2) - 8,
        lx + Math.abs((width * cos) / 2) + 7,
        ly + Math.abs((width * sin) / 2) + 8,
      ];
      if (!inside(box) || !free(box, false)) continue;
      let blocked = false;
      for (let t = -width / 2; t <= width / 2; t += 6) {
        const xx = lx + cos * t,
          yy = ly + sin * t;
        if (!free([xx - 5, yy - 5, xx + 5, yy + 5])) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(angle);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'white';
      ctx.strokeText(name, 0, 0);
      ctx.fillStyle = '#355994';
      ctx.fillText(name, 0, 0);
      ctx.restore();
      taken.push(box);
      count++;
      break;
    }
  }
}
function drawStreets(ctx, roads, free, taken, z, w, h) {
  const used = new Set();
  ctx.lineCap = 'round';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  roads.sort((a, b) => b.tier - a.tier || b.span - a.span);
  for (const { name, tier, span, pts } of roads) {
    if (!name || used.has(name) || (!tier && z < 17.5) || span < 43) continue;
    const label = name.replace(/^(Phố|Đường) /, '');
    const font = Math.min(14, Math.max(10, 11 + (z - 16) * 0.9 + (tier === 2 ? 1 : 0)));
    ctx.font = (tier === 2 ? 560 : 500) + ' ' + font + 'px Inter, sans-serif';
    const length = ctx.measureText(label).width;
    if (span < length + 6) continue;
    const lengths = [0];
    for (let i = 1; i < pts.length; i++)
      lengths.push(lengths.at(-1) + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    function along(d) {
      let i = 1;
      while (i < lengths.length - 1 && lengths[i] < d) i++;
      const t = (d - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
      return pts[i].map((n, k) => n * t + (1 - t) * pts[i - 1][k]);
    }
    const mid = lengths.at(-1) * 0.5;
    for (let i = 0; i < 2 + mid / 12; i++) {
      const d = mid + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 24;
      if (d < length * 0.5 + 3 || 2 * mid - d < length * 0.5 + 3) continue;
      const [x, y] = along(d);
      if (x < -40 || y < -40 || x > w + 40 || y > h + 40) continue;
      const a = along(d - length * 0.5),
        b = along(d + length * 0.5),
        dx = b[0] - a[0],
        dy = b[1] - a[1];
      if (
        Math.hypot(dx, dy) < length * 0.97 ||
        Math.hypot((a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - y) > 4
      )
        continue;
      const gap = z < 15.75 ? 15 : z < 16.75 ? 9 : 5;
      const box = [
        x - Math.abs(dx) / 2 - gap,
        y - Math.abs(dy) / 2 - gap - 4,
        x + Math.abs(dx) / 2 + gap,
        y + Math.abs(dy) / 2 + gap + 4,
      ];
      if (!free(box) || box[0] < -5 || box[1] < -5 || box[2] > w + 5 || box[3] > h + 5) continue;
      let angle = Math.atan2(dy, dx);
      if (angle > Math.PI / 2 || angle < -Math.PI / 2) angle += Math.PI;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.lineWidth = 3;
      ctx.strokeStyle = tier === 2 ? '#fff8e6' : '#fffffff5';
      ctx.strokeText(label, 0, 0);
      ctx.fillStyle = tier === 2 ? '#646354' : '#6a7380';
      ctx.fillText(label, 0, 0);
      ctx.restore();
      used.add(name);
      taken.push(box);
      break;
    }
  }
}
function setPins() {
  pins.clearLayers();
  for (const [key, point] of Object.entries(stops)) {
    if (!point) continue;
    const end = key === 'end';
    const icon = L.divIcon({
      className: 'endpoint-pin',
      iconSize: end ? [32, 40] : [21, 21],
      iconAnchor: end ? [16, 39] : [10.5, 10.5],
      html: end
        ? '<svg class="map-pin-icon" viewBox="0 0 32 40"><path fill="#ef4549" stroke="white" stroke-width="2" d="M16 39S1.5 26.5 1.5 16a14.5 14.5 0 1 1 29 0C30.5 26.5 16 39 16 39Z"/><circle cx="16" cy="16" r="5.5" fill="white"/></svg>'
        : '<span class="start-dot"></span>',
    });
    L.marker(position(point), { icon, title: point.name, zIndexOffset: 300 })
      .addTo(pins)
      .on('click', () => showPlace(point));
  }
  renderAtlas();
}
function showNumbers() {
  numbers.clearLayers();
  if (!overviewRoute || comparing || activeTraveller || !$('numbered').checked) return;
  overviewRoute.instructions.slice(1, -1).forEach((step, i) => {
    const icon = L.divIcon({ className: 'turn-no', html: String(step.step), iconSize: [22, 22] });
    L.marker(step.coordinates, { icon, title: step.text })
      .addTo(numbers)
      .on('click', () => goTo(i + 1));
  });
}
function fitArea() {
  if (activeTraveller) setFollow(false);
  const routes = comparing || [overviewRoute].filter(Boolean);
  const coords = routes.length
    ? routes.flatMap((r) => r.coordinates)
    : Object.values(stops).filter(Boolean).map(position);
  if (coords.length === 1) {
    map.setView(coords[0], 16.5);
    return;
  }
  const mobile = map.getSize().y < 520;
  const top = activeTraveller ? 100 : mobile ? (coords.length ? 84 : 68) : 118;
  const bottom = activeTraveller ? 165 : mobile ? (coords.length ? 52 : 73) : 78;
  map.fitBounds(coords.length ? L.latLngBounds(coords) : bounds, {
    paddingTopLeft: [isMobile() ? 30 : 65, top],
    paddingBottomRight: [isMobile() ? 54 : 80, bottom],
    maxZoom: coords.length ? 17.75 : 15.5,
    animate: false,
  });
}
function tracks(route, group = null) {
  paths.clearLayers();
  focusIndex = -1;
  map.closePopup();
  overviewRoute = route;
  comparing = group;
  const poly = (line, style) =>
    L.polyline(line, { smoothFactor: 0, interactive: false, ...style }).addTo(paths);
  if (group) {
    for (const r of group) poly(r.coordinates, { weight: 14, color: '#fff', opacity: 0.88 });
    const style = { BFS: [11, null], DIJKSTRA: [9, '13 8'], ASTAR: [6, '8 6'], GREEDY: [4, '3 8'] };
    for (const r of group) {
      const [weight, dashArray] = style[r.algorithm];
      poly(r.coordinates, { color: colors[r.algorithm], weight, dashArray });
    }
  } else if (route) {
    poly(route.coordinates, { weight: 12, color: '#fff', opacity: 0.95 });
    poly(route.coordinates, { weight: 9, color: '#1744bf' });
    poly(route.coordinates, { weight: 6, color: '#317bff' });
  }
  showNumbers();
  renderAtlas();
}
function setBase(online) {
  simple = !online;
  $('landmarks').disabled = $('streets').disabled = online;
  if (online) detailed.addTo(map);
  else detailed.remove();
  renderAtlas();
}
detailed.on('tileerror', () => {
  if (simple) return;
  document.querySelector('input[value="simple"]').checked = true;
  setBase(false);
  toast('Không tải được nền trực tuyến. Đã chuyển về nền tối giản.');
});
$('layerButton').onclick = () => layersOpen($('settings').hidden);
function layersOpen(open) {
  $('settings').hidden = !open;
  $('layerButton').setAttribute('aria-expanded', open);
}
$('settings').onchange = (e) => {
  if (e.target.name === 'base') setBase(e.target.value === 'osm');
  else if (e.target.id === 'numbered') showNumbers();
  else renderAtlas();
};
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.layers')) layersOpen(false);
});
$('zoomIn').onclick = () => map.zoomIn();
$('zoomOut').onclick = () => map.zoomOut();
$('fit').onclick = fitArea;
new ResizeObserver(() => map.invalidateSize({ pan: false })).observe($('map'));
