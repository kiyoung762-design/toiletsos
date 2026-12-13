#!/usr/bin/env python3
"""카카오 장소 상세(panel3)에서 약국 요일별 영업시간을 받아 압축 저장한다.
출력: tools/ph-tmp/hours.jsonl  {"i": placeId, "h": "일,월,화,수,목,금,토", "d": "휴무 안내"}
 h 슬롯: "0900-2200" 또는 두 구간이면 "0900-1300+1400-2200", "X"=휴무, ""=모름
"""
import json, os, queue, random, threading, time, urllib.request

OUT = 'tools/ph-tmp/hours.jsonl'
PLACES = 'tools/ph-tmp/places.json'
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125 Safari/537.36'
DAYS = {'일': 0, '월': 1, '화': 2, '수': 3, '목': 4, '금': 5, '토': 6}
LOCK = threading.Lock()
COUNT = {'n': 0, 'ok': 0, 'no': 0}


def get(pid, tries=3):
    url = f'https://place-api.map.kakao.com/places/panel3/{pid}'
    for a in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/json'})
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code in (404, 403, 400):
                return None
            time.sleep(1.5 + a * 2)
        except Exception:
            time.sleep(1.5 + a * 2)
    return None


def parse_interval(txt):
    """'09:00 ~ 22:00' -> '0900-2200'"""
    if not txt:
        return ''
    t = txt.replace('~', ' ').split()
    if len(t) != 2:
        return ''
    def hhmm(s):
        s = s.strip()
        if ':' not in s:
            return None
        h, m = s.split(':')[:2]
        if not (h.isdigit() and m.isdigit()):
            return None
        return f'{int(h):02d}{int(m):02d}'
    a, b = hhmm(t[0]), hhmm(t[1])
    if not a or not b:
        return ''
    return f'{a}-{b}'


def build_hours(oh):
    """open_hours -> (slots[7], note) ; 없으면 None"""
    if not oh:
        return None
    slots = [None] * 7  # None=모름, [] = 휴무, [intervals]
    note = ''
    allinfo = ''
    allpart = oh.get('all') or {}
    allinfo = (allpart.get('all_days_off_info') or '').strip()
    periods = allpart.get('periods') or []
    if periods:
        for per in periods:
            for d in per.get('days', []):
                wd = (d.get('day_of_the_week') or '').strip()[:1]
                if wd not in DAYS:
                    continue
                iv = parse_interval((d.get('on_days') or {}).get('start_end_time_desc'))
                if iv:
                    cur = slots[DAYS[wd]] or []
                    if iv not in cur:
                        cur.append(iv)
                    slots[DAYS[wd]] = cur
    else:
        wt = (oh.get('week_from_today') or {}).get('week_periods') or []
        for per in wt:
            for d in per.get('days', []):
                desc = (d.get('day_of_the_week_desc') or '').strip()[:1]
                if desc not in DAYS:
                    continue
                if d.get('off_days_desc') or 'OFF' in json.dumps(d, ensure_ascii=False):
                    if slots[DAYS[desc]] is None:
                        slots[DAYS[desc]] = []
                    continue
                iv = parse_interval((d.get('on_days') or {}).get('start_end_time_desc'))
                if iv:
                    cur = slots[DAYS[desc]] or []
                    if iv not in cur:
                        cur.append(iv)
                    slots[DAYS[desc]] = cur
    offinfo = allinfo + ' ' + ((oh.get('headline_addition') or {}).get('current_off_day_desc') or '')
    # 휴무 안내에 요일이 적혀 있으면 그 요일은 휴무로 확정
    for name, idx in DAYS.items():
        if slots[idx] is None and f'{name}요일' in offinfo:
            slots[idx] = []
    note = ''
    if '공휴일' in offinfo:
        note = '공휴일 휴무' if '휴무' in offinfo or '휴' in offinfo else '공휴일 운영 상이'
    out = []
    known = 0
    for s in slots:
        if s is None:
            out.append('')
        elif not s:
            out.append('X')
            known += 1
        else:
            out.append('+'.join(sorted(s)))
            known += 1
    if known == 0:
        return None
    return ','.join(out), note


def worker(q, done):
    while True:
        try:
            pid = q.get_nowait()
        except queue.Empty:
            return
        with LOCK:
            if pid in done:
                q.task_done()
                continue
        j = get(pid)
        rec = None
        if j:
            parsed = build_hours(j.get('open_hours'))
            if parsed:
                rec = {'i': pid, 'h': parsed[0]}
                if parsed[1]:
                    rec['d'] = parsed[1]
        with LOCK:
            with open(OUT, 'a', encoding='utf-8') as f:
                if rec:
                    f.write(json.dumps(rec, ensure_ascii=False) + '\n')
                else:
                    f.write(json.dumps({'i': pid, 'h': None}, ensure_ascii=False) + '\n')
            COUNT['n'] += 1
            COUNT['ok' if rec else 'no'] += 1
            if COUNT['n'] % 200 == 0:
                print(f"n={COUNT['n']} ok={COUNT['ok']} no={COUNT['no']} q={q.qsize()}", flush=True)
        q.task_done()


def main():
    places = json.load(open(PLACES))
    done = set()
    if os.path.exists(OUT):
        with open(OUT, encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if line:
                    try:
                        done.add(json.loads(line)['i'])
                    except Exception:
                        pass
    print('places', len(places), 'already', len(done), flush=True)
    q = queue.Queue()
    for p in places:
        if p['id'] not in done:
            q.put(p['id'])
    threads = [threading.Thread(target=worker, args=(q, done), daemon=True) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    print('finished', COUNT)


if __name__ == '__main__':
    main()
