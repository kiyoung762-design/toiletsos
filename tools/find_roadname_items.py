#!/usr/bin/env python3
"""이름이 '도로명'인 화장실 행을 찾는다 (읽기 전용).

배경
  공중화장실 표준데이터에는 이름 칸에 시설명 대신 도로명·공원명이 들어온 행이 있다.
  예: '첨단임방울대로'(전남광주통합특별시 광산구 산월동 880-1) — 앱 지도에는 도로명이
  화장실 이름으로 뜨고, 좌표는 주소 대표점이라 화장실 건물과 어긋나 보인다.
  2026-12-14 검토 결과 이런 행은 대부분 '없어야 할 행'이 아니라 관리기관이 도로명으로
  등록한 실제 화장실이었다(data/roadname-review.json 참고).

하는 일
  data/rr/*.json 을 읽어 이름이 도로명 패턴인 행을 두 단계로 나눠 보여 준다.
   1) 넓게: 대로/로/길 로 끝나고 화장실·시설 단어가 없는 이름 (등산로·둘레길 포함)
   2) 좁게: 위에서 등산로·둘레길·산책로·자전거도로 같은 '코스 이름'을 뺀 것
      → 진짜 가로명(도로명주소)일 가능성이 큰 행. 이 목록을 카카오 주변 화장실 POI와
        대조해 이름·좌표를 보정하거나, 근거가 없으면 그대로 둔다.

실행
  python3 tools/find_roadname_items.py            # 요약 + 좁은 목록 출력
  python3 tools/find_roadname_items.py --json out.json
"""
import argparse
import glob
import json
import os
import re
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
TILE_DIR = os.path.join(BASE, '../data/rr')

ROAD_TAIL = re.compile(r'(대로|로|길)$')
NUM_TAIL = re.compile(r'(대로|로|길)\s*\d+(-\d+)?$')

TOILET_WORDS = ('화장실', '공중', '개방', '간이', '이동', 'WC')
FACILITY_WORDS = ('공원', '주유소', '충전소', '마트', '편의점', '약국', '병원', '의원', '은행',
                  '주차장', '역', '터미널', '학교', '도서관', '센터', '관리사무소', '아파트',
                  '빌딩', '상가', '식당', '카페', '커피', '호텔', '모텔', '교회', '사찰', '절',
                  '시장', '백화점', '아울렛', '프라자', '플라자', '가스', '정유', '오일', '에너지',
                  '다이소', '이마트', '롯데', '현대', '농협', '수협', '축협', '우체국', '경찰',
                  '소방', '구청', '주민', '복지', '체육', '수영', '테니스', '골프', '낚시', '캠핑',
                  '휴게소', '정류장', '메트로')
# 코스·지형 이름 — 도로명주소가 아니라 장소 이름
COURSE_WORDS = ('등산로', '둘레길', '산책로', '산책길', '자전거도로', '자전거 도로', '해안도로',
                '해안로', '숲길', '올레길', '임도', '탐방로', '진입로', '갈림길', '제방길', '산길',
                '자락길', '테마길', '우회도로', '교차로', '회전교차로', '통로', '뒷길', '가는길',
                '데크', '강변', '천변', '호수', '해변', '해수욕장', '방조제', '생태로', '힐링',
                '풍력', '뚝방', '솔밭길', '바람길', '빛물', '블루', '누리길', '고갯길', '옛길',
                '어사길', '트레킹', '등산')


def road_like(name):
    """도로명 패턴이면 정리된 이름을, 아니면 None."""
    s = (name or '').strip()
    s = re.sub(r'^\s*[\(\)\[\]{}·.,\-–—_/\\]+', '', s)
    s = re.sub(r'[\(\)\[\]{}·.,\-–—_/\\]+\s*$', '', s)
    if not s:
        return None
    for w in TOILET_WORDS + FACILITY_WORDS:
        if w.lower() in s.lower():
            return None
    if ROAD_TAIL.search(s) or NUM_TAIL.search(s):
        core = NUM_TAIL.sub('', ROAD_TAIL.sub('', s))
        if len(core) >= 2 and re.fullmatch(r'[가-힣A-Za-z0-9·\s]+', core):
            return s
    return None


def is_course(s):
    return any(w in s for w in COURSE_WORDS)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--json', help='결과를 저장할 파일 경로')
    args = ap.parse_args()

    broad, narrow = [], []
    for f in sorted(glob.glob(os.path.join(TILE_DIR, '*.json'))):
        d = json.load(open(f))
        tile = os.path.basename(f)[:-5]
        for it in d['items']:
            s = road_like(it.get('n'))
            if not s:
                continue
            rec = {'id': it['id'], 'tile': tile, 'n': it['n'], 't': it['t'],
                   'a': it['a'], 'y': it['y'], 'x': it['x']}
            broad.append(rec)
            if not is_course(s):
                narrow.append(rec)

    print(f"넓게(도로명 꼬리): {len(broad)}건 / 좁게(코스 이름 제외): {len(narrow)}건")
    for r in narrow:
        print(f"  {r['id']:18s} {r['t']:6s} {r['n'][:24]:26s} {r['a'][:46]} {r['y']:.5f},{r['x']:.5f}")
    if args.json:
        json.dump({'broad': broad, 'narrow': narrow}, open(args.json, 'w'),
                  ensure_ascii=False, indent=1)
        print('저장:', args.json)
    return 0


if __name__ == '__main__':
    sys.exit(main())
