// 홈 보는 방법: 수평선(화면 속 수평선 = 지금 물높이)과 물시계(하루를 시계 하나로, 가운데에 지금 시각)
// index.html의 homeTop이 부름. 값은 모두 넘겨받은 실제 자료에서만 만들고, 없는 값은 '–'로 둠
window.LOOKS = (() => {
const p2 = v => String(v).padStart(2, '0'), hm = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return p2(m / 60 | 0) + ':' + p2(m % 60); };
const FLOAT = `<svg class="hfl" viewBox="0 0 62 170" aria-hidden="true"><defs><linearGradient id="hf1"><stop offset="0" stop-color="#0a2c70"/><stop offset=".32" stop-color="#3f7fdc"/><stop offset=".5" stop-color="#1b52ad"/><stop offset="1" stop-color="#061c4b"/></linearGradient><linearGradient id="hf2"><stop offset="0" stop-color="#b9c8dc"/><stop offset=".34" stop-color="#fff"/><stop offset="1" stop-color="#8ea4c4"/></linearGradient><linearGradient id="hf3"><stop offset="0" stop-color="#c98a12"/><stop offset=".4" stop-color="#ffe6a3"/><stop offset="1" stop-color="#b87a0a"/></linearGradient><linearGradient id="hf4" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1557b8" stop-opacity=".35"/><stop offset="1" stop-color="#0a3480" stop-opacity=".92"/></linearGradient></defs><path d="M31 128V170" stroke="#d7e8ff" stroke-opacity=".45" stroke-width="1.2"/><rect x="28" y="4" width="6" height="42" rx="3" fill="url(#hf3)"/><path d="M24 46h14c8 8 13 18 13 30H11c0-12 5-22 13-30z" fill="url(#hf2)"/><path d="M11 76h40c0 24-10 42-17 52h-6C21 118 11 100 11 76z" fill="url(#hf1)"/><path d="M11 90c0 16 11 32 17 38h6c7-9 15-22 17-38z" fill="url(#hf4)"/><path d="M4 92h54" stroke="#fff" stroke-opacity=".75" stroke-width="1.5" stroke-linecap="round"/></svg>`;

// ---- 수평선 ----
// c: {head, cells, T, f, nx, ex, sun, t, left, H}
function horizon(c) {
  const hs = c.ex.map(x => x[2]), mn = Math.min(...hs), mx = Math.max(...hs), top = 205, bot = c.H - 238, Y = v => Math.max(top, Math.min(bot, top + (mx - v) / ((mx - mn) || 1) * (bot - top)));
  const lv = Math.round(c.T.at(c.t)), h = Math.round(Y(lv)), nx = c.nx, pv = c.ex.filter(x => tm(x[0]) <= c.t).pop();
  const ny = nx && Math.round(Y(nx[2])), py = pv && Math.round(Y(pv[2])), mk = (y, n, a) => `<span class="mk" style="top:${y}px">${n} ${a}</span>`;
  const row = (n, k) => `<div><dt>${n}</dt>${c.ex.filter(x => x[1] === k).map(x => `<dd class="${tm(x[0]) < c.t ? 'p' : nx && nx[0] === tm(x[0]) ? 'x' : ''}">${x[0]}</dd>`).join('')}</div>`;
  return `<header class="hd hz" style="height:${c.H}px;--h:${h}px"><div class="sea" aria-hidden="true"></div>${c.head}
  ${FLOAT}${nx && Math.abs(ny - h) > 27 ? mk(ny, nx[1], hm(nx[0])) : ''}${pv && Math.abs(py - h) > 27 && (!nx || Math.abs(py - ny) > 27) ? mk(py, pv[1], pv[0]) : ''}<span class="mk cu" style="top:${h}px">지금 ${lv}cm</span>
  <div class="low"><div class="v4">${c.cells}</div><dl class="t3">${row('만조', '만조')}${row('간조', '간조')}${c.sun.length ? `<div><dt>일출, 일몰</dt>${c.sun.map(s => `<dd class="${s[1] < c.t ? 'p' : ''}">${hm(s[1])}</dd>`).join('')}</div>` : ''}</dl></div></header>`;
}
const tm = s => { const [a, b] = s.split(':'); return +a * 60 + +b; };

// ---- 물시계 ---- 맨 위가 낮 12시, 맨 아래가 밤 0시. 파란 띠의 두께가 물높이
const A = m => (m / 1440 * 360 + 180) * Math.PI / 180, PT = (m, r) => [200 + r * Math.sin(A(m)), 200 - r * Math.cos(A(m))].map(v => +v.toFixed(1)), P = (m, r) => PT(m, r).join(' ');
const arc = (a, b, r1, r2) => { const l = (b - a + 1440) % 1440 > 720 ? 1 : 0; return `M${P(a, r2)}A${r2} ${r2} 0 ${l} 1 ${P(b, r2)}L${P(b, r1)}A${r1} ${r1} 0 ${l} 0 ${P(a, r1)}Z`; };
let C = null, HT = null; // HT: 바늘을 돌려 보고 있는 시각(분). 없으면 지금
function clock(c) {
  C = c;
  const hs = c.ex.map(x => x[2]), mn = Math.min(...hs), mx = Math.max(...hs), RR = v => 101 + Math.max(0, Math.min(1, (v - mn) / ((mx - mn) || 1))) * 37, q = [];
  for (let m = 0; m <= 1440; m += 10) q.push(P(m, RR(c.T.at(m))));
  let tk = ''; for (let i = 0; i < 96; i++) { const b = i % 4 === 0; tk += `<path d="M${P(i * 15, 186)}L${P(i * 15, b ? 178 : 182)}" stroke="#fff" stroke-opacity="${b ? 1 : .45}" stroke-width="${b ? 2 : 1}"/>`; }
  const ex = c.ex.map(x => [tm(x[0]), x[1], x[2]]);
  return `<header class="hd ck">${c.head2}<div class="dial" role="slider" tabindex="0" aria-label="하루 물때 시계. 돌리면 그 시각의 바다가 나와요" aria-valuemin="0" aria-valuemax="1439"><svg viewBox="0 0 400 400" aria-hidden="true"><defs><radialGradient id="kdg" cx=".42" cy=".3" r=".85"><stop offset="0" stop-color="#2a66c6"/><stop offset=".5" stop-color="#124092"/><stop offset="1" stop-color="#061c48"/></radialGradient><radialGradient id="kwg" gradientUnits="userSpaceOnUse" cx="200" cy="200" r="140"><stop offset=".68" stop-color="#2f78dc"/><stop offset="1" stop-color="#a5d0ff"/></radialGradient><radialGradient id="kcg" cx=".4" cy=".28" r=".9"><stop offset="0" stop-color="#1c4d9f"/><stop offset="1" stop-color="#061a42"/></radialGradient></defs>
  <circle cx="200" cy="200" r="190" fill="url(#kdg)"/>${c.sun.length ? `<path d="${arc(c.sun[1][1], c.sun[0][1], 99, 190)}" fill="#010a20" fill-opacity=".42"/>` : ''}${tk}
  <path d="M${q.join('L')}Z" fill="url(#kwg)"/>
  ${[0, 3, 6, 9, 12, 15, 18, 21].map(h => { const [x, y] = PT(h * 60, 163); return ex.some(a => { const d = Math.abs(a[0] - h * 60); return Math.min(d, 1440 - d) < 62; }) ? '' : `<text x="${x}" y="${y + 6}" text-anchor="middle" fill="#dbe8fb" font-size="17" font-weight="600">${h}</text>`; }).join('')}
  <g class="hand"><path d="M196.5 108L198.500 22h3l2 86z" fill="#ffd166"/><path d="M200 9l8 15h-16z" fill="#ffd166"/></g>
  ${ex.map(a => { const [x, y] = PT(a[0], 157), [u, v] = PT(a[0], RR(a[2])), on = c.nx && a[0] === c.nx[0]; return `<circle cx="${u}" cy="${v}" r="4.5" fill="${on ? '#ffd166' : '#fff'}"/><g transform="translate(${x} ${y})"><rect x="-31" y="-20" width="62" height="40" rx="11" fill="${on ? '#ffd166' : '#04173d'}"/><text y="-4" text-anchor="middle" font-size="14" font-weight="600" fill="${on ? '#3a2600' : '#c9dcf8'}">${a[1]}</text><text y="13" text-anchor="middle" font-size="17" font-weight="700" fill="${on ? '#241800' : '#fff'}">${hm(a[0])}</text></g>`; }).join('')}
  <circle cx="200" cy="200" r="101" fill="url(#kcg)"/><circle cx="200" cy="200" r="100" fill="none" stroke="#fff" stroke-opacity=".19"/></svg><div class="dc"></div></div><div class="v4 kv"></div><button type="button" class="nowb" data-lknow hidden>지금으로</button></header>`;
}
function paint(el) {
  const d = el.querySelector('.dial'); if (!d || !C) return;
  const m = HT ?? C.t, on = HT != null, f = C.flow(m), lv = Math.round(C.T.at(m));
  d.querySelector('.hand').setAttribute('transform', `rotate(${m / 1440 * 360 + 180} 200 200)`);
  d.querySelector('.dc').innerHTML = !on && C.nx ? `<span class="l">지금</span><b class="n">${hm(m)}</b><span class="f">${C.nx[1]}까지</span><span class="f2">${C.left(C.nx[0] - m)}</span>` : `<span class="l">오늘</span><b class="n">${hm(m)}</b><span class="f">${f.t}</span><span class="f2">${lv}cm</span>`;
  el.querySelector('.kv').innerHTML = C.cellsAt(on ? Math.floor(m / 60) : null);
  el.querySelector('.nowb').hidden = !on;
  d.setAttribute('aria-valuenow', m); d.setAttribute('aria-valuetext', `${hm(m)}, 물높이 ${lv}cm, ${f.t}`);
}
// 바늘은 바깥 테에서만 잡히게 해서, 가운데나 화면을 밀 때는 평소처럼 스크롤됨
let on = null;
const turn = e => { const r = on.getBoundingClientRect(), a = Math.atan2(e.clientX - r.left - r.width / 2, -(e.clientY - r.top - r.height / 2)) * 180 / Math.PI; let m = Math.round(((a + 540) % 360) / 360 * 144) * 10 % 1440; HT = Math.abs(m - C.t) < 8 ? null : m; paint(on.closest('.ck')); };
document.addEventListener('pointerdown', e => { const d = e.target.closest && e.target.closest('.dial'); if (!d) return; const r = d.getBoundingClientRect(), q = Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) / r.width; if (q < .25 || q > .52) return; on = d; turn(e); });
document.addEventListener('pointermove', e => { if (on) turn(e); });
for (const n of ['pointerup', 'pointercancel']) document.addEventListener(n, () => { on = null; });
document.addEventListener('touchmove', e => { if (on) e.preventDefault(); }, { passive: false });
document.addEventListener('keydown', e => { const d = e.target.closest && e.target.closest('.dial'), s = { ArrowRight: 10, ArrowUp: 10, ArrowLeft: -10, ArrowDown: -10, PageUp: 60, PageDown: -60 }[e.key]; if (!d || !s) return; e.preventDefault(); HT = ((HT ?? C.t) + s + 1440) % 1440; paint(d.closest('.ck')); });
document.addEventListener('click', e => { const b = e.target.closest('[data-lknow]'); if (b) { HT = null; const k = b.closest('.ck'); paint(k); k.querySelector('.dial').focus({ preventScroll: true }); } });
return { horizon, clock, paint, reset() { HT = null; } };
})();
