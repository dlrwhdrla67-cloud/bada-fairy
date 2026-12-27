# 지도에 이름을 표시할 항·방파제·섬·해변 목록(data/spots.json)을 만든다.
#   python3 scripts/build-spots.py <받은 파일 폴더>      (pip install pyproj pyshp)
# 폴더에 넣을 파일 (모두 공공데이터포털, 이용허락범위 제한 없음):
#   port.csv     15147455 해양수산부_공동활용체계_어항
#   local.csv    15147449 해양수산부_공동활용체계_지방어항
#   settle.csv   15147417 해양수산부_공동활용체계_어촌정주어항
#   village.csv  15144585 해양수산부_공동활용체계_마을공동어항
#   national.csv 3083027  해양수산부_어항정보 (국가어항. 좌표가 소수 둘째 자리라 위치는 맨 나중에 씀)
#   VI_LNDMRK_P.shp(.dbf .shx) 15130184 해양수산부 국립해양조사원_등대 (이름에 "방파제"가 든 등대 = 방파제 끝 위치)
# 나머지 섬·해변·포구는 data/places.json(오픈스트리트맵)에서 바닷가에 붙어 있는 것만 가져온다.
# 바닷가에서 먼 곳은 위치가 틀렸을 가능성이 커서 넣지 않는다.
import csv, io, json, math, os, re, sys
import shapefile
from pyproj import Transformer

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

out = []
norm = lambda n: re.sub(r'(방파제|어항|항|포구|선착장|\s|\(.*?\)|\d리?)', '', n)
def add(n, kind, la, lo, rank, addr='', far=300, same=2500):
    """rank: 0 국가어항, 1 그 밖의 항·섬, 2 방파제·해변. 같은 이름이 가까이 있으면 먼저 넣은 것만 남김"""
    n = re.sub(r'\s+', ' ', re.sub(r'\(.*?\)', '', n)).strip(); n = re.sub('항항$', '항', n)
    if len(n) < 2: return 'name'
    if not (33 <= la <= 38.62 and 124 <= lo <= 132): return 'range'
    if shore(la, lo) > far: return 'far'
    for s in out:
        if s[1] == kind and dist(la, lo, s[2], s[3]) < same and (s[0] == n or kind == 'h' and norm(s[0]) == norm(n)): s[4] = min(s[4], rank); return 'dup'
        if kind == 'h' and s[1] == 'h' and dist(la, lo, s[2], s[3]) < 120: return 'dup'
    out.append([n, kind, round(la, 5), round(lo, 5), rank, region(addr, la, lo)]); return 'ok'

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
    lo, la = utmk.transform(*s.shape.points[0]); light.append(((n, 'b', la, lo, 2), {'far': 1500, 'same': 1000})) # 먼바다 쪽 뜬방파제도 있어 넉넉히
run('방파제등대', light)

NOPE = re.compile('유람선|관광|애견|부두|마리나|잔교|터미널|신항|대선|물양장')
def osm(p):
    n, s = re.sub(r'\(.*?\)', '', p['n']).strip(), p['src']
    if NOPE.search(n) or s.startswith('해양조사원'): return None
    if n.endswith('방파제'): return 'b'
    if re.search('(해수욕장|해변|은모래)$', n): return 's'
    if re.search('(항|포구|선착장|선창)$', n): return 'h'
    if s == 'OSM 섬' or s == 'OSM 지명' and re.search('(도|섬)$', n): return 'i'
L = [(p, osm(p)) for p in PLACES]
run('지역 목록의 항·방파제', [((p['n'], k, p['lat'], p['lon'], 1 if k == 'h' else 2, ''), {'far': 150, 'same': 3000}) for p, k in L if k in ('h', 'b')])
run('섬', [((p['n'], 'i', p['lat'], p['lon'], 1, ''), {'far': 9e8}) for p, k in L if k == 'i']) # 섬은 가운데 점이라 바닷가와 멀 수 있음
run('해변', [((p['n'], 's', p['lat'], p['lon'], 2, ''), {}) for p, k in L if k == 's'])

out.sort(key=lambda s: (s[4], 'hbis'.index(s[1]), s[0]))
R = sorted({s[5] for s in out})
json.dump({'r': R, 's': [[*s[:5], R.index(s[5])] for s in out]}, open(f'{ROOT}/data/spots.json', 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
print(len(out), Counter(s[1] for s in out), Counter(s[4] for s in out), os.path.getsize(f'{ROOT}/data/spots.json'))
