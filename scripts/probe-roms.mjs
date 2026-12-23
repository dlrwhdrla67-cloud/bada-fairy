// 1회용: ROMS 수치예측모델 응답 모양 확인 (합치기 전에 지움)
import { writeFile, mkdir } from 'node:fs/promises';
const KEY = process.env.DATA_GO_KR_KEY || '';
const pts = { 영흥도: [37.254, 126.474], 여수: [34.52, 127.748], 속초: [38.209, 128.598], 제주: [33.239, 126.561], 욕지도: [34.632, 128.262], 육지_용인: [37.24, 127.18] };
const out = {};
const hide = s => String(s).split(KEY).join('***');
async function get(q) {
  const u = new URL('https://apis.data.go.kr/1192136/roms/GetRomsApiService');
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
  u.searchParams.set('serviceKey', KEY);
  const r = await fetch(u, { signal: AbortSignal.timeout(40000) });
  return { status: r.status, text: await r.text() };
}
for (const [name, [lat, lon]] of Object.entries(pts)) {
  for (const [dy, dx] of [[0.0145, 0.016], [0.03, 0.03]]) {
    const key = `${name}_${dy}`;
    const t0 = Date.now();
    try {
      const q = { type: 'json', ymin: (lat - dy).toFixed(5), ymax: (lat + dy).toFixed(5), xmin: (lon - dx).toFixed(5), xmax: (lon + dx).toFixed(5), pageNo: 1, numOfRows: 300 };
      const { status, text } = await get(q);
      let info = { status, ms: Date.now() - t0 };
      try {
        const j = JSON.parse(text); const b = j.response?.body || j.body; const h = j.response?.header || j.header;
        let it = b?.items?.item ?? b?.items; if (!Array.isArray(it)) it = it ? [it] : [];
        info.header = h; info.total = b?.totalCount; info.n = it.length;
        const ptsSet = new Map(); for (const x of it) { const k = x.lat + ',' + x.lot; ptsSet.set(k, (ptsSet.get(k) || 0) + 1); }
        info.points = [...ptsSet.entries()];
        info.first = it.slice(0, 3); info.last = it.slice(-2);
        info.wtemNull = it.filter(x => x.wtem === null || x.wtem === undefined || x.wtem === '' || x.wtem === '-').length;
        info.times = [...new Set(it.map(x => x.predcDt))].slice(0, 3).concat(['...', ...[...new Set(it.map(x => x.predcDt))].slice(-2)]);
        info.keys = it[0] ? Object.keys(it[0]) : null;
      } catch { info.raw = hide(text.slice(0, 500)); }
      out[key] = info;
      console.log(key, JSON.stringify({ status, ms: info.ms, total: info.total, n: info.n, points: info.points, wtemNull: info.wtemNull, keys: info.keys }));
      if (info.first) console.log(JSON.stringify(info.first[0]), JSON.stringify(info.last[1]));
      else console.log(info.raw);
    } catch (e) { out[key] = { err: hide(e.message) }; console.log(key, 'ERR', hide(e.message)); }
    await new Promise(r => setTimeout(r, 800));
  }
}
// 쪽수: 첫 점 한 곳에서 2쪽도 받아 보기
try {
  const [lat, lon] = pts.영흥도;
  const q = { type: 'json', ymin: (lat - 0.03).toFixed(5), ymax: (lat + 0.03).toFixed(5), xmin: (lon - 0.03).toFixed(5), xmax: (lon + 0.03).toFixed(5), pageNo: 2, numOfRows: 300 };
  const { status, text } = await get(q); const j = JSON.parse(text); const b = j.response?.body || j.body;
  let it = b?.items?.item ?? b?.items; if (!Array.isArray(it)) it = it ? [it] : [];
  out.page2 = { status, n: it.length, total: b?.totalCount, first: it[0], last: it[it.length - 1] };
  console.log('page2', JSON.stringify(out.page2));
} catch (e) { console.log('page2 ERR', hide(e.message)); }
await mkdir('probe-out', { recursive: true });
await writeFile('probe-out/roms.json', JSON.stringify(out, null, 1));
