// 바다요정 실제 데이터 수집기
// GitHub Actions가 1시간마다 실행해서 data/live.json 을 새로 씁니다.
// 키는 GitHub Secrets 에서 환경변수로만 받고, 파일이나 로그에는 절대 남기지 않습니다.
//
//   DATA_GO_KR_KEY : 공공데이터포털 일반 인증키(Decoding)
//
// 받은 데이터 (모두 원출처 공공 API, 이용허락 "저작자표시")
//   - 국립해양조사원 조석예보(고, 저조)     : 만조·간조 시각과 높이 (오늘 앞뒤 며칠)
//   - 국립해양조사원 조위관측소 최신 관측   : 수온
//   - 기상청 단기예보                        : 기온, 하늘, 강수확률, 바람, 파고 (시간별)
//   - 한국천문연구원 출몰시각 / 음양력      : 일출·일몰, 음력 날짜
//
// 한 곳이 실패해도 지난번 값을 그대로 두고 나머지는 계속 갱신합니다.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', 'live.json');
const KEY = process.env.DATA_GO_KR_KEY || '';
const ONLY = process.env.ONLY_REGION || ''; // 시험용: 한 지역만

const regions = JSON.parse(await readFile(join(ROOT, 'scripts', 'regions.json'), 'utf8'));
delete regions._note;

// ---------- 시간 (한국 시각 기준) ----------
const KST = 9 * 3600e3;
const kstNow = () => new Date(Date.now() + KST); // getUTC* 로 읽으면 한국 시각
const ymd = d => d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0');
const addDays = (d, n) => new Date(d.getTime() + n * 864e5);
const now = kstNow();
const today = ymd(now);

// ---------- 공통 호출 ----------
const status = {};
const hide = s => String(s).split(KEY).join('***'); // 혹시라도 키가 메시지에 섞이면 가림

async function call(url, params, { json = true, tries = 3 } = {}) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set('serviceKey', KEY);
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(u, { signal: AbortSignal.timeout(20000) });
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
  throw new Error(hide(last?.message || last));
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

async function weather(lat, lon) {
  const g = grid(lat, lon), b = baseTime();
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
let prev = {};
try { prev = JSON.parse(await readFile(OUT, 'utf8')); } catch {}
const out = { updated: null, date: today, lunar: prev.date === today ? prev.lunar : null, regions: {}, status };

if (!KEY) {
  console.error('DATA_GO_KR_KEY 가 없어요. 저장소 Settings > Secrets and variables > Actions 에 넣어 주세요.');
  process.exit(1);
}

try { out.lunar = await lunarDay(); note('천문연 음력', 'all'); } catch (e) { note('천문연 음력', 'all', e); }

for (const [id, r] of Object.entries(regions)) {
  if (ONLY && id !== ONLY) continue;
  const old = prev.date === today ? (prev.regions?.[id] || {}) : {};
  const o = { name: r.name, ...old };

  try { const t = await tides(r.tide); o.tideDays = { '-1': t[-1], '0': t[0], '1': t[1], '2': t[2] }; o.tideStation = t.station || r.tide; note('해양조사원 조석예보', id); }
  catch (e) { note('해양조사원 조석예보', id, e); }

  try { const s = await seaObs(r.tide); if (s) { o.water = s.water; o.waterAt = s.at; } else { delete o.water; delete o.waterAt; } note('해양조사원 실시간 관측', id); }
  catch (e) { note('해양조사원 실시간 관측', id, e); }

  try {
    const w = await weather(r.lat, r.lon);
    o.grid = w.grid; o.fcstBase = w.base.base_date + w.base.base_time;
    o.hours = w.hours.filter(h => h.date === today || h.date === ymd(addDays(now, 1)));
    if (w.tmn !== null) o.tmn = w.tmn;
    if (w.tmx !== null) o.tmx = w.tmx;
    note('기상청 단기예보', id);
  } catch (e) { note('기상청 단기예보', id, e); }

  try { // 하루에 한 번만 받음 (어제~모레)
    if (!o.sunDays) {
      const sd = {};
      for (const off of [-1, 0, 1, 2]) sd[off] = await sun(r.lat, r.lon, ymd(addDays(now, off)));
      o.sunDays = sd; o.sun = sd[0];
    }
    note('천문연 출몰시각', id);
  } catch (e) { note('천문연 출몰시각', id, e); }

  o.at = { ...(old.at || {}) };
  for (const [src, s] of Object.entries(status)) if (!(s.errors || {})[id] && src !== '천문연 음력') o.at[src] = new Date().toISOString();
  out.regions[id] = o;
}

out.updated = new Date().toISOString();
await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(out) + '\n');

console.log(`한국시각 ${today} 수집 결과`);
for (const [src, s] of Object.entries(status)) {
  console.log(`- ${src}: 성공 ${s.ok}, 실패 ${s.fail}`);
  for (const [k, m] of Object.entries(s.errors)) console.log(`    ${k}: ${m}`);
}
for (const [id, o] of Object.entries(out.regions)) console.log(`  ${id} ${o.name}: 조위소=${o.tideStation || '-'} 격자=${o.grid ? o.grid.nx + ',' + o.grid.ny : '-'} 수온=${o.water ?? '-'}`);

const total = Object.values(status).reduce((a, s) => a + s.ok, 0);
if (!total) { console.error('모든 호출이 실패했어요. 키나 승인 상태를 확인해 주세요.'); process.exit(1); }
