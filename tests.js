/*
 * 필터·정렬·날짜 로직 테스트
 *
 * 실행 방법
 *   Node:     node tests.js
 *   브라우저: 사이트를 연 상태에서 개발자 도구 콘솔에 아래 한 줄을 입력
 *             var s = document.createElement("script"); s.src = "tests.js"; document.head.appendChild(s);
 */
(function () {
  "use strict";

  var F = (typeof module !== "undefined" && typeof require === "function")
    ? require("./app.js")
    : window.InfoFinder;

  var TODAY = "2026-10-06"; // 테스트는 실제 오늘 날짜와 무관하게 이 날짜를 기준으로 계산한다
  var passed = 0, failed = 0;

  function check(name, condition) {
    if (condition) { passed += 1; console.log("  통과  " + name); }
    else { failed += 1; console.error("  실패  " + name); }
  }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function ids(list) { return list.map(function (item) { return item.id; }); }
  function sel(overrides) {
    var s = F.emptySelection();
    Object.keys(overrides || {}).forEach(function (k) { s[k] = overrides[k]; });
    return s;
  }
  function item(id, overrides) {
    var base = {
      id: id, name: id, category: "장학", colleges: ["전체"], years: ["전체"],
      foreign_eligible: "가능", extra_conditions: [],
      period: { start: null, end: null, always_open: true },
      checked_date: "2026-10-01"
    };
    Object.keys(overrides || {}).forEach(function (k) { base[k] = overrides[k]; });
    return base;
  }
  function dated(end) { return { start: null, end: end, always_open: false }; }

  var items = [
    item("always", {}),
    item("far", { period: dated("2026-12-01") }),
    item("near", { period: dated("2026-10-10"), category: "학사 절차" }),
    item("today", { period: dated("2026-10-06"), colleges: ["A대학"], years: [1, 2] }),
    item("closed", { period: dated("2026-10-05") }),
    item("closed-old", { period: dated("2026-09-01") }),
    item("no-foreign", { period: dated("2026-10-20"), foreign_eligible: "불가" }),
    item("check-foreign", { period: dated("2026-11-01"), foreign_eligible: "원문 확인", years: [3, 4, "5학기 이상"] }),
    item("unknown", { period: { start: null, end: null, always_open: false } })
  ];

  console.log("[1] \"선택 안 함\"이면 해당 조건으로 거르지 않는다");
  var all = F.classifyItems(items, sel(), TODAY);
  check("조건을 하나도 고르지 않으면 모든 항목이 세 묶음 어딘가에 들어간다",
    all.active.length + all.unlikely.length + all.expired.length === items.length);
  check("조건을 고르지 않으면 접힌 '해당되지 않을 수 있는 항목'은 비어 있다", all.unlikely.length === 0);
  check("단과대학만 고르면 학년·분야로는 거르지 않는다",
    same(ids(F.classifyItems(items, sel({ college: "B대학" }), TODAY).active),
         ["near", "no-foreign", "check-foreign", "far", "unknown", "always"]));
  check("단과대학이 맞는 항목과 '전체' 항목은 모두 통과한다",
    ids(F.classifyItems(items, sel({ college: "A대학" }), TODAY).active).indexOf("today") !== -1);
  check("학년: 숫자 값(1)과 선택 값(\"1\")이 일치하면 통과한다", F.matchesSelection(items[3], sel({ year: "1" })));
  check("학년: 해당 학년이 아니면 걸러진다", !F.matchesSelection(items[3], sel({ year: "3" })));
  check("학년: \"5학기 이상\" 값도 일치하면 통과한다", F.matchesSelection(items[7], sel({ year: "5학기 이상" })));
  check("분야를 고르면 그 분야만 남는다",
    same(ids(F.classifyItems(items, sel({ categories: ["학사 절차"] }), TODAY).active), ["near"]));
  check("분야 빈 배열은 '선택 안 함'으로 본다", F.matchesCategory(items[0], []));
  check("주소는 필터에 쓰지 않는다",
    same(F.classifyItems(items, sel({ address: "서울 외" }), TODAY), all));
  check("내국인을 골라도 '불가' 항목이 접힌 영역으로 가지 않는다",
    F.classifyItems(items, sel({ nationality: "내국인" }), TODAY).unlikely.length === 0);

  console.log("[2] 외국인 유학생 + \"불가\" 항목은 접힌 영역으로 간다");
  var foreign = F.classifyItems(items, sel({ nationality: "외국인 유학생" }), TODAY);
  check("'불가' 항목은 접힌 영역(unlikely)에 있다", same(ids(foreign.unlikely), ["no-foreign"]));
  check("'불가' 항목은 일반 목록(active)에 없다", ids(foreign.active).indexOf("no-foreign") === -1);
  check("'불가' 항목이 사라지지 않는다(전체 개수 유지)",
    foreign.active.length + foreign.unlikely.length + foreign.expired.length === items.length);
  check("'원문 확인' 항목은 일반 목록에 남는다", ids(foreign.active).indexOf("check-foreign") !== -1);

  console.log("[3] 마감일 순 정렬, 상시는 뒤, 마감 지난 항목은 분리");
  check("마감 임박 순 → 기간 미확인 → 상시 순서",
    same(ids(all.active), ["today", "near", "no-foreign", "check-foreign", "far", "unknown", "always"]));
  check("마감 지난 항목은 expired 로 분리되고 최근 마감이 먼저", same(ids(all.expired), ["closed", "closed-old"]));
  check("오늘이 마감일인 항목은 마감되지 않은 것으로 본다(D-DAY)",
    F.deadlineStatus(items[3], TODAY).label === "D-DAY");
  check("D-day 계산: 2026-10-10 마감은 D-4", F.deadlineStatus(items[2], TODAY).label === "D-4");
  check("어제 마감은 '마감'", F.deadlineStatus(items[4], TODAY).type === "expired");
  check("상시 항목은 end 가 지난 날짜여도 마감 처리하지 않는다",
    F.deadlineStatus(item("x", { period: { start: null, end: "2020-01-01", always_open: true } }), TODAY).type === "always");
  check("잘못된 날짜 문자열은 '기간 확인 필요'로 처리한다",
    F.deadlineStatus(item("x", { period: dated("[확인 필요]") }), TODAY).type === "unknown");
  check("정렬은 원본 배열을 바꾸지 않는다", items[0].id === "always" && items[8].id === "unknown");

  console.log("[4] 30일 경과 경고");
  check("정확히 30일 지남 → 경고 없음", F.isStale("2026-09-06", TODAY) === false);
  check("31일 지남 → 경고", F.isStale("2026-09-05", TODAY) === true);
  check("오늘 확인 → 경고 없음", F.isStale(TODAY, TODAY) === false);
  check("확인 날짜가 없거나 형식이 틀리면 30일 경고 대상은 아님(화면에서 별도 문구)",
    F.isStale(null, TODAY) === false && F.isStale("미정", TODAY) === false);
  check("Date 객체를 오늘 날짜로 넘겨도 동작한다", F.isStale("2026-08-01", new Date(2026, 9, 6)) === true);

  console.log("[5] 그 밖의 보조 함수");
  check("가장 최근 checked_date 를 찾는다",
    F.latestCheckedDate([{ checked_date: "2026-08-01" }, { checked_date: "2026-10-01" }, { checked_date: null }]) === "2026-10-01");
  check("동대문구·외국인 유학생 안내 문구 조건",
    same(F.outsideNotices(sel({ address: "동대문구", nationality: "외국인 유학생" })), { dongdaemun: true, foreign: true }) &&
    same(F.outsideNotices(sel()), { dongdaemun: false, foreign: false }));
  check("\"#\" 는 링크로 취급하지 않는다", F.isHttpUrl("#") === false && F.isHttpUrl("https://example.com") === true);
  check("존재하지 않는 날짜(2026-02-30)는 거부한다", F.parseDate("2026-02-30") === null);

  console.log("[6] 자동 갱신 덧씌우기");
  var base = [item("a", { period: { start: "2026-12-01", end: "2026-12-21", always_open: false }, note: "" }), item("b")];
  var merged = F.applyAuto(base, {
    updated_at: "2026-11-30 00:00",
    period_updates: { a: { start: "2026-12-02", end: "2026-12-22" } },
    new_items: [item("auto-1"), item("b")],
    college_items: [item("auto-c1", { colleges: ["문과대학"] })]
  });
  check("학사일정에서 읽은 기간으로 바뀐다", merged[0].period.start === "2026-12-02" && merged[0].period.end === "2026-12-22");
  check("기간을 바꾸면 참고 메모에 남긴다", /자동으로 고침\(2026-11-30\)/.test(merged[0].note));
  check("원래 항목 배열은 그대로다", base[0].period.start === "2026-12-01");
  check("새 공지·단과대 공지는 뒤에 붙고, 같은 id는 두 번 넣지 않는다", same(ids(merged), ["a", "b", "auto-1", "auto-c1"]));
  check("자동 갱신 파일이 없으면 원래 항목 그대로", same(ids(F.applyAuto(base, undefined)), ["a", "b"]));

  console.log("\n결과: 통과 " + passed + "개 / 실패 " + failed + "개");
  if (failed > 0 && typeof process !== "undefined") process.exitCode = 1;
})();
