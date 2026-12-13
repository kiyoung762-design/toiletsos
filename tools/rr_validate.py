import re
def norm(s):
    return re.sub(r'[\s\(\)\[\]·,.]', '', s or '')

def has_num(text, num):
    """num appears in text with non-digit boundaries, followed optionally by -sub."""
    if not num: return False
    for m in re.finditer(re.escape(num), text):
        i, j = m.start(), m.end()
        before = text[i-1] if i > 0 else ''
        after = text[j] if j < len(text) else ''
        if before.isdigit(): continue
        if after.isdigit(): continue
        return True
    return False

def jibun_match(text, ad):
    """text = normalized input address; ad = doc['address'] dict."""
    r3 = ad.get('region_3depth_name','') or ''
    r3h = ad.get('region_3depth_h_name','') or ''
    r2 = ad.get('region_2depth_name','') or ''
    main = ad.get('main_address_no','') or ''
    sub = ad.get('sub_address_no','') or ''
    mountain = ad.get('mountain_yn','') == 'Y'
    if r2 and norm(r2) not in text: return False
    # 법정동 또는 행정동 이름이 입력에 있으면 같은 동으로 본다 (예: 약수동→신당동)
    dong_ok = (r3 and norm(r3) in text) or (r3h and norm(r3h) in text)
    if not dong_ok: return False
    if not main: return False
    if mountain:
        if ('산' + main) not in text and not re.search(r'산' + re.escape(main) + r'(?!\d)', text):
            return False
    if not has_num(text, main): return False
    if sub:
        # sub number must appear attached as main-sub
        if (main + '-' + sub) not in text: return False
    return True

def road_match(text, rd):
    road = rd.get('road_name','') or ''
    mb = rd.get('main_building_no','') or ''
    sb = rd.get('sub_building_no','') or ''
    r2 = rd.get('region_2depth_name','') or ''
    if r2 and norm(r2) not in text: return False
    if not road or norm(road) not in text: return False
    if not mb: return False
    if not has_num(text, mb): return False
    if sb and (mb + '-' + sb) not in text: return False
    return True

def check(addr, doc):
    """Return 'road'|'jibun'|None for a doc matching the input address."""
    text = norm(addr)
    # 도로명 주소로 조회된 경우
    if doc.get('address_type') in ('ROAD_ADDR','ROAD') and doc.get('road_address'):
        if road_match(text, doc['road_address']): return 'road'
    ad = doc.get('address') or {}
    if ad and jibun_match(text, ad): return 'jibun'
    rd = doc.get('road_address') or {}
    if rd and road_match(text, rd): return 'road'
    return None

def pick(addr, docs):
    for d in docs:
        how = check(addr, d)
        if how:
            try:
                return float(d['y']), float(d['x']), how, d.get('address_name'), (d.get('road_address') or {}).get('address_name')
            except Exception:
                return None
    return None
