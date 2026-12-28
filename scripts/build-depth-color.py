# 수심 색 그림(data/depthc/{칸}.png)과 해안 구간별 "수심 5m까지 거리"(data/shore/{칸}.json) 만들기
#   python3 scripts/build-depth-color.py [칸 ...]        COAST=<coast.shp가 있는 폴더>를 앞에 붙이면 가까이 볼 때 쓰는 그림(data/depthh)도 만듦
# 재료: data/depth(해양수산부 1/25,000 연안정보도 등심선·수심점), data/coast(해안선과 바다쪽 방위)
# - 선과 점 사이는 어림한 값. 재료에서 1.5km 넘게 떨어진 바다는 칠하지 않음
# - 그림은 0.05도 칸 하나, 위가 북쪽. 색 번호: 0 없음, 1 5m 미만, 2 5m~, 3 10m~, 4 20m~, 5 30m~, 6 50m~
# - depthh는 같은 칸을 3배 촘촘하게 그리고 2026년 해안선(scripts/land.py)의 육지·방파제를 도려낸 것. 해안이 있는 칸만 있음
# - shore의 값은 data/coast 같은 칸의 구간 순서대로 10m 단위(1=10m), 500m 안에 없으면 0
import json, math, os, sys
from multiprocessing import Pool
os.environ.setdefault('OMP_NUM_THREADS', '1')
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from scipy.interpolate import griddata
from scipy.spatial import cKDTree

R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', '')
C = .05
W, H, M = 380, 460, 190            # 칸 크기(점)와 둘레 여유
BANDS = [5, 10, 20, 30, 50]
PAL = [(0, 0, 0), (190, 217, 244), (150, 192, 236), (110, 162, 222), (68, 125, 200), (40, 92, 172), (22, 62, 130)]

Z = 3                              # depthh가 몇 배 촘촘한지
LAND = None
if os.environ.get('COAST'):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from land import Land, to_m
    LAND = Land(os.environ['COAST'])

def fine(k, a0, b0, fld, bad):
    """가까이 볼 때 그림. fld=수심, bad=모르는 곳 (둘레 여유가 붙은 그림)"""
    la, lo = a0 * C, b0 * C
    x, y = to_m.transform([lo, lo + C, lo, lo + C], [la, la, la + C, la + C]); area = min(x), min(y), max(x), max(y)
    # 칸이 작아 m 좌표와 그림 점 사이는 1차식으로 충분함 (모서리 오차 1m 안쪽)
    A = np.linalg.lstsq(np.c_[x, y, np.ones(4)] - [x[0], y[0], 0], np.c_[[0, W * Z, 0, W * Z], [H * Z, H * Z, 0, 0]], rcond=None)[0]
    land = LAND.raster(area, (W * Z, H * Z), lambda c: (np.c_[c[:, 0] - x[0], c[:, 1] - y[0], np.ones(len(c))]) @ A)
    if not land.any(): return 0
    big = lambda z: np.asarray(Image.fromarray(z[M - 2:M + H + 2, M - 2:M + W + 2].astype(np.float32)).resize(((W + 4) * Z, (H + 4) * Z), Image.BILINEAR))[2 * Z:-2 * Z, 2 * Z:-2 * Z]
    idx = (1 + np.digitize(big(fld), BANDS)).astype(np.uint8); idx[land | (big(bad) > .5)] = 0
    f = f'{R}depthh/{k}.png'
    if (idx > 0).sum() < 500:
        if os.path.exists(f): os.remove(f)
        return 0
    o = Image.fromarray(idx, 'P'); o.putpalette(sum(map(list, PAL), [])); o.save(f, transparency=0, optimize=True); return os.path.getsize(f)

def load(kind, k):
    f = f'{R}{kind}/{k}.json'
    return json.load(open(f)) if os.path.exists(f) else None

def unpack(f, i):
    q = [(f[i], f[i + 1])]
    for j in range(i + 2, len(f), 2): q.append((q[-1][0] + f[j], q[-1][1] + f[j + 1]))
    return q

def build(k):
    a0, b0 = map(int, k.split('_'))
    px = lambda la, lo: ((lo / 1e5 / C - b0) * W + M, (a0 + 1 - la / 1e5 / C) * H + M)
    w, h = W + 2 * M, H + 2 * M
    im = Image.new('L', (w, h)); d = ImageDraw.Draw(im)
    votes, pts, vals = [], [], []
    for a in range(a0 - 1, a0 + 2):
        for b in range(b0 - 1, b0 + 2):
            for s in load('coast', f'{a}_{b}') or []:
                if s[2] == 2: continue          # 다리는 해안선이 아님
                q = [px(*x) for x in unpack(s, 3)]
                d.line(q, fill=255, width=2)
                m, r = q[len(q) // 2], math.radians(s[0])
                votes += [(m[0] + 5 * math.sin(r), m[1] - 5 * math.cos(r), 1), (m[0] - 5 * math.sin(r), m[1] + 5 * math.cos(r), -1)]
                pts += q; vals += [0] * len(q)
            j = load('depth', f'{a}_{b}')
            if j:
                for dep, f in j['l']:
                    if dep > 0:
                        q = [px(*x) for x in unpack(f, 0)]; pts += q; vals += [dep] * len(q)
                for la, lo, dep in j.get('p', []):
                    if dep > 0: pts.append(px(la, lo)); vals.append(dep)
    line = np.array(im) > 0
    lab, n = nd.label(~line); sc = np.zeros(n + 1)
    for x, y, v in votes:
        x, y = int(x), int(y)
        if 0 <= x < w and 0 <= y < h and lab[y, x]: sc[lab[y, x]] += v
    land = np.isin(lab, [i for i in range(1, n + 1) if sc[i] < 0])
    P, V = np.array(pts), np.array(vals, float)
    if len(P) < 10 or V.max() <= 0: return k, 0, 0
    i = (P[:, 0] > -60) & (P[:, 0] < w + 60) & (P[:, 1] > -60) & (P[:, 1] < h + 60)
    P, V = P[i], V[i]
    if len(P) < 10 or V.max() <= 0: return k, 0, 0
    u, i = np.unique(np.round(P).astype(int), axis=0, return_index=True); v = V[i]
    yy, xx = np.mgrid[0:h:4, 0:w:4]
    try: g = griddata(u, v, (xx, yy), 'linear')
    except Exception: return k, 0, 0
    out0 = np.isnan(g); g[out0] = 0      # 선과 점으로 둘러싸이지 않은 곳은 모름
    dist = cKDTree(u[v > 0]).query(np.c_[xx.ravel(), yy.ravel()])[0].reshape(xx.shape)
    up = lambda z: np.asarray(Image.fromarray(z.astype(np.float32)).resize((xx.shape[1] * 4, xx.shape[0] * 4), Image.BILINEAR))[:h, :w]
    fld, far = up(nd.gaussian_filter(g, 1.2)), (up(dist) > 125) | (up(nd.binary_dilation(out0).astype(float)) > .3)
    hi = fine(k, a0, b0, fld, far | (land & (nd.distance_transform_edt(land) > 10))) if LAND else 0 # 옛 해안선 안쪽 100m까지는 가장 얕은 색을 이어 줌
    idx = 1 + np.digitize(fld, BANDS)
    idx[land | far] = 0
    # 해안선 두께만큼은 바다 색을 이어 붙여 틈이 없게
    out = idx[M:M + H, M:M + W].astype(np.uint8)
    if (out > 0).sum() < 60: size = 0
    else:
        o = Image.fromarray(out, 'P'); o.putpalette(sum(map(list, PAL), []))
        f = f'{R}depthc/{k}.png'; o.save(f, transparency=0, optimize=True); size = os.path.getsize(f)
    cs = load('coast', k)
    if cs:
        res = []; my, mx = C * 110540 / H, C * 111320 * math.cos(math.radians((a0 + .5) * C)) / W
        for s in cs:
            q = unpack(s, 3); x, y = px(*q[len(q) // 2]); hit = 0
            for t in range(2, 51):
                for off in (0, -35, 35):
                    r = math.radians(s[0] + off); X, Y = int(x + math.sin(r) * t * 10 / mx), int(y - math.cos(r) * t * 10 / my)
                    if 0 <= X < w and 0 <= Y < h and idx[Y, X] >= 2: hit = t; break
                if hit: break
            res.append(hit)
        json.dump(res, open(f'{R}shore/{k}.json', 'w'), separators=(',', ':'))
    return k, size, hi

if __name__ == '__main__':
    for x in ('depthc', 'shore', 'depthh'): os.makedirs(R + x, exist_ok=True)
    ks = sys.argv[1:]; full = not ks
    if full: ks = json.load(open(R + 'depth-index.json'))['tiles']
    with Pool() as p: r = p.map(build, ks, chunksize=4)
    print(len(r), '칸, 그림', sum(1 for x in r if x[1]), '개', round(sum(x[1] for x in r) / 1e6, 1), 'MB, 가까이 볼 그림', sum(1 for x in r if x[2]), '개', round(sum(x[2] for x in r) / 1e6, 1), 'MB')
    if full: json.dump({'cell': C, 'tiles': sorted(x[0] for x in r if x[1]), 'fine': sorted(x[0] for x in r if x[2])}, open(R + 'depthc-index.json', 'w'), separators=(',', ':'))
