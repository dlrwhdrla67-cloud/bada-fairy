// 특보 구역 ↔ 낚시터 잇기 점검: node scripts/test-warn.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import '../warn.js';
const P = JSON.parse(readFileSync(new URL('../data/places.json', import.meta.url))).places;
const at = (n, sgg) => { const p = P.find(p => p.n === n && (!sgg || p.sgg === sgg)); assert(p, n); return p; };
const hit = (s, p) => WarnZones.match([{ k: '풍랑', l: '주의보', s }], p).flatMap(x => x.a).join('/');
const yes = (s, n, g) => assert(hit(s, at(n, g)), `${n}: "${s}" 가 걸려야 함`);
const no = (s, n, g) => assert.equal(hit(s, at(n, g)), '', `${n}: "${s}" 는 걸리면 안 됨`);

// 모든 낚시터에 바다 구역과 육상 구역이 있어야 함
for (const p of P) { const z = WarnZones.seaZones(p); assert(z.sub.length + z.far.length, '바다 구역 없음 ' + p.n); assert(WarnZones.landZones(p)[0], '육상 구역 없음 ' + p.n); }

// 2026-12-26 22:54 실제 발표문
yes('동해남부앞바다, 동해중부앞바다', '간절곶방파제'); no('동해중부앞바다', '간절곶방파제');
const wind = '경상북도(포항, 경주동부), 제주도, 울산, 전남광주통합시(거문도.초도, 영광낙월면, 완도여서도, 흑산도.홍도), 울릉도.독도';
for (const n of ['거문항', '초도', '안마도', '여서도', '홍도항', '간절곶방파제', '마라도']) yes(wind, n);
yes(wind, '울릉도'); no(wind, '계마항'); no(wind, '나로도'); no(wind, '우이도');
const sea = '서해남부전해상, 서해중부앞바다(충남북부앞바다, 충남남부앞바다), 제주도앞바다';
for (const n of ['대천항', '홍도항', '격포항', '가의도', '마라도', '추자도']) if (P.some(p => p.n === n)) yes(sea, n);
no(sea, '백령도'); no(sea, '덕적도'); no(sea, '거문항');
const snow = '충청남도(보령도서), 전북자치도(고창, 부안(위도면 제외), 부안위도면, 군산옥도면(어청도 제외)), 제주도(제주도산지), 전남광주통합시(함평, 영광(낙월면 제외))';
yes(snow, '삽시도'); no(snow, '대천항'); no(snow, '마라도'); yes(snow, '위도'); yes(snow, '연도', '군산시'); no(snow, '어청도'); yes(snow, '계마항'); no(snow, '안마도');
// 먼바다 특보는 먼바다 섬에만, 줄여 쓴 이름도 읽음
yes('동해중부안쪽먼바다', '울릉도'); no('동해중부안쪽먼바다', '간절곶방파제'); no('동해중부바깥먼바다', '울릉도');
yes('서해남부먼바다', '가거도'); yes('서해남부북쪽안쪽먼바다', '흑산도'); no('서해남부북쪽안쪽먼바다', '가거도');
no('서해남부앞바다', '흑산도'); yes('동해전해상', '울릉도');
// 같은 이름의 다른 고장
const gw = P.find(p => p.sido === '강원' && p.sgg === '고성군'), gn = P.find(p => p.sido === '경남' && p.sgg === '고성군');
assert(hit('강원도(고성평지)', gw)); assert(!hit('강원도(고성평지)', gn)); assert(hit('경상남도(고성)', gn)); assert(!hit('경상남도(고성)', gw));
// 큰 해역 안의 모르는 세부 이름은 큰 해역으로, 제외 표시는 빼고
yes('남해동부앞바다(새이름구역)', '통영', '통영시'); no('제주도앞바다(제주도북부앞바다 제외)', '제주'); yes('제주도앞바다(제주도북부앞바다 제외)', '서귀포');
// 예전 warn.json 형식(s 없음)
assert.equal(WarnZones.match([{ k: '풍랑', l: '주의보', a: ['서해중부앞바다(충남북부앞바다', '충남남부앞바다)'] }], at('대천항'))[0].a[0], '충남남부앞바다');
console.log(`통과 (낚시터 ${P.length}곳)`);
