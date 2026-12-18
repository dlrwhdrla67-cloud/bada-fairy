// 1회용: 조석예보(고, 저조) API가 받아 주는 지점 코드를 전부 찾아 scripts/stations-found.json 에 저장
import { writeFile } from 'node:fs/promises';
const KEY = process.env.DATA_GO_KR_KEY;
const d = new Date(Date.now() + 9 * 3600e3);
const today = d.toISOString().slice(0, 10).replace(/-/g, '');
const codes = [];
for (let i = 1; i <= 120; i++) codes.push('DT_' + String(i).padStart(4, '0'));
for (let i = 1; i <= 1000; i++) codes.push('SO_' + String(i).padStart(4, '0'));
for (let i = 1; i <= 100; i++) codes.push('IE_' + String(i).padStart(4, '0'));
const found = [], errs = {};
async function probe(code) {
  const u = new URL('https://apis.data.go.kr/1192136/tideFcstHghLw/GetTideFcstHghLwApiService');
  Object.entries({ serviceKey: KEY, obsCode: code, reqDate: today, type: 'json', pageNo: 1, numOfRows: 2 }).forEach(([k, v]) => u.searchParams.set(k, v));
  for (let t = 0; t < 3; t++) {
    try {
      const j = await (await fetch(u, { signal: AbortSignal.timeout(15000) })).json();
      const it = j.body?.items?.item ?? j.response?.body?.items?.item ?? j.body?.items;
      const x = Array.isArray(it) ? it[0] : it;
      if (x && x.obsvtrNm) found.push({ code, name: x.obsvtrNm, lat: +x.lat, lon: +x.lot });
      else errs[j.header?.resultCode ?? j.response?.header?.resultCode ?? '?'] = (errs[j.header?.resultCode ?? '?'] || 0) + 1;
      return;
    } catch (e) { if (t === 2) errs.fail = (errs.fail || 0) + 1; }
  }
}
for (let i = 0; i < codes.length; i += 10) await Promise.all(codes.slice(i, i + 10).map(probe));
found.sort((a, b) => a.code.localeCompare(b.code));
await writeFile('scripts/stations-found.json', JSON.stringify(found, null, 1) + '\n');
console.log('찾은 지점', found.length, '응답코드', JSON.stringify(errs));
console.log(found.map(f => f.code + ' ' + f.name).join('\n'));
