# 해안선(coast.shp, 15083948 해양수산부 국립해양조사원_해안선)으로 육지 면을 만들어 씀. build-spots.py와 build-depth-color.py가 함께 씀
import math, os, pickle
import numpy as np
import shapefile
from PIL import Image, ImageDraw
from pyproj import Transformer
from shapely.geometry import LineString, Polygon, box
from shapely.ops import linemerge
from shapely.strtree import STRtree

to_m, to_ll = Transformer.from_crs(4326, 5186, always_xy=True), Transformer.from_crs(5186, 4326, always_xy=True)

def lines(src):
    """해안선 종류 번호 → 선 목록 (m 단위 EPSG:5186)"""
    o = {}
    for r in shapefile.Reader(f'{src}/coast.shp', encoding='cp949', encodingErrors='replace').iterShapeRecords():
        q, b = r.shape.points, [*r.shape.parts, len(r.shape.points)]
        for a, c in zip(b, b[1:]):
            if c - a > 1: o.setdefault((r.record['GRP_CON'], r.record['CAT_COA']), []).append(LineString([(round(x, 2), round(y, 2)) for x, y in q[a:c]]))
    return o

def polygons(src):
    """육지 면. 본토는 큰 강 어귀에서 끊긴 조각을 이어 붙이고, 북쪽은 휴전선 안쪽으로 닫음"""
    f = f'{src}/land.pkl'
    if os.path.exists(f): return pickle.load(open(f, 'rb'))
    m = list(linemerge([g for v in lines(src).values() for g in v]).geoms); near = lambda a, b: math.dist(a, b) < 60
    op = sorted((list(g.coords) for g in m if not g.is_ring and g.length > 300 and not near(g.coords[0], g.coords[-1])), key=len)
    out = [Polygon(g.coords) for g in m if len(g.coords) > 3 and (g.is_ring or g.length > 300 and near(g.coords[0], g.coords[-1]))]
    c = op.pop()
    while op:
        for k, q in enumerate(op):
            j = [a for a in (q, q[::-1]) if near(c[-1], a[0])]; i = [a for a in (q, q[::-1]) if near(c[0], a[-1])]
            if j: c = c + j[0]; break
            if i: c = i[0] + c; break
        else: raise SystemExit('본토 해안선이 이어지지 않음')
        op.pop(k)
    print('본토 둘레', round(LineString(c).length / 1000), 'km, 섬', len(out))
    def split(g, n=0): # 큰 면은 잘게 나눠야 빠름
        if g.is_empty: return []
        if g.geom_type != 'Polygon': return [q for p in getattr(g, 'geoms', []) for q in split(p, n)]
        if len(g.exterior.coords) < 400 or n > 16: return [g]
        x0, y0, x1, y1 = g.bounds; w = x1 - x0 > y1 - y0; h = (x0 + x1) / 2 if w else (y0 + y1) / 2
        return sum((split(g.intersection(b), n + 1) for b in ((box(x0, y0, h, y1), box(h, y0, x1, y1)) if w else (box(x0, y0, x1, h), box(x0, h, x1, y1)))), [])
    out = [split(p.buffer(0)) for p in [Polygon(c), *sorted(out, key=lambda p: -p.area)]]
    pickle.dump(out, open(f, 'wb')); return out

class Land:
    def __init__(s, src):
        P = polygons(src); s.g = [q for p in P for q in p]; s.o = [i for i, p in enumerate(P) for _ in p]; s.t = STRtree(s.g)
    def raster(s, area, size, px):
        """area(5186 상자)를 size 크기 그림으로. px는 m 좌표 배열을 그림 점으로 바꾸는 함수. 육지=True. 면 안의 면(석호 등)은 물"""
        a = np.zeros(size[::-1], bool); by = {}
        for i in s.t.query(box(*area)): by.setdefault(s.o[i], []).append(s.g[i])
        for k in by:
            im = Image.new('1', size); d = ImageDraw.Draw(im)
            for g in by[k]: d.polygon([tuple(q) for q in px(np.asarray(g.exterior.coords))], fill=1, outline=1)
            a ^= np.asarray(im)
        return a
