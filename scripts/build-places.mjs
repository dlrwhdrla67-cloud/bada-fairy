// 전국 지역 목록 만들기 (가끔 한 번씩만 실행)
// 결과: data/places.json  — 지역 이름·좌표·행정구역 + 가장 가까운 조석예보 지점·기상청 격자·수온 관측소
//
// 이름과 좌표는 공공·공개 자료에서만 가져옵니다.
//   - 국립해양조사원 조석예보 지점 (scripts/tide-stations.json, API로 확인한 134곳)
//   - 오픈스트리트맵(© OpenStreetMap contributors, ODbL): 항구·마리나·해변·방파제·섬
//   - 오픈스트리트맵 지명 검색(Nominatim): 아래 점검에서 빠진 곳으로 나온 지명의 좌표
// 바다타임 목록은 "빠진 곳이 있는지" 확인하는 데만 씁니다. 그쪽 좌표나 물때 값은 쓰지 않습니다.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const UA = { 'User-Agent': 'bada-fairy-build/0.2 (one-time place list build)', 'Accept-Language': 'ko' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CACHE_FILE = join(ROOT, 'scripts', 'geocache.json');
let cache = {}; try { cache = JSON.parse(await readFile(CACHE_FILE, 'utf8')); } catch {}

// ---------- 거리, 격자 ----------
const R = Math.PI / 180;
const km = (a, b) => { const x = (b.lon - a.lon) * R * Math.cos((a.lat + b.lat) / 2 * R), y = (b.lat - a.lat) * R; return Math.sqrt(x * x + y * y) * 6371; };
function grid(lat, lon) {
  const RE = 6371.00877, GRID = 5.0, SLAT1 = 30, SLAT2 = 60, OLON = 126, OLAT = 38, XO = 43, YO = 136;
  const re = RE / GRID, s1 = SLAT1 * R, s2 = SLAT2 * R, olon = OLON * R, olat = OLAT * R;
  const sn = Math.log(Math.cos(s1) / Math.cos(s2)) / Math.log(Math.tan(Math.PI / 4 + s2 / 2) / Math.tan(Math.PI / 4 + s1 / 2));
  const sf = Math.pow(Math.tan(Math.PI / 4 + s1 / 2), sn) * Math.cos(s1) / sn;
  const ro = re * sf / Math.pow(Math.tan(Math.PI / 4 + olat / 2), sn);
  const ra = re * sf / Math.pow(Math.tan(Math.PI / 4 + lat * R / 2), sn);
  let th = lon * R - olon; if (th > Math.PI) th -= 2 * Math.PI; if (th < -Math.PI) th += 2 * Math.PI; th *= sn;
  return [Math.floor(ra * Math.sin(th) + XO + 0.5), Math.floor(ro - ra * Math.cos(th) + YO + 0.5)];
}

// ---------- 행정구역 정리 ----------
const SIDO = [['인천', '인천'], ['경기', '경기'], ['충청남', '충남'], ['충남', '충남'], ['전북', '전북'], ['전라북', '전북'], ['전남', '전남'], ['전라남', '전남'], ['광주', '전남'],
  ['경상남', '경남'], ['경남', '경남'], ['부산', '부산'], ['울산', '울산'], ['경상북', '경북'], ['경북', '경북'], ['강원', '강원'], ['제주', '제주']];
const sidoOf = s => { s = String(s || ''); for (const [k, v] of SIDO) if (s.includes(k)) return v; return null; };
const WEST_JN = ['영광', '함평', '무안', '목포', '신안'];
function seaOf(sido, sgg, lon) {
  if (sido === '제주') return '제주';
  if (['인천', '경기', '충남', '전북'].includes(sido)) return '서해';
  if (sido === '전남') return WEST_JN.some(w => (sgg || '').includes(w)) ? '서해' : '남해';
  if (['부산', '경남'].includes(sido)) return '남해';
  if (['울산', '경북', '강원'].includes(sido)) return '동해';
  return lon < 126.9 ? '서해' : lon > 129 ? '동해' : '남해';
}
function admin(addr) {
  const sido = sidoOf(addr.province || addr.state || addr.city || '') || sidoOf(addr.city) || sidoOf(JSON.stringify(addr));
  // 시·군 우선 (화성시 만세구 → 화성시), 광역시는 군·구
  const metro = /광역시|특별시/.test(addr.city || '');
  const sgg = addr.county || (!metro && addr.city ? addr.city : null) || addr.borough || (metro ? addr.city_district : null) || addr.town || null;
  return { sido, sgg };
}

// ---------- Nominatim (초당 1회 이하) ----------
let lastCall = 0, calls = 0;
async function nomi(path, params) {
  const key = path + '?' + new URLSearchParams(params);
  if (cache[key] !== undefined) return cache[key];
  const wait = 1100 - (Date.now() - lastCall); if (wait > 0) await sleep(wait);
  lastCall = Date.now();
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch('https://nominatim.openstreetmap.org/' + key + '&format=jsonv2&addressdetails=1&accept-language=ko', { headers: UA, signal: AbortSignal.timeout(30000) });
      if (r.status === 429) { await sleep(30000); continue; }
      const j = await r.json();
      if (++calls % 200 === 0) await writeFile(CACHE_FILE, JSON.stringify(cache) + '\n');
      const slim = x => x && { lat: x.lat, lon: x.lon, address: x.address && (({ province, state, city, county, city_district, borough, town }) => ({ province, state, city, county, city_district, borough, town }))(x.address) };
      cache[key] = Array.isArray(j) ? j.map(slim) : slim(j); return cache[key];
    } catch { await sleep(5000); }
  }
  return null;
}

// ---------- 1. 조석예보 지점 ----------
const tides = JSON.parse(await readFile(join(ROOT, 'scripts', 'tide-stations.json'), 'utf8'));
const OFFSHORE = /초$|탄$|등표|이어도|기점/; // 바다 한가운데 암초·기점은 지역으로는 빼고 물때 기준으로만 사용
const obsStations = tides.filter(t => t.code.startsWith('DT_')); // 실시간 수온은 DT_ 관측소만

// ---------- 2. 오픈스트리트맵 해안 지물 ----------
const Q_MAIN = `[out:json][timeout:300];
area["ISO3166-1"="KR"][admin_level=2]->.kr;
( nwr["harbour"="yes"]["name"](area.kr); nwr["seamark:type"="harbour"]["name"](area.kr); nwr["landuse"="harbour"]["name"](area.kr);
  nwr["leisure"="marina"]["name"](area.kr); nwr["natural"="beach"]["name"](area.kr); nwr["man_made"="breakwater"]["name"](area.kr);
  nwr["man_made"="pier"]["name"](area.kr); nwr["place"="island"]["name"](area.kr); nwr["place"="islet"]["name"](area.kr);
  nwr["amenity"="ferry_terminal"]["name"](area.kr); nwr["man_made"="lighthouse"]["name"](area.kr);
  nwr["natural"~"^(cape|peninsula|bay|rock)$"]["name"](area.kr); );
out tags center;`;
const Q_VIL = `[out:json][timeout:300];
area["ISO3166-1"="KR"][admin_level=2]->.kr;
node["place"~"^(village|hamlet|locality|isolated_dwelling|neighbourhood|quarter)$"]["name"](area.kr);
out tags;`;
async function overpass(q, label) {
  for (let round = 0; round < 3; round++) for (const ep of ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
    try {
      const r = await fetch(ep, { method: 'POST', headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(360000) });
      const j = JSON.parse(await r.text());
      if (j.remark && /error|timed out|runtime/i.test(j.remark)) throw new Error('불완전 응답: ' + j.remark.slice(0, 80));
      console.log('Overpass OK', label, ep, j.elements.length); return j;
    } catch (e) { console.log('Overpass 실패', label, ep, String(e).slice(0, 100)); await sleep(15000); }
  }
  throw new Error('오픈스트리트맵 자료를 못 받았어요: ' + label);
}
const main = await overpass(Q_MAIN, '해안 지물'), vil = await overpass(Q_VIL, '마을');
const osm = { elements: [...main.elements, ...vil.elements] };
const EXTRA = t => t.amenity === 'ferry_terminal' || t.man_made === 'lighthouse' || ['cape', 'peninsula', 'bay', 'rock'].includes(t.natural) || ['village', 'hamlet', 'locality', 'isolated_dwelling', 'neighbourhood', 'quarter'].includes(t.place);
const kindOf = t => EXTRA(t) ? 'islet' : t.place === 'islet' ? 'islet' : t.place === 'island' ? '섬' : t.natural === 'beach' ? '해변' : t.leisure === 'marina' ? '마리나' : t.man_made === 'pier' ? '선착장' : t.man_made === 'breakwater' ? '방파제' : '항구';
const osmFeat = osm.elements.map(e => ({ name: (e.tags['name:ko'] || e.tags.name).replace(/\s*\(.*?\)\s*/g, '').trim(), lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon, kind: kindOf(e.tags) }))
  .filter(f => f.lat && f.name && /[가-힣]/.test(f.name));

// ---------- 3. 바다타임 지명 (빠진 곳 점검용) ----------
const bada = [];
for (const k of [0, 1, 2, 3]) {
  const h = await (await fetch('https://www.badatime.com/time-map/' + k, { headers: UA })).text();
  const v1 = h.split('id="view2"')[0];
  for (const part of v1.split('class="title-div1"').slice(1)) {
    const region = (part.match(/&nbsp;?([^<]+)</) || [])[1]?.trim() || '';
    for (const m of part.matchAll(/href="\/\d+\/tide"><div class="\w+">([^<]+)</g)) bada.push({ name: m[1].trim(), region });
  }
  await sleep(1500);
}
console.log('바다타임 지명', bada.length);

// ---------- 4. 지역 목록 만들기 ----------
const norm = s => s.replace(/\s/g, '').replace(/(항|포구|선착장|방파제|해수욕장|해변|어항|항구|나루터|나루)$/, '');
const places = [];
const add = p => {
  // 같은 이름이 2km 안에 이미 있으면 합침
  if (places.some(q => norm(q.n) === norm(p.n) && km(q, p) < 2)) return false;
  places.push(p); return true;
};

for (const t of tides) if (!OFFSHORE.test(t.name)) add({ n: t.name.replace(/_.*$/, ''), lat: t.lat, lon: t.lon, src: '해양조사원 지점' });

const osmByNorm = {};
for (const f of osmFeat) (osmByNorm[norm(f.name)] ||= []).push(f);

// 오픈스트리트맵: 작은 바위섬(islet)은 바다타임 점검에서 필요한 것만 넣음
for (const f of osmFeat) if (f.kind !== 'islet') add({ n: f.name, lat: f.lat, lon: f.lon, src: 'OSM ' + f.kind });

// 행정구역 붙이기 (역지오코딩)
async function withAdmin(p) {
  const j = await nomi('reverse', { lat: p.lat.toFixed(5), lon: p.lon.toFixed(5), zoom: 10 });
  const a = admin(j?.address || {});
  p.sido = a.sido; p.sgg = a.sgg;
}
for (const p of places) await withAdmin(p);

// 바다타임 지명과 대조 → 없는 곳은 지명 검색으로 좌표를 찾아 추가
const regionMatch = (p, region) => {
  const words = region.split(/\s+/).map(w => w.replace(/(광역시|특별자치도|특별자치시|특별시|도)$/, ''));
  const sido = sidoOf(region);
  const sgg = words[1] ? words[1].replace(/(시|군|구)$/, '') : null;
  return (!sido || p.sido === sido) && (!sgg || (p.sgg || '').includes(sgg));
};
const missing = [], added = [];
for (const b of bada) {
  const hit = places.find(p => norm(p.n) === norm(b.name) && regionMatch(p, b.region));
  if (hit) { hit.bm = true; continue; }
  // 오픈스트리트맵 바위섬 중에 같은 이름이 있으면 그걸 씀
  let found = null;
  const nearCoast = f => tides.some(t => km(f, t) < 15);
  for (const f of (osmByNorm[norm(b.name)] || []).filter(nearCoast).slice(0, 6)) {
    const p = { n: b.name, lat: f.lat, lon: f.lon, src: 'OSM ' + (f.kind === 'islet' ? '지명' : f.kind) };
    await withAdmin(p);
    if (regionMatch(p, b.region)) { found = p; break; }
  }
  if (!found) {
    const base = b.name.replace(/(선착장|방파제|해수욕장|해변|포구|항|방조제|어항)$/, '');
    for (const qq of [b.name, `${b.name} ${b.region}`, base !== b.name ? base : null].filter(Boolean)) {
      const res = await nomi('search', { q: qq, countrycodes: 'kr', limit: 10 });
      for (const r of res || []) {
        const a = admin(r.address || {});
        const p = { n: b.name, lat: +r.lat, lon: +r.lon, sido: a.sido, sgg: a.sgg, src: 'OSM 지명검색' };
        if (regionMatch(p, b.region)) { found = p; break; }
      }
      if (found) break;
    }
  }
  if (found) found.bm = true;
  if (found && add(found)) added.push(b.name);
  else if (!found) missing.push(b);
}

// ---------- 5. 물때·날씨·수온 기준 붙이기 ----------
const out = [];
for (const p of places) {
  if (!p.sido) continue; // 행정구역을 못 찾은 곳(국외·바다 한가운데)은 뺌
  let bt = null, bd = 1e9; for (const t of tides) { const d = km(p, t); if (d < bd) { bd = d; bt = t; } }
  let bo = null, od = 1e9; for (const t of obsStations) { const d = km(p, t); if (d < od) { od = d; bo = t; } }
  if (bd > 60) continue; // 내륙 깊숙한 곳
  if (!p.bm && !p.src.includes('해양조사원') && bd > 12) continue; // 강·호수의 섬·해변일 가능성이 큼
  const [nx, ny] = grid(p.lat, p.lon);
  out.push({ n: p.n, sido: p.sido, sgg: p.sgg || '', sea: seaOf(p.sido, p.sgg, p.lon), lat: +p.lat.toFixed(4), lon: +p.lon.toFixed(4),
    t: bt.code, tn: bt.name.replace(/_.*$/, ''), td: +bd.toFixed(1), g: nx + '_' + ny, o: od <= 30 ? bo.code : null, src: p.src });
}
out.sort((a, b) => (a.sea + a.sido + a.sgg + a.n).localeCompare(b.sea + b.sido + b.sgg + b.n, 'ko'));
out.forEach((p, i) => { p.id = 'p' + i; });

await writeFile(CACHE_FILE, JSON.stringify(cache) + '\n');
await mkdir(join(ROOT, 'data'), { recursive: true });
await writeFile(join(ROOT, 'data', 'places.json'), JSON.stringify({ built: new Date().toISOString(), places: out }) + '\n');
await writeFile(CACHE_FILE, JSON.stringify(cache) + '\n');

const grids = new Set(out.map(p => p.g));
const by = {}; for (const p of out) by[p.sea] = (by[p.sea] || 0) + 1;
console.log('지역 수', out.length, JSON.stringify(by), '격자 수', grids.size, '조석지점', new Set(out.map(p => p.t)).size);
console.log('바다타임 대조: 새로 찾아 넣은 곳', added.length, '못 찾은 곳', missing.length);
console.log('FAR10', out.filter(p => p.td > 10).length, 'FAR20', out.filter(p => p.td > 20).length);
console.log('MISSING_JSON', JSON.stringify(missing));
console.log('FAR_JSON', JSON.stringify(out.filter(p => p.td > 15).map(p => [p.n, p.sido + ' ' + p.sgg, p.tn, p.td])));
