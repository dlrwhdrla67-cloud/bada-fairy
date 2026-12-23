// 조과 지도와 글쓰기. 지도 화면(index.html)이 window.BF 로 넘겨주는 도구를 씀.
// 저장소는 supabase/catch.sql 의 catch_* 함수로만 오가고, 정확한 좌표는 폰 밖으로 보내지 않음(1km 칸 번호만 보냄).
(() => {
const B = window.BF;
if (!B) return;
const { $, esc, MAP } = B;
const CFG = window.BF_SB || {};
const ON = !!(CFG.url && CFG.key);
const LOGIN = { kakao: '카카오로 시작하기', google: '구글로 시작하기' }[CFG.login]; // 없으면 보기만 열려 있음
const CY = .009, CX = .0112; // 약 1km × 1km
const FISH = ['감성돔', '벵에돔', '참돔', '돌돔', '우럭', '광어', '볼락', '농어', '노래미', '갑오징어', '주꾸미', '무늬오징어', '문어', '가자미', '고등어', '전갱이', '학꽁치', '숭어', '갈치', '삼치', '도다리', '망둥어'];
const SCORE_VER = 'sample1'; // 바람 40% · 파고 40% · 물때 20% 참고 점수 (값 'sample1'은 이미 저장된 글과 맞추려고 그대로 둠)
const C = { days: 7, fish: '', rows: [], ovs: [], st: null, sb: null };

// ---- 저장소 ----
let sbP = null;
const client = () => sbP ||= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = 'vendor/supabase.js?v=2.121.0';
  s.onload = () => ok(C.sb = window.supabase.createClient(CFG.url, CFG.key, { auth: { flowType: 'pkce' } }));
  s.onerror = () => { sbP = null; s.remove(); no(new Error('net')); };
  document.head.appendChild(s);
});
async function rpc(fn, args) {
  const { data, error } = await (await client()).rpc(fn, args);
  if (error) throw new Error(error.message || 'net');
  return data;
}
async function login() {
  try { sessionStorage.setItem('bf_catch_after', JSON.stringify({ at: Date.now(), sel: C.want })); } catch {}
  const { error } = await (await client()).auth.signInWithOAuth({ provider: CFG.login, options: { redirectTo: location.origin + location.pathname } });
  if (error) throw error;
}
const loadState = async () => C.st = await rpc('catch_state');
async function urls(names) {
  if (!names.length) return {};
  const { data } = await C.sb.storage.from('catch').createSignedUrls(names, 3600);
  return Object.fromEntries((data || []).filter(x => x.signedUrl).map(x => [x.path, x.signedUrl]));
}

// ---- 자리 이름 ----
const cellOf = p => ({ cy: Math.floor(p.lat / CY), cx: Math.floor(p.lon / CX) });
const cellMid = (cy, cx) => ({ lat: (cy + .5) * CY, lon: (cx + .5) * CX });
const areaOf = p => `${p.sido} ${p.sgg}`.trim();
let areaPos = null;
function areaPoint(a) { // 수역 이름만 공개한 글: 그 시·군 한가운데쯤의 지점에 표시
  if (!areaPos) {
    const g = {}; areaPos = {};
    for (const p of B.places()) (g[areaOf(p)] ||= []).push(p);
    for (const k in g) {
      const m = { lat: g[k].reduce((s, p) => s + p.lat, 0) / g[k].length, lon: g[k].reduce((s, p) => s + p.lon, 0) / g[k].length };
      areaPos[k] = g[k].reduce((a, b) => B.kmD(b, m) < B.kmD(a, m) ? b : a);
    }
  }
  return areaPos[a];
}
function spot(key) {
  if (key.startsWith('c:')) {
    const [, y, x] = key.split(':').map(Number), m = cellMid(y, x), n = B.nearestPlace(m);
    return { ...m, key, base: n && n.p, name: `${n ? n.p.n : '바다'} 앞 1km 구역` };
  }
  const a = key.slice(2), p = areaPoint(a);
  return p && { lat: p.lat, lon: p.lon, key, base: p, area: true, name: `${a} 바다` };
}

// ---- 지도 동그라미 ----
function say(t) { const e = $('#chint'); if (e) { e.textContent = t; e.hidden = !t; } }
async function load() {
  if (!ON || !MAP.map) return;
  try {
    let [rows] = await Promise.all([rpc('catch_summary', { p_days: C.days }), loadState()]);
    if (!rows.length && C.days === 7 && !C.seen) { const m = await rpc('catch_summary', { p_days: 30 }); if (m.length) { C.days = 30; rows = m; } } // 처음 열 때 7일이 비면 30일로
    C.seen = true; C.any ||= rows.length > 0;
    C.rows = rows.map(r => ({ ...r, n: +r.n, ...spot(r.key) })).filter(r => r.lat);
    chips(); draw();
    say(C.rows.length ? '동그라미는 약 1km 구역이에요. 금색은 오늘 새 글, 점선은 수역 이름만 공개한 글이에요.' : LOGIN ? '아직 올라온 조과가 없어요. 첫 글을 남겨 보세요.' : '아직 올라온 조과가 없어요. 글쓰기가 열리면 약 1km 동그라미로 여기에 모여요.');
  } catch { say('조과 글을 지금 불러오지 못했어요. 잠시 뒤에 다시 열어 보세요.'); }
}
function chips() {
  const t = {};
  for (const r of C.rows) for (const f in r.fish) t[f] = (t[f] || 0) + r.fish[f];
  const top = Object.keys(t).sort((a, b) => t[b] - t[a]).slice(0, 8);
  if (C.fish && !top.includes(C.fish)) top.unshift(C.fish);
  const chip = (a, on, l) => `<button type="button" class="chip" ${a} aria-pressed="${on}">${esc(l)}</button>`;
  const el = $('#cflt'); el.hidden = !C.any && !(C.st && C.st.login); // 고를 글이 없으면 줄도 숨김
  el.innerHTML = chip('data-cd="7"', C.days === 7, '최근 7일') + chip('data-cd="30"', C.days === 30, '최근 30일') +
    chip('data-cs=""', !C.fish, '전체 어종') + top.map(f => chip(`data-cs="${esc(f)}"`, C.fish === f, f)).join('') +
    (C.st && C.st.admin ? chip('data-ca="1"', C.st.reported > 0, C.st.reported ? `신고 확인 ${C.st.reported}` : '숨긴 글') : '') +
    (C.st && C.st.login ? chip('data-cm="1"', false, '내 기록') : '');
}
function draw() {
  const K = MAP.k; C.ovs.forEach(o => o.setMap(null)); C.ovs = [];
  const pr = MAP.map.getProjection(), box = $('#kmap'), W = box.clientWidth, H = box.clientHeight, groups = [];
  const rows = C.rows.map(r => ({ r, n: C.fish ? r.fish[C.fish] || 0 : r.n })).filter(x => x.n).sort((a, b) => b.n - a.n);
  for (const x of rows) {
    const pt = pr.containerPointFromCoords(new K.LatLng(x.r.lat, x.r.lon));
    if (pt.x < -30 || pt.y < -30 || pt.x > W + 30 || pt.y > H + 30) continue;
    const g = groups.find(g => Math.hypot(g.x - pt.x, g.y - pt.y) < 48); // 겹치는 동그라미는 하나로 묶음
    if (g) g.m.push(x); else groups.push({ x: pt.x, y: pt.y, m: [x] });
  }
  for (const g of groups) {
    const n = g.m.reduce((s, x) => s + x.n, 0), one = g.m.length === 1 && g.m[0].r, first = g.m[0].r;
    const f = one && (C.fish || Object.keys(one.fish).sort((a, b) => one.fish[b] - one.fish[a])[0]);
    const d = Math.min(64, 40 + Math.round(Math.sqrt(n) * 5)), el = document.createElement('button');
    el.type = 'button'; el.className = 'cbub' + (g.m.some(x => x.r.fresh) ? ' fresh' : '') + (one && one.area ? ' area' : '');
    el.style.width = el.style.height = d + 'px';
    el.innerHTML = `${n}<small>${f ? esc(f) : '건'}</small>`;
    el.setAttribute('aria-label', one ? `${one.name} 글 ${n}건` : `가까운 ${g.m.length}개 구역 글 ${n}건, 누르면 확대`);
    const pos = new K.LatLng(first.lat, first.lon);
    el.addEventListener('click', () => {
      const lv = MAP.map.getLevel();
      if (one || lv <= 3) { g.m.length > 1 ? pickOne(g.m.map(x => x.r)) : openSpot(one.key); return; }
      MAP.map.setLevel(Math.max(3, lv - 2), { anchor: pos }); MAP.map.panTo(pos);
    });
    const o = new K.CustomOverlay({ position: pos, content: el, xAnchor: .5, yAnchor: .5, zIndex: 6, clickable: true });
    o.setMap(MAP.map); C.ovs.push(o);
  }
}

// ---- 아래에서 올라오는 창 ----
let sheetNo = 0, lastFocus = null;
function sheet(html, full) {
  const s = $('#csheet');
  if (s.hidden) lastFocus = document.activeElement;
  s.innerHTML = `<div class="cbox${full ? ' full' : ''}" role="dialog" aria-modal="true" aria-labelledby="ctt" tabindex="-1">${html}</div>`;
  s.hidden = false; s.firstChild.focus({ preventScroll: true });
  return ++sheetNo;
}
function close() { sheetNo++; $('#csheet').hidden = true; $('#csheet').innerHTML = ''; dropPhotos(); if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true }); }
const head = (t, sub) => `<div class="chd"><h3 id="ctt">${esc(t)}</h3><button type="button" class="cx" data-c="close">닫기</button></div><div class="cmeta">${sub}</div>`;
const WD = '일월화수목금토', p2 = n => String(n).padStart(2, '0');
const when = s => { const d = new Date(s); return `${d.getMonth() + 1}/${d.getDate()} (${WD[d.getDay()]}) ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const daysAgo = s => { const a = new Date(s), b = new Date(); a.setHours(0, 0, 0, 0); b.setHours(0, 0, 0, 0); const n = Math.round((b - a) / 864e5); return n <= 0 ? '오늘' : n === 1 ? '어제' : `${n}일 전`; };

const idx = n => n == null ? '' : `<span class="cidx">출조지수 ${n} <small>참고 점수</small></span>`;
function envGrid(e, rig) {
  const has = v => v != null && v !== '' && v !== '–';
  const c = [
    has(e.mul) && ['물때', e.mul + (has(e.tide) ? ` · ${e.tide}` : '')],
    (has(e.sky) || has(e.ms)) && ['날씨', [has(e.sky) && e.sky, has(e.ms) && `바람 ${e.ms}m/s`].filter(Boolean).join(' · ')],
    has(e.wt) && ['수온', e.wt + '℃'], has(e.wave) && ['파고', e.wave + 'm']].filter(Boolean);
  const h = c.map(([k, v]) => `<div><span>${k}</span>${esc(v)}</div>`).join('') + (rig ? `<div class="w"><span>채비</span>${esc(rig)}</div>` : '');
  return h && `<div class="cgrid">${h}</div>`;
}
function card(p, u, own, act) {
  const t = p.kind === 'none' ? '😢 꽝이에요' : p.kind === 'ask' ? '💬 질문이에요' :
    `🎣 ${esc(p.fish)}${p.size_cm ? ` ${p.size_cm}cm` : ''}${p.cnt ? (p.size_cm && p.cnt > 1 ? ` 외 ${p.cnt - 1}마리` : ` ${p.cnt}마리`) : ''}`;
  const ph = p.photos.filter(n => u[n]).map(n => `<a href="${esc(u[n])}" target="_blank" rel="noopener"><img src="${esc(u[n])}" alt="조과 사진" loading="lazy"></a>`).join('');
  const where = own ? `<div class="cmeta" style="margin:0">${esc(own)}${p.vis === 'private' ? ' · 나만 보기' : ''}${p.hidden ? ' · 운영자가 숨긴 글이에요' : ''}</div>` : '';
  return `<article class="cc k-${p.kind}"><div class="h"><span>${when(p.caught_at)}</span>${idx(p.score)}</div>${where}<div class="cres">${t}</div>${envGrid(p.env, p.rig)}${ph ? `<div class="cph">${ph}</div>` : ''}${p.note ? `<p>${esc(p.note)}</p>` : ''}<div class="cact">${act != null ? act : p.mine ? `<button type="button" data-c="del" data-id="${p.id}">지우기</button>` : `<button type="button" data-c="rep" data-id="${p.id}">신고</button>`}</div></article>`;
}
function pickOne(rs) {
  sheet(head('가까운 구역', '보고 싶은 구역을 골라 보세요.') + rs.map(r => `<button type="button" class="cbtn line" data-c="spot" data-k="${esc(r.key)}">${esc(r.name)} · ${r.n}건</button>`).join(''));
}
async function openSpot(key) {
  const r = C.rows.find(x => x.key === key), s = spot(key); if (!r || !s) return;
  C.cur = s;
  const top = head(s.name, `최근 ${C.days}일 · 글 ${r.n}건 · 마지막 조과 ${daysAgo(r.last_at)}`) +
    `<div class="csp">${Object.entries(r.fish).sort((a, b) => b[1] - a[1]).map(([f, n]) => `<span>${esc(f)} <b>${n}</b></span>`).join('')}${+r.blank ? `<span>꽝 <b>${r.blank}</b></span>` : ''}${+r.ask ? `<span>질문 <b>${r.ask}</b></span>` : ''}</div>`;
  if (!C.st.unlocked) {
    sheet(top + '<div aria-hidden="true">' + '<div class="clock"><i>🔒</i><span>어종과 크기, 사용한 채비<br>그날의 물때와 날씨</span></div>'.repeat(Math.min(3, r.n)) + '</div>' +
      `<div class="cnotice"><b>사진·채비·자세한 글</b>은 내 조과나 질문을 1개 올리면 열려요. 못 잡은 날 "꽝이에요" 글도 괜찮아요.</div>
      <button type="button" class="cbtn gold" data-c="write">✎ 글 1개 쓰고 열기</button><p class="ch" style="text-align:center">물때·날씨·지도 요약은 계속 무료로 볼 수 있어요</p>`);
    return;
  }
  const no = sheet(top + '<p class="ch">글을 불러오는 중…</p>');
  let html;
  try {
    const ps = await rpc('catch_list', { p_key: key, p_days: C.days }), u = await urls(ps.flatMap(p => p.photos));
    html = ps.map(p => card(p, u)).join('') || '<p class="ch">지금 볼 수 있는 글이 없어요.</p>';
  } catch { html = '<p class="cerr">글을 불러오지 못했어요. 잠시 뒤에 다시 눌러 보세요.</p>'; }
  if (no !== sheetNo) return;
  sheet(top + html + `<button type="button" class="cbtn line" data-c="write">이 구역에 내 글 올리기</button>`);
}
async function openMine() {
  const no = sheet(head('내 기록', '나만 보기로 올린 글도 여기에서 볼 수 있어요.') + '<p class="ch">불러오는 중…</p>');
  let html;
  try {
    const ps = await rpc('catch_mine'), u = await urls(ps.flatMap(p => p.photos));
    html = ps.map(p => card(p, u, (spot(p.key) || { name: p.area }).name)).join('') || '<p class="ch">아직 올린 글이 없어요.</p>';
  } catch { html = '<p class="cerr">불러오지 못했어요. 잠시 뒤에 다시 눌러 보세요.</p>'; }
  if (no !== sheetNo) return;
  sheet(head('내 기록', '나만 보기로 올린 글도 여기에서 볼 수 있어요.') + html + '<button type="button" class="cbtn line" data-c="logout">로그아웃</button>');
}
// 운영자에게만: 신고된 글마다 숨길지 물어봄. 답하기 전에는 글이 그대로 보임
async function openReported() {
  const top = head('이 글을 숨길까요?', '신고가 들어온 글이에요. 정하기 전까지는 다른 사람에게 그대로 보여요.');
  const no = sheet(top + '<p class="ch">불러오는 중…</p>');
  let html;
  try {
    const ps = await rpc('catch_reported'), u = await urls(ps.flatMap(p => p.photos));
    const btn = (p, hide, l, c) => `<button type="button" class="cbtn ${c}" data-c="dec" data-id="${p.id}" data-h="${hide}">${l}</button>`;
    const one = p => card({ ...p, hidden: false }, u, `${(spot(p.key) || { name: p.area }).name} · 신고 ${p.reports}건`, '') +
      `<div class="cdec">${p.hidden ? btn(p, 0, '다시 보이기', 'line') : btn(p, 1, '숨기기', '') + btn(p, 0, '그대로 두기', 'line')}</div>`;
    const ask = ps.filter(p => !p.hidden), hid = ps.filter(p => p.hidden);
    html = (ask.map(one).join('') || '<p class="ch">지금 확인할 신고가 없어요.</p>') + (hid.length ? `<h3 style="margin-top:20px">숨긴 글</h3>${hid.map(one).join('')}` : '');
  } catch { html = '<p class="cerr">불러오지 못했어요. 잠시 뒤에 다시 눌러 보세요.</p>'; }
  if (no === sheetNo) sheet(top + html);
}
function askLogin(rep) {
  if (!LOGIN) {
    sheet(rep ? head('신고는 준비 중이에요', '로그인이 열리면 여기서 바로 신고할 수 있어요. 그 전에는 더보기의 "의견 보내기"로 알려 주시면 확인할게요.')
      : head('글쓰기는 준비 중이에요', '곧 내 조과와 "꽝이에요" 글을 올릴 수 있어요. 올라온 조과는 지금도 로그인 없이 볼 수 있어요.') + '<button type="button" class="cbtn line" data-c="close">지도로 돌아가기</button>');
    return;
  }
  sheet(head('글을 올리려면 로그인해요', '로그인하면 내 조과를 모아 보고, 다른 사람 글도 열어 볼 수 있어요.') +
    `<button type="button" class="cbtn${CFG.login === 'kakao' ? ' kk' : ''}" data-c="login">${LOGIN}</button><button type="button" class="cbtn line" data-c="close">나중에 할게요</button>
    <p class="cerr" id="cerr" hidden></p><p class="ch" style="text-align:center">다른 사람에게는 이름이 보이지 않아요. 물때·날씨는 로그인 없이 계속 볼 수 있어요.</p>`);
}

// ---- 자동으로 붙는 정보 ----
function envAt(base, d) {
  const r = base && B.R[base.id]; if (!r || !r.live) return null;
  const day = new Date(d); day.setHours(0, 0, 0, 0); const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const dd = Math.round((day - t0) / 864e5), x = B.liveRow(r, dd, d.getHours()), e = { mul: B.mul(day) };
  // 앞뒤로 가장 가까운 만조·간조 (실제 예보가 있는 날만)
  const m = d.getHours() * 60 + d.getMinutes(), ex = [];
  for (const k of [-1, 0, 1]) for (const q of (r.live.tideDays && r.live.tideDays[String(dd + k)]) || []) { const [h, mi] = q[0].split(':'); ex.push([k * 1440 + +h * 60 + +mi - m, q[1]]); }
  const n = ex.sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]))[0];
  if (n && Math.abs(n[0]) <= 420) {
    const a = Math.abs(n[0]), h = Math.floor(a / 60), mi = Math.round(a % 60 / 10) * 10;
    e.tide = a < 15 ? `${n[1]} 무렵` : `${n[1]} ${mi === 60 ? `${h + 1}시간` : [h && `${h}시간`, mi && `${mi}분`].filter(Boolean).join(' ')} ${n[0] > 0 ? '전' : '뒤'}`;
  }
  const ok = v => v != null && v !== '–';
  if (x) for (const k of ['sky', 'ms', 'wave', 'wt', 't']) if (ok(x[k])) e[k] = String(x[k]);
  if (x && x.deg != null) e.dir = B.dir8(x.deg);
  return { e, score: e.ms == null ? null : B.scoreOf(+e.ms, e.wave == null ? null : +e.wave, day) };
}

// ---- 글쓰기 ----
let F = null;
const local = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
function dropPhotos() { if (F) F.ph.forEach(p => URL.revokeObjectURL(p.url)); F = null; }
async function write(at) {
  if (!LOGIN) return askLogin();
  try { await loadState(); } catch { sheet(head('조과 올리기', '') + '<p class="cerr">지금은 연결이 어려워요. 잠시 뒤에 다시 눌러 보세요.</p>'); return; }
  const sel = at || (MAP.sel && MAP.sel.lat ? MAP.sel : B.home());
  C.want = sel && { lat: sel.lat, lon: sel.lon }; // 로그인하고 돌아와서 이어 쓸 자리
  if (!C.st.login) { askLogin(); return; }
  const n = sel && B.nearestPlace(sel);
  if (!n || n.d > 30) { sheet(head('조과 올리기', '') + '<p class="cnotice">고른 자리가 바다에서 멀어요. 지도에서 낚시한 바닷가를 누른 뒤 다시 올려 보세요.</p>'); return; }
  const ban = MAP.zones.some(z => !z.poly && B.kmD(sel, z) * 1000 <= (z.r || 150));
  dropPhotos(); F = { kind: 'catch', vis: 'cell', base: n.p, ...cellOf(sel), ph: [], env: null };
  const seg = (k, a) => `<div class="csg" data-seg="${k}">${a.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${F[k] === v}">${l}</button>`).join('')}</div>`;
  const now = new Date();
  const no = sheet(head('조과 올리기', '물때·날씨·출조지수는 자동으로 붙어요') + `<form class="cf" novalidate>
    <fieldset><legend>종류</legend>${seg('kind', [['catch', '잡았어요'], ['none', '꽝이에요 😢'], ['ask', '질문이에요']])}</fieldset>
    <p class="ch">"꽝이에요"는 하루 1번 올릴 수 있어요.${C.st.none_today ? ' 오늘은 이미 올렸어요.' : ''}</p>
    <div data-cf="catch"><label class="l" for="cfish">어종 · 크기 · 마릿수</label><div class="c3"><input id="cfish" list="cfl" maxlength="20" placeholder="감성돔" autocomplete="off"><input id="csize" inputmode="numeric" maxlength="3" placeholder="cm" aria-label="크기 cm"><input id="ccnt" inputmode="numeric" maxlength="3" placeholder="마리" aria-label="마릿수"></div><datalist id="cfl">${FISH.map(f => `<option value="${f}">`).join('')}</datalist></div>
    <label class="l" for="cwhen">낚시한 때</label><input id="cwhen" type="datetime-local" value="${local(now)}" min="${local(new Date(now - 2 * 864e5))}" max="${local(now)}">
    <span class="l" style="display:block;font-size:14px;color:var(--mute);margin:14px 0 5px">사진</span><div class="cph" id="cph"></div><label class="cadd" id="cadd">＋ 사진 추가 (최대 3장)<input type="file" id="cfile" accept="image/*" multiple></label>
    <fieldset><legend>장소 (다른 사람에게 보이는 방식)</legend>${seg('vis', [['cell', '1km 구역만'], ['area', '수역 이름만'], ['private', '나만 보기']])}</fieldset>
    <p class="ch" id="cwhere"></p>${ban ? '<div class="cnotice">고른 자리가 낚시 금지·제한 구역 안이에요. 다른 분들이 따라갈 수 있어서 이 자리는 올리지 않는 걸 추천해요.</div>' : ''}
    <div data-cf="rig"><label class="l" for="crig">채비</label><input id="crig" maxlength="100" placeholder="4호 원줄 · 2호 목줄 · 크릴 · 구멍찌"></div>
    <label class="l" for="cnote" id="cnl">한마디 (선택)</label><textarea id="cnote" rows="3" maxlength="500"></textarea>
    <div class="cc cauto" data-cf="auto"><div class="t"><b>자동으로 붙는 정보</b><span id="cidx"></span></div><div id="cenv"></div></div>
    <p class="cerr" id="cerr" role="alert" hidden></p>
    <button class="cbtn gold" id="csend">올리기</button></form>`, true);
  form(); await auto(no);
}
function form() {
  const k = F.kind, s = spot(`c:${F.cy}:${F.cx}`);
  document.querySelectorAll('#csheet [data-seg]').forEach(g => g.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', F[g.dataset.seg] === b.dataset.v)));
  $('#csheet [data-cf=catch]').hidden = k !== 'catch';
  $('#csheet [data-cf=rig]').hidden = k === 'ask'; $('#csheet [data-cf=auto]').hidden = k === 'ask';
  $('#cnl').textContent = k === 'ask' ? '궁금한 점' : '한마디 (선택)';
  $('#cwhere').innerHTML = `<b>${esc(F.vis === 'area' ? areaOf(F.base) + ' 바다' : s.name)}</b>${F.vis === 'private' ? '으로 내 기록에만 남아요. 이 글로는 다른 사람 글이 열리지 않아요.' : '으로 보여요. 정확한 포인트는 저장하지도, 보여 주지도 않아요.'} 자리를 바꾸려면 닫고 지도에서 다시 눌러 보세요.`;
  $('#cph').innerHTML = F.ph.map((p, i) => `<button type="button" data-c="ph" data-i="${i}" aria-label="사진 ${i + 1} 빼기"><img src="${p.url}" alt=""></button>`).join('');
  $('#cadd').hidden = F.ph.length >= 3; $('#cadd').style.display = F.ph.length >= 3 ? 'none' : '';
}
async function auto(no) {
  const id = F.base.id, r = B.R[id], el = $('#cenv');
  if (!r || !r.live) { el.innerHTML = '<p class="ch" style="margin:0">불러오는 중…</p>'; await B.loadPlace(id).catch(() => {}); }
  if (no !== sheetNo || !F) return;
  const d = new Date($('#cwhen').value); F.env = isNaN(d) ? null : envAt(F.base, d);
  $('#cidx').innerHTML = F.env ? idx(F.env.score) : '';
  $('#cenv').innerHTML = F.env ? envGrid(F.env.e) : '<p class="ch" style="margin:0">물때·날씨 자료를 받지 못해서 이번 글에는 붙지 않아요.</p>';
}
// 사진은 작게 줄이고 새 파일로 다시 그림 → 사진 속 촬영 위치(GPS) 정보가 지워짐
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = url; await im.decode();
    const k = Math.min(1, 1280 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    for (const q of [.8, .6, .4]) { const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', q)); if (b && b.size < 1e6) return b; }
    throw new Error('big');
  } finally { URL.revokeObjectURL(url); }
}
const err = t => { const e = $('#cerr'); if (e) { e.textContent = t; e.hidden = !t; if (t) e.scrollIntoView({ block: 'nearest' }); } };
const MSG = { none_today: '"꽝이에요"는 하루 1번이라 오늘은 더 올릴 수 없어요. 내일 다시 올려 주세요.', too_many_today: '오늘 올릴 수 있는 글을 모두 올렸어요. 내일 다시 올려 주세요.', bad_time: '낚시한 때는 최근 3일 안에서 골라 주세요.', login_required: '로그인이 풀렸어요. 닫고 다시 올리기를 눌러 로그인해 주세요.' };
async function send() {
  const v = id => $(id).value.trim(), num = id => { const s = v(id); return s === '' ? null : +s; }, f = F, k = f.kind;
  const d = new Date($('#cwhen').value), size = num('#csize'), cnt = num('#ccnt');
  if (k === 'catch' && !v('#cfish')) return err('어떤 어종인지 적어 주세요.');
  if (k === 'catch' && ((size != null && !(Number.isInteger(size) && size >= 1 && size <= 400)) || (cnt != null && !(Number.isInteger(cnt) && cnt >= 1)))) return err('크기와 마릿수는 숫자로 적어 주세요.');
  if (k === 'ask' && v('#cnote').length < 5) return err('궁금한 점을 다섯 글자 이상 적어 주세요.');
  if (isNaN(d)) return err('낚시한 때를 골라 주세요.');
  const btn = $('#csend'), no = sheetNo; btn.disabled = true; btn.textContent = '올리는 중…'; err('');
  const st = C.sb.storage.from('catch'), up = [];
  try {
    for (const p of f.ph) {
      const name = crypto.randomUUID() + '.jpg', { error } = await st.upload(name, p.blob, { contentType: 'image/jpeg', cacheControl: '86400' });
      if (error) throw new Error('photo'); up.push(name);
    }
    const env = k === 'ask' ? null : f.env;
    await rpc('catch_add', { p: { kind: k, vis: f.vis, ...(f.vis === 'area' ? {} : { cy: f.cy, cx: f.cx }), area: areaOf(f.base), caught_at: d.toISOString(), fish: v('#cfish'), size_cm: size, cnt, rig: k === 'ask' ? '' : v('#crig'), note: v('#cnote'), env: env ? env.e : {}, score: env ? env.score : null, score_ver: env && env.score != null ? SCORE_VER : null, photos: up } });
  } catch (e) {
    if (up.length) st.remove(up).catch(() => {});
    if (no === sheetNo) { btn.disabled = false; btn.textContent = '올리기'; err(MSG[e.message] || (e.message === 'photo' ? '사진을 올리지 못했어요. 사진을 빼거나 잠시 뒤에 다시 눌러 보세요.' : '올리지 못했어요. 잠시 뒤에 다시 눌러 보세요.')); }
    return;
  }
  const key = f.vis === 'area' ? 'a:' + areaOf(f.base) : `c:${f.cy}:${f.cx}`;
  C.fish = ''; await load();
  if (no !== sheetNo) return;
  if (f.vis === 'private') openMine();
  else if (C.rows.some(r => r.key === key)) { const s = spot(key); MAP.map.panTo(new MAP.k.LatLng(s.lat, s.lon)); openSpot(key); }
  else close();
}

// ---- 누르기 ----
document.addEventListener('click', async e => {
  if (e.target.closest('#cwrite')) return void write();
  const fl = e.target.closest('#cflt .chip');
  if (fl) {
    if (fl.dataset.ca) return void openReported();
    if (fl.dataset.cm) return void openMine();
    if (fl.dataset.cd) { C.days = +fl.dataset.cd; return void load(); }
    C.fish = fl.dataset.cs; chips(); draw(); return;
  }
  if (e.target.id === 'csheet' && !F) return close();
  const sg = e.target.closest('#csheet [data-seg] button');
  if (sg) { F[sg.parentNode.dataset.seg] = sg.dataset.v; err(''); return form(); }
  const b = e.target.closest('#csheet [data-c]'); if (!b) return;
  const a = b.dataset.c;
  if (a === 'close') close();
  else if (a === 'spot') openSpot(b.dataset.k);
  else if (a === 'write') write(C.cur && !C.cur.area ? C.cur : null);
  else if (a === 'ph') { URL.revokeObjectURL(F.ph[+b.dataset.i].url); F.ph.splice(+b.dataset.i, 1); form(); }
  else if (a === 'login') { b.disabled = true; try { await login(); } catch { b.disabled = false; err('로그인 화면을 열지 못했어요. 잠시 뒤에 다시 눌러 보세요.'); } }
  else if (a === 'logout') { try { await C.sb.auth.signOut({ scope: 'local' }); } catch {} close(); load(); }
  else if (a === 'dec') {
    b.disabled = true;
    try { await rpc('catch_decide', { p_id: +b.dataset.id, p_hide: b.dataset.h === '1' }); await load(); openReported(); }
    catch { b.disabled = false; b.textContent = '안 됐어요. 다시 눌러 보세요'; }
  }
  else if (a === 'del' || a === 'rep') {
    // 실수로 누르지 않게 한 번 더 누르면 실행
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = a === 'del' ? '한 번 더 누르면 지워져요' : '한 번 더 누르면 신고돼요'; return; }
    if (a === 'rep' && !C.st.login) return askLogin(true);
    b.disabled = true;
    try {
      if (a === 'del') { const ph = await rpc('catch_delete', { p_id: +b.dataset.id }); if (ph && ph.length) C.sb.storage.from('catch').remove(ph).catch(() => {}); b.closest('.cc').remove(); load(); }
      else { await rpc('catch_report', { p_id: +b.dataset.id }); b.textContent = '신고했어요. 확인할게요'; }
    } catch { b.disabled = false; b.textContent = '안 됐어요. 다시 눌러 보세요'; }
  }
});
document.addEventListener('submit', e => { if (e.target.closest('#csheet')) { e.preventDefault(); send(); } });
document.addEventListener('change', async e => {
  if (e.target.id === 'cwhen') return void auto(sheetNo);
  if (e.target.id !== 'cfile') return;
  const f = F, files = [...e.target.files].slice(0, 3 - f.ph.length); e.target.value = ''; err('');
  for (const x of files) { try { const blob = await shrink(x); if (F !== f) return; f.ph.push({ blob, url: URL.createObjectURL(blob) }); form(); } catch { if (F === f) err('이 사진은 열 수 없어요. 다른 사진으로 골라 보세요.'); } }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#csheet').hidden) close(); });

// ---- 지도가 준비되면 시작 ----
let started = false;
async function ready() {
  if (started || !ON || !MAP.map) return; started = true;
  $('#cwrite').hidden = false;
  MAP.k.event.addListener(MAP.map, 'idle', () => { if (C.rows.length) draw(); });
  await load();
  let after = null; try { after = JSON.parse(sessionStorage.getItem('bf_catch_after')); sessionStorage.removeItem('bf_catch_after'); } catch {}
  if (after && Date.now() - after.at < 6e5 && C.st && C.st.login) write(after.sel); // 카카오에서 돌아오면 쓰려던 자리로 이어서
  else if (C.st && C.st.reported && $('#csheet').hidden) openReported(); // 운영자가 지도를 열면 먼저 물어봄
}
window.CATCH = { ready };
// 카카오 로그인에서 돌아온 주소(?code= / ?error=)면 지도 탭을 열어 로그인을 마무리
if (ON && /[?&](code|error)=/.test(location.search)) {
  const bad = /[?&]error=/.test(location.search);
  client().then(sb => sb.auth.getSession()).catch(() => {}).then(() => { try { history.replaceState(null, '', location.pathname + '#map'); } catch {} if (bad) sheet(head('로그인을 마치지 못했어요', '다시 하려면 지도에서 조과 올리기를 눌러 보세요.')); B.go('map'); ready(); });
} else ready();
})();
