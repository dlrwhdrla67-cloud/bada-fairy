// 크게 보는 지도: 카카오 지도를 화면 가득 깔고 수심 색·편한 자리·바람·금지구역을 오른쪽 아이콘으로 켜고 끔
// 지도 띄우기·검색·내 위치·조과는 index.html의 것을 그대로 씀
window.BIGMAP = (() => {
// 처음에는 장소 이름만 켜고 나머지는 눌러서 켬
const S = { spot: true, ez: false, wnd: false, dep: false, ban: false, sat: false, dt: 0, why: false, busy: true, seen: 0 };
const GREEN = '#0e9f6e', WCOL = ['#1fae7c', '#e8b417', '#e5533d'];
const DCOL = ['#c1dcf4', '#a4caef', '#87b4e4', '#6999d5', '#5582c0', '#486ca2']; // scripts/build-depth-color.py의 색을 옅은 바다색 위에 얹은 값
const DEP_LV = 9, SHORE_LV = 7; // 이보다 멀리서 보면 칸이 너무 많아 그리지 않음
let X = null, K, map, layer = null, lines = [], wind = null, run = 0;
const $ = s => document.querySelector(s);
const ic = d => `<svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const BTN = [
  ['spot', '장소', '<path d="M4 5.5h16v9.5h-6.2L12 18.5 10.2 15H4z"/><path d="M8 10.2h8"/>'],
  ['ez', '편한 자리', '<path d="M12 21s6.5-5.7 6.5-11a6.5 6.5 0 0 0-13 0c0 5.3 6.5 11 6.5 11z"/><path d="M9.3 10.2l2 2 3.6-3.9"/>'],
  ['wnd', '바람', '<path d="M3 9h10.5a2.75 2.75 0 1 0-2.7-3.3M3 13h15.5a2.75 2.75 0 1 1-2.7 3.3M3 17h7.5a2.2 2.2 0 1 1-2.1 2.8"/>'],
  ['dep', '수심', '<path d="M3 6c3 0 3 2 6 2s3-2 6-2 3 2 6 2M5 12c2.3 0 2.3 1.7 4.7 1.7S12 12 14.3 12s2.4 1.7 4.7 1.7M8 18c1.3 0 1.3 1.2 2.7 1.2S12 18 13.3 18s1.4 1.2 2.7 1.2"/>'],
  ['ban', '금지구역', '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>'],
  ['sat', '위성사진', '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 16l4.5-4.5 4 4 2.5-2.5 5 5"/><circle cx="15" cy="8.8" r="1.4"/>']];

const html = () => `<div class="bm"><div class="bmap">
 <div class="kmapw"><div class="kmap" id="kmap" aria-label="낚시터 지도"></div><div class="kmsg" id="kmsg">지도를 불러오는 중…</div></div>
 <div class="btop"><form id="mform" role="search"><input id="mq" type="search" placeholder="항·방파제·섬 찾기" autocomplete="off" aria-label="낚시터 찾기"><button type="submit" aria-label="찾기">${ic('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>')}</button></form><div id="mres"></div><div class="cflt" id="cflt" aria-label="조과 골라 보기" hidden></div></div>
 <div class="blay" role="group" aria-label="지도에 겹쳐 보기">${BTN.map(b => `<button type="button" data-bl="${b[0]}" aria-pressed="${S[b[0]]}"><i>${ic(b[2])}</i><span>${b[1]}</span></button>`).join('')}</div>
 <div class="blow"><div class="blf"><button type="button" class="cwrite" id="cwrite" hidden>✎ 조과 올리기</button><div class="bkey" id="bkey" role="img" aria-label="수심 색: 옅을수록 얕고 짙을수록 깊어요. 5, 10, 20, 30, 50m에서 색이 바뀌어요">${DCOL.map((c, i) => `<i style="background:${c}">${['', 5, 10, 20, 30, 50][i]}</i>`).join('')}<b>m</b></div></div><div class="bzz"><button type="button" id="mebtn" aria-pressed="false" aria-label="내 위치로 이동">${ic('<circle cx="12" cy="12" r="4"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>')}</button><button type="button" data-bz="1" aria-label="작게">${ic('<path d="M5 12h14"/>')}</button><button type="button" data-bz="-1" aria-label="크게">${ic('<path d="M5 12h14M12 5v14"/>')}</button></div></div>
 <div class="metoast" id="metoast" hidden></div></div>
 <section class="bcard"><div id="bcd" aria-live="polite"></div><div class="btime"><b id="bwhen"></b><span id="bwind"></span></div><input id="bt" type="range" min="0" max="24" step="1" value="0" aria-label="시각 바꾸기"><div class="btk" aria-hidden="true"><span>지금</span><span>12시간 뒤</span><span>24시간 뒤</span></div><p class="b3" id="chint" hidden></p><p class="bsrc" id="bsrc"></p></section></div>`;

// ---- 바람: 지도 가운데에서 가장 가까운 지역의 예보 ----
const at = dt => { const d = new Date(Date.now() + dt * 36e5); return { d, ymd: `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`, h: d.getHours() }; };
function whenTxt() { const t = at(S.dt), n = new Date(), k = Math.round((new Date(t.d).setHours(0, 0, 0, 0) - new Date(n).setHours(0, 0, 0, 0)) / 864e5);
  return S.dt ? `${['오늘', '내일', '모레'][k]} ${t.h}시` : `지금 ${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`; }
async function windOf(pt) {
  const n = X.nearestPlace(pt); if (!n || n.d > 60) return null;
  if (!X.R[n.p.id] || !X.R[n.p.id].live) await X.loadPlace(n.p.id);
  const r = X.R[n.p.id]; if (!r || !r.live) return null;
  const t = at(S.dt), q = (r.live.hours || []).find(h => h.date === t.ymd && h.h === t.h);
  if (!q || q.ms == null || q.deg == null) return { at: n.p.n, r, none: true };
  const wn = X.warnFor(r);
  return { at: n.p.n, r, ms: q.ms, deg: q.deg, wave: q.wave, warn: wn.length ? wn[0].t : '' };
}
// 특보가 있거나 바람 8m/s·파고 1.5m 이상이면 편한 자리를 고르지 않음 (표의 "낚시하기 힘든 시간"과 같은 기준)
const rough = w => w.warn ? `${w.warn}가 있어서 편한 자리를 고르지 않았어요` : w.ms >= 8 ? '바람이 세서 편한 자리를 고르지 않았어요' : w.wave >= 1.5 ? '파도가 높아서 편한 자리를 고르지 않았어요' : '';

// ---- 해안 구간 + 수심 5m까지 거리 + 금지구역 ----
const segC = {};
function inZone(la, lo, sea = false) { // sea: 전자해도의 바다 위 구역만 찾기 (방파제·갯바위 구역과 따로 셈)
  for (const z of X.MAP.zones) {
    if (!!z.sea !== sea) continue;
    if (z.poly) { let c = false;
      for (const g of z.poly) for (let i = 0, j = g.length - 1; i < g.length; j = i++) if ((g[i][0] > la) !== (g[j][0] > la) && lo < (g[j][1] - g[i][1]) * (la - g[i][0]) / (g[j][0] - g[i][0]) + g[i][1]) c = !c;
      if (c) return z;
    } else if (Math.abs(z.lat - la) < .1 && X.kmD({ lat: la, lon: lo }, z) * 1000 <= (z.r || 150)) return z;
  }
  return null;
}
// 바다 위 구역은 해안선을 따라 그려져 있어 100m 둘레까지 봄
const seaBy = (la, lo) => { for (const [a, b] of [[0, 0], [9e-4, 0], [-9e-4, 0], [0, 11e-4], [0, -11e-4]]) { const z = inZone(la + a, lo + b, true); if (z) return z; } return null; };
function segs(k) {
  return segC[k] ||= (async () => {
    const t = await X.wndTile(k); if (!t) return [];
    const d = await X.gjc(`data/shore/${k}.json`).catch(() => null);
    return t.map((s, i) => { const m = s.pts[s.pts.length >> 1]; return { ...s, m, d: d ? d[i] : null, z: inZone(m[0], m[1]), sea: seaBy(m[0], m[1]) }; });
  })();
}
const keysIn = b => { const s = b.getSouthWest(), n = b.getNorthEast(), o = []; for (let a = Math.floor(s.getLat() / .05); a <= Math.floor(n.getLat() / .05); a++) for (let c = Math.floor(s.getLng() / .05); c <= Math.floor(n.getLng() / .05); c++) o.push(a + '_' + c); return o; };
const good = (s, w) => s.t !== 2 && !s.z && !s.sea && s.d > 0 && s.d <= 10 && X.wndClass(s, w) === 0;

// ---- 수심 색: 0.05도 칸 그림을 지도 좌표에 맞춰 놓음 ----
let depIdx = null, fine = new Set(); // fine: 육지·방파제를 도려낸 촘촘한 그림이 있는 칸
function makeLayer() {
  const box = document.createElement('div'), im = new Map(); box.className = 'bdep';
  function L() {}
  L.prototype = new K.AbstractOverlay();
  L.prototype.onAdd = function () { const p = this.getPanels().overlayLayer; p.insertBefore(box, p.firstChild); };
  L.prototype.onRemove = function () { box.remove(); };
  L.prototype.place = function (k, e) {
    const [a, b] = k.split('_').map(Number), pr = this.getProjection(), f = (la, lo) => pr.pointFromCoords(new K.LatLng(la * .05, lo * .05));
    const o = f(a + 1, b), x = f(a + 1, b + 1), y = f(a, b); // 왼쪽 위, 오른쪽 위, 왼쪽 아래
    const w = 1 + 1 / Math.hypot(x.x - o.x, x.y - o.y), h = 1 + 1 / Math.hypot(y.x - o.x, y.y - o.y); // 칸 사이 실금이 안 보이게 1px 겹침
    e.style.transform = `matrix(${(x.x - o.x) / 380 * w},${(x.y - o.y) / 380 * w},${(y.x - o.x) / 460 * h},${(y.y - o.y) / 460 * h},${o.x},${o.y})`;
  };
  L.prototype.draw = function () { if (this.getProjection()) im.forEach((e, k) => this.place(k, e)); };
  const l = new L();
  l.fill = async () => {
    depIdx ||= X.gjc('data/depthc-index.json').then(j => { fine = new Set(j.fine); return new Set(j.tiles); }).catch(() => { depIdx = null; return new Set(); });
    const idx = await depIdx, want = new Set(S.dep && map.getLevel() <= DEP_LV ? keysIn(map.getBounds()).filter(k => idx.has(k)) : []);
    im.forEach((e, k) => { if (!want.has(k)) { e.remove(); im.delete(k); } });
    const hi = map.getLevel() <= 5;
    want.forEach(k => {
      let e = im.get(k); const u = `data/depth${hi && fine.has(k) ? 'h' : 'c'}/${k}.png`;
      if (!e) { e = new Image(380, 460); e.alt = ''; im.set(k, e); l.place(k, e); box.appendChild(e); }
      if (e.getAttribute('src') !== u) e.src = u;
    });
  };
  l.box = box;
  return l;
}

// ---- 항·방파제·섬·해변 이름표 (data/spots.json, 만드는 법은 scripts/build-spots.py) ----
const KIND = {
  h: ['항', '<path d="M12 7.5V20M7.5 11h9M5 13.5c.4 4 3.4 6.5 7 6.5s6.6-2.5 7-6.5"/><circle cx="12" cy="5.2" r="2.2"/>'],
  b: ['방파제', '<path d="M8.5 20l1.4-11h4.2l1.4 11M9 9l3-4 3 4M5 20h14M9.3 14.5h5.4"/>'],
  i: ['섬', '<path d="M3 18.5h18M5.5 18.5c1.2-6 3.6-9.5 6.5-9.5s5.3 3.5 6.5 9.5"/>'],
  s: ['해변', '<path d="M12 21V9M4.5 11.5a7.5 7.5 0 0 1 15 0z"/>'] };
const spotLv = s => s[4] === 0 ? 11 : s[1] === 'h' ? 8 : s[1] === 'i' ? 7 : 6; // 이 단계까지 가까이 가야 보임 (국가어항은 멀리서도)
let spots = null, tags = new Map();
const tw = s => { let w = 0; for (const c of s) w += c > '\u00ff' ? 14.2 : c === ' ' ? 4 : 8; return w; }; // 이름 폭 어림
async function spotDraw() {
  spots ||= X.gjc('data/spots.json').then(j => j.s.map((s, i) => ({ i, s, r: j.r[s[5]] }))).catch(() => { spots = null; return []; });
  const all = await spots, lv = map.getLevel(), el = $('#kmap'), W = el.clientWidth, H = el.clientHeight, pr = map.getProjection(), want = new Map(), box = [];
  const big = document.documentElement.dataset.fs === 'lg' ? 1.18 : 1, sel = X.MAP.sel && X.MAP.sel.spot;
  if (S.spot) {
    const b = map.getBounds(), sw = b.getSouthWest(), ne = b.getNorthEast(), my = (ne.getLat() - sw.getLat()) * .15, mx = (ne.getLng() - sw.getLng()) * .15;
    const inn = all.filter(({ s, i }) => (lv <= spotLv(s) || i === sel) && s[2] > sw.getLat() - my && s[2] < ne.getLat() + my && s[3] > sw.getLng() - mx && s[3] < ne.getLng() + mx);
    if (sel != null) inn.sort((a, c) => (c.i === sel) - (a.i === sel)); // 고른 곳은 늘 보이게
    // 찾기 칸·오른쪽 아이콘·아래 단추 자리는 비워 둠
    const at = el.getBoundingClientRect(), z = at.width / W || 1;
    document.querySelectorAll('.btop form,.blay button,.bzz,.blow .cwrite').forEach(u => { const q = u.getBoundingClientRect(); if (q.width) box.push([(q.left - at.left) / z - 3, (q.top - at.top) / z - 3, (q.right - at.left) / z + 3, (q.bottom - at.top) / z + 3]); });
    const hit = (x0, y0, x1, y1) => box.some(q => x0 < q[2] && x1 > q[0] && y0 < q[3] && y1 > q[1]), dots = [];
    for (const o of inn) { // 중요한 곳부터 자리를 잡고, 겹치면 이름 없이 점만
      const p = pr.containerPointFromCoords(new K.LatLng(o.s[2], o.s[3])), w = tw(o.s[0]) * big + 6;
      if (p.x < -W * .15 || p.x > W * 1.15 || p.y < -H * .15 || p.y > H * 1.15) continue;
      const R = [p.x - 15, p.y - 15, p.x + 15 + w, p.y + 15], L = [p.x - 15 - w, p.y - 15, p.x + 15, p.y + 15];
      const side = !hit(...R) && (R[2] <= W || L[0] < 0 || hit(...L)) ? 'r' : !hit(...L) && L[0] >= 0 ? 'l' : o.i === sel ? 'r' : ''; // 이름은 오른쪽, 막히면 왼쪽
      if (side) { box.push(side === 'r' ? R : L); want.set(o.i, [o, side]); } else dots.push([o, p]);
    }
    if (lv <= 7) for (const [o, p] of dots) { const r = [p.x - 8, p.y - 8, p.x + 8, p.y + 8]; if (!hit(...r)) { box.push(r); want.set(o.i, [o, '']); } }
  }
  tags.forEach((t, i) => { const w = want.get(i); if (!w || w[1] !== t.side) { t.ov.setMap(null); tags.delete(i); } });
  want.forEach(([o, side], i) => {
    let t = tags.get(i);
    if (!t) {
      const e = document.createElement('button'), [kn, d] = KIND[o.s[1]]; e.type = 'button'; e.className = `sp ${o.s[1]}${side === 'l' ? ' lt' : side ? '' : ' dot'}`;
      e.setAttribute('aria-label', `${o.s[0]}, ${o.r} ${kn}`); e.innerHTML = side ? `<i>${ic(d)}</i><b>${X.esc(o.s[0])}</b>` : '<i></i>';
      e.addEventListener('click', ev => { ev.stopPropagation(); X.mapSelect({ kind: 'spot', lat: o.s[2], lon: o.s[3], name: o.s[0], region: o.r, spot: o.i }); });
      const ov = new K.CustomOverlay({ position: new K.LatLng(o.s[2], o.s[3]), content: e, xAnchor: side === 'l' ? 1 : 0, yAnchor: .5, zIndex: side ? 4 : 3, clickable: true });
      ov.setMap(map); tags.set(i, t = { ov, e, side });
    }
    t.e.classList.toggle('on', i === sel);
  });
}

// ---- 그리기 ----
async function paint() {
  const no = ++run; layer.fill(); spotDraw();
  const c = map.getCenter(), w = await windOf({ lat: c.getLat(), lon: c.getLng() }).catch(() => null); if (no !== run) return;
  const lv = map.getLevel(), b = map.getBounds(), next = []; let n = 0;
  if ((S.ez || S.wnd) && lv <= SHORE_LV && w && !w.none && !(S.ez && rough(w))) {
    const all = (await Promise.all(keysIn(b).map(segs))).flat(); if (no !== run) return;
    const g = [[], [], []];
    for (const s of all) {
      if (s.t === 2) continue;
      const cl = S.wnd ? X.wndClass(s, w) : good(s, w) ? 0 : null; if (cl == null) continue;
      const last = g[cl][g[cl].length - 1], p = last && last[last.length - 1], q = s.pts[0]; // 이어지는 구간은 한 선으로
      if (p && Math.abs(p[0] - q[0]) < 2e-5 && Math.abs(p[1] - q[1]) < 2e-5) last.push(...s.pts.slice(1)); else g[cl].push([...s.pts]);
      if (b.contain(new K.LatLng(s.m[0], s.m[1]))) n++;
    }
    const ln = (path, color, weight, z) => path.length && next.push(new K.Polyline({ path: path.map(l => l.map(([a, o]) => new K.LatLng(a, o))), strokeWeight: weight, strokeColor: color, strokeOpacity: 1, zIndex: z }));
    if (S.ez) { ln(g[0], '#ffffff', 9, 2); ln(g[0], GREEN, 5, 3); } else g.forEach((p, i) => ln(p, WCOL[i], 5, 2));
  }
  lines.forEach(l => l.setMap(null)); lines = next; lines.forEach(l => l.setMap(map));
  wind = w; S.seen = n; S.busy = false; card();
}
let tP = 0; const soon = ms => { clearTimeout(tP); tP = setTimeout(paint, ms); };

// ---- 아래 카드 ----
const near = async s => { // 고른 자리에서 가장 가까운 해안 구간
  let best = null, bd = 1e9; const kx = 111320 * Math.cos(s.lat * Math.PI / 180), a = Math.floor(s.lat / .05), b = Math.floor(s.lon / .05), ks = [];
  for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) ks.push((a + i) + '_' + (b + j));
  for (const g of (await Promise.all(ks.map(segs))).flat()) for (const p of g.pts) { const d = Math.hypot((p[1] - s.lon) * kx, (p[0] - s.lat) * 110540); if (d < bd) { bd = d; best = g; } }
  return best && bd <= Math.max(60, 2 ** (map.getLevel() - 3) * 32) ? best : null;
};
function pickHtml(s) {
  const e = X.esc, z = s.kind === 'zone' ? s.z : inZone(s.lat, s.lon) || (s.kind === 'pt' && s.seg && s.seg.z) || (s.kind === 'pt' && !s.seg && inZone(s.lat, s.lon, true)), w = wind, g = s.seg, x = '<button type="button" class="bx" data-bx aria-label="닫기">' + ic('<path d="M6 6l12 12M18 6L6 18"/>') + '</button>';
  const title = ['place', 'kakao', 'spot'].includes(s.kind) ? s.name : '';
  if (z) return `${x}<p class="b1 no">${e(z.n)}</p><p class="b2"><b>${z.sea ? '바다 위 낚시금지구역이에요.' : `${z.kind === '출입통제' ? '출입 통제' : '낚시 ' + e(z.kind || '금지')} 구역이에요.`}</b> ${e(z.desc || '')}${z.period ? ` 기간: ${e(z.period)}` : ''}</p><p class="b3">${z.poly ? '' : '대략적인 위치예요. '}${z.date && z.date < '2024' ? '오래된 자료라 바뀌었을 수 있어요. ' : ''}현장 안내판과 시·군 고시를 확인하는 걸 추천해요.<br>출처: ${z.url ? `<a href="${e(z.url)}" target="_blank" rel="noopener">${e(z.src || '자료')}</a>` : e(z.src || '')}${z.date ? ` · ${e(z.date)}` : ''} <button type="button" class="bfb" data-fb="${e(z.n)}">위치가 달라요</button></p>`;
  const cl = g && w && !w.none ? X.wndClass(g, w) : null, bad = w && !w.none ? rough(w) : '';
  const wt = !w || w.none ? '이 시각 예보가 없어요' : `${cl == null || w.ms < 3 ? '' : ['등 뒤에서 ', '옆에서 ', '정면에서 '][cl]}${X.dir8(w.deg)}풍 ${w.ms}m/s`;
  const dt = !g ? '' : g.d == null ? '자료가 없는 곳이에요' : g.d === 0 ? '500m 앞까지 5m보다 얕아요' : `약 ${g.d * 10}m 앞부터 5m보다 깊어요`;
  const say = !g ? '바닷가를 눌러 보세요' : g.sea ? '앞바다가 낚시금지구역이에요' : bad ? bad.replace('편한 자리를 고르지 않았어요', '다른 날을 추천해요') : cl == null ? '고른 바닷가예요' : cl === 2 ? '바람을 정면으로 맞는 자리예요' : cl === 1 ? '옆바람이 부는 자리예요' : !(g.d > 0 && g.d <= 10) ? '바람은 편하지만 앞이 얕은 자리예요' : '서기 편한 자리예요';
  const nt = s.base && X.R[s.base.p.id] && X.R[s.base.p.id].live && X.nextTide(X.R[s.base.p.id]);
  const zs = X.zoneNear(s, 1), nz = zs.find(v => !v.z.sea), ns = zs.find(v => v.z.sea), far = v => v.d < .1 ? '바로 옆' : `${v.d.toFixed(1)}km 옆`; // 이 자리는 아니지만 1km 안에 있는 금지구역
  return `${x}<p class="b1">${title ? e(title) : say}</p>${title && (g || s.region) ? `<p class="b2">${[s.region && e(s.region), g && say].filter(Boolean).join(' · ')}</p>` : ''}<dl>${nt ? `<dt>다음 ${e(nt[1])}</dt><dd>${e(nt[0])}</dd>` : ''}<dt>바람</dt><dd>${wt}</dd>${dt ? `<dt>수심</dt><dd>${dt}</dd>` : ''}${nz ? `<dt>금지구역</dt><dd>${far(nz)} ${e(nz.z.n)}</dd>` : ''}${ns ? `<dt>바다 위</dt><dd>${far(ns)} ${e(ns.z.n)}</dd>` : ''}</dl>
   ${g && g.sea ? '<p class="b2">해안에서 하는 낚시도 막는지는 자료에 나와 있지 않아 확인하는 걸 추천해요. 문의는 국립해양조사원(051-400-4314)이에요.</p>' : ''}${g ? `<p class="b3">${s.base && !X.covered(s.base.p) ? '<b>이 지역은 아직 금지구역 자료를 모으지 못했어요.</b> ' : ''}수심 거리는 25m쯤 다를 수 있어요. 들어가도 되는 곳인지 위성사진과 현장 안내판을 확인하는 걸 추천해요.</p>` : ''}${s.base ? `<div class="bbt"><button type="button" id="mTide">상세 물때</button><button type="button" id="mHome">이 지역 홈으로</button>${s.url ? `<a href="${e(s.url)}" target="_blank" rel="noopener">카카오맵</a>` : ''}</div>` : ''}`;
}
function card() {
  const el = $('#bcd'); if (!el || !X) return;
  const s = X.MAP.sel, w = wind, lv = map ? map.getLevel() : 0, show = s && !(s.kind === 'place' && s.quiet);
  $('#bwhen').textContent = whenTxt(); $('#bt').setAttribute('aria-valuetext', whenTxt()); $('#bt').style.setProperty('--p', S.dt / 24 * 100 + '%');
  $('#bwind').innerHTML = !w ? (S.busy ? '' : '바람 자료 없음') : w.none ? `${X.esc(w.at)} 예보 없음` : `${X.esc(w.at)} <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" style="transform:rotate(${w.deg + 180}deg)"><path d="M12 2l6.5 19L12 16.5 5.5 21z" fill="currentColor"/></svg>${X.dir8(w.deg)}풍 <b>${w.ms}</b>m/s`;
  $('#bkey').hidden = !S.dep || lv > DEP_LV;
  $('.bcard').classList.toggle('picked', !!show);
  const src = ['지도 © Kakao', '바람 기상청']; if (S.dep || S.ez) src.push('수심 해양수산부 연안정보도(2011)'); if (S.spot) src.push('항·방파제 해양수산부, 국립해양조사원'); if (S.ez || S.wnd || S.spot) src.push(`${[(S.ez || S.wnd) && '해안선', S.spot && '섬·해변'].filter(Boolean).join('·')} © OpenStreetMap 기여자`); if (S.ban) src.push('금지구역 각 시·군 고시 등');
  $('#bsrc').textContent = src.join(' · ');
  if (show) { el.innerHTML = pickHtml(s); return; }
  const line = (t, more = '') => `<p class="b1">${t}</p>${more}`;
  el.innerHTML = X.MAP.err ? line('지도를 불러오지 못했어요') : S.busy ? line('불러오는 중…')
    : S.ez ? lv > SHORE_LV ? line('지도를 더 확대하면 편한 자리가 보여요')
      : !w || w.none ? line('이 시각 바람 예보가 없어서 고르지 못했어요') : rough(w) ? line(rough(w))
      : `<p class="b1">${S.seen ? '<i class="bk"></i>초록 선이 서기 편한 바닷가예요' : '이 화면엔 편한 바닷가가 없어요'}<button type="button" class="bq" data-bq aria-expanded="${S.why}" aria-label="고른 기준 보기">?</button></p>${S.why ? '<p class="b2">바람을 등지고, 등록된 금지구역 밖이고, 100m 안에 수심 5m가 있는 곳이에요. 고기가 잘 잡힌다는 뜻은 아니에요. 절벽이나 막힌 길은 가려내지 못하고, 금지구역 자료를 아직 모으지 못한 지역도 있어요.</p>' : ''}`
    : S.wnd ? lv > SHORE_LV ? line('지도를 더 확대하면 바람 색이 보여요') : `<p class="b1 lg">${['등 뒤', '옆', '정면 바람'].map((t, i) => `<i class="bk" style="background:${WCOL[i]}"></i>${t}`).join(' ')}</p>`
    : line('바닷가를 누르면 바람과 수심이 나와요');
}

function init(ctx) {
  X = ctx; K = X.MAP.k; map = X.MAP.map; X.MAP.showZ = S.ban; X.drawZones();
  layer = makeLayer(); layer.setMap(map);
  K.event.addListener(map, 'zoom_start', () => { layer.box.style.visibility = 'hidden'; });
  K.event.addListener(map, 'zoom_changed', () => setTimeout(() => { layer.draw(); layer.box.style.visibility = ''; }, 0));
  K.event.addListener(map, 'idle', () => { layer.draw(); layer.box.style.visibility = ''; soon(120); });
  let h = 0; new ResizeObserver(([e]) => { const y = Math.round(e.contentRect.height); if (y && y !== h) { h = y; map.relayout(); keep(); } }).observe($('#kmap'));
  soon(0);
}
// 카드가 커져도 고른 자리가 지도 안에 보이게
function keep() { const s = X.MAP.sel, e = $('#kmap'); if (!s || s.quiet) return; const o = s.kind === 'zone' ? s.z : s; if (o.lat == null) return;
  const q = new K.LatLng(o.lat, o.lon), p = map.getProjection().containerPointFromCoords(q); if (p.x < 40 || p.y < 90 || p.x > e.clientWidth - 90 || p.y > e.clientHeight - 90) map.panTo(q); }
// 지도에서 자리를 골랐을 때(index.html의 mapSelect가 부름)
async function picked(s) { if (!X) return; card(); spotDraw(); if (s.kind !== 'zone') { s.seg = await near(s); if (X.MAP.sel === s) card(); } }

document.addEventListener('click', e => {
  if (!X) return; let b;
  if (b = e.target.closest('[data-bl]')) {
    const k = b.dataset.bl; S[k] = !S[k];
    if (S[k] && k === 'ez') S.wnd = false; if (S[k] && k === 'wnd') S.ez = false; // 해안선 색은 한 번에 하나만
    if (k === 'ban') { X.MAP.showZ = S.ban; X.drawZones(); }
    if (k === 'sat') { map.setMapTypeId(S.sat ? K.MapTypeId.HYBRID : K.MapTypeId.ROADMAP); layer.box.classList.toggle('sat', S.sat); }
    if ((k === 'ez' || k === 'wnd') && S[k] && X.MAP.sel && X.MAP.sel.kind === 'pt') X.clear();
    document.querySelectorAll('[data-bl]').forEach(x => x.setAttribute('aria-pressed', S[x.dataset.bl])); paint();
  } else if (b = e.target.closest('[data-bz]')) map.setLevel(map.getLevel() + +b.dataset.bz, { animate: true });
  else if (e.target.closest('[data-bq]')) { S.why = !S.why; card(); $('[data-bq]').focus(); }
  else if (e.target.closest('[data-bx]')) { X.clear(); card(); spotDraw(); }
});
document.addEventListener('input', e => { if (X && e.target.id === 'bt') { S.dt = +e.target.value; $('#bwhen').textContent = whenTxt(); e.target.style.setProperty('--p', S.dt / 24 * 100 + '%'); soon(60); } });
return { html, init, picked, card, ban() { if (S.ban) return; if (X) return $('[data-bl=ban]').click(); S.ban = true; const b = $('[data-bl=ban]'); if (b) b.setAttribute('aria-pressed', true); }, tick() { if (X && !S.dt) soon(0); } };
})();
