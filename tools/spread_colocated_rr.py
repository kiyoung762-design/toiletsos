"""같은 주소로 지오코딩된 공중화장실들을 작은 원 안에 고르게 흩어 놓는다.

행정안전부 데이터는 주소만 주므로 주소→좌표 변환을 하면 한 공원·한 병원에
있는 화장실 여러 곳이 정확히 같은 좌표를 갖는다. 그대로 두면 지도에서
마커 하나로만 보여 "공원에 화장실이 여러 개인데 하나만 표시된다"는 문제가 생긴다.

같은 좌표 그룹마다 반지름 10~70m 원 안에 결정적으로(항상 같은 결과) 배치한다.
좌표 자체가 주소 대표점이라 이미 수십 m 오차가 있으므로, 화장실끼리 구분해
보여 주는 쪽이 사용자에게 더 정확하다.

사용: python3 tools/spread_colocated_rr.py            # data/rr/*.json 전체에 적용
"""
import json
import math
import os
import glob
import collections

BASE = os.path.dirname(os.path.abspath(__file__))
RR_DIR = os.path.join(BASE, '../data/rr')
GOLDEN_ANGLE = math.radians(137.50776405003785)
M_PER_DEG_LAT = 111320.0


def spread_colocated(items):
    """items(list of dict with y,x,n)를 제자리에서 흩어 놓고 바뀐 개수를 돌려준다."""
    by_coord = collections.defaultdict(list)
    for it in items:
        by_coord[(round(it['y'], 6), round(it['x'], 6))].append(it)

    moved_groups = 0
    moved_items = 0
    for (_y, _x), group in by_coord.items():
        n = len(group)
        if n < 2:
            continue
        radius_m = min(90.0, max(12.0, 9.0 * math.sqrt(n)))
        group.sort(key=lambda v: (str(v.get('n', '')), v['y'], v['x']))
        for i, it in enumerate(group):
            r = radius_m * math.sqrt((i + 0.5) / n)
            a = i * GOLDEN_ANGLE
            dy_m = r * math.sin(a)
            dx_m = r * math.cos(a)
            it['y'] = round(it['y'] + dy_m / M_PER_DEG_LAT, 6)
            it['x'] = round(it['x'] + dx_m / (M_PER_DEG_LAT * math.cos(math.radians(it['y']))), 6)
        moved_groups += 1
        moved_items += n
    return moved_groups, moved_items


def main():
    total_groups = 0
    total_items = 0
    files = sorted(glob.glob(os.path.join(RR_DIR, '*.json')))
    for path in files:
        with open(path, encoding='utf8') as f:
            obj = json.load(f)
        groups, items = spread_colocated(obj.get('items') or [])
        if groups:
            with open(path, 'w', encoding='utf8') as f:
                json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
        total_groups += groups
        total_items += items
    print(f'타일 {len(files)}개 · 같은 좌표 그룹 {total_groups}개 · 흩어 놓은 화장실 {total_items}곳')


if __name__ == '__main__':
    main()
