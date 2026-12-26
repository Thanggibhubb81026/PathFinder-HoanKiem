'use strict';
// Positions are interpolated by distance along the actual polyline, not by node count.
const actionIcon = {
  'Bắt đầu': 'circle-dot',
  'Rẽ trái': 'corner-up-left',
  'Rẽ phải': 'corner-up-right',
  'Quay đầu': 'undo-2',
  'Đi thẳng': 'arrow-up',
  'Đến nơi': 'flag',
};
function prepareRoute(route) {
  const a = route.coordinates;
  route.projected = pt(a);
  route.cum = [0];
  for (let i = 1; i < a.length; i++) route.cum.push(route.cum.at(-1) + map.distance(a[i - 1], a[i]));
  route.length = route.cum.at(-1);
  for (const step of route.instructions) step.at = route.cum[step.coord_index];
  return route;
}
function sampleAt(route, d) {
  const { cum, coordinates } = route;
  let lo = 0,
    hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const t = Math.min(1, Math.max(0, (d - cum[lo]) / (cum[hi] - cum[lo] || 1)));
  const point = coordinates[lo].map((x, i) => x + (coordinates[hi][i] - x) * t);
  return { point, index: lo };
}
const traveller = L.marker([0, 0], {
  keyboard: false,
  interactive: false,
  zIndexOffset: 2000,
  icon: L.divIcon({
    className: 'traveller',
    iconSize: [42, 42],
    html: '<div class="pointer-halo"></div><div class="moving-arrow"><svg viewBox="0 0 44 44"><path d="M22 3 39 39 22 32 5 39Z" fill="#1258ee" stroke="white" stroke-width="3.5" stroke-linejoin="round"/><path d="M22 9v21l13 5Z" fill="#0943c3"/></svg></div>',
  }),
});
map.createPane('pastRoute').style.zIndex = 460;
const grey = L.polyline([], {
  pane: 'pastRoute',
  weight: 9,
  color: '#8295b4',
  smoothFactor: 0,
  interactive: false,
});
const travelState = {
  follow: true,
  running: false,
  lastTick: 0,
  animation: 0,
  angle: null,
  scrollAt: -1,
};
function setFollow(flag, center = true) {
  travelState.follow = flag;
  $('follow').setAttribute('aria-pressed', flag);
  if (flag && center && activeTraveller) centerOn(traveller.getLatLng(), true);
}
function centerOn(point, force) {
  if (!force && performance.now() < (travelState.panningUntil || 0)) return;
  const size = map.getSize(),
    center = map.latLngToContainerPoint(point);
  const dy = size.y < 510 ? -14 : -23;
  const offset = center.subtract([size.x / 2, size.y / 2 + dy]);
  if (
    force ||
    Math.abs(offset.x) > size.x * 0.22 ||
    Math.abs(offset.y) > Math.max(24, (size.y - 240) * 0.22)
  ) {
    const target = map.unproject(map.project(point).subtract([0, dy]));
    travelState.panningUntil = force ? 0 : performance.now() + 345;
    map.panTo(target, { animate: !force, duration: 0.32 });
  }
}
function controlState(playing) {
  travelState.running = playing;
  cancelAnimationFrame(travelState.animation);
  const done = overviewRoute && covered >= overviewRoute.length;
  const title = playing ? 'Tạm dừng' : done ? 'Phát lại' : 'Tiếp tục';
  $('playPause').innerHTML = svg(playing ? 'pause' : done ? 'rotate-ccw' : 'play');
  $('playPause').classList.toggle('replay', Boolean(done));
  $('playPause').title = title;
  $('playPause').setAttribute('aria-label', title);
  if (playing) {
    travelState.lastTick = performance.now();
    travelState.animation = requestAnimationFrame(advance);
  }
}
function advance(now) {
  if (!activeTraveller || !travelState.running) return;
  const seconds = Math.max(0, Math.min((now - travelState.lastTick) / 1000, 0.15));
  travelState.lastTick = now;
  drawJourney(covered + (seconds * Number($('speed').value) * 25) / 3.6);
  if (covered >= overviewRoute.length) controlState(false);
  else travelState.animation = requestAnimationFrame(advance);
}
function syncStep(index) {
  const buttons = $('directionsList').querySelectorAll('button');
  for (const [i, btn] of buttons.entries()) {
    btn.classList.toggle('active', i === index);
    if (i === index) btn.setAttribute('aria-current', 'step');
    else btn.removeAttribute('aria-current');
  }
  const btn = buttons[index];
  if (!btn) return;
  const scroller = $('sideScroll');
  const rect = btn.getBoundingClientRect(),
    area = scroller.getBoundingClientRect();
  if (rect.bottom > area.bottom - 5 || rect.top < area.top + 5)
    scroller.scrollTop += rect.top - area.top - area.height * 0.36;
}
function drawJourney(distance, force = false) {
  const route = overviewRoute;
  covered = Math.max(0, Math.min(distance, route.length));
  const { point, index } = sampleAt(route, covered);
  const { instructions: steps, length } = route;
  const done = covered >= length;
  let i = steps.length - 1;
  while (i > 0 && steps[i].at > covered + 0.00001) i--;
  const upcoming = steps[Math.min(i + 1, steps.length - 1)];
  const remaining = length - covered;
  const from = sampleAt(route, done ? covered - 3 : Math.max(steps[i].at, covered - 3)).point,
    to = sampleAt(route, covered + 6).point;
  const angle =
    (Math.atan2((to[1] - from[1]) * Math.cos((point[0] * Math.PI) / 180), to[0] - from[0]) * 180) /
    Math.PI;
  const previous = travelState.angle ?? angle;
  const turn = ((((angle - previous + 180) % 360) + 360) % 360) - 180;
  travelState.angle = force ? angle : previous + turn * 0.38;
  traveller.setLatLng(point);
  traveller.getElement().querySelector('.moving-arrow').style.transform =
    'rotate(' + travelState.angle + 'deg)';
  grey.setLatLngs([...route.coordinates.slice(0, index + 1), point]);
  if (force || focusIndex !== i) {
    focusIndex = i;
    syncStep(i);
    $('nextIcon').innerHTML = svg(actionIcon[upcoming.action]);
    $('nextRoad').textContent =
      upcoming.action === 'Đến nơi' ? stops.end.name : upcoming.road || 'Đường chưa có tên';
    $('previous').disabled = i === 0;
    $('next').disabled = done;
  }
  $('nextAction').textContent = done
    ? 'Đã đến nơi'
    : lengthText(Math.max(1, Math.round(upcoming.at) - Math.round(covered))) + ' · ' + upcoming.action;
  $('remaining').textContent = done
    ? 'Hoàn thành'
    : 'Còn ' + lengthText(remaining) + ' · ' + timeText(remaining * 0.0024);
  $('travelled').textContent = lengthText(covered) + ' / ' + lengthText(length);
  $('seek').value = Math.round((covered / length) * 10000);
  $('seek').setAttribute('aria-valuetext', lengthText(covered) + ' trên ' + lengthText(length));
  if (travelState.follow) centerOn(point, force);
}
function startJourney(distance = 0, play = true) {
  if (!overviewRoute || comparing) return;
  if (!activeTraveller) {
    if (pickMode) setMode(null);
    closeLists();
    travelState.scrollAt = $('sideScroll').scrollTop;
    activeTraveller = true;
    document.body.classList.add('playing');
    $('player').hidden = false;
    $('simulate').innerHTML = svg('x') + 'Thoát mô phỏng';
    $('simulate').classList.add('active');
    map.closePopup();
    layersOpen(false);
    map.invalidateSize({ pan: false });
    numbers.clearLayers();
    travelState.angle = null;
    grey.addTo(map);
    traveller.addTo(map);
    map.setView(sampleAt(overviewRoute, distance).point, Math.max(17.25, map.getZoom()), {
      animate: false,
    });
  }
  setFollow(true, false);
  drawJourney(distance, true);
  renderAtlas();
  controlState(play);
}
function stopJourney(fit = true) {
  if (!activeTraveller) return;
  controlState(false);
  activeTraveller = false;
  covered = 0;
  focusIndex = -1;
  syncStep(-1);
  grey.remove();
  traveller.remove();
  $('player').hidden = true;
  document.body.classList.remove('playing');
  $('simulate').innerHTML = svg('play') + 'Mô phỏng hành trình';
  $('simulate').classList.remove('active');
  $('sideScroll').scrollTop = Math.max(0, travelState.scrollAt);
  map.stop();
  map.invalidateSize({ pan: false });
  if (fit) fitArea();
  renderAtlas();
  showNumbers();
}
function goTo(i) {
  if (!overviewRoute || comparing) return;
  const steps = overviewRoute.instructions;
  if (i < 0 || i >= steps.length) return;
  startJourney(steps[i].at, false);
}
function togglePlay() {
  if (!activeTraveller) return;
  if (covered >= overviewRoute.length) {
    startJourney(0, true);
    return;
  }
  controlState(!travelState.running);
}
$('simulate').onclick = () => (activeTraveller ? stopJourney() : startJourney());
$('stop').onclick = () => stopJourney();
$('overview').onclick = () => (activeTraveller ? stopJourney() : fitArea());
$('playPause').onclick = togglePlay;
$('previous').onclick = () => goTo(focusIndex - 1);
$('next').onclick = () => goTo(focusIndex + 1);
$('follow').onclick = () => setFollow(true);
$('seek').oninput = (e) => {
  controlState(false);
  drawJourney((Number(e.target.value) / 10000) * overviewRoute.length, true);
  renderAtlas();
  controlState(false);
};
map.on('dragstart', () => {
  if (activeTraveller) setFollow(false);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && activeTraveller) controlState(false);
});
document.addEventListener('keydown', (e) => {
  if ($('modal').open) return;
  if (e.key === 'Escape') {
    if (!$('settings').hidden) {
      layersOpen(false);
      return;
    }
    if (activeTraveller) stopJourney();
  }
  if (
    e.code === 'Space' &&
    activeTraveller &&
    !e.target.closest('input,select,button:not(#simulate)')
  ) {
    e.preventDefault();
    togglePlay();
  }
});
