import json, os, re, sys, time, threading, urllib.parse, urllib.request, queue
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rr_validate import pick

KEY = '560058eeac56bf51018986bbd66d431c'
HEADERS = {'Authorization': 'KakaoAK ' + KEY,
           'KA': 'sdk/1.0 os/javascript origin/https://kiyoung762-design.github.io'}
BASE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(BASE, '../restrooms.json')   # 저장소 루트의 원본
OUT = os.path.join(BASE, 'geocode-results.jsonl')   # 이어달리기용 중간 저장

DEADLINE = float(os.environ.get('GEO_DEADLINE', '240'))  # seconds of work for this run
WORKERS = int(os.environ.get('GEO_WORKERS', '5'))
MIN_GAP = float(os.environ.get('GEO_GAP', '0.11'))

lock = threading.Lock()
last_t = [0.0]
gap = [MIN_GAP]
stats = {'req': 0, 'ok': 0, 'miss': 0, 'err': 0, '429': 0}
stop = threading.Event()

def throttle():
    with lock:
        now = time.time()
        wait = last_t[0] + gap[0] - now
        if wait > 0:
            time.sleep(wait)
            now = time.time()
        last_t[0] = now

def call(addr, analyze):
    throttle()
    url = 'https://dapi.kakao.com/v2/local/search/address.json?' + urllib.parse.urlencode(
        {'query': addr, 'analyze_type': analyze, 'size': 5})
    req = urllib.request.Request(url, headers=HEADERS)
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=12) as r:
                with lock:
                    stats['req'] += 1
                return json.loads(r.read()), 200
        except urllib.error.HTTPError as e:
            body = e.read()[:300].decode('utf8', 'ignore')
            if e.code == 429:
                with lock:
                    stats['429'] += 1
                    gap[0] = min(5.0, gap[0] * 3)
                time.sleep(5 + attempt * 5)
                continue
            with lock:
                stats['req'] += 1
            return {'error': e.code, 'body': body}, e.code
        except Exception as e:
            time.sleep(1.5)
    return {'error': 'netfail'}, 0

def work(addr):
    if stop.is_set():
        return None
    bucket = 'A' if hash(addr) % 2 == 0 else 'B'
    last_resp = None
    for analyze in ('exact', 'similar'):
        resp, code = call(addr, analyze)
        if code != 200:
            last_resp = {'a': addr, 'ok': False, 'v': 2, 'reason': 'http_%s' % code, 'body': str(resp.get('body'))[:200]}
            continue
        docs = resp.get('documents') or []
        if docs:
            got = pick(addr, docs)
            if got:
                lat, lng, how, an, rd = got
                with lock:
                    stats['ok'] += 1
                return {'a': addr, 'ok': True, 'v': 2, 'lat': lat, 'lng': lng, 'how': how,
                        'addr_name': an, 'road': rd, 'analyze': analyze}
            last_resp = {'a': addr, 'ok': False, 'v': 2, 'reason': 'no_match',
                         'top': (docs[0].get('address_name'), docs[0].get('address_type'))}
        else:
            last_resp = {'a': addr, 'ok': False, 'v': 2, 'reason': 'zero'}
    with lock:
        stats['miss'] += 1
    return last_resp

def main():
    d = json.load(open(SRC))
    addrs = []
    seen = set()
    for x in d:
        a = (x.get('address') or '').strip()
        if not a or a in seen:
            continue
        seen.add(a)
        addrs.append(a)
    latest = {}
    if os.path.exists(OUT):
        with open(OUT, encoding='utf8') as f:
            for line in f:
                try:
                    o = json.loads(line)
                    latest[o['a']] = o
                except Exception:
                    pass
    done = set(a for a, o in latest.items() if o.get('ok') or o.get('v', 1) >= 2)
    todo = [a for a in addrs if a not in done]
    print('unique=%d done=%d todo=%d' % (len(addrs), len(done), len(todo)), flush=True)
    start = time.time()
    q = queue.Queue()
    for a in todo:
        q.put(a)
    fout = open(OUT, 'a', encoding='utf8')
    wlock = threading.Lock()

    def runner():
        while True:
            try:
                a = q.get_nowait()
            except queue.Empty:
                return
            if time.time() - start > DEADLINE:
                stop.set()
                return
            res = work(a)
            if res is None:
                return
            with wlock:
                fout.write(json.dumps(res, ensure_ascii=False) + '\n')
                fout.flush()
                n = stats['ok'] + stats['miss']
                if n and n % 100 == 0:
                    print('progress ok=%d miss=%d err=%d req=%d 429=%d elapsed=%.0fs' % (
                        stats['ok'], stats['miss'], stats['err'], stats['req'], stats['429'], time.time() - start), flush=True)

    threads = [threading.Thread(target=runner) for _ in range(WORKERS)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    fout.close()
    print('DONE this run: ok=%d miss=%d req=%d 429=%d gap=%.2f elapsed=%.0fs' % (
        stats['ok'], stats['miss'], stats['req'], stats['429'], gap[0], time.time() - start), flush=True)

main()
