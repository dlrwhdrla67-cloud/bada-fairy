// 1회용 조사 스크립트 (합치기 전에 지움)
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; bada-fairy-research/1.0)' };
const h = await (await fetch('https://www.badatime.com/time-map/0', { headers: UA })).text();
console.log('LEN', h.length);
const i = h.indexOf('/158/tide');
console.log(h.slice(Math.max(0, i - 3000), i + 1500));
const j = h.indexOf('/138/tide');
console.log('=====', h.slice(Math.max(0, j - 800), j + 300));
