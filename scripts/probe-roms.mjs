// 1회용: ROMS 수온 예보를 관측소 실측과 견줘 보기 (시간대, 어긋남 크기). 합치기 전에 지움
import { writeFile, mkdir, readFile } from 'node:fs/promises';
const KEY = process.env.DATA_GO_KR_KEY || '';
const hide = s => String(s).split(KEY).join('***');
const st = JSON.parse(await readFile('scripts/tide-stations.json', 'utf8')).filter(s => s.code.startsWith('DT_'));
const KST = 9 * 3600e3, now = new Date(Date.now() + KST);
const today = now.toISOString().slice(0, 10).replace(/-/g, '');
async function get(url, q) {
  const u = new URL(url); for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v); u.searchParams.set('serviceKey', KEY);
  for (let i = 0; i < 3; i++) { try { const r = await fetch(u, { signal: AbortSignal.timeout(40000) }); const t = await r.text(); const j = JSON.parse(t); const b = j.response?.body || j.body; let it = b?.items?.item ?? b?.items; if (!Array.isArray(it)) it = it ? [it] : []; return { items: it, total: +b?.totalCount || 0, code: (j.response?.header || j.header || {}).resultCode }; } catch { await new Promise(r => setTimeout(r, 1500)); } }
  return { items: [], total: 0, code: 'ERR' };
}
async function roms(lat, lon, dy, dx) {
  const q = { type: 'json', ymin: (lat - dy).toFixed(5), ymax: (lat + dy).toFixed(5), xmin: (lon - dx).toFixed(5), xmax: (lon + dx).toFixed(5), numOfRows: 300 };
  let all = [], page = 1, total = 0;
  for (;;) { const r = await get('https://apis.data.go.kr/1192136/roms/GetRomsApiService', { ...q, pageNo: page }); all = all.concat(r.items); total = r.total; if (!r.items.length || all.length >= total || page >= 4) break; page++; }
  return all;
}
const out = [];
const stats = (a, b) => { const n = a.length; if (n < 4) return null; const ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n; let sab = 0, saa = 0, sbb = 0, se = 0; for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; se += (a[i] - b[i] - (ma - mb)) ** 2; } return { n, bias: +(ma - mb).toFixed(2), r: +(sab / Math.sqrt(saa * sbb || 1)).toFixed(3), rmseAfterBias: +Math.sqrt(se / n).toFixed(3) }; };
for (const s of st.slice(0, 40)) {
  const ob = await get('https://apis.data.go.kr/1192136/dtRecent/GetDTRecentApiService', { obsCode: s.code, reqDate: today, type: 'json', pageNo: 1, numOfRows: 300, min: 60 });
  const o = {}; let slat = s.lat, slon = s.lon;
  for (const x of ob.items) { const t = String(x.obsrvnDt); const w = Number(x.wtem); if (x.wtem !== null && x.wtem !== '' && w > 0 && /:00$/.test(t)) o[t.replace(/\D/g, '').slice(0, 10)] = w; if (x.lat) { slat = +x.lat; slon = +x.lot; } }
  if (Object.keys(o).length < 6) { out.push({ code: s.code, name: s.name, skip: 'obs ' + Object.keys(o).length }); continue; }
  let rows = [], used = 0;
  for (const [dy, dx] of [[0.0145, 0.016], [0.03, 0.03], [0.06, 0.06]]) { rows = await roms(slat, slon, dy, dx); used = dy; if (rows.length) break; }
  if (!rows.length) { out.push({ code: s.code, name: s.name, skip: 'roms none', obsN: Object.keys(o).length }); continue; }
  // 가장 가까운 점의 178칸
  const by = {}; for (const x of rows) (by[x.lat + ',' + x.lot] ||= []).push(x);
  let best = null, bd = 1e9; for (const [k, v] of Object.entries(by)) { if (v.length < 100) continue; const [la, lo] = k.split(',').map(Number); const d = Math.hypot((la - slat) * 110.5, (lo - slon) * 111.3 * Math.cos(slat * Math.PI / 180)); if (d < bd) { bd = d; best = { k, v }; } }
  if (!best) { out.push({ code: s.code, name: s.name, skip: 'no full point' }); continue; }
  const rm = {}; for (const x of best.v) rm[String(x.predcDt).replace(/\D/g, '').slice(0, 10)] = Number(x.wtem);
  const keys = Object.keys(o).sort();
  const shift = (k, h) => { const y = +k.slice(0, 4), mo = +k.slice(4, 6) - 1, d = +k.slice(6, 8), hh = +k.slice(8, 10); const t = new Date(Date.UTC(y, mo, d, hh + h)); return t.toISOString().slice(0, 13).replace(/\D/g, ''); };
  const res = { code: s.code, name: s.name, distKm: +bd.toFixed(1), box: used, romsFirst: best.v[0].predcDt, romsLast: best.v[best.v.length - 1].predcDt, obsFirst: keys[0], obsLast: keys[keys.length - 1] };
  for (const [name, h] of [['romsIsKST', 0], ['romsIsUTC', 9]]) { // UTC면 ROMS 시각 + 9시간 = 한국 시각
    const a = [], b = [];
    for (const k of keys) { const rk = shift(k, -h); if (rm[rk] !== undefined) { a.push(o[k]); b.push(rm[rk]); } }
    res[name] = stats(a, b); // bias = obs - roms
  }
  // 같은 한국 시각에서 현재(마지막 관측)와 ROMS 값
  const lastK = keys[keys.length - 1]; res.nowObs = o[lastK]; res.nowRomsKST = rm[lastK]; res.nowRomsUTC = rm[shift(lastK, -9)];
  out.push(res); console.log(JSON.stringify(res));
  await new Promise(r => setTimeout(r, 500));
}
await mkdir('probe-out', { recursive: true });
await writeFile('probe-out/roms.json', JSON.stringify(out, null, 1));
console.log('done', out.length);
