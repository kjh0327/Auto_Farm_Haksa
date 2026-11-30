"""
후보표(xlsx)의 '후보 항목' 시트를 사이트 데이터(data/items.js)로 바꾼다.

사용법 (project_01 폴더에서):
    python 자료수집/표를_사이트로.py 자료수집/찾기표_후보항목_2026-10-27.xlsx

- '확인 상태'가 '제외'인 행은 넣지 않는다.
- '확인 상태'가 '확인 완료'가 아니면 항목 상세 화면에 후보 안내가 뜬다(결과 목록에는 표시 안 함).
- 필요 패키지: openpyxl (pip install openpyxl)
"""
import json
import re
import sys
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent.parent


def text(v):
    return "" if v is None else str(v).strip()


def split_top_level(value, sep):
    """괄호 안의 구분자는 무시하고 나눈다."""
    parts, depth, buf = [], 0, ""
    i = 0
    while i < len(value):
        ch = value[i]
        depth += ch == "(" or ch == "（"
        depth -= ch == ")" or ch == "）"
        if depth == 0 and value.startswith(sep, i):
            parts.append(buf)
            buf = ""
            i += len(sep)
            continue
        buf += ch
        i += 1
    parts.append(buf)
    return [p.strip() for p in parts if p.strip()]


def years(value):
    v = text(value)
    if v in ("", "전체"):
        return ["전체"]
    if v == "원문 확인":
        return []
    out = []
    for p in re.split(r"[,\s]+", v):
        if p.isdigit():
            out.append(int(p))
        elif p:
            out.append(p)
    return out


def main(xlsx):
    ws = load_workbook(xlsx, data_only=True)["후보 항목"]
    rows = list(ws.iter_rows(values_only=True))
    head = [text(h) for h in rows[0]]
    items = []
    for raw in rows[1:]:
        r = dict(zip(head, raw))
        if not text(r.get("항목명")) or text(r.get("확인 상태")) == "제외":
            continue
        status = text(r.get("확인 상태")) or "후보(미확인)"
        verified = status == "확인 완료"
        collected = "2026-10-27"
        checked_date = text(r.get("확인 날짜")) if verified else collected
        items.append({
            "id": "item-%02d" % int(r["번호"]),
            "name": text(r["항목명"]),
            "name_en": "",
            "category": text(r["분야"]),
            "colleges": [text(r["단과대학"]) or "전체"],
            "years": years(r["학년"]),
            "foreign_eligible": text(r["외국인 유학생 신청"]) or "원문 확인",
            "extra_conditions": [p.strip() for p in text(r["추가 조건(배지)"]).split(";") if p.strip()],
            "period": {
                "start": text(r["신청 시작"]) or None,
                "end": text(r["신청 마감"]) or None,
                "always_open": text(r["상시 여부"]) == "상시",
            },
            "summary": text(r["대상 요약"]),
            "documents": split_top_level(text(r["제출 서류"]), ", "),
            "steps": split_top_level(text(r["신청 방법(순서)"]), " → "),
            "contact": {
                "department": text(r["담당 부서"]) or "공개 자료로 확인되지 않음",
                "route": text(r["문의 경로"]) or "공개 자료로 확인되지 않음",
                "source_url": text(r["문의처 근거 링크"]) or "#",
                "checked_date": checked_date,
            },
            "official_url": text(r["공식 원문 링크"]) or "#",
            "checked_date": checked_date,
            "checked_by": text(r["확인한 사람"]) if verified else "InFO당 자료 수집(팀원 확인 전)",
            "status": "확인 완료" if verified else "후보(미확인)",
            "note": text(r["수집 메모·확인할 점"]),
        })
    body = json.dumps(items, ensure_ascii=False, indent=2)
    out = ROOT / "data" / "items.js"
    out.write_text(
        "/*\n * 모든 혜택·절차 항목. 자료수집/표를_사이트로.py 로 후보표(xlsx)에서 만든다.\n"
        " * 직접 고칠 때는 README의 \"항목 추가·수정하는 법\"을 본다.\n"
        " * 맨 앞 `window.FINDER_ITEMS =` 줄과 맨 끝 `];` 는 지우지 않는다.\n */\n"
        "window.FINDER_ITEMS = " + body + ";\n", encoding="utf-8")
    print("항목 %d개를 %s 에 썼습니다." % (len(items), out))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else str(ROOT / "자료수집" / "찾기표_후보항목_2026-10-27.xlsx"))
