#!/usr/bin/env python3
"""약국 영업시간 → 0.1도 격자 타일(data/ph) 생성."""
import json, os, collections

ROOT = '.'
SRC = 'tools/ph-tmp'


def main():
    places = {p['id']: p for p in json.load(open(f'{SRC}/places.json'))}
    hours = {}
    for line in open(f'{SRC}/hours.jsonl', encoding='utf-8'):
        line = line.strip()
        if not line:
            continue
        r = json.loads(line)
        if r.get('h'):
            hours[r['i']] = r
    night = {}
    for e in json.load(open(f'{SRC}/night_matched.json')):
        night[e['kakaoId']] = e

    cells = collections.defaultdict(dict)
    used = 0
    for pid, r in hours.items():
        p = places.get(pid)
        if not p:
            continue
        cell = f"{int(p['lat'] * 10)}_{int(p['lng'] * 10)}"
        item = {'h': r['h']}
        if r.get('d'):
            item['d'] = r['d']
        e = night.get(pid)
        if e:
            item['n'] = 1
            item['nh'] = e['hours']
        cells[cell][pid] = item
        used += 1
    # 영업시간 정보는 없지만 공공심야약국인 경우도 포함
    added_night = 0
    for pid, e in night.items():
        p = places.get(pid)
        if not p or pid in cells.get(f"{int(p['lat'] * 10)}_{int(p['lng'] * 10)}", {}):
            continue
        cell = f"{int(p['lat'] * 10)}_{int(p['lng'] * 10)}"
        cells[cell][pid] = {'h': None, 'n': 1, 'nh': e['hours']}
        added_night += 1

    os.makedirs(f'{ROOT}/data/ph', exist_ok=True)
    for old in os.listdir(f'{ROOT}/data/ph'):
        os.remove(f'{ROOT}/data/ph/{old}')
    index = {}
    for cell, items in cells.items():
        with open(f'{ROOT}/data/ph/{cell}.json', 'w', encoding='utf-8') as f:
            json.dump({'c': cell, 'items': items}, f, ensure_ascii=False, separators=(',', ':'))
        index[cell] = len(items)
    meta = {
        'version': 1,
        'grid': 0.1,
        'generated': '2026-12-13',
        'source': '카카오맵 장소 상세 공개 영업시간(2026-12-13 조회)',
        'nightSource': '대한약사회 공공심야약국 운영 정보(중앙응급의료센터 배포, 2025)',
        'note': '약국별 요일 영업시간. 값은 일~토 순서, "0900 - 2200" 형식, X=휴무, 빈값=모름.',
        'count': used,
        'nightCount': len(night),
        'cells': index,
    }
    with open(f'{ROOT}/data/ph-index.json', 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    print('pharmacies with hours', used, 'night', len(night), 'cells', len(cells),
          'night-only added', added_night)
    print('missing hours', len(places) - used - 0)


if __name__ == '__main__':
    main()
