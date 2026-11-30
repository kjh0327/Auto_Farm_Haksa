import re, requests
from urllib.parse import urljoin, urlparse
from bs4 import BeautifulSoup
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36"}
for u in ["https://www.khu.ac.kr/kor/user/contents/view.do?menuNo=200015","https://www.khu.ac.kr/kor/user/contents/view.do?menuNo=200017","https://www.khu.ac.kr/kor/user/main/view.do"]:
    r = requests.get(u, headers=UA, timeout=25); r.encoding="utf-8"
    s = BeautifulSoup(r.text, "html.parser")
    t = s.find("title"); print("PAGE", u, r.status_code, t.get_text(strip=True) if t else "")
    seen=set()
    for a in s.find_all("a"):
        href = urljoin(u, a.get("href") or "")
        host = urlparse(href).netloc
        txt = re.sub(r"\s+"," ",a.get_text(" ",strip=True))[:40]
        if host and host != "www.khu.ac.kr" and (host,txt) not in seen:
            seen.add((host,txt)); print("LINK", txt, "|", href[:150])
        elif "menuNo" in href and re.search(r"단과|대학", txt) and (href,txt) not in seen:
            seen.add((href,txt)); print("MENU", txt, "|", href[:150])
