import re, json, requests
from urllib.parse import urljoin
from bs4 import BeautifulSoup
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36"}
def get(u):
    r = requests.get(u, headers=UA, timeout=25); r.encoding = "utf-8"; return r.status_code, r.url, r.text
st, fu, h = get("http://khsma.khu.ac.kr/")
print("HOME", st, fu)
s = BeautifulSoup(h, "html.parser")
boards = {}
for a in s.find_all("a"):
    href = urljoin(fu, a.get("href") or ""); t = re.sub(r"\s+"," ",a.get_text(" ",strip=True))
    if "list.do" in href or "board" in href or "bbs" in href:
        boards.setdefault(href, t)
for href, t in boards.items(): print("MENU", t[:30], "|", href[:160])
for href, t in list(boards.items())[:15]:
    try:
        st2, fu2, h2 = get(href)
    except Exception as e:
        print("FAIL", href, e); continue
    s2 = BeautifulSoup(h2, "html.parser")
    rows = [tr for tr in s2.find_all("tr") if re.search(r"\d{4}[-.]\d{2}[-.]\d{2}", tr.get_text())]
    samp = [re.sub(r"\s+"," ",tr.get_text(" ",strip=True))[:80] for tr in rows[:4]]
    print("BOARD", t[:20], st2, fu2[:140], "rows=%d" % len(rows), json.dumps(samp, ensure_ascii=False))
