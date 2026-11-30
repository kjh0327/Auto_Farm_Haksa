import re, json, sys, requests
from urllib.parse import urljoin, urlparse
from bs4 import BeautifulSoup
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36"}
COLLEGES = ["문과대학","정경대학","경영대학","호텔관광대학","이과대학","생활과학대학","의과대학","한의과대학","치과대학","약학대학","간호과학대학","음악대학","미술대학","무용학부","자율전공학부"]
def get(u):
    try:
        r = requests.get(u, headers=UA, timeout=25); r.encoding = r.apparent_encoding or "utf-8"
        return r.status_code, r.url, r.text
    except Exception as e:
        return None, u, str(e)
def links(base, html):
    s = BeautifulSoup(html, "html.parser")
    return [(a.get_text(" ", strip=True), urljoin(base, a.get("href") or ""), a.get("onclick") or "") for a in s.find_all("a")]
out = {}
# 1. 단과대 홈페이지 찾기
seeds = ["https://www.khu.ac.kr/kor/main/index.do", "https://www.khu.ac.kr/kor/user/contents/view.do?menuNo=200015", "https://www.khu.ac.kr/kor/user/contents/view.do?menuNo=200017"]
cand = {}
for u in seeds:
    st, fu, h = get(u)
    print("SEED", u, st, len(h))
    if st != 200: continue
    for t, href, oc in links(fu, h):
        for c in COLLEGES:
            if c in t or c.replace("대학","") == t:
                cand.setdefault(c, set()).add(href)
for c in COLLEGES:
    print("HOME", c, sorted(cand.get(c, []))[:5])
# 2. 각 홈페이지에서 공지 게시판 찾기
for c in COLLEGES:
    for home in sorted(cand.get(c, []))[:3]:
        if not home.startswith("http"): continue
        st, fu, h = get(home)
        if st != 200: print("FAIL", c, home, st); continue
        notices = [(t, href) for t, href, oc in links(fu, h) if re.search(r"공지|학사공지|Notice|알림", t) and href.startswith("http")]
        print("NOTICE_LINKS", c, fu, json.dumps(notices[:8], ensure_ascii=False))
        for t, nu in notices[:3]:
            st2, fu2, h2 = get(nu)
            s = BeautifulSoup(h2 or "", "html.parser")
            rows = [tr for tr in s.find_all("tr") if re.search(r"\d{4}[-.]\d{2}[-.]\d{2}", tr.get_text())]
            sample = []
            for tr in rows[:4]:
                a = tr.find("a")
                sample.append([re.sub(r"\s+"," ",tr.get_text(" ",strip=True))[:90], (a.get("href") if a else "")[:120], (a.get("onclick") if a else "")[:80] if a else ""])
            print("BOARD", c, t, fu2, st2, "BMSR" if "BMSR" in (fu2 or "")+(h2 or "")[:200000] else "other", "rows=%d" % len(rows), json.dumps(sample, ensure_ascii=False))
        break
