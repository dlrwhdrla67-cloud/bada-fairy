// 1회용: ROMS 수치예측모델 응답 모양 확인 (합치기 전에 지움)
import { writeFile, mkdir } from 'node:fs/promises';
const KEY = process.env.DATA_GO_KR_KEY || '';
const pts = { 영흥도: [37.254, 126.474], 여수: [34.52, 127.748], 속초: [38.209, 128.598], 제주: [33.239, 126.561], 욕지도: [34.632, 128.262] };
const out = {};
const hide = s => String(s).split(KEY).join('***');
for (const [name, [lat, lon]] of Object.entries(pts)) {
  for (const d of [0.02, 0.1, 0.3]) {
    const u = new URL('https://apis.data.go.kr/1192136/roms');
    const q = { type: 'json', ymin: lat - d, ymax: lat + d, xmin: lon - d, xmax: lon + d, pageNo: 1, numOfRows: 300 };
    for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
    u.searchParams.set('serviceKey', KEY);
    const t0 = Date.now();
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(30000) });
      const text = await r.text();
      let n = null, first = null, tot = null;
      try { const j = JSON.parse(text); const b = j.response?.body || j.body; tot = b?.totalCount; let it = b?.items?.item ?? b?.items; if (!Array.isArray(it)) it = it ? [it] : []; n = it.length; first = it.slice(0, 3); } catch {}
      out[`${name}_${d}`] = { status: r.status, ms: Date.now() - t0, n, tot, first, head: hide(text.slice(0, 600)) };
      console.log(name, d, r.status, Date.now() - t0 + 'ms', 'rows', n, 'total', tot);
      if (first) console.log(JSON.stringify(first));
      else console.log(hide(text.slice(0, 300)));
    } catch (e) { out[`${name}_${d}`] = { err: hide(e.message) }; console.log(name, d, 'ERR', hide(e.message)); }
    await new Promise(r => setTimeout(r, 800));
  }
}
await mkdir('probe-out', { recursive: true });
await writeFile('probe-out/roms.json', JSON.stringify(out, null, 1));
