"""
찾기표 자동 갱신 크롤러 (GitHub Actions가 매일 0시 KST에 실행)

하는 일
  1. 학사일정 페이지를 읽어, '학사 절차' 항목 가운데 학사일정을 원문으로 둔 항목의
     신청 기간(시작·마감)이 바뀌었으면 고친다.
  2. 장학 게시판 목록을 읽어, 찾기표에 아직 없는 최근 공지를 '후보(미확인)' 항목으로 넣는다.

결과는 data/auto.js 한 파일에만 쓴다. 팀이 직접 관리하는 data/items.js는 건드리지 않는다.
사이트(app.js)가 열릴 때 items.js 위에 auto.js 내용을 덧씌운다.

한 곳을 읽지 못하면 그곳은 지난번 결과를 그대로 둔다(사이트가 비지 않게).

사용법:  python crawler/crawl.py            (저장소 최상위에서)
         python crawler/crawl.py --offline   (인터넷 없이 지난 결과만 다시 정리)
"""
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ITEMS_JS = ROOT / "data" / "items.js"
AUTO_JS = ROOT / "data" / "auto.js"
CONFIG = json.loads((Path(__file__).resolve().parent / "config.json").read_text(encoding="utf-8"))

KST = dt.timezone(dt.timedelta(hours=9))
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36")


# ---------------------------------------------------------------------------
# 공통
# ---------------------------------------------------------------------------

def today_kst():
    return dt.datetime.now(KST).date()


def read_js_json(path, prefix):
    """`window.X = <JSON>;` 꼴 파일에서 JSON 부분만 읽는다."""
    if not path.exists():
        return None
    text = path.read_text(encoding="utf-8")
    m = re.search(r"^" + re.escape(prefix), text, re.M)  # 주석 속 같은 글자는 건너뛴다
    body = text[m.end():].strip()
    if body.endswith(";"):
        body = body[:-1]
    return json.loads(body)


def fetch(url):
    import requests  # 오프라인 테스트에서는 필요 없게 여기서 불러온다
    res = requests.get(url, headers={"User-Agent": UA, "Accept-Language": "ko-KR,ko;q=0.9"}, timeout=30)
    res.raise_for_status()
    res.encoding = res.apparent_encoding or "utf-8"
    return res.text


def norm(s, drop_paren=False):
    """이름 비교용: '2026학년도' 앞머리·공백·기호를 지운다. drop_paren이면 괄호 안 내용도 지운다."""
    s = re.sub(r"\d{4}학년도", "", s or "")
    if drop_paren:
        s = re.sub(r"\([^)]*\)", "", s)
    return re.sub(r"[^0-9A-Za-z가-힣]", "", s)


def iso(y, m, d):
    try:
        return dt.date(int(y), int(m), int(d)).isoformat()
    except ValueError:
        return None


# ---------------------------------------------------------------------------
# 1. 학사일정
# ---------------------------------------------------------------------------

# "12. 1.(화) - 12.21.(월)", "12.22.(화) - 2027.1.13.(수)", "12.25.(금)"
ONE_DATE = r"(?:(\d{4})\s*\.\s*)?(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?\s*(?:\([^)]*\))?"
DATE_LINE = re.compile(r"^\s*" + ONE_DATE + r"(?:\s*[-~]\s*" + ONE_DATE + r")?\s*$")


def academic_year_of(month, base_year):
    """학년도 페이지에서 1·2월은 다음 해이다."""
    return base_year + 1 if month <= 2 else base_year


def parse_date_line(line, base_year):
    m = DATE_LINE.match(line)
    if not m:
        return None
    y1, m1, d1, y2, m2, d2 = m.groups()
    y1 = int(y1) if y1 else academic_year_of(int(m1), base_year)
    start = iso(y1, m1, d1)
    if m2 is None:
        return start, start
    y2 = int(y2) if y2 else academic_year_of(int(m2), base_year)
    return start, iso(y2, m2, d2)


def cell_lines(cell):
    return [ln.strip() for ln in cell.get_text("\n").split("\n") if ln.strip()]


def parse_haksa(html, base_year):
    """학사일정 표에서 [{'name','start','end'}] 를 뽑는다.

    한 행 안에 '날짜 칸'(모든 줄이 날짜)과 바로 다음 '행사 칸'이 있고, 줄 순서가 서로 맞는다.
    두 칸의 줄 수가 다르면 짝을 잘못 맞출 수 있으므로 그 행은 건너뛴다.
    """
    from bs4 import BeautifulSoup
    soup = BeautifulSoup(html, "html.parser")
    events = []
    for tr in soup.find_all("tr"):
        cells = tr.find_all(["td", "th"], recursive=False)
        for i in range(len(cells) - 1):
            dates = cell_lines(cells[i])
            names = cell_lines(cells[i + 1])
            if not dates or len(dates) != len(names):
                continue
            parsed = [parse_date_line(d, base_year) for d in dates]
            if not all(p and p[0] and p[1] for p in parsed):
                continue
            for (start, end), name in zip(parsed, names):
                events.append({"name": name, "start": start, "end": end})
            break
    return events


def match_schedule(items, events, haksa_url, today=None):
    """학사일정을 원문으로 둔 항목과 행사 이름을 맞춰, 기간이 다르면 바꿀 값을 돌려준다."""
    key = re.search(r"menuNo=\d+", haksa_url).group(0)
    today = today or today_kst()
    def closest(hits, item):
        # 같은 이름이 1학기·2학기에 모두 있으면, 지금 적힌 기간과 가장 가까운 쪽을 고른다.
        # 지금 기간이 비어 있으면 아직 끝나지 않은 것 중 가장 이른 것을 고른다.
        cur = (item.get("period") or {}).get("start") or (item.get("period") or {}).get("end")
        if cur:
            c = dt.date.fromisoformat(cur)
            gap = lambda ev: abs((dt.date.fromisoformat(ev["start"]) - c).days)  # noqa: E731
            best = min(hits, key=gap)
            # 두 달 넘게 떨어진 행사뿐이면 다른 학기 것이므로 바꾸지 않는다
            return best if gap(best) <= 60 else None
        upcoming = [ev for ev in hits if ev["end"] >= today.isoformat()]
        return min(upcoming or hits, key=lambda ev: ev["start"])

    def find(item):
        # 1) 기호만 뺀 이름이 같음 → 2) 괄호 내용까지 뺀 이름이 같음 → 3) 한쪽이 다른 쪽을 포함
        name = item["name"]
        for drop in (False, True):
            hits = [ev for ev in events if norm(ev["name"], drop) == norm(name, drop)]
            if hits:
                return closest(hits, item)  # None이면 이 항목은 그대로 둔다
        a = norm(name, True)
        hits = [ev for ev in events if len(norm(ev["name"], True)) >= 4
                and (norm(ev["name"], True) in a or a in norm(ev["name"], True))]
        if len({norm(ev["name"], True) for ev in hits}) == 1:  # 서로 다른 행사가 걸리면 포기
            return closest(hits, item)
        return None

    updates, matched = {}, []
    for item in items:
        if key not in (item.get("official_url") or ""):
            continue
        ev = find(item)
        if not ev:
            continue
        matched.append(item["id"])
        p = item.get("period") or {}
        if p.get("start") != ev["start"] or p.get("end") != ev["end"]:
            updates[item["id"]] = {"start": ev["start"], "end": ev["end"], "source_name": ev["name"]}
    return updates, matched


# ---------------------------------------------------------------------------
# 2. 장학 게시판
# ---------------------------------------------------------------------------

CAMPUS_PREFIX = re.compile(r"^\s*(?:공통|서울|국제|\[서울C?\]|\[국제C?\]|\[공통\])\s*")
POST_DATE = re.compile(r"(\d{4})-(\d{2})-(\d{2})")
BOARD_ID = re.compile(r"boardId=(\d+)|['\"(,\s](\d{5,8})['\")]")
CATEGORY_CELL = re.compile(r"^(공통|서울|국제)_\S+$|^기타$")


def parse_janghak_list(html):
    """장학 게시판 목록에서 [{'board_id','title','category','posted'}] 를 뽑는다."""
    from bs4 import BeautifulSoup
    soup = BeautifulSoup(html, "html.parser")
    rows = []
    for tr in soup.find_all("tr"):
        a = tr.find("a")
        if not a:
            continue
        m = BOARD_ID.search((a.get("href") or "") + " " + (a.get("onclick") or ""))
        posted = POST_DATE.search(tr.get_text(" "))
        if not m or not posted:
            continue
        category = ""
        for td in tr.find_all("td"):
            t = td.get_text(" ", strip=True)
            if CATEGORY_CELL.match(t):
                category = t
        title = CAMPUS_PREFIX.sub("", a.get_text(" ", strip=True))
        title = re.sub(r"\s+", " ", title).strip()
        rows.append({
            "board_id": m.group(1) or m.group(2),
            "title": title,
            "category": category,
            "posted": "-".join(posted.groups()),
            "href": (a.get("href") or "").strip(),
        })
    return rows


FULL_RANGE = re.compile(
    r"(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?\s*(?:\([^)]*\))?\s*(?:\d{1,2}\s*시)?\s*~\s*"
    r"(?:(\d{4})\s*\.\s*)?(\d{1,2})\s*\.\s*(\d{1,2})")
END_ONLY = re.compile(r"~\s*(?:(\d{4})\s*\.\s*)?(\d{1,2})\s*(?:월|\.|/)\s*(\d{1,2})\s*일?")


def period_from_title(title, posted):
    """제목 속 '(2026.11.25.(수) ~ 2026.12.11.(금))', '(~12월 18일)', '(~11/5(목))' 에서 기간을 뽑는다."""
    py = int(posted[:4])
    pm = int(posted[5:7])
    m = FULL_RANGE.search(title)
    if m:
        y1, m1, d1, y2, m2, d2 = m.groups()
        y2 = int(y2) if y2 else (int(y1) + 1 if int(m2) < int(m1) else int(y1))
        return iso(y1, m1, d1), iso(y2, m2, d2)
    m = END_ONLY.search(title)
    if m:
        y, mo, d = m.groups()
        y = int(y) if y else (py + 1 if int(mo) < pm else py)
        return None, iso(y, mo, d)
    return None, None


def janghak_category(cat, title):
    return "학교 밖 장학" if ("교외" in cat or "재단" in title) else "장학"


def build_new_items(rows, items, view_url, today, max_age_days):
    known = set()
    for item in items:
        for url in (item.get("official_url") or "", (item.get("contact") or {}).get("source_url") or ""):
            m = re.search(r"boardId=(\d+)", url)
            if m:
                known.add(m.group(1))
    out, seen = [], set()
    for r in rows:
        bid = r["board_id"]
        if bid in known or bid in seen:
            continue
        seen.add(bid)
        posted = dt.date.fromisoformat(r["posted"])
        if (today - posted).days > max_age_days:
            continue
        start, end = period_from_title(r["title"], r["posted"])
        if end and dt.date.fromisoformat(end) < today:
            continue  # 이미 마감된 공지는 넣지 않는다
        out.append({
            "id": "auto-janghak-" + bid,
            "name": r["title"],
            "name_en": "",
            "category": janghak_category(r["category"], r["title"]),
            "colleges": ["전체"],
            "years": ["전체"],
            "foreign_eligible": "원문 확인",
            "extra_conditions": ["자동 수집 공지"],
            "period": {"start": start, "end": end, "always_open": False},
            "summary": "장학 게시판 새 공지(" + (r["category"] or "분류 없음") + "). 대상·조건은 원문에서 확인",
            "documents": [],
            "steps": ["장학 게시판 원문과 첨부 공고문에서 신청 방법 확인"],
            "contact": {
                "department": "원문 공지에 적힌 담당 부서",
                "route": "공개 자료로 확인되지 않음",
                "source_url": view_url.format(board_id=bid),
                "checked_date": today.isoformat(),
            },
            "official_url": view_url.format(board_id=bid),
            "checked_date": today.isoformat(),
            "checked_by": "자동 수집(팀원 확인 전)",
            "status": "후보(미확인)",
            "note": "매일 0시 장학 게시판에서 자동으로 가져온 공지. 게시일 " + r["posted"]
                    + (". 기간은 제목에서 읽음" if end else ". 신청 기간은 원문 확인"),
            "auto": {"source": "janghak", "posted": r["posted"]},
        })
    return out


# ---------------------------------------------------------------------------
# 3. 단과대학 공지 게시판 (장학 게시판과 같은 게시판 시스템)
# ---------------------------------------------------------------------------

# 제목에 이런 말이 있어야 넣는다(행사·교수 소식 등은 뺀다)
COLLEGE_KEEP = re.compile(r"신청|모집|장학|마감|접수|선발|지원")
COLLEGE_DROP = re.compile(r"채용|합격자|결과\s*발표|교육생|봉사자|참여자\s*모집|서포터즈|기자단"
                          r"|박사후|대학원생|어린이집|교직원|학위청구|^\s*일반대학원")  # 학부생 대상이 아닌 글


def board_view_url(list_url, board_id):
    base = list_url.split("?")[0].replace("list.do", "view.do")
    menu = re.search(r"menuNo=\d+", list_url)
    return base + "?" + (menu.group(0) + "&" if menu else "") + "boardId=" + board_id


def college_category(title):
    if "장학" in title:
        return "학교 밖 장학" if "재단" in title else "장학"
    if re.search(r"교환|해외|파견|어학연수", title):
        return "교환·해외"
    return "학사 절차"


def build_college_items(rows, college, list_url, today, max_age_days):
    """한 단과대 게시판 목록 → 후보 항목. 본부 공지를 끌어와 보여 주는 줄(다른 주소로 가는 링크)은 뺀다."""
    from urllib.parse import urlparse
    host = urlparse(list_url).netloc
    out = []
    for r in rows:
        href = r.get("href") or ""
        if href.startswith("http") and urlparse(href).netloc != host:
            continue  # 본부 게시판 글을 그대로 끌어온 줄
        posted = dt.date.fromisoformat(r["posted"])
        if posted > today or (today - posted).days > max_age_days:
            continue  # 상단 고정용 미래 날짜, 오래된 글
        title = r["title"]
        if not COLLEGE_KEEP.search(title) or COLLEGE_DROP.search(title):
            continue
        start, end = period_from_title(title, r["posted"])
        if end and dt.date.fromisoformat(end) < today:
            continue
        url = board_view_url(list_url, r["board_id"])
        out.append({
            "id": "auto-college-" + r["board_id"],
            "name": title,
            "name_en": "",
            "category": college_category(title),
            "colleges": [college],
            "years": ["전체"],
            "foreign_eligible": "원문 확인",
            "extra_conditions": ["자동 수집 공지"],
            "period": {"start": start, "end": end, "always_open": False},
            "summary": college + " 공지 게시판 새 글. 대상·조건은 원문에서 확인",
            "documents": [],
            "steps": [college + " 공지 원문과 첨부 파일에서 신청 방법 확인"],
            "contact": {
                "department": college + " 행정실(원문 확인)",
                "route": "공개 자료로 확인되지 않음",
                "source_url": url,
                "checked_date": today.isoformat(),
            },
            "official_url": url,
            "checked_date": today.isoformat(),
            "checked_by": "자동 수집(팀원 확인 전)",
            "status": "후보(미확인)",
            "note": "매일 0시 " + college + " 공지 게시판에서 자동으로 가져온 글. 게시일 " + r["posted"]
                    + (". 기간은 제목에서 읽음" if end else ". 신청 기간은 원문 확인"),
            "auto": {"source": "college", "posted": r["posted"]},
        })
    return out


def title_key(title):
    """같은 공지인지 비교하려고 제목을 줄인다: 괄호 속, 강조 기호, '학년도·안내' 같은 말, 기호를 뺀다."""
    s = re.sub(r"\[[^\]]*\]|⭐[^⭐]*⭐", "", title or "")
    while re.search(r"\([^()]*\)", s):  # '(2026.11.24.(화) ~ ...)' 처럼 겹친 괄호도 지운다
        s = re.sub(r"\([^()]*\)", "", s)
    s = re.sub(r"학년도|년도|안내|공지|공고", "", s)
    return re.sub(r"[^0-9A-Za-z가-힣]", "", s)


def same_notice(a, b):
    ka, kb = title_key(a), title_key(b)
    if len(ka) < 4 or len(kb) < 4:
        return ka == kb
    ga = {ka[i:i + 2] for i in range(len(ka) - 1)}
    gb = {kb[i:i + 2] for i in range(len(kb) - 1)}
    inter = len(ga & gb)
    return inter / min(len(ga), len(gb)) >= 0.8 and inter / len(ga | gb) >= 0.4


def merge_college_items(college_items, other_names):
    """단과대마다 다시 올린 같은 공지를 하나로 합친다.
    - 장학 게시판·찾기표에 이미 있는 공지와 같으면 뺀다(그쪽이 전체 대상 원본).
    - 여러 단과대에 같은 글이 있으면 한 항목으로 합치고 단과대 목록을 늘린다.
    """
    merged = []
    for it in college_items:
        if any(same_notice(it["name"], n) for n in other_names):
            continue
        twin = next((m for m in merged if same_notice(it["name"], m["name"])), None)
        if twin:
            for c in it["colleges"]:
                if c not in twin["colleges"]:
                    twin["colleges"].append(c)
            continue
        merged.append(it)
    for m in merged:
        if len(m["colleges"]) > 1:
            m["summary"] = ", ".join(m["colleges"]) + " 공지 게시판에 올라온 글. 대상·조건은 원문에서 확인"
    return merged


# ---------------------------------------------------------------------------
# 실행
# ---------------------------------------------------------------------------

def write_auto(auto):
    body = json.dumps(auto, ensure_ascii=False, indent=2)
    AUTO_JS.write_text(
        "/*\n * 자동 갱신 결과. crawler/crawl.py 가 매일 만든다. 직접 고치지 않는다.\n */\n"
        "window.FINDER_AUTO = " + body + ";\n", encoding="utf-8")


def summary(lines):
    text = "\n".join(lines) + "\n"
    print(text)
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.write(text)


def main(offline=False):
    today = today_kst()
    items = read_js_json(ITEMS_JS, "window.FINDER_ITEMS =")
    prev = read_js_json(AUTO_JS, "window.FINDER_AUTO =") or {}
    auto = {
        "updated_at": dt.datetime.now(KST).strftime("%Y-%m-%d %H:%M"),
        "sources": dict(prev.get("sources") or {}),
        "period_updates": prev.get("period_updates") or {},
        "new_items": prev.get("new_items") or [],
        "college_items": prev.get("college_items") or [],
    }
    report = ["## 찾기표 자동 갱신 " + auto["updated_at"] + " (KST)", ""]

    # 1. 학사일정
    h = CONFIG["haksa"]
    try:
        if offline:
            raise RuntimeError("오프라인 실행")
        events = parse_haksa(fetch(h["url"]), h["academic_year"])
        if not events:
            raise RuntimeError("학사일정 표를 찾지 못함(페이지 구조가 바뀌었을 수 있음)")
        updates, matched = match_schedule(items, events, h["url"], today)
        auto["period_updates"] = updates
        auto["sources"]["haksa"] = {"ok": True, "at": auto["updated_at"], "events": len(events), "matched": len(matched)}
        report.append("- 학사일정: 행사 %d개 읽음, 찾기표 항목 %d개와 이름이 맞음, 기간이 바뀐 항목 %d개"
                      % (len(events), len(matched), len(updates)))
        for iid, u in updates.items():
            report.append("  - %s → %s ~ %s (%s)" % (iid, u["start"], u["end"], u["source_name"]))
    except Exception as e:  # noqa: BLE001
        auto["sources"]["haksa"] = dict(auto["sources"].get("haksa") or {}, ok=False, error=str(e)[:200])
        report.append("- 학사일정: 읽기 실패, 지난 결과 유지 (%s)" % e)

    # 2. 장학 게시판
    j = CONFIG["janghak"]
    try:
        if offline:
            raise RuntimeError("오프라인 실행")
        rows = []
        for page in range(1, j["pages"] + 1):
            rows += parse_janghak_list(fetch(j["list_url"].format(page=page)))
        if not rows:
            raise RuntimeError("장학 게시판 목록을 찾지 못함(페이지 구조가 바뀌었을 수 있음)")
        new_items = build_new_items(rows, items, j["view_url"], today, j["max_age_days"])
        auto["new_items"] = new_items
        auto["sources"]["janghak"] = {"ok": True, "at": auto["updated_at"], "rows": len(rows), "added": len(new_items)}
        report.append("- 장학 게시판: 공지 %d개 읽음, 새 후보 %d개" % (len(rows), len(new_items)))
        for it in new_items:
            report.append("  - %s (마감 %s)" % (it["name"], it["period"]["end"] or "모름"))
    except Exception as e:  # noqa: BLE001
        auto["sources"]["janghak"] = dict(auto["sources"].get("janghak") or {}, ok=False, error=str(e)[:200])
        # 지난 결과 중 마감이 지난 것만 뺀다
        auto["new_items"] = [it for it in auto["new_items"]
                             if not (it["period"].get("end") and it["period"]["end"] < today.isoformat())]
        report.append("- 장학 게시판: 읽기 실패, 지난 결과 유지 (%s)" % e)

    # 3. 단과대학 공지
    c = CONFIG.get("colleges") or {}
    if c.get("boards"):
        prev_by_college = {}
        for it in prev.get("college_items") or []:
            for col in it["colleges"]:
                prev_by_college.setdefault(col, []).append(it)
        college_items, failed_colleges, read = [], [], 0
        for b in c["boards"]:
            try:
                if offline:
                    raise RuntimeError("오프라인 실행")
                rows = parse_janghak_list(fetch(b["list_url"]))
                if not rows:
                    raise RuntimeError("목록을 찾지 못함")
                read += 1
                college_items += build_college_items(rows, b["college"], b["list_url"], today, c["max_age_days"])
            except Exception as e:  # noqa: BLE001
                failed_colleges.append("%s(%s)" % (b["college"], str(e)[:60]))
                # 못 읽은 단과대는 지난 결과 중 마감 안 지난 것을 그대로 쓴다
                college_items += [dict(it, colleges=[b["college"]]) for it in prev_by_college.get(b["college"], [])
                                  if not (it["period"].get("end") and it["period"]["end"] < today.isoformat())]
        names = [it["name"] for it in items] + [it["name"] for it in auto["new_items"]]
        auto["college_items"] = merge_college_items(college_items, names)
        auto["sources"]["colleges"] = {"ok": not failed_colleges, "at": auto["updated_at"],
                                       "boards": len(c["boards"]), "read": read, "added": len(auto["college_items"])}
        if failed_colleges:
            auto["sources"]["colleges"]["error"] = ", ".join(failed_colleges)[:300]
        report.append("- 단과대 게시판: %d곳 중 %d곳 읽음, 새 후보 %d개%s"
                      % (len(c["boards"]), read, len(auto["college_items"]),
                         (" (못 읽음: " + ", ".join(failed_colleges) + ")") if failed_colleges else ""))
        for it in auto["college_items"]:
            report.append("  - [%s] %s (마감 %s)" % ("·".join(it["colleges"]), it["name"], it["period"]["end"] or "모름"))

    write_auto(auto)
    summary(report)
    failed = [k for k, v in auto["sources"].items() if not v.get("ok")]
    if failed and not offline:
        print("::warning::읽지 못한 곳: " + ", ".join(failed))
    return 0


if __name__ == "__main__":
    sys.exit(main(offline="--offline" in sys.argv))
