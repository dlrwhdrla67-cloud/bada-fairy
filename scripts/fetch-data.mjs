// 바다요정 실제 데이터 수집기
// GitHub Actions가 1시간마다 실행해서 OUT_DIR(기본 ./out)에 데이터 파일을 씁니다.
// 결과는 저장소의 data 브랜치에 기록 없이 덮어써서 저장소가 커지지 않게 합니다.
//   meta.json        : 갱신 시각, 음력, 수집 결과
//   obs.json         : 관측소별 최신 수온
//   warn.json        : 지금 발효 중인 기상 특보 (풍랑·강풍·태풍·호우 등)
//   tide/<지점>.json : 어제~모레 만조·간조, 1시간 간격 물 높이, 일출·일몰·월출 (하루 한 번)
//   wx/<격자>.json   : 기상청 단기예보 1시간 값, 어제~모레 (발표 때마다, 3시간 간격. 지난 시각 값은 남겨 둠)
// 키는 GitHub Secrets 에서 환경변수로만 받고, 파일이나 로그에는 절대 남기지 않습니다.
//
//   DATA_GO_KR_KEY : 공공데이터포털 일반 인증키(Decoding)
//
// 받은 데이터 (모두 원출처 공공 API, 이용허락 "저작자표시")
//   - 국립해양조사원 조석예보(고, 저조)     : 만조·간조 시각과 높이 (오늘 앞뒤 며칠)
//   - 국립해양조사원 조석예보(시계열)       : 1시간마다 물 높이 (data.go.kr 15156022, 활용신청 필요. 없으면 앱이 만조·간조로 계산)
//   - 국립해양조사원 조위관측소 최신 관측   : 수온
//   - 기상청 단기예보                        : 기온, 하늘, 강수확률, 바람, 파고 (시간별)
//   - 한국천문연구원 출몰시각 / 음양력      : 일출·일몰, 음력 날짜
//   - 기상청 기상특보 현황 (data.go.kr 15000415) : 지금 발효 중인 특보
//
// 한 곳이 실패해도 지난번 값을 그대로 두고 나머지는 계속 갱신합니다.

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = process.env.OUT_DIR || join(ROOT, 'out');
const KEY = process.env.DATA_GO_KR_KEY || '';
const LIMIT = +process.env.LIMIT || 0; // 시험용: 앞의 몇 곳만

const { places } = JSON.parse(await readFile(join(ROOT, 'data', 'places.json'), 'utf8'));
const stations = JSON.parse(await readFile(join(ROOT, 'scripts', 'tide-stations.json'), 'utf8'));
const stationBy = Object.fromEntries(stations.map(s => [s.code, s]));

// ---------- 시간 (한국 시각 기준) ----------
const KST = 9 * 3600e3;
const kstNow = () => new Date(Date.now() + KST); // getUTC* 로 읽으면 한국 시각
const ymd = d => d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0');
const addDays = (d, n) => new Date(d.getTime() + n * 864e5);
const now = kstNow();
const today = ymd(now);

// ---------- 공통 호출 ----------
const status = {};
const stats = { n: 0, ms: 0 };
const DEADLINE = Date.now() + (+process.env.BUDGET_MIN || 22) * 60e3; // 이 시간이 지나면 새 호출을 멈추고 받은 것까지 저장
const hide = s => String(s).split(KEY).join('***'); // 혹시라도 키가 메시지에 섞이면 가림

async function call(url, params, { json = true, tries = 2 } = {}) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set('serviceKey', KEY);
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const t0 = Date.now(); const res = await fetch(u, { signal: AbortSignal.timeout(12000) }); stats.n++; stats.ms += Date.now() - t0;
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status} ${text.slice(0, 120)}`);
      if (!json) return text;
      if (text.trim().startsWith('<')) {
        const msg = (text.match(/<returnAuthMsg>([^<]*)/) || text.match(/<resultMsg>([^<]*)/) || [])[1];
        throw new Error('XML 응답: ' + (msg || text.slice(0, 120)));
      }
      const j = JSON.parse(text);
      const head = j.response?.header || j.header || {};
      const code = String(head.resultCode ?? '00');
      if (!['0', '00'].includes(code)) {
        if (['3', '03'].includes(code)) return { items: [], head };
        throw new Error(`resultCode ${code} ${head.resultMsg || ''}`);
      }
      const body = j.response?.body || j.body || {};
      let items = body.items?.item ?? body.items ?? [];
      if (!Array.isArray(items)) items = [items];
      return { items, body, head };
    } catch (e) {
      last = e;
      await new Promise(r => setTimeout(r, 1500 * (i + 1)));
    }
  }
  throw new Error(hide((last?.message || last) + (last?.cause ? ' / ' + (last.cause.code || last.cause.message) : '')));
}

function note(source, key, err) {
  const s = (status[source] ||= { ok: 0, fail: 0, errors: {} });
  if (err) { s.fail++; s.errors[key] = hide(err.message || err).slice(0, 200); }
  else s.ok++;
}

const num = v => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s || s === '-' || /^(null|none)$/i.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= -99) return null;
  return n;
};
const hhmm = s => { const m = String(s).match(/(\d{1,2}):?(\d{2})(?::\d{2})?\s*$/) || String(s).match(/(\d{2})(\d{2})/); return m ? m[1].padStart(2, '0') + ':' + m[2] : null; };

// ---------- 1. 해양조사원 조석예보 (고, 저조) ----------
async function tides(code) {
  const days = {};
  for (const off of [-1, 0, 1, 2]) {
    const d = ymd(addDays(now, off));
    const { items } = await call('https://apis.data.go.kr/1192136/tideFcstHghLw/GetTideFcstHghLwApiService',
      { obsCode: code, reqDate: d, type: 'json', pageNo: 1, numOfRows: 20 });
    const list = items
      .map(x => {
        const dt = String(x.predcDt || '');
        const day = dt.replace(/\D/g, '').slice(0, 8);
        const se = String(x.extrSe ?? '');
        return { day, t: hhmm(dt), k: ['1', '3'].includes(se) ? '만조' : '간조', h: Math.round(num(x.predcTdlvVl)), name: x.obsvtrNm };
      })
      .filter(x => x.t && (!x.day || x.day === d) && Number.isFinite(x.h))
      .sort((a, b) => a.t.localeCompare(b.t));
    days[off] = list.map(x => [x.t, x.k, x.h]);
    if (off === 0 && list[0]?.name) days.station = list[0].name;
  }
  return days;
}

// ---------- 1-1. 해양조사원 조석예보 (시계열, 1시간 간격) ----------
// 실패가 계속되면(활용신청 전 등) 이번 실행에선 더 부르지 않음
let tsFails = 0;
async function tideHours(code) {
  const out = {};
  for (const off of [-1, 0, 1, 2]) {
    const d = ymd(addDays(now, off));
    const { items } = await call('https://apis.data.go.kr/1192136/tideFcstTime/GetTideFcstTimeApiService',
      { obsCode: code, reqDate: d, min: 60, type: 'json', pageNo: 1, numOfRows: 50, exclude: 'lot,lat' });
    const hrs = Array(24).fill(null);
    for (const x of items) {
      const dt = String(x.predcDt || '').replace(/\D/g, ''); // yyyyMMddHHmm(ss)
      if (dt.slice(0, 8) !== d || dt.slice(10, 12) !== '00') continue;
      const v = num(x.tdlvHgt);
      if (v !== null) hrs[+dt.slice(8, 10)] = Math.round(v);
    }
    if (hrs.filter(v => v !== null).length < 20) throw new Error(`${d} 시간별 값 부족 (${items.length}개)`);
    out[off] = hrs;
  }
  return out;
}

// ---------- 2. 해양조사원 조위관측소 최신 관측 (수온) ----------
async function seaObs(code) {
  const { items } = await call('https://apis.data.go.kr/1192136/dtRecent/GetDTRecentApiService',
    { obsCode: code, reqDate: today, type: 'json', pageNo: 1, numOfRows: 300, min: 10 });
  // 수온 0은 센서 결측으로 봄. 응답은 최신순이지만 순서에 기대지 않고 시각으로 정렬
  const rows = items.filter(x => num(x.wtem) !== null && num(x.wtem) !== 0).sort((a, b) => String(a.obsrvnDt).localeCompare(String(b.obsrvnDt)));
  const last = rows[rows.length - 1];
  if (!last) return null;
  return { water: num(last.wtem), at: hhmm(last.obsrvnDt), station: last.obsvtrNm || null };
}

// ---------- 3. 기상청 단기예보 ----------
function grid(lat, lon) { // 기상청 격자 변환 (LCC)
  const RE = 6371.00877, GRID = 5.0, SLAT1 = 30, SLAT2 = 60, OLON = 126, OLAT = 38, XO = 43, YO = 136, R = Math.PI / 180;
  const re = RE / GRID, s1 = SLAT1 * R, s2 = SLAT2 * R, olon = OLON * R, olat = OLAT * R;
  let sn = Math.log(Math.cos(s1) / Math.cos(s2)) / Math.log(Math.tan(Math.PI / 4 + s2 / 2) / Math.tan(Math.PI / 4 + s1 / 2));
  let sf = Math.pow(Math.tan(Math.PI / 4 + s1 / 2), sn) * Math.cos(s1) / sn;
  let ro = re * sf / Math.pow(Math.tan(Math.PI / 4 + olat / 2), sn);
  let ra = re * sf / Math.pow(Math.tan(Math.PI / 4 + lat * R / 2), sn);
  let th = lon * R - olon; if (th > Math.PI) th -= 2 * Math.PI; if (th < -Math.PI) th += 2 * Math.PI; th *= sn;
  return { nx: Math.floor(ra * Math.sin(th) + XO + 0.5), ny: Math.floor(ro - ra * Math.cos(th) + YO + 0.5) };
}
function baseTime() { // 02,05,...,23시 발표, 약 15분 뒤부터 받을 수 있음
  const t = new Date(now.getTime() - 15 * 60e3);
  const h = t.getUTCHours();
  const bases = [2, 5, 8, 11, 14, 17, 20, 23].filter(b => b <= h);
  if (!bases.length) return { base_date: ymd(addDays(t, -1)), base_time: '2300' };
  return { base_date: ymd(t), base_time: String(bases[bases.length - 1]).padStart(2, '0') + '00' };
}
const DIR8 = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
const dir8 = deg => DIR8[Math.round(((deg % 360) + 360) % 360 / 45) % 8];

async function weather(nx, ny, b) {
  const g = { nx, ny };
  const { items } = await call('https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst',
    { ...b, ...g, dataType: 'JSON', pageNo: 1, numOfRows: 1000 });
  const by = {};
  let tmn = null, tmx = null;
  for (const x of items) {
    if (x.category === 'TMN' && x.fcstDate === today) tmn = num(x.fcstValue);
    if (x.category === 'TMX' && x.fcstDate === today) tmx = num(x.fcstValue);
    const k = x.fcstDate + x.fcstTime;
    (by[k] ||= { date: x.fcstDate, h: +x.fcstTime.slice(0, 2) })[x.category] = x.fcstValue;
  }
  const hours = Object.keys(by).sort().map(k => by[k]).map(v => {
    const sky = v.PTY && v.PTY !== '0' ? (v.PTY === '3' ? '눈' : '비') : v.SKY === '1' ? '맑음' : v.SKY === '3' ? '구름 많음' : '흐림';
    const pc = String(v.PCP ?? '');
    const pcp = !pc || pc.includes('없음') ? 0 : pc.includes('미만') ? 0.5 : num((pc.match(/[\d.]+/) || [])[0]);
    return { date: v.date, h: v.h, t: num(v.TMP), ms: num(v.WSD), deg: num(v.VEC), wave: num(v.WAV), pop: num(v.POP), pcp, sky };
  }).filter(v => v.t !== null);
  return { grid: g, base: b, hours, tmn, tmx };
}

// ---------- 4. 천문연 출몰시각 / 음력 ----------
const tag = (xml, t) => (xml.match(new RegExp(`<${t}>\\s*([^<]*?)\\s*</${t}>`)) || [])[1] || null;
async function sun(lat, lon, day) { // [일출, 일몰, 월출, 월몰]
  const xml = await call('https://apis.data.go.kr/B090041/openapi/service/RiseSetInfoService/getLCRiseSetInfo',
    { locdate: day, latitude: lat.toFixed(2), longitude: lon.toFixed(2), dnYn: 'Y' }, { json: false });
  const rise = tag(xml, 'sunrise'), set = tag(xml, 'sunset');
  if (!rise || !set) throw new Error('일출몰 값 없음: ' + (tag(xml, 'resultMsg') || xml.slice(0, 80)));
  const t = v => (v && /\d{4}/.test(v) ? hhmm(v.trim()) : null); // 월출이 없는 날은 '----'
  return [hhmm(rise.trim()), hhmm(set.trim()), t(tag(xml, 'moonrise')), t(tag(xml, 'moonset'))];
}
async function lunarDay() {
  const xml = await call('https://apis.data.go.kr/B090041/openapi/service/LrsrCldInfoService/getLunCalInfo',
    { solYear: today.slice(0, 4), solMonth: today.slice(4, 6), solDay: today.slice(6, 8) }, { json: false });
  const d = num(tag(xml, 'lunDay'));
  if (!d) throw new Error('음력 값 없음: ' + (tag(xml, 'resultMsg') || xml.slice(0, 80)));
  return { day: d, month: num(tag(xml, 'lunMonth')), leap: tag(xml, 'lunLeapmonth') === '윤' };
}

// ---------- 실행 ----------
if (!KEY) {
  console.error('DATA_GO_KR_KEY 가 없어요. 저장소 Settings > Secrets and variables > Actions 에 넣어 주세요.');
  process.exit(1);
}
const rd = async (f, d) => { try { return JSON.parse(await readFile(join(OUT_DIR, f), 'utf8')); } catch { return d; } };

// ---------- 기상 특보 ----------
// 지금 발효 중인 특보를 받아 "종류 + 단계 + 해당 구역" 목록으로 줄입니다. 응답 모양이 조금 달라도 읽도록 모든 글자 값을 훑어요.
const WARN_RE = /(풍랑|강풍|태풍|폭풍해일|지진해일|해일|호우|대설)\s*(주의보|경보)\s*[:：]\s*(.+)/;
function parseWarn(items) {
  const list = [], seen = new Set();
  const texts = [];
  const walk = v => { if (v == null) return; if (typeof v === 'string') texts.push(v); else if (typeof v === 'object') Object.values(v).forEach(walk); };
  walk(items);
  for (const t of texts) for (const line of t.split(/\r?\n|<br\s*\/?>/)) {
    if (/해제/.test(line)) continue;
    const m = line.match(WARN_RE); if (!m) continue;
    const areas = m[3].split(/[,，、]/).map(x => x.replace(/\(.*?\)/g, '').replace(/^[\s○o·-]+|[\s.]+$/g, '').trim()).filter(Boolean);
    const key = m[1] + m[2] + areas.join();
    if (seen.has(key)) continue; seen.add(key);
    list.push({ k: m[1], l: m[2], a: areas });
  }
  return list;
}
async function warnings() {
  const r = await call('https://apis.data.go.kr/1360000/WthrWrnInfoService/getPwnStatus', { pageNo: 1, numOfRows: 100, dataType: 'JSON' });
  return { updated: new Date().toISOString(), list: parseWarn(r.items), dbg: JSON.stringify(r.items).slice(0, 700) };
}

const wr = async (f, v) => { await mkdir(dirname(join(OUT_DIR, f)), { recursive: true }); await writeFile(join(OUT_DIR, f), JSON.stringify(v)); };
let skipped = 0;
const CONC = +process.env.CONC || 2; // 공공데이터포털은 동시에 많이 부르면 끊어서 2개씩만
async function pool(label, items, n, fn) {
  let i = 0, done = 0; const t0 = Date.now();
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const x = items[i++]; if (Date.now() > DEADLINE) { skipped++; continue; } await fn(x); if (++done % 100 === 0) console.log(`  ${label} ${done}/${items.length} (${Math.round((Date.now() - t0) / 1000)}초)`); } }));
  console.log(`${label}: ${done}/${items.length} 처리, ${Math.round((Date.now() - t0) / 1000)}초`);
}

const use = LIMIT ? places.slice(0, LIMIT) : places;
const meta = await rd('meta.json', {});
meta.status = status;

// 음력 (하루 한 번)
if (meta.date !== today || !meta.lunar) {
  try { meta.lunar = await lunarDay(); note('천문연 음력', 'all'); } catch (e) { note('천문연 음력', 'all', e); }
}

// 1) 조석·출몰 (하루 한 번, 지점별)
const tideCodes = [...new Set(use.map(p => p.t))];
await pool('조석·출몰', tideCodes, CONC, async code => {
  const f = `tide/${code}.json`, old = await rd(f, {});
  const same = old.date === today && old.days?.['0']?.length;
  if (same && (old.hr || old.hrTry === today || tsFails >= 5)) return;
  const st = stationBy[code], o = { date: today, name: st?.name || code, days: same ? old.days : null, sun: same ? old.sun : null };
  if (tsFails < 5) {
    try { const h = await tideHours(code); o.hr = { '-1': h[-1], '0': h[0], '1': h[1], '2': h[2] }; tsFails = 0; note('해양조사원 조석예보(시계열)', code); }
    catch (e) { o.hrTry = today; tsFails++; note('해양조사원 조석예보(시계열)', code, e); }
  }
  if (same) { await wr(f, o); return; }
  try { const t = await tides(code); o.days = { '-1': t[-1], '0': t[0], '1': t[1], '2': t[2] }; note('해양조사원 조석예보', code); }
  catch (e) { note('해양조사원 조석예보', code, e); }
  try {
    const sd = {};
    for (const off of [-1, 0, 1, 2]) sd[off] = await sun(st.lat, st.lon, ymd(addDays(now, off)));
    o.sun = sd; note('천문연 출몰시각', code);
  } catch (e) { note('천문연 출몰시각', code, e); }
  if (o.days) await wr(f, o);
});

// 2) 수온 (매시간, 관측소별)
const obs = await rd('obs.json', {});
const obsCodes = [...new Set(use.map(p => p.o).filter(Boolean))];
await pool('수온', obsCodes, CONC, async code => {
  try {
    const s = await seaObs(code);
    if (s) obs[code] = { w: s.water, at: s.at, d: today, n: s.station }; else delete obs[code];
    note('해양조사원 실시간 관측', code);
  } catch (e) { note('해양조사원 실시간 관측', code, e); }
});
for (const k of Object.keys(obs)) if (obs[k].d !== today) delete obs[k]; // 어제 값은 버림
await wr('obs.json', obs);

// 3) 기상청 단기예보 (새 발표가 나왔을 때만, 격자별)
const b = baseTime(), bkey = b.base_date + b.base_time;
const grids = [...new Set(use.map(p => p.g))];
const yday = ymd(addDays(now, -1)), last = ymd(addDays(now, 2));
await pool('기상청 예보', grids, CONC, async g => {
  const f = `wx/${g}.json`, old = await rd(f, {});
  if (old.b === bkey) return;
  try {
    const [nx, ny] = g.split('_').map(Number);
    const w = await weather(nx, ny, b);
    // [날짜, 시, 기온, 풍속, 풍향, 파고, 강수확률, 강수량, 하늘]
    const hours = w.hours.filter(h => h.date >= today && h.date <= last).map(h => [h.date, h.h, h.t, h.ms, h.deg, h.wave, h.pop, h.pcp, h.sky]);
    // 새 발표에는 이미 지난 시각이 없으니, 지난번 파일의 어제·오늘 지난 시각 값을 남겨서 하루 24시간을 채움
    const have = new Set(hours.map(h => h[0] + h[1]));
    const kept = (old.h || []).filter(h => h[0] >= yday && h[0] <= last && !have.has(h[0] + h[1]));
    const all = [...kept, ...hours].sort((a, b) => (a[0] + String(a[1]).padStart(2, '0')).localeCompare(b[0] + String(b[1]).padStart(2, '0')));
    const keepT = old.d === today; // 최저·최고 기온은 오늘 첫 발표(02시)에만 들어 있어 지난 값을 이어 씀
    await wr(f, { b: bkey, tmn: w.tmn ?? (keepT ? old.tmn : null), tmx: w.tmx ?? (keepT ? old.tmx : null), d: today, h: all });
    note('기상청 단기예보', g);
  } catch (e) { note('기상청 단기예보', g, e); }
});

// 4) 기상 특보 (한 번 호출, 실패하면 지난 파일을 그대로 둠)
try { await wr('warn.json', await warnings()); note('기상청 기상특보', 'all'); }
catch (e) { note('기상청 기상특보', 'all', e); }

meta.updated = new Date().toISOString();
meta.date = today;
meta.wxBase = bkey;
meta.skipped = skipped;
console.log(`API 호출 ${stats.n}번, 평균 ${stats.n ? Math.round(stats.ms / stats.n) : 0}ms, 시간 부족으로 다음에 미룬 것 ${skipped}개`);
meta.counts = { places: use.length, tide: tideCodes.length, obs: obsCodes.length, grids: grids.length };
await wr('meta.json', meta);

console.log(`한국시각 ${today} 수집 결과 (지역 ${use.length}, 조석지점 ${tideCodes.length}, 관측소 ${obsCodes.length}, 격자 ${grids.length})`);
for (const [src, s] of Object.entries(status)) {
  console.log(`- ${src}: 성공 ${s.ok}, 실패 ${s.fail}`);
  for (const [k, m] of Object.entries(s.errors).slice(0, 10)) console.log(`    ${k}: ${m}`);
}
const total = Object.values(status).reduce((a, s) => a + s.ok + s.fail, 0);
const ok = Object.values(status).reduce((a, s) => a + s.ok, 0);
if (total && !ok) { console.error('모든 호출이 실패했어요. 키나 승인 상태를 확인해 주세요.'); process.exit(1); }
