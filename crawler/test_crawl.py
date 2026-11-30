"""크롤러 테스트. 실행: python -m unittest crawler/test_crawl.py (저장소 최상위에서)

학교 페이지의 실제 모양을 본뜬 작은 HTML로, 날짜·이름 짝 맞추기와 제목 속 기간 읽기를 확인한다.
"""
import datetime as dt
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import crawl  # noqa: E402

HAKSA = """
<h3>2026학년도 학사일정</h3>
<table><tbody>
<tr><th>12월</th>
  <td>12. 1.(화) - 12.21.(월)<br>12.15.(화) - 12.28.(월)<br>12.22.(화) - 2027.1.13.(수)<br>12.25.(금)<br>12.29.(화) - 12.31.(목)</td>
  <td>2학기 기말 강의평가<br>2학기 성적 열람(강의평가 실시자)<br>동계 계절학기 수업<br>성탄절<br>2학기 성적 공시 및 정정</td></tr>
<tr><th>1월</th>
  <td>1. 6.(수) - 1.13.(수)<br>1. 5.(화) - 1.11.(월)</td>
  <td>2027학년도 1학기 복학신청<br>2027학년도 1학기 전과 신청</td></tr>
<tr><th>5월</th>
  <td>5.26.(화) - 6. 5.(금)</td>
  <td>사회봉사학점 인정 신청</td></tr>
<tr><th>11월</th>
  <td>11.23.(월) - 11.27.(금)<br>11.23.(월) - 12. 4. (금)</td>
  <td>기초교과대학영어 이수면제 신청</td></tr>
<tr><th>11월</th>
  <td>11.23.(월) - 12. 4.(금)</td>
  <td>사회봉사학점 인정 신청</td></tr>
</tbody></table>
"""

JANGHAK = """
<table><tbody>
<tr><td>공지</td><td>서울_교내장학</td>
  <td><a href="view.do?menuNo=12300032&amp;boardId=560001"><span>서울</span> 2026학년도 2학기 교외 주거비 지원장학 'Cheer-up 장학' 신청 안내(2026.11.25.(수) ~ 2026.12.11.(금))</a></td>
  <td><img src="file.png"></td><td>2026-11-24</td></tr>
<tr><td>공지</td><td>공통_교외장학</td>
  <td><a href="#" onclick="fn_view('560002'); return false;">공통 2027년도 제10기 KC미래장학재단 학부 장학생 모집 안내 (~12월 18일)</a></td>
  <td></td><td>2026-11-23</td></tr>
<tr><td>3870</td><td>공통_국가근로</td>
  <td><a href="view.do?boardId=560003">공통 2027년도 1학기 국가근로장학금 1차 신청기간 안내(2026. 11. 24.(화) 9시 ~ 2027. 1. 7.(목) 18시까지)</a></td>
  <td></td><td>2026-11-23</td></tr>
<tr><td>3869</td><td>서울_교내장학</td>
  <td><a href="view.do?boardId=545706">이미 찾기표에 있는 공지</a></td><td></td><td>2026-11-20</td></tr>
<tr><td>3868</td><td>공통_교외장학</td>
  <td><a href="view.do?boardId=550000">[서울C] 지난 장학 (~11/5(목))</a></td><td></td><td>2026-10-30</td></tr>
</tbody></table>
"""

VIEW = "https://example/view.do?boardId={board_id}"


class HaksaTest(unittest.TestCase):
    def test_date_line(self):
        self.assertEqual(crawl.parse_date_line("12. 1.(화) - 12.21.(월)", 2026), ("2026-12-01", "2026-12-21"))
        self.assertEqual(crawl.parse_date_line("12.22.(화) - 2027.1.13.(수)", 2026), ("2026-12-22", "2027-01-13"))
        self.assertEqual(crawl.parse_date_line("12.25.(금)", 2026), ("2026-12-25", "2026-12-25"))
        self.assertEqual(crawl.parse_date_line("1. 6.(수) - 1.13.(수)", 2026), ("2027-01-06", "2027-01-13"))
        self.assertIsNone(crawl.parse_date_line("2학기 기말 강의평가", 2026))

    def test_parse_pairs_and_skips_mismatched_rows(self):
        ev = crawl.parse_haksa(HAKSA, 2026)
        names = [e["name"] for e in ev]
        self.assertIn("2학기 기말 강의평가", names)
        self.assertIn("2027학년도 1학기 복학신청", names)
        # 날짜 2줄·행사 1줄인 11월 행은 짝이 안 맞으므로 버린다
        self.assertNotIn("기초교과대학영어 이수면제 신청", names)
        self.assertEqual(len(ev), 9)

    def test_match_schedule(self):
        url = "https://haksa/view.do?menuNo=21200042"
        items = [
            {"id": "a", "name": "2026학년도 2학기 기말 강의평가", "official_url": url,
             "period": {"start": "2026-12-01", "end": "2026-12-21"}},
            {"id": "b", "name": "2026학년도 2학기 성적 공시 및 정정(이의신청)", "official_url": url,
             "period": {"start": "2026-12-28", "end": "2026-12-31"}},
            {"id": "c", "name": "2027학년도 1학기 복학 신청", "official_url": url,
             "period": {"start": None, "end": None}},
            {"id": "d", "name": "2027학년도 1학기 복학 신청", "official_url": "https://other",
             "period": {"start": None, "end": None}},
            {"id": "e", "name": "사회봉사학점 인정 신청", "official_url": url,
             "period": {"start": "2026-11-23", "end": "2026-12-03"}},
            {"id": "f", "name": "사회봉사학점 인정 신청", "official_url": url,
             "period": {"start": None, "end": None}},
            {"id": "g", "name": "사회봉사학점 인정 신청", "official_url": url,
             "period": {"start": "2026-02-20", "end": "2026-02-27"}},
        ]
        updates, matched = crawl.match_schedule(items, crawl.parse_haksa(HAKSA, 2026), url, dt.date(2026, 11, 30))
        self.assertEqual(sorted(matched), ["a", "b", "c", "e", "f"])  # g는 가장 가까운 것도 석 달 차이라 안 맞춤
        # 같은 이름이 1·2학기에 있으면 지금 기간과 가까운 2학기 쪽 / 기간이 비면 아직 안 끝난 쪽
        self.assertEqual(updates["e"]["end"], "2026-12-04")
        self.assertEqual(updates["f"]["start"], "2026-11-23")
        self.assertNotIn("a", updates)  # 같으면 바꾸지 않음
        self.assertEqual(updates["b"]["start"], "2026-12-29")
        self.assertEqual(updates["c"]["end"], "2027-01-13")
        self.assertNotIn("d", updates)  # 학사일정이 원문이 아닌 항목은 건드리지 않음


class JanghakTest(unittest.TestCase):
    def test_list(self):
        rows = crawl.parse_janghak_list(JANGHAK)
        self.assertEqual([r["board_id"] for r in rows], ["560001", "560002", "560003", "545706", "550000"])
        self.assertTrue(rows[0]["title"].startswith("2026학년도 2학기"))  # 앞의 '서울' 떼기
        self.assertEqual(rows[1]["category"], "공통_교외장학")

    def test_period_from_title(self):
        f = crawl.period_from_title
        self.assertEqual(f("안내(2026.11.25.(수) ~ 2026.12.11.(금))", "2026-11-24"), ("2026-11-25", "2026-12-11"))
        self.assertEqual(f("안내(2026. 11. 24.(화) 9시 ~ 2027. 1. 7.(목) 18시까지)", "2026-11-23"), ("2026-11-24", "2027-01-07"))
        self.assertEqual(f("모집 안내 (~12월 18일)", "2026-11-23"), (None, "2026-12-18"))
        self.assertEqual(f("안내 (~1/8(금))", "2026-12-20"), (None, "2027-01-08"))
        self.assertEqual(f("중복지원 방지제도 안내", "2026-11-03"), (None, None))

    def test_new_items(self):
        rows = crawl.parse_janghak_list(JANGHAK)
        items = [{"official_url": "https://x/view.do?boardId=545706", "contact": {}}]
        out = crawl.build_new_items(rows, items, VIEW, dt.date(2026, 11, 30), 45)
        ids = [i["id"] for i in out]
        # 이미 있는 545706, 마감 지난 550000은 빠진다
        self.assertEqual(ids, ["auto-janghak-560001", "auto-janghak-560002", "auto-janghak-560003"])
        self.assertEqual(out[1]["category"], "학교 밖 장학")
        self.assertEqual(out[0]["status"], "후보(미확인)")
        self.assertEqual(out[0]["official_url"], "https://example/view.do?boardId=560001")


if __name__ == "__main__":
    unittest.main()
