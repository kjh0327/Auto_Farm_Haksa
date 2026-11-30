import re, json, requests
from urllib.parse import urljoin, urlparse
from bs4 import BeautifulSoup
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36"}
COLLEGES = ["문과대학","정경대학","경영대학","호텔관광대학","이과대학","생활과학대학","의과대학","한의과대학","치과대학","약학대학","간호과학대학","음악대학","미술대학","무용학부","자율전공학부"]
def get(u):
    try:
        r = requests.get(u, headers=UA, timeout=25); r.encoding = "utf-8"
        return r.status_code, r.url, r.text
    except Exception as e:
        return None, u, ""
def ctx(a):
    p = a
    for _ in range(4):
        p = p.parent
        if p is None: break
        t = re.sub(r"\s+"," ",p.get_text(" ",strip=True))
        if len(t) > len(a.get_text(strip=True)) + 2: return t[:60]
    return ""
found = {}
for u in ["https://www.khu.ac.kr/kor/user/contents/view.do?menuNo=200105","https://www.khu.ac.kr/kor/user/contents/view.do?menuNo=200292"]:
    st, fu, h = get(u); s = BeautifulSoup(h, "html.parser")
    print("PAGE", u, st)
    main = s.find(id=re.compile("content|contents|sub", re.I)) or s
    for a in main.find_all("a"):
        href = urljoin(fu, a.get("href") or ""); host = urlparse(href).netloc
        if not host or host == "www.khu.ac.kr": continue
        c = (a.get_text(" ",strip=True) + " / " + ctx(a))
        for col in COLLEGES:
            if col in c and col not in found:
                found[col] = href
        print("LINK", c[:80], "|", href[:120])
print("FOUND", json.dumps(found, ensure_ascii=False))
for col, home in found.items():
    st, fu, h = get(home)
    if st != 200: print("HOMEFAIL", col, home, st); continue
    s = BeautifulSoup(h, "html.parser")
    nl = []
    for a in s.find_all("a"):
        t = re.sub(r"\s+"," ",a.get_text(" ",strip=True))
        if re.search(r"공지|Notice|NOTICE", t) and len(t) < 20:
            nl.append((t, urljoin(fu, a.get("href") or "")))
    nl = list(dict.fromkeys(nl))
    print("NOTICES", col, fu, json.dumps(nl[:8], ensure_ascii=False))
    for t, nu in nl[:2]:
        if not nu.startswith("http"): continue
        st2, fu2, h2 = get(nu); s2 = BeautifulSoup(h2, "html.parser")
        rows = [tr for tr in s2.find_all("tr") if re.search(r"\d{4}[-.]\d{2}[-.]\d{2}", tr.get_text())]
        samp = []
        for tr in rows[:3]:
            a = tr.find("a")
            samp.append([re.sub(r"\s+"," ",tr.get_text(" ",strip=True))[:80], ((a.get("href") or "")+" "+(a.get("onclick") or ""))[:110] if a else ""])
        print("BOARD", col, t, st2, fu2[:140], "BMSR" if "BMSR" in fu2 else "other", "rows=%d" % len(rows), json.dumps(samp, ensure_ascii=False))
