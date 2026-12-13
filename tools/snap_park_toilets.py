#!/usr/bin/env python3
"""공원 화장실 좌표를 카카오 '화장실' POI 위치로 맞춘다 (빌드 타임 일괄 처리).

배경
  공중화장실 표준데이터의 좌표는 주소 대표점이라, 공원처럼 넓은 부지에서는
  공원 한가운데(또는 공원 밖)에 찍힌다. 사용자가 지도에서 보는 실제 화장실
  건물과 수십~수백 m 어긋나는 원인이다.
  앱은 카카오맵을 지도로 쓰므로, 좌표의 기준도 카카오맵(지도)에 맞춘다.

하는 일
  data/rr 타일에서 이름에 '공원'이 들어간 공중화장실을 골라,
  카카오 키워드 검색으로 주변 100m 안의 '화장실' POI를 찾는다.
  - 공원 이름이 들어간 화장실 POI만 채택한다(예: '고래실공원 공중화장실')
  - 이름이 맞는 POI가 없으면 좌표를 건드리지 않는다.
    (100m 안의 아무 화장실이나 집으면 주유소·편의점 화장실로 끌려간다 —
     '위치가 잘못되면 안 된다'는 원칙에 따라 정확도만 취한다)
  바뀐 좌표는 타일 파일에 직접 쓴다. 스크립트는 이어서 다시 돌릴 수 있고,
  --dry-run 으로 미리보기, --bbox 로 범위를 좁힐 수 있다(전국도 가능).
  범위를 나눠 여러 번 돌릴 때는 SNAP_REPORT=tmp/band1.json 처럼 결과 파일을 따로
  두고 마지막에 합친다(한 번 돌릴 때마다 결과 파일을 새로 쓴다).

실행 순서
  python3 tools/build_rr_tiles.py      # 타일 생성
  python3 tools/spread_colocated_rr.py # 겹친 좌표 흩기
  python3 tools/snap_park_toilets.py   # 공원 화장실을 카카오 화장실 POI로 스냅  ← 이 스크립트

  spread 뒤에 돌려야 한다. spread 는 같은 좌표를 흩뿌리므로, 그 다음에 스냅하면
  공원 화장실이 실제 건물 자리로 간다. 타일을 다시 만들면 이 스크립트도 다시 돌린다.

결과
  data/park-snap-report.json 에 이번 실행의 변경 내역(이전/이후 좌표, 근거 POI)을 남긴다.
  앱은 이 파일을 쓰지 않는다(사람이 확인하는 용도).
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

KEY = '560058eeac56bf51018986bbd66d431c'
HEADERS = {
    'Authorization': 'KakaoAK ' + KEY,
    'KA': 'sdk/1.0 os/javascript origin/https://kiyoung762-design.github.io',
}
BASE = os.path.dirname(os.path.abspath(__file__))
TILE_DIR = os.path.join(BASE, '../data/rr')
REPORT = os.environ.get('SNAP_REPORT') or os.path.join(BASE, '../data/park-snap-report.json')

GAP = float(os.environ.get('SNAP_GAP', '0.13'))     # 요청 간 최소 간격(초)
RADIUS = int(os.environ.get('SNAP_RADIUS', '100'))  # 스냅 탐색 반경(m) — 보수적으로 100m
PARK_SUFFIX = ('근린', '어린이', '체육', '생태', '도시', '문화', '역사')

NOISE = ('공중화장실', '개방화장실', '간이화장실', '이동화장실', '화장실')
SYMBOLS = ' \t()[]{}·.,-–—_/\\·ㆍ'


def norm(name):
    s = (name or '').strip().lower()
    for w in NOISE:
        s = s.replace(w, '')
    for ch in SYMBOLS:
        s = s.replace(ch, '')
    return s


def park_core(name):
    """'고래실공원 공중화장실' → ('고래실공원', '고래실') 처럼 비교용 이름을 만든다."""
    base = norm(name)
    return base, base.replace('공원', '')


_last = [0.0]


def call(path, params):
    if not path.startswith('/v2/local/search/keyword'):  # 방어적: 키워드 검색만 쓴다
        raise ValueError(path)
    wait = _last[0] + GAP - time.time()
    if wait > 0:
        time.sleep(wait)
    _last[0] = time.time()
    url = 'https://dapi.kakao.com' + path + '?' + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers=HEADERS)
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=12) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(5 + attempt * 5)
                continue
            print('  HTTP', e.code, file=sys.stderr)
            return {'documents': []}
        except Exception:
            time.sleep(1.5)
    return {'documents': []}


def meters(lat1, lng1, lat2, lng2):
    import math
    dlat = (lat1 - lat2) * 111000.0
    dlng = (lng1 - lng2) * 91000.0
    return math.hypot(dlat, dlng)


def toilet_pois(lat, lng, radius):
    """주변 화장실 POI. 키워드 '화장실' + 거리순 + 반경 제한."""
    d = call('/v2/local/search/keyword.json', {
        'query': '화장실', 'x': lng, 'y': lat, 'radius': radius,
        'sort': 'distance', 'size': 15,
    })
    out = []
    for doc in d.get('documents', []):
        cat = doc.get('category_name') or ''
        if '화장실' not in cat:
            continue
        try:
            y, x = float(doc['y']), float(doc['x'])
        except (KeyError, ValueError):
            continue
        dist = meters(lat, lng, y, x)
        if dist > radius:
            continue
        out.append({
            'name': doc.get('place_name') or '',
            'id': doc.get('id') or '',
            'y': y, 'x': x,
            'dist': dist,
            'category': cat,
        })
    return out


def pick(item, pois):
    """공원 화장실 하나에 대해 스냅할 POI를 고른다. 이름이 맞는 것만 채택한다."""
    if not pois:
        return None, 'no-poi'
    full, core = park_core(item['n'])
    if not core:  # 이름이 '공원'뿐이면 아무 공원 화장실이나 걸리므로 건너뛴다
        return None, 'too-generic'
    keys = {core}
    for suf in PARK_SUFFIX:
        if core.endswith(suf) and len(core) - len(suf) >= 2:
            keys.add(core[:-len(suf)])
    named = []
    for p in pois:
        pn = norm(p['name'])
        if any(k and k in pn for k in keys):
            named.append(p)
    if named:
        named.sort(key=lambda p: p['dist'])
        return named[0], 'name-match'
    return None, 'no-name-match'


def in_bbox(y, x, bbox):
    if not bbox:
        return True
    lat0, lon0, lat1, lon1 = bbox
    return lat0 <= y <= lat1 and lon0 <= x <= lon1


def main(argv):
    dry = '--dry-run' in argv
    bbox = None
    if '--bbox' in argv:
        vals = argv[argv.index('--bbox') + 1].split(',')
        bbox = tuple(float(v) for v in vals)
        if len(bbox) != 4:
            print('--bbox lat0,lon0,lat1,lon1 형식이어야 합니다', file=sys.stderr)
            return 2

    files = sorted(f for f in os.listdir(TILE_DIR) if f.endswith('.json'))
    stats = {'scanned': 0, 'park': 0, 'snapped': 0, 'already': 0,
             'no_poi': 0, 'no_name_match': 0, 'too_generic': 0, 'tiles_changed': 0}
    changes, skipped = [], []

    for fname in files:
        path = os.path.join(TILE_DIR, fname)
        with open(path, encoding='utf-8') as fh:
            tile = json.load(fh)
        items = tile.get('items') or []
        changed = False
        for it in items:
            stats['scanned'] += 1
            name = it.get('n') or ''
            if '공원' not in name or it.get('t') != '공중화장실':
                continue
            lat, lng = it.get('y'), it.get('x')
            if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
                continue
            if not in_bbox(lat, lng, bbox):
                continue
            stats['park'] += 1
            pois = toilet_pois(lat, lng, RADIUS)
            best, how = pick(it, pois)
            if not best:
                stats[{'no-poi': 'no_poi', 'too-generic': 'too_generic'}.get(how, 'no_name_match')] += 1
                skipped.append({'id': it.get('id'), 'n': name, 'a': it.get('a'),
                                'y': lat, 'x': lng, 'why': how,
                                'pois': [{'name': p['name'], 'dist': round(p['dist'], 1)} for p in pois[:5]]})
                continue
            moved = meters(lat, lng, best['y'], best['x'])
            if moved < 5:
                stats['already'] += 1
                continue
            rec = {
                'id': it.get('id'), 'n': name, 'a': it.get('a'),
                'from': {'y': lat, 'x': lng},
                'to': {'y': best['y'], 'x': best['x']},
                'moved_m': round(moved, 1),
                'how': how,
                'poi': {'name': best['name'], 'id': best['id'],
                        'category': best['category'], 'dist_m': round(best['dist'], 1)},
            }
            changes.append(rec)
            stats['snapped'] += 1
            if not dry:
                it['y'] = round(best['y'], 6)
                it['x'] = round(best['x'], 6)
                changed = True
            print('  %-28s %5.0fm → %s (%s)' % (name[:28], moved, best['name'], how))
        if changed:
            with open(path, 'w', encoding='utf-8') as fh:
                json.dump(tile, fh, ensure_ascii=False, separators=(',', ':'))
            stats['tiles_changed'] += 1

    out = {
        'updated': time.strftime('%Y-%m-%d'),
        'dry_run': dry,
        'bbox': bbox,
        'radius_m': RADIUS,
        'stats': stats,
        'changes': changes,
        'skipped': skipped,
    }
    if not dry:
        with open(REPORT, 'w', encoding='utf-8') as fh:
            json.dump(out, fh, ensure_ascii=False, indent=1)
    print(json.dumps(stats, ensure_ascii=False))
    print(('(미리보기 — 타일을 쓰지 않았습니다)' if dry else 'report: data/park-snap-report.json'))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
