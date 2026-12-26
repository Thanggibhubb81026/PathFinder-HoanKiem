'use strict';
let selectedRoute = null;
let routes = [],
  alternatives = [],
  searchItems = [],
  pickMode = null,
  loading = false,
  ready = false,
  sample = false;
let requestId = 0,
  searchTerm = '',
  pendingSnap = false,
  toastTimer,
  controller;
const fieldNames = ['start', 'end', 'search'];
const normalize = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const streetName = (p) => p.roads.join(' – ') || 'Đường chưa có tên';
const pointName = (p) => p.roads.join(' – ') || p.point_id;
function toast(text) {
  clearTimeout(toastTimer);
  $('toast').textContent = text;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => ($('toast').hidden = true), 3400);
}
function catalog(records) {
  points = records.points.map((p) => ({ ...p, name: pointName(p), icon: 'map-pin' }));
  places = records.landmarks.map((p) => {
    const site = position(p);
    const target = p.access || site;
    const nearest = points.reduce((a, b) =>
      map.distance(target, position(a)) < map.distance(target, position(b)) ? a : b,
    );
    return {
      ...nearest,
      name: p.name,
      site,
      access: p.access,
      alias: p.alias,
      short: p.short,
      icon: p.icon,
      minZoom: p.minZoom,
      offset: Math.round(map.distance(target, position(nearest))),
    };
  });
  searchItems = [...places, ...points].map((p) => ({
    ...p,
    terms: normalize([p.name, p.alias, p.point_id, ...p.roads].join(' ')),
  }));
}
function suggestions(q) {
  const key = normalize(q);
  if (!key) return searchItems;
  const tokens = key.split(' ');
  const matches = searchItems.filter((p) => tokens.every((t) => p.terms.includes(t)));
  function weight(p) {
    if (p.point_id.toLowerCase() === key) return p.site ? 1 : 0;
    if (normalize(p.name) === key) return p.site ? 1 : 2;
    if (p.site && normalize(p.name + ' ' + p.alias).includes(key)) return 3;
    if (normalize(p.name).startsWith(key)) return 4;
    return p.site ? 9 : 5;
  }
  return matches.sort((a, b) => weight(a) - weight(b));
}
function showPlace(p) {
  if (activeTraveller) return;
  if (pickMode) {
    choose(pickMode, p);
    return;
  }
  const element = document.createElement('div');
  element.innerHTML =
    '<b>' +
    escapeText(p.name) +
    '</b><small>' +
    escapeText(p.point_id) +
    (p.site ? ' · ' + escapeText(streetName(p)) : '') +
    (p.offset ? ' · cách ' + (p.access ? 'bờ bắc' : 'mốc') + ' ' + p.offset + ' m' : '') +
    '</small>' +
    '<div class="flex"><button>Từ đây</button><button>Đến đây</button></div>';
  const buttons = element.querySelectorAll('button');
  buttons[0].onclick = () => choose('start', p);
  buttons[1].onclick = () => choose('end', p);
  L.popup({ offset: [0, -12], autoPanPaddingTopLeft: [16, 77], autoPanPaddingBottomRight: [16, 40] })
    .setLatLng(p.site || position(p))
    .setContent(element)
    .openOn(map);
}
function restoreInput(key) {
  const p = stops[key];
  $(key + 'Text').value = key === 'search' ? searchTerm : p?.name || '';
  $(key + 'Clear').disabled = !$(key + 'Text').value;
  if (key !== 'search') {
    $(key + 'Meta').textContent = p ? ' · ' + p.point_id : '';
    $(key + 'Text').title = p ? streetName(p) + ' · ' + p.point_id : '';
  }
}
function closeLists() {
  for (const key of fieldNames) {
    const box = $(key + 'Options');
    if (!box.hidden) {
      box.hidden = true;
      box.replaceChildren();
      $(key + 'Text').setAttribute('aria-expanded', false);
      $(key + 'Text').removeAttribute('aria-activedescendant');
      restoreInput(key);
    }
  }
}
function wireLookup(key) {
  const field = $(key + 'Text'),
    box = $(key + 'Options'),
    wrapper = $(key + 'Field');
  let selected = 0,
    rows = [],
    limit = 0;
  function accept(p) {
    closeLists();
    field.blur();
    if (!p) return;
    if (key === 'search') {
      searchTerm = p.name;
      restoreInput('search');
      map.setView(p.site || position(p), 17, { animate: false });
      showPlace(p);
    } else choose(key, p);
  }
  function highlight() {
    box.querySelector('[aria-selected=true]')?.setAttribute('aria-selected', false);
    const el = box.children[selected];
    if (!el || !rows.length) return;
    el.setAttribute('aria-selected', true);
    field.setAttribute('aria-activedescendant', el.id);
    if (el.offsetTop < box.scrollTop) box.scrollTop = el.offsetTop;
    if (el.offsetTop + el.clientHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = el.offsetTop + el.clientHeight - box.clientHeight;
  }
  function append() {
    const bottom = Math.min(limit + 32, rows.length);
    for (; limit < bottom; limit++) {
      const p = rows[limit],
        el = document.createElement('div');
      el.id = key + '-row-' + limit;
      el.className = 'option';
      el.setAttribute('role', 'option');
      const desc = p.site
        ? 'Gần ' + streetName(p) + ' · ' + p.point_id
        : p.point_id + ' · ' + p.lat.toFixed(5) + ', ' + p.lon.toFixed(5);
      el.innerHTML =
        svg(p.icon) + '<span>' + escapeText(p.name) + '<small>' + escapeText(desc) + '</small></span>';
      el.onmousedown = (e) => e.preventDefault();
      el.onclick = () => accept(p);
      box.appendChild(el);
    }
  }
  function display(q) {
    if (!ready) return;
    selected = 0;
    limit = 0;
    rows = suggestions(q);
    box.replaceChildren();
    box.hidden = false;
    field.setAttribute('aria-expanded', true);
    if (!rows.length) box.innerHTML = '<p>Không có kết quả. Thử tên phố, địa danh khác hoặc mã HK.</p>';
    append();
    box.scrollTop = 0;
    highlight();
    $(key + 'Clear').disabled = !field.value && !stops[key];
  }
  box.onscroll = () => {
    if (box.scrollTop + box.clientHeight >= box.scrollHeight - 20 && limit < rows.length) append();
  };
  field.onfocus = () => {
    closeLists();
    field.select();
    display('');
  };
  field.onclick = () => {
    if (box.hidden) display('');
  };
  field.oninput = () => display(field.value);
  field.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      closeLists();
      field.blur();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (rows.length && !box.hidden) accept(rows[selected]);
      else if (box.hidden && key !== 'search') findRoute();
      return;
    }
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      if (box.hidden) display(field.value);
      selected = Math.max(0, Math.min(rows.length - 1, selected + (e.key === 'ArrowUp' ? -1 : 1)));
      if (selected >= limit) append();
      highlight();
    }
  };
  field.addEventListener('blur', () =>
    setTimeout(() => {
      if (!wrapper.contains(document.activeElement) && !box.hidden) closeLists();
    }, 180),
  );
  $(key + 'Clear').onclick = () => {
    closeLists();
    map.closePopup();
    if (key === 'search') {
      searchTerm = '';
      restoreInput('search');
    } else {
      invalidate();
      stops[key] = null;
      setMode(key);
      refresh();
    }
  };
}
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.lookup')) closeLists();
});
fieldNames.forEach(wireLookup);
function setMode(mode) {
  pickMode = mode;
  for (const key of ['start', 'end']) $(key + 'Field').classList.toggle('target', mode === key);
  $('map').classList.toggle('picking', Boolean(mode));
  $('mapHint').hidden = !mode;
  $('mapHint').textContent =
    mode === 'start' ? 'Chọn điểm đi trên bản đồ' : 'Chọn điểm đến trên bản đồ';
}
function updateButtons() {
  $('findRoute').disabled = !ready || loading || pendingSnap || !stops.start || !stops.end;
  $('findRoute').classList.toggle('busy', loading);
  $('findRoute').innerHTML =
    svg(loading ? 'loader-circle' : 'route') + (loading ? 'Đang tính tuyến…' : 'Tìm đường');
  $('swap').disabled = !stops.start && !stops.end;
}
function refresh() {
  for (const key of fieldNames) restoreInput(key);
  setPins();
  updateButtons();
  const complete = stops.start && stops.end;
  $('prompt').textContent = loading
    ? 'Đang tìm đường…'
    : complete
      ? 'Đã chọn hai điểm'
      : 'Chọn ' + (!stops.start ? 'điểm đi' : 'điểm đến');
  $('hint').textContent = loading
    ? 'Đang so sánh các thuật toán và tìm đường thay thế.'
    : complete
      ? 'Nhấn Tìm đường để tính và xem lộ trình.'
      : 'Nhập tên phố, địa danh hoặc mã HK. Bạn cũng có thể nhấn trực tiếp trên bản đồ.';
  $('examples').hidden = loading || !ready;
  $('footnote').textContent = sample
    ? 'Tuyến mẫu · Chọn Đặt lại để bắt đầu hành trình mới'
    : routes.length
      ? 'Thời gian ước tính ở tốc độ 25 km/h'
      : 'Ranh giới Hoàn Kiếm trước 01/07/2025';
}
function invalidate() {
  requestId++;
  controller?.abort();
  controller = null;
  pendingSnap = false;
  loading = false;
  sample = false;
  stopJourney(false);
  tracks(null);
  selectedRoute = null;
  routes = [];
  alternatives = [];
  $('results').hidden = true;
  $('welcome').hidden = false;
  $('toast').hidden = true;
  map.closePopup();
  closeLists();
  $('sideScroll').scrollTop = 0;
}
function choose(key, p) {
  if (!ready) return;
  if (stops[key === 'start' ? 'end' : 'start']?.point_id === p.point_id) {
    toast('Hai vị trí cùng quy về ' + p.point_id + '. Hãy chọn điểm khác.');
    return;
  }
  invalidate();
  stops[key] = p;
  setMode(!stops.start ? 'start' : !stops.end ? 'end' : null);
  refresh();
  if (stops.start && stops.end) fitArea();
  else map.panInside(position(p), { padding: [55, 80] });
  if (p.site)
    toast(
      p.access
        ? 'Đã chọn ' + p.point_id + ' ở bờ bắc Hồ Hoàn Kiếm.'
        : p.point_id + ' · ' + streetName(p) + ' · cách địa danh khoảng ' + p.offset + ' m',
    );
}
for (const key of ['start', 'end']) {
  $('choose' + key[0].toUpperCase() + key.slice(1)).onclick = () => {
    if (!ready) return;
    if (pendingSnap) {
      requestId++;
      pendingSnap = false;
      updateButtons();
    }
    if (loading) {
      invalidate();
      refresh();
    }
    closeLists();
    stopJourney();
    map.closePopup();
    setMode(pickMode === key ? null : key);
  };
}
map.on('click', async (e) => {
  if (!ready || pendingSnap || activeTraveller || loading) return;
  const token = requestId;
  const mode = pickMode;
  pendingSnap = true;
  updateButtons();
  try {
    const result = await query('/api/snap', { coordinates: [e.latlng.lat, e.latlng.lng] });
    if (token !== requestId) return;
    const p = points.find((x) => x.point_id === result.point_id);
    if (mode) {
      choose(mode, p);
      const offset = map.distance(e.latlng, position(p));
      if (offset > 40 && stops[mode] === p)
        toast(
          'Điểm hợp lệ gần nhất là ' + p.point_id + ', cách vị trí chọn ' + lengthText(offset) + '.',
        );
    } else showPlace(p);
  } catch (err) {
    if (token === requestId) toast(err.message);
  } finally {
    if (token === requestId) {
      pendingSnap = false;
      updateButtons();
    }
  }
});
$('swap').onclick = () => {
  const reroute = Boolean(routes.length || loading);
  invalidate();
  [stops.start, stops.end] = [stops.end, stops.start];
  setMode(!stops.start ? 'start' : !stops.end ? 'end' : null);
  refresh();
  if (reroute) findRoute();
  else fitArea();
};
$('reset').onclick = () => {
  if (!ready) {
    location.reload();
    return;
  }
  invalidate();
  searchTerm = '';
  stops.start = stops.end = null;
  setMode('start');
  refresh();
  fitArea();
};
function via(route) {
  const road = route.instructions.filter((s) => s.road).sort((a, b) => b.distance_m - a.distance_m)[0];
  return road ? 'Qua ' + road.road : 'Theo tuyến đã chọn';
}
function showDirections(route) {
  $('duration').textContent = timeText(route.duration_min);
  $('distance').textContent = lengthText(route.length);
  $('via').textContent = via(route) + ' · ước tính ở 25 km/h';
  const select = $('algorithm');
  select.replaceChildren();
  for (const r of [...routes, ...alternatives])
    select.add(new Option(routeName(r), routeName(r), false, r === route));
  select.style.width = Math.max(58, routeName(route).length * 8 + 38) + 'px';
  const ol = $('directionsList');
  ol.replaceChildren();
  $('stepCount').textContent = route.instructions.length + ' bước';
  route.instructions.forEach((step, i) => {
    const li = document.createElement('li'),
      btn = document.createElement('button');
    const end = step.action === 'Đến nơi';
    const label = end ? stops.end.name : step.road || 'Đường chưa có tên';
    const action = end ? 'Đến nơi' : step.action === 'Bắt đầu' ? 'Xuất phát' : step.action;
    btn.className = 'step';
    btn.title = 'Bước ' + (i + 1) + ' · ' + step.text;
    btn.innerHTML =
      '<span class="glyph">' +
      svg(actionIcon[step.action]) +
      '</span><span class="step-title">' +
      escapeText(label) +
      '<small>' +
      action +
      '</small></span><span class="metres">' +
      (end ? '' : lengthText(step.distance_m)) +
      '</span>';
    btn.onclick = () => goTo(i);
    li.appendChild(btn);
    ol.appendChild(li);
  });
  const lines = ['start', 'end'].map((key) => {
    const p = stops[key];
    return (
      '<strong>' +
      (key === 'start' ? 'Từ ' : 'Đến ') +
      p.point_id +
      '</strong> · ' +
      escapeText(streetName(p)) +
      (p.site
        ? ' (cách ' + (p.access ? 'mốc bờ bắc' : escapeText(p.name)) + ' khoảng ' + p.offset + ' m)'
        : '')
    );
  });
  $('snapNote').innerHTML =
    lines.join('<br>') + '<hr>Chỉ dẫn rẽ được ước tính từ dữ liệu đường phố, dùng cho mô phỏng.';
}
function currentView(view) {
  for (const b of document.querySelectorAll('#tabs button')) {
    b.setAttribute('aria-pressed', b.dataset.view === view);
    $(b.dataset.view).hidden = b.dataset.view !== view;
  }
}
function selectRoute(route, fit = true) {
  stopJourney(false);
  selectedRoute = route;
  currentView('directions');
  tracks(route);
  showDirections(route);
  if (fit) fitArea();
}
function viewResults(view) {
  const route = selectedRoute;
  stopJourney(false);
  currentView(view);
  tracks(route, view === 'compare' ? routes : null);
  if (view === 'directions') showDirections(route);
  else {
    const node = $(view === 'compare' ? 'algorithms' : 'routeList');
    node.replaceChildren();
    if (view === 'compare') {
      const groups = new Map();
      for (const r of routes) {
        const key = JSON.stringify(r.coordinates);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(routeName(r));
      }
      const ties = [...groups.values()]
        .filter((g) => g.length > 1)
        .map((g) => g.join(' và ') + ' trùng tuyến.');
      $('same').textContent =
        (ties.join(' ') || 'Bốn thuật toán cho bốn tuyến khác nhau.') +
        ' Chọn một thuật toán để xem riêng.';
    } else if (!alternatives.length) {
      node.textContent = 'Không tìm thấy tuyến thay thế khác trong tập kết quả Yen.';
    }
    for (const r of view === 'compare' ? routes : alternatives) {
      const b = document.createElement('button');
      b.className = 'choice' + (r === route ? ' active' : '');
      const mark =
        r.algorithm === 'YEN' ? svg('split') : '<i style="background:' + colors[r.algorithm] + '"></i>';
      b.innerHTML =
        mark +
        '<span><b>' +
        routeName(r) +
        '</b><small>' +
        escapeText(via(r)) +
        '</small></span>' +
        '<strong>' +
        lengthText(r.length) +
        '<small>' +
        timeText(r.duration_min) +
        '</small></strong>';
      b.onclick = () => selectRoute(r);
      if (view === 'options') {
        const preview = () => {
          if ($(view).hidden) return;
          tracks(r);
        };
        const restore = () => {
          if (!$(view).hidden && routes.length) tracks(route);
        };
        b.onmouseenter = preview;
        b.onmouseleave = restore;
        b.onfocus = preview;
        b.onblur = restore;
      }
      node.appendChild(b);
    }
  }
  fitArea();
}
$('algorithm').onchange = (e) =>
  selectRoute([...routes, ...alternatives].find((r) => routeName(r) === e.target.value));
document
  .querySelectorAll('#tabs button')
  .forEach((b) => (b.onclick = () => viewResults(b.dataset.view)));
async function findRoute(isSample = false) {
  if (!ready || !stops.start || !stops.end || loading || pendingSnap) return;
  const desired = selectedRoute?.algorithm;
  invalidate();
  const id = requestId;
  controller = new AbortController();
  setMode(null);
  loading = true;
  sample = isSample;
  refresh();
  try {
    const data = await query(
      '/api/route',
      { start_id: stops.start.point_id, end_id: stops.end.point_id },
      controller.signal,
    );
    if (id !== requestId) return;
    routes = data.routes.map(prepareRoute);
    alternatives = data.alternative_routes.map(prepareRoute);
    $('count').textContent = alternatives.length;
    $('welcome').hidden = true;
    $('results').hidden = false;
    selectRoute(
      routes.find((r) => r.algorithm === desired) ||
        routes.find((r) => r.algorithm === 'ASTAR') ||
        routes[0],
    );
  } catch (err) {
    if (id === requestId) {
      sample = false;
      toast(err.message || 'Lỗi kết nối máy chủ.');
    }
  } finally {
    if (id === requestId) {
      loading = false;
      refresh();
    }
  }
}
$('planner').onsubmit = (e) => {
  e.preventDefault();
  findRoute();
};
function chooseTrip(i, j, initial = false) {
  invalidate();
  stops.start = places[i];
  stops.end = places[j];
  refresh();
  findRoute(initial);
}
function dialog(isTable) {
  $('dialogTitle').textContent = isTable ? 'Kết quả 4 thuật toán' : 'Sử dụng PathFinder AI';
  $('guide').hidden = isTable;
  $('metrics').hidden = !isTable;
  $('modal').classList.toggle('metrics', isTable);
  if (isTable) {
    const lines = routes.map(
      (r) =>
        '<tr class="' +
        (r.excess_distance_percent === 0 ? 'best' : '') +
        '">' +
        [
          routeName(r),
          r.distance_km.toFixed(3),
          r.duration_min.toFixed(2),
          r.node_count,
          r.nodes,
          r.execution_ms.toFixed(3),
          r.excess_distance_percent.toFixed(2) + '%',
        ]
          .map((x) => '<td>' + String(x).replace('.', ',') + '</td>')
          .join('') +
        '</tr>',
    );
    $('metrics').innerHTML =
      '<p>' +
      escapeText(stops.start.name) +
      ' → ' +
      escapeText(stops.end.name) +
      '</p>' +
      '<div class="table-wrap"><table><thead><tr><th>Thuật toán</th><th>Độ dài<br>(km)</th><th>Ước tính<br>(phút)</th><th>Nút trên<br>tuyến</th><th>Nút mở<br>rộng</th><th>Thực thi<br>(ms)</th><th>So với<br>Dijkstra</th></tr></thead><tbody>' +
      lines.join('') +
      '</tbody></table></div><p>Độ dài tính theo trọng số cạnh. Tốc độ giả định 25 km/h. Thời gian thực thi chỉ đo thuật toán trong lượt chạy này. Chênh lệch chiều dài được tính so với Dijkstra trước khi làm tròn.</p>';
  }
  $('modal').showModal();
}
$('showMetrics').onclick = () => dialog(true);
$('help').onclick = () => {
  if (activeTraveller) controlState(false);
  dialog(false);
};
$('closeModal').onclick = () => $('modal').close();
$('modal').onclick = (e) => {
  if (e.target === $('modal')) $('modal').close();
};
async function init() {
  updateButtons();
  fieldNames.forEach(restoreInput);
  try {
    const [records, data, area, landmarks] = await Promise.all([
      query('/api/points'),
      query('/api/map'),
      query('/static/geo/hoankiem.geojson'),
      query('/static/geo/landmarks.json'),
    ]);
    catalog({ ...records, landmarks });
    initMapData(data, area);
    ready = true;
    for (const [a, b] of [
      [0, 1],
      [2, 0],
      [4, 5],
      [6, 3],
    ]) {
      const button = document.createElement('button');
      button.className = 'choice';
      button.innerHTML =
        svg('route') +
        '<span>' +
        escapeText(places[a].name) +
        ' → ' +
        escapeText(places[b].name) +
        '</span>' +
        svg('chevron-right');
      button.onclick = () => chooseTrip(a, b);
      $('trips').appendChild(button);
    }
    chooseTrip(0, 1, true);
  } catch (error) {
    console.error(error);
    $('prompt').textContent = 'Không thể tải dữ liệu';
    $('hint').textContent =
      'Kiểm tra cửa sổ chạy PathFinder rồi nhấn Đặt lại để thử lại. ' + error.message;
  }
}
init();
