// 1회용 조사 스크립트 (합치기 전에 지움)
const UA = { 'User-Agent': 'bada-fairy-build/0.1' };
const q = `[out:json][timeout:180];
area["ISO3166-1"="KR"][admin_level=2]->.kr;
(
 nwr["harbour"="yes"](area.kr);
 nwr["seamark:type"="harbour"](area.kr);
 nwr["landuse"="harbour"]["name"](area.kr);
 nwr["leisure"="marina"]["name"](area.kr);
 nwr["natural"="beach"]["name"](area.kr);
 nwr["place"="island"]["name"](area.kr);
 nwr["place"="islet"]["name"](area.kr);
 nwr["man_made"="breakwater"]["name"](area.kr);
 nwr["man_made"="pier"]["name"](area.kr);
);
out tags center;`;
let j;
for (const ep of ['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter','https://maps.mail.ru/osm/tools/overpass/api/interpreter','https://overpass-api.de/api/interpreter']) {
 try { const r = await fetch(ep, { method: 'POST', headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(240000) }); const t = await r.text(); j = JSON.parse(t); console.log('OK', ep); break; } catch (e) { console.log('FAIL', ep, String(e).slice(0, 100)); await new Promise(r => setTimeout(r, 10000)); }
}
const els = j.elements.filter(e => e.tags?.name);
const kind = e => e.tags.place || e.tags.natural || e.tags.leisure || e.tags.man_made || (e.tags.harbour || e.tags['seamark:type'] || e.tags.landuse ? 'harbour' : '?');
const c = {}; for (const e of els) c[kind(e)] = (c[kind(e)] || 0) + 1;
console.log('TOTAL', els.length, JSON.stringify(c));
console.log(els.filter(e => kind(e) === 'harbour').slice(0, 30).map(e => e.tags.name + '|' + (e.tags['name:ko'] || '')).join(', '));
console.log(els.filter(e => kind(e) === 'island').slice(0, 30).map(e => e.tags.name).join(', '));
// 바다타임 이름 개수만 확인
let n = 0; const names = [];
for (const k of [0, 1, 2, 3]) { const h = await (await fetch('https://www.badatime.com/time-map/' + k, { headers: UA })).text(); const v = h.split('id="view2"')[0]; for (const m of v.matchAll(/href="\/(\d+)\/tide"><div class="\w+">([^<]+)</g)) names.push(m[2].trim()); }
const osm = new Set(els.map(e => e.tags.name.replace(/\s/g, '')));
const miss = names.filter(x => !osm.has(x) && !osm.has(x + '항') && !osm.has(x.replace(/항$/, '')));
console.log('BADA', names.length, 'MISSING', miss.length);
console.log(miss.slice(0, 120).join(', '));
