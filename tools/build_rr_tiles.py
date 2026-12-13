import json, os, re, math, collections, datetime
BASE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(BASE, '../restrooms.json')
OUTDIR = os.path.join(BASE, '../data/rr')
INDEX = os.path.join(BASE, '../data/rr-index.json')
STATS = os.path.join(BASE, 'rr-build-stats.json')
CELL = 0.1
VALID_TYPES = {'공중화장실','개방화장실','간이화장실','이동화장실'}

res = {}
for line in open(os.path.join(BASE, 'geocode-results.jsonl'), encoding='utf8'):
    try:
        o = json.loads(line)
    except: continue
    res[o['a']] = o          # 마지막 기록이 우선

rows = json.load(open(SRC, encoding='utf8'))
items = []
seen = set()
reason = collections.Counter()
for r in rows:
    a = (r.get('address') or '').strip()
    raw_a = a
    a = re.sub(r'\s+', ' ', a.replace('?', ' ').replace('\u00a0',' ').replace('\u3000',' ')).strip()
    name = (r.get('name') or '').strip()
    h = (r.get('hours') or '').strip()
    rec = res.get(raw_a)
    if not a: reason['no_addr'] += 1; continue
    if not rec: reason['not_geocoded'] += 1; continue
    if not rec.get('ok'): reason['geocode_fail'] += 1; continue
    if h == '미개방': reason['not_open'] += 1; continue
    if not name: reason['no_name'] += 1; continue
    key = (re.sub(r'\s+','',name), a)
    if key in seen: reason['dup_row'] += 1; continue
    seen.add(key)
    t = r.get('type') or ''
    if t not in VALID_TYPES:
        reason['bad_type_fixed'] += 1
        t = '공중화장실'
    open24 = h in ('상시','상시 개방')
    hours = '' if open24 else ('운영시간 불규칙' if h == '불규칙' else '')
    items.append({
        'n': name, 't': t, 'a': a,
        'y': round(rec['lat'], 6), 'x': round(rec['lng'], 6),
        'o': open24,
        'd': bool(r.get('disabled')), 'g': bool(r.get('diaper')), 'b': bool(r.get('bell')),
        'h': hours,
    })

# 한국 범위 밖 좌표 제거
before = len(items)
items = [i for i in items if 33.0 <= i['y'] <= 39.0 and 124.0 <= i['x'] <= 132.5]
reason['out_of_korea'] = before - len(items)

# 이름이 같고 25m 이내인 중복 좌표 제거
def nk(s): return re.sub(r'[\s\(\)\[\]]|공중화장실|개방화장실|화장실', '', s)
def key50(lat, lng): return (round(lat/0.0005), round(lng/0.0005))
buckets = collections.defaultdict(list)
dedup = []
for it in items:
    k = nk(it['n'])
    latb, lngb = key50(it['y'], it['x'])
    dup = False
    if len(k) >= 2:
        for dy in (-1,0,1):
            for dx in (-1,0,1):
                for o in buckets[(latb+dy, lngb+dx)]:
                    if nk(o['n']) == k:
                        dy_m = (it['y']-o['y'])*111320
                        dx_m = (it['x']-o['x'])*111320*math.cos(math.radians(it['y']))
                        if math.hypot(dy_m,dx_m) <= 25: dup = True; break
                if dup: break
            if dup: break
    if dup:
        reason['near_dup'] += 1
        continue
    dedup.append(it)
    if len(k) >= 2: buckets[(latb,lngb)].append(it)
items = dedup

# 같은 주소로 지오코딩된 화장실들이 한 좌표에 몰리지 않도록 조금씩 흩어 놓는다
# (공원·병원 안의 화장실 여러 곳이 지도에서 하나로 겹쳐 보이는 문제 방지)
GOLDEN_ANGLE = math.radians(137.50776405003785)
by_coord = collections.defaultdict(list)
for it in items:
    by_coord[(round(it['y'], 6), round(it['x'], 6))].append(it)
for (_y, _x), group in by_coord.items():
    n = len(group)
    if n < 2:
        continue
    radius_m = min(90.0, max(12.0, 9.0 * math.sqrt(n)))
    group.sort(key=lambda v: (v['n'], v['y'], v['x']))
    for i, it in enumerate(group):
        r = radius_m * math.sqrt((i + 0.5) / n)
        a = i * GOLDEN_ANGLE
        it['y'] = round(it['y'] + (r * math.sin(a)) / 111320.0, 6)
        it['x'] = round(it['x'] + (r * math.cos(a)) / (111320.0 * math.cos(math.radians(it['y']))), 6)
        reason['spread_colocated'] += 1

# 타일로 분할
cells = collections.defaultdict(list)
for it in items:
    c = '%d_%d' % (math.floor(it['y']/CELL), math.floor(it['x']/CELL))
    it['_c'] = c
    cells[c].append(it)

os.makedirs(OUTDIR, exist_ok=True)
for f in os.listdir(OUTDIR):
    if f.endswith('.json'): os.remove(os.path.join(OUTDIR, f))

total = 0
cell_counts = {}
for c, lst in sorted(cells.items()):
    lst.sort(key=lambda i: (i['n'], i['y'], i['x']))
    out = []
    for idx, it in enumerate(lst):
        o = {'id': 'pub_%s_%d' % (c, idx), 'n': it['n'], 't': it['t'], 'a': it['a'],
             'y': it['y'], 'x': it['x'], 'o': it['o'], 'd': it['d'], 'g': it['g'], 'b': it['b']}
        if it['h']: o['h'] = it['h']
        out.append(o)
    obj = {'c': c, 'n': len(out), 'items': out}
    with open(os.path.join(OUTDIR, c + '.json'), 'w', encoding='utf8') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',',':'))
    cell_counts[c] = len(out)
    total += len(out)

index = {
    'version': 1,
    'grid': CELL,
    'generated': datetime.date.today().isoformat(),
    'source': '행정안전부 공중·개방화장실 표준데이터',
    'sourceUrl': 'https://www.data.go.kr/',
    'note': '주소를 카카오 주소→좌표 변환으로 재지오코딩한 뒤 0.1도 격자 타일로 분할. 좌표는 주소(지번/도로명) 기준 대표점.',
    'count': total,
    'cells': cell_counts,
}
with open(INDEX, 'w', encoding='utf8') as f:
    json.dump(index, f, ensure_ascii=False, indent=1)

by_prov = collections.Counter(i['a'].split()[0] if i['a'].split() else '' for i in items)
stats = {
    'source_rows': len(rows),
    'unique_addresses': len(res),
    'geocoded_ok': sum(1 for v in res.values() if v.get('ok')),
    'items': total,
    'tiles': len(cells),
    'skipped': dict(reason),
    'by_province': by_prov.most_common(20),
    'types': collections.Counter(i['t'] for i in items).most_common(),
    'open24': sum(1 for i in items if i['o']),
}
json.dump(stats, open(STATS,'w'), ensure_ascii=False, indent=1)
print(json.dumps(stats, ensure_ascii=False, indent=1))
