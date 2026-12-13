#!/usr/bin/env python3
"""카카오 로컬 API(카테고리 PM9)로 전국 약국 장소 ID를 수집한다.
결과: tools/ph-tmp/places.jsonl (append). 진행: enum_done.json
"""
import json, math, os, queue, threading, time, urllib.parse, urllib.request

KEY = '560058eeac56bf51018986bbd66d431c'
HDR = {'Authorization': 'KakaoAK ' + KEY,
       'KA': 'sdk/1.0 os/javascript origin/https://kiyoung762-design.github.io'}
OUT = 'tools/ph-tmp/places.jsonl'
DONE = 'tools/ph-tmp/enum_done.json'
QUEUE = 'tools/ph-tmp/enum_queue.json'
LOCK = threading.Lock()
COUNT = {'cells': 0, 'places': 0}


def qkey(c):
    return f"{c[0]:.4f}_{c[1]:.4f}_{c[2]:.4f}"


def cat_search(cx, cy, radius, page):
    p = urllib.parse.urlencode({'category_group_code': 'PM9', 'x': cx, 'y': cy,
                                'radius': int(radius), 'size': 15, 'page': page})
    req = urllib.request.Request('https://dapi.kakao.com/v2/local/search/category.json?' + p, headers=HDR)
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=25) as r:
                return json.load(r)
        except Exception:
            if attempt == 2:
                raise
            time.sleep(2 + attempt * 3)


def fetch_cell(cell):
    lat0, lng0, size = cell
    cx, cy = lng0 + size / 2, lat0 + size / 2
    radius = min(20000, math.hypot(size / 2 * 111000.0, size / 2 * 88000.0) * 1.02)
    j = cat_search(cx, cy, radius, 1)
    total = j['meta']['total_count']
    docs = list(j['documents'])
    page = 1
    while not j['meta']['is_end'] and page < 3:
        page += 1
        j = cat_search(cx, cy, radius, page)
        docs += j['documents']
    return total, docs


def append_places(docs):
    with LOCK:
        with open(OUT, 'a', encoding='utf-8') as f:
            for d in docs:
                f.write(json.dumps({'id': d['id'], 'name': d['place_name'], 'addr': d.get('address_name', ''),
                                    'road': d.get('road_address_name', ''), 'lat': float(d['y']),
                                    'lng': float(d['x']), 'phone': d.get('phone', '')}, ensure_ascii=False) + '\n')
        COUNT['places'] += len(docs)


def run(q, done):
    while True:
        try:
            cell = q.get_nowait()
        except queue.Empty:
            return
        k = qkey(cell)
        with LOCK:
            if k in done:
                q.task_done()
                continue
        try:
            total, docs = fetch_cell(cell)
        except Exception as e:
            print('ERR', k, e, flush=True)
            q.task_done()
            continue
        if total > 45 and cell[2] > 0.004:
            half = cell[2] / 2
            for dlat in (0, half):
                for dlng in (0, half):
                    q.put((round(cell[0] + dlat, 6), round(cell[1] + dlng, 6), half))
        else:
            if docs:
                append_places(docs)
        with LOCK:
            done.add(k)
            COUNT['cells'] += 1
            if COUNT['cells'] % 25 == 0:
                json.dump(sorted(done), open(DONE, 'w'))
                json.dump(list(q.queue), open(QUEUE, 'w'))
                print(f"cells {COUNT['cells']} added {COUNT['places']} q={q.qsize()}", flush=True)
        q.task_done()


def main():
    done = set(json.load(open(DONE))) if os.path.exists(DONE) else set()
    q = queue.Queue()
    if os.path.exists(QUEUE):
        for cell in json.load(open(QUEUE)):
            q.put(tuple(cell))
        print('resumed queue', q.qsize(), flush=True)
    else:
        start, lat = 0.25, 33.0
        while lat < 38.75:
            lng = 124.3
            while lng < 131.05:
                q.put((round(lat, 6), round(lng, 6), start))
                lng += start
            lat += start
    print('base cells', q.qsize(), 'done so far', len(done), flush=True)
    threads = [threading.Thread(target=run, args=(q, done), daemon=True) for _ in range(5)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    json.dump(sorted(done), open(DONE, 'w'))
    print('finished cells', COUNT['cells'], 'added', COUNT['places'])


if __name__ == '__main__':
    main()
