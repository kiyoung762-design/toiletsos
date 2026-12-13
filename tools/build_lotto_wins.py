#!/usr/bin/env python3
"""동행복권 1등 배출점 CSV -> data/lotto-wins.json (판매점별 역대 1등 횟수)

입력: work/lotto-stores.csv (draw,date,store_id,store_name,region,sigungu,address,method)
출력: repo/data/lotto-wins.json

집게 기준: 동행복권 판매점 고유번호(store_id)별 1등 배출 건수.
동행복권은 262회(2007-12-08) 이전 회차의 1등 판매점을 공개하지 않는다.

출력 형식(앱에서 이름+주소로 매칭하기 좋게 압축):
  rows: [ 이름키, "시도 시군구", 1등횟수, 최근회차, 도로명(또는 동), 번지 ]
  이름키 = 소문자·공백/괄호/기호 제거한 상호. 앱에서도 같은 규칙으로 만든다.
"""
import csv, json, re, sys, collections, unicodedata

SRC = sys.argv[1] if len(sys.argv) > 1 else 'work/lotto-stores.csv'
OUT = sys.argv[2] if len(sys.argv) > 2 else 'repo/data/lotto-wins.json'

def norm_name(s):
    s = unicodedata.normalize('NFKC', s or '').lower()
    s = re.sub(r'[\s\(\)\[\]{}·\.\,\-\_\'"`~!@#$%^&*+=|\\/:;<>?]', '', s)
    return s

rows = list(csv.DictReader(open(SRC, encoding='utf-8-sig')))

by_id = collections.OrderedDict()
for r in rows:
    sid = r['store_id'].strip()
    if not sid:
        continue
    d = int(r['draw'])
    e = by_id.get(sid)
    if e is None:
        e = by_id[sid] = {'n': r['store_name'].strip(), 's': r['region'].strip(),
                          'g': r['sigungu'].strip(), 'a': r['address'].strip(),
                          'c': 0, 'r': d}
    e['c'] += 1
    e['r'] = max(e['r'], d)

out_rows = []
for e in by_id.values():
    if e['s'] in ('인터넷',):          # 인터넷 판매분은 매장이 아니다
        continue
    toks = re.sub(r'\s+', ' ', e['a']).split(' ')
    road, num = '', ''
    if e['g']:
        try:
            i = toks.index(e['g'])
            road = toks[i + 1] if i + 1 < len(toks) else ''
            num = re.sub(r'[^0-9\-]', '', toks[i + 2]) if i + 2 < len(toks) else ''
        except ValueError:
            pass
    out_rows.append([norm_name(e['n']),
                     (e['s'] + ' ' + e['g']).strip() if e['g'] else '',
                     e['c'], e['r'], road, num])

out_rows.sort(key=lambda x: (-x[2], x[0]))

out = {
    'v': 1,
    'from': min(int(r['draw']) for r in rows),
    'to': max(int(r['draw']) for r in rows),
    'year': rows[0]['date'][:4] + '-' + max(r['date'] for r in rows)[:4],
    'src': '동행복권 공개 1등 당첨 판매점(회차별) 집계',
    'cols': ['k', 'area', 'c', 'last', 'road', 'no'],
    'rows': out_rows,
}
json.dump(out, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('stores', len(out_rows), 'bytes', len(open(OUT, 'rb').read()))
print('1등 2회 이상', sum(1 for r in out_rows if r[2] > 1))
print('top', [(r[0], r[1], r[2]) for r in out_rows[:8]])
print('주소 미공개', sum(1 for r in out_rows if not r[1]))
