// 기상 특보 구역 ↔ 낚시터 잇기.
// 특보는 시·도 이름이 아니라 기상청 구역 이름("동해중부앞바다", "거문도.초도", "부안(위도면 제외)")으로 온다.
// 낚시터마다 속한 바다 구역·육상 구역 이름을 먼저 정하고, 특보 문장의 구역과 맞춰 본다.
// 근거: 해양기상국지예보의 대상구역(예보업무규정 별표 7), 기상청 날씨누리 특보구역표.
// 읍·면 자료가 없는 곳은 좌표로 나눴고, 경계에 걸린 곳은 특보를 놓치지 않게 양쪽에 다 넣었다.
(function (root) {
  const norm = s => String(s || '').replace(/[\s.·‧ㆍ]/g, '');
  const SIDO = { 경기: '경기', 인천: '인천', 충남: '충남', 충청남: '충남', 전북: '전북', 전라북: '전북', 전남: '전남', 전라남: '전남', 전남광주: '전남', 경남: '경남', 경상남: '경남', 부산: '부산', 울산: '울산', 경북: '경북', 경상북: '경북', 강원: '강원', 제주: '제주',
    서울: '서울', 광주: '광주', 대구: '대구', 대전: '대전', 세종: '세종', 충북: '충북', 충청북: '충북' };
  const sidoOf = n => SIDO[n.replace(/(통합특별시|통합시|특별자치도|특별자치시|자치도|자치시|광역시|특별시|도)$/, '')];

  // 바다 구역: { parent: 큰 해역, sub: [세부 앞바다], far: [먼바다] }
  function seaZones(p) {
    const g = p.sgg || '', la = p.lat, lo = p.lon, is = (...x) => x.some(v => g.startsWith(v));
    const z = (parent, ...sub) => ({ parent, sub: sub.map(s => s + '앞바다'), far: [] });
    const plus = (o, ...far) => (o.far.push(...far), o);
    const only = far => ({ parent: null, sub: [], far: [far] });
    switch (p.sido) {
      case '인천': return z('서해중부', is('강화') || (is('옹진') && la > 37.6) ? '인천경기북부' : '인천경기남부');
      case '경기': return z('서해중부', is('김포') ? '인천경기북부' : '인천경기남부');
      case '충남': {
        const o = z('서해중부', is('보령', '서천') ? '충남남부' : '충남북부');
        return lo < 126.1 && !(is('태안') && lo > 125.8) ? plus(o, '서해중부남쪽안쪽먼바다') : o; // 외연도·격렬비도
      }
      case '전북': {
        const o = z('서해남부', is('고창', '부안') ? '전북남부' : '전북북부');
        return is('군산') && la > 36 && lo < 126.05 ? plus(o, '서해중부남쪽안쪽먼바다') : o; // 어청도
      }
      case '전남':
        if (is('신안') && lo < 125.6) return only(la > 34.452 ? '서해남부북쪽안쪽먼바다' : '서해남부남쪽안쪽먼바다'); // 흑산면은 앞바다에서 빠짐
        if (is('영광', '함평')) return z('서해남부', '전남북부서해');
        if (is('목포', '무안', '영암', '신안')) return z('서해남부', '전남중부서해');
        if (is('진도')) return z('서해남부', '전남남부서해');
        if (is('해남')) return la < 34.5 && lo > 126.526 ? z('남해서부', '전남서부남해') : z('서해남부', '전남남부서해');
        if (is('강진', '완도', '장흥')) { const o = z('남해서부', '전남서부남해'); return la < 34.05 ? plus(o, '남해서부동쪽먼바다') : o; } // 여서도
        { const o = z('남해서부', '전남동부남해'); return samsan(p) ? plus(o, '남해서부동쪽먼바다') : o; } // 거문도·초도
      case '경남': {
        const W = '경남서부남해', C = '경남중부남해', E = '거제시동부';
        if (is('창원')) return z('남해동부', C);
        if (is('고성')) return z('남해동부', la > 34.96 && lo > 128.36 ? C : W); // 진해만 쪽
        if (is('통영')) return la > 34.895 && lo > 128.44 ? z('남해동부', C) : la < 34.7 && lo > 128.53 ? z('남해동부', W, E) : z('남해동부', W);
        if (is('거제')) {
          if (la > 34.87) return lo > 128.7 && la < 34.92 ? z('남해동부', E) : lo > 128.705 ? z('남해동부', C, E) : z('남해동부', C);
          return lo >= 128.612 ? z('남해동부', E) : la < 34.7 ? z('남해동부', W, E) : z('남해동부', W);
        }
        return z('남해동부', W);
      }
      case '부산': return z('남해동부', '부산');
      case '울산': return z('동해남부', '울산');
      case '경북': return is('울릉') ? only('동해중부안쪽먼바다') : z('동해남부', is('영덕', '울진') ? '경북북부' : '경북남부');
      case '강원': return z('동해중부', is('삼척', '동해') ? '강원남부' : is('강릉') ? '강원중부' : '강원북부');
      case '제주':
        if (la > 33.7) return plus(z('제주도', '제주도북부'), '남해서부서쪽먼바다'); // 추자도
        if (is('제주')) return z('제주도', lo < 126.29 ? '제주도서부' : lo > 126.745 ? '제주도동부' : '제주도북부');
        if (la < 33.19) return z('제주도', '제주도남부', '제주도서부'); // 가파도·마라도
        return z('제주도', lo < 126.29 ? '제주도서부' : lo > 126.78 ? '제주도동부' : '제주도남부');
    }
    return { parent: null, sub: [], far: [] };
  }
  // 여수시 삼산면 (거문도·초도·손죽도)
  function samsan(p) { return p.sgg === '여수시' && p.lat < 34.33; }

  // 육상 구역 이름들 (강풍·대설·호우는 시·군 이름으로 온다)
  function landZones(p) {
    const g = p.sgg || '', la = p.lat, lo = p.lon, is = v => g.startsWith(v);
    if (samsan(p)) return ['거문도초도', '삼산면'];
    if (p.sido === '인천') {
      if (is('옹진')) return la > 37.6 ? ['서해5도', ...(lo < 125 ? ['백령도대청도', '백령도', '대청도'] : ['연평도우도', '연평도'])] : ['옹진'];
      if (is('강화')) return ['강화'];
      if (is('영종')) return ['인천영종'];
      if (is('중구')) return ['인천영종', '인천남부'];
      return [is('서') || is('검단') ? '인천북부' : '인천남부'];
    }
    if (p.sido === '부산') return [/^(기장|해운대|수영|남구)/.test(g) ? '부산동부' : '부산서부'];
    if (p.sido === '울산') return is('울주') || la < 35.45 ? ['울산서부', '울주'] : ['울산동부'];
    const n = g.replace(/(시|군|구)$/, ''), t = [n, g, n + '평지'], add = (c, ...x) => { if (c) t.push(...x); };
    add(n === '신안' && lo < 125.6, '흑산도홍도', '흑산면');
    add(n === '완도' && la < 34.05, '완도여서도', '여서도');
    add(n === '영광' && lo < 126.3, '영광낙월면', '낙월면');
    add(n === '부안' && lo < 126.4, '부안위도면', '위도면');
    add(n === '군산' && (lo < 126.5 || p.n.startsWith('개야도')), '군산옥도면', '옥도면');
    add(n === '군산' && lo < 126.05 && la > 36, '군산어청도', '어청도');
    add(n === '보령' && lo < 126.47, '보령도서', '도서');
    add(n === '울릉', '울릉도독도', '울릉도');
    add(n === '경주', '경주동부');
    add(n === '홍성', '홍성서부');
    add(n === '하동', '하동남부');
    add(n === '무안', '무안북부');
    add(n === '해남', la > 34.5 ? '해남북부' : '해남남부');
    add(n === '고흥', la > 34.63 ? '고흥북부' : '고흥남부');
    if (n === '제주') { t.push(lo < 126.29 ? '제주시서부' : lo > 126.745 ? '제주시동부' : '제주시북부'); add(la > 33.7, '추자도', '제주시북부'); add(lo > 126.935 && la < 33.6, '우도', '제주시북부'); }
    if (n === '서귀포') t.push(lo < 126.295 ? '서귀포시서부' : lo > 126.78 ? '서귀포시동부' : '서귀포시남부');
    return t;
  }

  // "경상북도(포항, 경주동부), 부안(위도면 제외)" → [{n, sub:[…], ex:[…]}]. 괄호 안의 쉼표에서는 끊지 않음
  function parse(s) {
    const out = []; let depth = 0, cur = '';
    const flush = () => {
      const t = cur.trim(); cur = ''; if (!t) return;
      const i = t.indexOf('('), n = (i < 0 ? t : t.slice(0, i)).replace(/^[\s○o·-]+|[\s.)]+$/g, ''); if (!n) return;
      const node = { n, sub: [], ex: [] };
      if (i >= 0) {
        const inner = t.slice(i + 1).replace(/\)[\s.]*$/, '');
        if (!inner.includes('(') && /제외\s*$/.test(inner)) node.ex = parse(inner).map(x => ({ ...x, n: x.n.replace(/\s*제외$/, '') }));
        else node.sub = parse(inner);
      }
      out.push(node);
    };
    for (const c of String(s || '')) {
      if (c === '(') depth++; else if (c === ')') depth = Math.max(0, depth - 1);
      if (!depth && /[,，、]/.test(c)) flush(); else cur += c;
    }
    flush(); return out;
  }

  const isSea = a => /(앞바다|먼바다|전해상|평수구역)/.test(a);
  // core 글자들이 순서대로 들어 있는지 ("서해남부먼바다" → 서해남부북쪽안쪽먼바다)
  const within = (core, full) => { let i = 0; for (const c of full) if (c === core[i]) i++; return i === core.length; };
  function seaHit(a, z) {
    if (/전해상/.test(a)) { const c = a.split('전해상')[0]; return [z.parent, ...z.far].some(x => x && x.startsWith(c)); }
    if (/먼바다/.test(a)) { const c = a.split('먼바다')[0]; return z.far.some(x => within(c, x)); }
    if (z.sub.some(s => a.includes(s))) return true;
    return !!z.parent && a.endsWith('앞바다') && z.parent.startsWith(a.slice(0, -3));
  }
  const SUBSEA = /(인천|경기|충남|전북|전남|경남|거제|부산|울산|경북|강원|제주도[동서남북]부).*앞바다/;

  // 특보 구역 하나가 이 낚시터에 걸리면 화면에 보일 이름들, 아니면 []
  function hit(node, p, z, land, sido) {
    const a = norm(node.n), show = node.n.replace(/\./g, '·');
    if (isSea(a)) {
      if (node.sub.length) {
        const h = node.sub.flatMap(x => hit(x, p, z, land, sido));
        // 세부 구역을 다 알아보지 못했으면 큰 해역으로 판단 (놓치는 것보다 알리는 쪽)
        return h.length || node.sub.every(x => { const b = norm(x.n); return SUBSEA.test(b) || /먼바다/.test(b); }) ? h : seaHit(a, z) ? [show] : [];
      }
      return seaHit(a, z) && !node.ex.some(x => hit(x, p, z, land, sido).length) ? [show] : [];
    }
    const sd = sidoOf(a);
    if (sd) {
      if (sd !== p.sido) return [];
      if (node.sub.length) return node.sub.flatMap(x => hit(x, p, z, land, sd));
    } else if ((sido && sido !== p.sido) || !land.includes(a)) return [];
    else if (node.sub.length) return node.sub.flatMap(x => hit(x, p, z, land, sido));
    return node.ex.some(x => hit(x, p, z, land, sido).length) ? [] : [show];
  }

  // list: warn.json 의 list. s(원문)가 있으면 그것으로, 없으면 예전 형식 a(쉼표로 쪼갠 것)를 다시 이어 붙여 읽음
  function match(list, p) {
    const z = seaZones(p), land = landZones(p), out = {};
    for (const w of list || []) {
      const h = parse(w.s || (w.a || []).join(', ')).flatMap(n => hit(n, p, z, land, null));
      if (h.length) (out[w.k + w.l] ||= []).push(...h);
    }
    return Object.entries(out).map(([t, a]) => ({ t, a: [...new Set(a)] }));
  }
  root.WarnZones = { match, parse, seaZones, landZones };
})(globalThis);
