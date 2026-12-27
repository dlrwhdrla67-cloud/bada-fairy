# 지도에 이름을 표시할 항·방파제·섬·해변 목록(data/spots.json)을 만든다.
#   python3 scripts/build-spots.py <받은 파일 폴더>      (pip install pyproj pyshp shapely)
# 폴더에 넣을 파일 (모두 공공데이터포털, 이용허락범위 제한 없음):
#   port.csv     15147455 해양수산부_공동활용체계_어항
#   local.csv    15147449 해양수산부_공동활용체계_지방어항
#   settle.csv   15147417 해양수산부_공동활용체계_어촌정주어항
#   village.csv  15144585 해양수산부_공동활용체계_마을공동어항
#   national.csv 3083027  해양수산부_어항정보 (국가어항. 좌표가 소수 둘째 자리라 위치는 맨 나중에 씀)
#   VI_LNDMRK_P.shp(.dbf .shx) 15130184 해양수산부 국립해양조사원_등대 (이름에 "방파제"가 든 등대 = 방파제 끝 위치)
#   coast.shp(.dbf .shx) 15083948 해양수산부 국립해양조사원_해안선 (해마다 새로 잼. 방파제·부두가 모양대로 들어 있음)
# 방파제는 등대가 서 있는 끝에서 몸통 가운데로, 항은 가장 가까운 부두 끝선으로 옮긴다. 근처에 방파제·부두가 없으면 넣지 않는다.
# 나머지 섬·해변·포구는 data/places.json(오픈스트리트맵)에서 바닷가에 붙어 있는 것만 가져온다.
# 바닷가에서 먼 곳은 위치가 틀렸을 가능성이 커서 넣지 않는다.
import csv, io, json, math, os, re, sys
import shapefile
from pyproj import Transformer
from shapely.geometry import LineString, Point
from shapely.ops import linemerge, substring
from shapely.strtree import STRtree

SRC, ROOT = sys.argv[1], os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
utmk = Transformer.from_crs(5179, 4326, always_xy=True)
PLACES = json.load(open(f'{ROOT}/data/places.json', encoding='utf8'))['places']

tiles = {}
def tile(k):
    if k not in tiles:
        tiles[k], f = [], f'{ROOT}/data/coast/{k}.json'
        if os.path.exists(f):
            for s in json.load(open(f)):
                a, b = s[3], s[4]; tiles[k].append((a / 1e5, b / 1e5))
                for i in range(5, len(s), 2): a += s[i]; b += s[i + 1]; tiles[k].append((a / 1e5, b / 1e5))
    return tiles[k]
def dist(a, b, c, d): return math.hypot((a - c) * 110540, (b - d) * 111320 * math.cos(math.radians(a)))
def shore(la, lo): # 바닷가까지 거리(m)
    return min((dist(la, lo, a, b) for i in (-1, 0, 1) for j in (-1, 0, 1) for a, b in tile(f'{math.floor(la / .05) + i}_{math.floor(lo / .05) + j}')), default=9e9)

SIDO = {'경상남도': '경남', '경상북도': '경북', '전라남도': '전남', '전남광주통합특별시': '전남', '전라북도': '전북', '전북특별자치도': '전북', '충청남도': '충남', '강원도': '강원', '강원특별자치도': '강원',
        '경기도': '경기', '제주특별자치도': '제주', '제주도': '제주', '부산광역시': '부산', '울산광역시': '울산', '인천광역시': '인천'}
def region(addr, la, lo): # 주소가 없으면 가장 가까운 지역의 시·군 (인천 중구는 영종구·제물포구로 나뉘어서 역시 가까운 곳으로)
    w = (addr or '').split()
    if len(w) > 1 and SIDO.get(w[0], w[0]) in SIDO.values() and re.search('[시군구]$', w[1]) and w[:2] != ['인천광역시', '중구']: return f'{SIDO.get(w[0], w[0])} {w[1]}'
    p = min((p for p in PLACES if p['sgg']), key=lambda p: dist(la, lo, p['lat'], p['lon']))
    return f"{p['sido']} {p['sgg']}"

# ---- 해안선에 맞추기 (좌표는 m 단위 EPSG:5186) ----
to_m, to_ll = Transformer.from_crs(4326, 5186, always_xy=True), Transformer.from_crs(5186, 4326, always_xy=True)
code = {}
for r in shapefile.Reader(f'{SRC}/coast.shp', encoding='cp949', encodingErrors='replace').iterShapeRecords():
    if r.record['GRP_CON'] > 2: continue # 다리·강하구
    q, b = r.shape.points, [*r.shape.parts, len(r.shape.points)]
    for a, c in zip(b, b[1:]):
        if c - a > 1: code.setdefault(r.record['CAT_COA'], []).append(LineString([(round(x, 2), round(y, 2)) for x, y in q[a:c]]))
class Lines:
    def __init__(s, g): s.g, s.t = g, STRtree(g)
    def near(s, p, d): return sorted((s.g[i] for i in s.t.query(p.buffer(d))), key=lambda g: g.distance(p))
def cut(g, n=20): k = max(1, math.ceil(g.length / n)); return [substring(g, i / k, (i + 1) / k, True) for i in range(k)]
WALL = Lines(code[11])                                             # 방파제
WHARF = Lines([c for g in code[14] for c in cut(g)])               # 부두
EDGE = Lines([g for k in (16, 17, 11, 12, 15) for g in code[k]])       # 상륙계단·선가대·방파제·방벽
SOLID = Lines([g for k in (12, 14, 15, 16) for g in code[k]])         # 방파제가 부두·방벽으로 적힌 곳
RING = Lines(list(linemerge([g for v in code.values() for g in v]).geoms)) # 이어 붙인 해안선
def body(p, far, wall=WALL):
    """방파제 끝(등대) p에서 몸통을 따라 들어가 가운데 점을 찾음. 양쪽 벽 사이가 60m보다 넓어지면 방파제가 끝난 것으로 봄"""
    w = [g for g in wall.near(p, far) if g.distance(p) <= far]
    if not w: return None
    q = w[0].interpolate(w[0].project(p)); r = min(RING.near(q, 1), key=lambda g: g.distance(q)); s0 = r.project(q)
    if r.is_ring: # 이음새가 끼지 않게 p의 반대쪽에서 시작하도록 돌림
        h = (s0 + r.length / 2) % r.length; a, b = substring(r, h, r.length), substring(r, 0, h)
        r = LineString([*a.coords, *b.coords[1:]]); s0 = r.project(q)
    L, R = substring(r, max(0, s0 - 1500), s0), substring(r, s0, min(r.length, s0 + 1500)); best = [(0, q)]
    for u, v in ((LineString(L.coords[::-1]) if L.length else L, R), (R, L)):
        if not u.length or not v.length: continue
        way, d = [(0, q)], 5
        while d <= u.length:
            a = u.interpolate(d); b = v.interpolate(v.project(a))
            if a.distance(b) > 60: break
            way.append((d, Point((a.x + b.x) / 2, (a.y + b.y) / 2))); d += 5
        if len(way) > len(best): best = way
    return best[min(len(best) // 2, 60)][1] # 아주 긴 방파제는 끝에서 300m쯤까지만
def quay(p, others, far=400, edge=True):
    """항 대표 자리 p에서 가장 가까운 부두 무리를 찾아 그 가운데에 가장 가까운 부두 끝선"""
    mine = lambda g: all(g.distance(o) > g.distance(p) for o in others)
    w = [g for g in WHARF.near(p, far) if g.distance(p) <= far and mine(g)]
    if w:
        w = [g for g in w if g.distance(w[0]) <= 200]; n = sum(g.length for g in w)
        c = Point(sum(g.centroid.x * g.length for g in w) / n, sum(g.centroid.y * g.length for g in w) / n)
        g = min(w, key=lambda g: g.distance(c)); return g.interpolate(g.project(c))
    if not edge: return None
    e = [g for g in EDGE.near(p, 300) if g.distance(p) <= 300]
    return e[0].interpolate(e[0].project(p)) if e else None

out = []
norm = lambda n: re.sub(r'(방파제|어항|항|포구|선착장|\s|\(.*?\)|\d리?)', '', n)
def add(n, kind, la, lo, rank, addr='', far=300, same=2500, light=False):
    """rank: 0 국가어항, 1 그 밖의 항·섬, 2 방파제·해변. 같은 이름이 가까이 있으면 먼저 넣은 것만 남김"""
    n = re.sub(r'\s+', ' ', re.sub(r'\(.*?\)', '', n)).strip(); n = re.sub('항항$', '항', n)
    if len(n) < 2: return 'name'
    if not (33 <= la <= 38.62 and 124 <= lo <= 132): return 'range'
    if shore(la, lo) > far: return 'far'
    for s in out:
        if s[1] == kind and dist(la, lo, s[2], s[3]) < same and (s[0] == n or kind == 'h' and norm(s[0]) == norm(n)): s[4] = min(s[4], rank); return 'dup'
        if kind == 'h' and s[1] == 'h' and dist(la, lo, s[2], s[3]) < 120: return 'dup'
    out.append([n, kind, round(la, 5), round(lo, 5), rank, region(addr, la, lo), light]); return 'ok'

def pt(la, lo): return Point(to_m.transform(lo, la))
def rows(f): return list(csv.DictReader(io.StringIO(open(f'{SRC}/{f}', 'rb').read().decode('cp949', 'replace'))))
from collections import Counter
def run(label, it):
    print(label, dict(Counter(add(*a, **k) for a, k in it)))

run('어항', [((r['어항명'], 'h', float(r['위도']), float(r['경도']), 1, r['주소']), {}) for r in rows('port.csv') if r['위도']])
run('지방어항', [((r['어항명'], 'h', *map(float, re.findall(r'[\d.]+', r['공간정보'])[1::-1]), 1, r['항구지번주소']), {}) for r in rows('local.csv') if 'POINT' in r['공간정보']])
for f in ('settle.csv', 'village.csv'):
    # 위도·경도 칸이 뒤바뀐 줄이 있어 큰 쪽을 경도로 봄
    run(f, [((r['어촌정주어항명칭'], 'h', *sorted((float(r['어촌정주어항위도']), float(r['어촌정주어항경도']))), 1, r.get('어촌정주어항주소', '')), {}) for r in rows(f) if r['어촌정주어항위도']])
run('국가어항', [((r['어항명'], 'h', float(r['위도']), float(r['경도']), 0, r['어항주소']), {'same': 4000}) for r in rows('national.csv') if r['위도']])

light = []
for s in shapefile.Reader(f'{SRC}/VI_LNDMRK_P.shp', encoding='cp949', encodingErrors='replace').iterShapeRecords():
    n = str(s.record['nobjnm']).strip()
    if '방파제' not in n or re.search('가스공사|해경|관리부두|계류부두|소형선부두', n): continue # 낚시하러 갈 일이 없는 곳
    n = re.sub(r'(방파제).*$', r'\1', n)
    lo, la = utmk.transform(*s.shape.points[0]); light.append(((n, 'b', la, lo, 2), {'far': 1500, 'same': 1000, 'light': True})) # 먼바다 쪽 뜬방파제도 있어 넉넉히
run('방파제등대', light)
# 부두가 여러 곳에 흩어진 큰 무역항은 한 점으로 나타낼 수 없어 뺌
# 어항 자료에 좌표가 없는 큰 항(구룡포항·성산포항 등)은 방파제등대 이름에서 항 이름을 얻음. 자리는 아래에서 부두 끝선으로 옮김
big = {}
for (n, _, la, lo, _), _ in light:
    m = re.match(r'(.+?항)(?!포)\s?.*방파제$', n)
    if m and m[1] != '모슬포남항' and not re.search('신항|신북항|외항|내항|^(부산|인천|울산|여수|광양|마산|목포|군산|포항|진해|온산|평택|동해)항$', m[1]): big.setdefault(m[1], []).append((la, lo))
run('방파제 이름으로 찾은 항', [((n, 'h', sum(a for a, _ in v) / len(v), sum(o for _, o in v) / len(v), 1), {'far': 1500, 'same': 4000, 'light': True}) for n, v in big.items() if max(dist(*v[0], *q) for q in v) < 1500])

NOPE = re.compile('유람선|관광|애견|부두|마리나|잔교|터미널|신항|대선|물양장')
def osm(p):
    n, s = re.sub(r'\(.*?\)', '', p['n']).strip(), p['src']
    if NOPE.search(n) or s.startswith('해양조사원'): return None
    if n.endswith('방파제'): return 'b'
    if re.search('(해수욕장|해변|은모래)$', n): return 's'
    if re.search('(항|포구|선착장|선창)$', n): return 'h'
    if s == 'OSM 섬' or s == 'OSM 지명' and re.search('(도|섬)$', n): return 'i'
L = [(p, osm(p)) for p in PLACES]
run('지역 목록의 항·방파제', [((p['n'], k, p['lat'], p['lon'], 1 if k == 'h' else 2, ''), {'far': 150 if k == 'h' else 300, 'same': 3000}) for p, k in L if k in ('h', 'b')])
run('섬', [((p['n'], 'i', p['lat'], p['lon'], 1, ''), {'far': 9e8}) for p, k in L if k == 'i']) # 섬은 가운데 점이라 바닷가와 멀 수 있음
run('해변', [((p['n'], 's', p['lat'], p['lon'], 2, ''), {}) for p, k in L if k == 's'])

# ---- 항·방파제를 제자리로 ----
ports, moved, gone = [pt(s[2], s[3]) for s in out if s[1] == 'h'], [], []
PT = STRtree(ports)
for s in [s for s in out if s[1] in 'hb']:
    p = pt(s[2], s[3])
    if s[0] == '모슬포항': p = pt(*(sum(q) / len(q) for q in zip(*big['모슬포항']))) # 어항 자료의 점은 남쪽 운진항과의 중간이라, 같은 이름 방파제들 사이로 옮김 (네이버·카카오 지도와 견주어 확인)
    if s[1] == 'b': q = (body(p, 60) or body(p, 30, SOLID)) if s[6] else body(p, 200) # 등대 자리는 정확하고, 지명으로 찾은 자리는 마을 쪽이라 조금 멀리까지
    else: q = quay(p, [ports[i] for i in PT.query(p.buffer(900)) if ports[i].distance(p) > 1], 900 if s[6] else 400, not s[6])
    if q is None: gone.append(s); continue
    lo, la = to_ll.transform(q.x, q.y); moved.append((round(p.distance(q)), s[0], s[1])); s[2:4] = [round(la, 5), round(lo, 5)]
for s in gone: s.append(min((round(WALL.g[WALL.t.nearest(pt(s[2], s[3]))].distance(pt(s[2], s[3]))), round(SOLID.g[SOLID.t.nearest(pt(s[2], s[3]))].distance(pt(s[2], s[3])))))); out.remove(s)
for k in 'hb': d = sorted(m[0] for m in moved if m[2] == k); print('옮긴 거리(m)', k, len(d), '중앙값', d[len(d) // 2], '가장 큼', d[-1])
print('방파제·부두가 근처에 없어 뺀 곳', len(gone), sorted((s[7], s[0], s[5]) for s in gone))

out.sort(key=lambda s: (s[4], 'hbis'.index(s[1]), s[0]))
R = sorted({s[5] for s in out})
json.dump({'r': R, 's': [[*s[:5], R.index(s[5])] for s in out]}, open(f'{ROOT}/data/spots.json', 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
print(len(out), Counter(s[1] for s in out), Counter(s[4] for s in out), os.path.getsize(f'{ROOT}/data/spots.json'))
