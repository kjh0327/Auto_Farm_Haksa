"use strict";

/* =========================================================================
 * 1부. 필터·정렬·날짜 로직 (화면과 무관한 순수 함수)
 *     - 브라우저와 Node 양쪽에서 동작하며 tests.js 가 이 함수들을 검사한다.
 * ========================================================================= */

const ALL = "전체";
const FOREIGN_STUDENT = "외국인 유학생";
const STALE_DAYS = 30;
const URGENT_DAYS = 7;
const PLACEHOLDER_MARK = "[확인 필요]";

const CATEGORIES = ["장학", "학교 밖 장학", "학사 절차", "교환·해외", "시설", "기숙사", "취업"];
/** 분야를 고를 때 함께 보여 줄 하위 분야. "장학"을 고르면 "학교 밖 장학"도 나온다. */
const CATEGORY_INCLUDES = { "장학": ["학교 밖 장학"] };
const UNVERIFIED_STATUS = "후보(미확인)";

const YEAR_OPTIONS = [
  { value: "1", label: "1학년" },
  { value: "2", label: "2학년" },
  { value: "3", label: "3학년" },
  { value: "4", label: "4학년" },
  { value: "5학기 이상", label: "5학기 이상" }
];

/** "선택 안 함" 상태의 조건 묶음. 빈 문자열·빈 배열이 "선택 안 함"이다. */
function emptySelection() {
  return { college: "", year: "", nationality: "", categories: [], address: "", keyword: "" };
}

/** "YYYY-MM-DD" 문자열을 현지 시간 자정의 Date 로 바꾼다. 형식이 틀리면 null. */
function parseDate(value) {
  if (value instanceof Date) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  if (typeof value !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
  const date = new Date(y, mo, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo || date.getDate() !== d) return null;
  return date;
}

/** from 에서 to 까지의 날짜 수(달력 기준). 둘 중 하나라도 해석되지 않으면 null. */
function daysBetween(from, to) {
  const a = parseDate(from), b = parseDate(to);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/** 항목의 배열 값(colleges, years)이 사용자가 고른 값과 맞는지 본다. */
function matchesList(itemValues, selected) {
  if (selected === "" || selected === null || selected === undefined) return true; // 선택 안 함
  if (!Array.isArray(itemValues) || itemValues.length === 0) return true; // 값이 비어 있으면 숨기지 않는다
  return itemValues.some(function (v) {
    return v === ALL || String(v) === String(selected);
  });
}

function matchesCategory(item, categories) {
  if (!Array.isArray(categories) || categories.length === 0) return true; // 선택 안 함
  return categories.some(function (cat) {
    return cat === item.category || (CATEGORY_INCLUDES[cat] || []).indexOf(item.category) !== -1;
  });
}

/** 검색어의 낱말이 모두 항목명·요약·분야·추가 조건·담당 부서 어딘가에 들어 있는지. 대소문자·띄어쓰기 무시. */
function matchesKeyword(item, keyword) {
  const words = String(keyword || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true; // 검색어 없음
  const haystack = [item.name, item.name_en, item.summary, item.category,
    (item.extra_conditions || []).join(" "), (item.contact || {}).department]
    .join(" ").toLowerCase().replace(/\s+/g, "");
  return words.every(function (w) { return haystack.indexOf(w) !== -1; });
}

/** 단과대학·학년·분야·검색어 조건을 통과하는지. 국적과 주소는 여기서 거르지 않는다. */
function matchesSelection(item, selection) {
  return matchesList(item.colleges, selection.college) &&
    matchesList(item.years, selection.year) &&
    matchesCategory(item, selection.categories) &&
    matchesKeyword(item, selection.keyword);
}

/** 외국인 유학생을 골랐고 항목이 "불가"이면 접힌 영역으로 보낼 대상이다. */
function isUnlikelyForSelection(item, selection) {
  return selection.nationality === FOREIGN_STUDENT && item.foreign_eligible === "불가";
}

/**
 * 마감 상태를 계산한다.
 * type: "dated"(마감일 있음) | "expired"(마감 지남) | "always"(상시) | "unknown"(기간 미확인)
 */
function deadlineStatus(item, today) {
  const period = item.period || {};
  const startsIn = period.start ? daysBetween(today, period.start) : null;
  const notStarted = startsIn !== null && startsIn > 0;
  if (period.always_open === true) {
    return { type: "always", daysLeft: null, label: "상시", notStarted: false };
  }
  const left = daysBetween(today, period.end);
  if (left === null) {
    return { type: "unknown", daysLeft: null, label: "기간 확인 필요", notStarted: notStarted };
  }
  if (left < 0) {
    return { type: "expired", daysLeft: left, label: "마감", notStarted: false };
  }
  return { type: "dated", daysLeft: left, label: left === 0 ? "D-DAY" : "D-" + left, notStarted: notStarted };
}

/** 마감일이 가까운 순으로 정렬한 새 배열. 기간 미확인 → 상시 → 마감 지남 순으로 뒤에 둔다. */
function sortByDeadline(items, today) {
  const rank = { dated: 0, unknown: 1, always: 2, expired: 3 };
  return items
    .map(function (item, index) {
      return { item: item, index: index, status: deadlineStatus(item, today) };
    })
    .sort(function (a, b) {
      if (rank[a.status.type] !== rank[b.status.type]) return rank[a.status.type] - rank[b.status.type];
      if (a.status.type === "dated") return a.status.daysLeft - b.status.daysLeft || a.index - b.index;
      if (a.status.type === "expired") return b.status.daysLeft - a.status.daysLeft || a.index - b.index; // 최근 마감 먼저
      return a.index - b.index;
    })
    .map(function (entry) { return entry.item; });
}

/**
 * 결과 화면에 쓸 세 묶음을 만든다.
 * - active:   조건을 통과한 진행 중 항목 (마감 임박 순, 상시는 뒤)
 * - unlikely: 외국인 유학생 + "불가" 항목 (숨기지 않고 접힌 영역으로)
 * - expired:  오늘 기준 마감이 지난 항목
 */
function classifyItems(items, selection, today) {
  const active = [], unlikely = [], expired = [];
  items.forEach(function (item) {
    if (!matchesSelection(item, selection)) return;
    if (deadlineStatus(item, today).type === "expired") expired.push(item);
    else if (isUnlikelyForSelection(item, selection)) unlikely.push(item);
    else active.push(item);
  });
  return {
    active: sortByDeadline(active, today),
    unlikely: sortByDeadline(unlikely, today),
    expired: sortByDeadline(expired, today)
  };
}

/** 확인 날짜가 오늘로부터 limit(기본 30)일 "넘게" 지났는지. */
function isStale(checkedDate, today, limit) {
  const days = daysBetween(checkedDate, today);
  if (days === null) return false;
  return days > (typeof limit === "number" ? limit : STALE_DAYS);
}

/** items 의 checked_date 가운데 가장 최근 날짜 문자열. 없으면 null. */
function latestCheckedDate(items) {
  let latest = null;
  items.forEach(function (item) {
    if (parseDate(item.checked_date) && (latest === null || item.checked_date > latest)) {
      latest = item.checked_date;
    }
  });
  return latest;
}

/** 학교 밖 혜택 화면에서 덧붙일 조건부 문구 여부. */
function outsideNotices(selection) {
  return {
    dongdaemun: selection.address === "동대문구",
    foreign: selection.nationality === FOREIGN_STUDENT
  };
}

function formatPeriod(item) {
  const p = item.period || {};
  if (p.always_open === true) return "상시";
  const start = parseDate(p.start) ? p.start : null;
  const end = parseDate(p.end) ? p.end : null;
  if (start && end) return start + " ~ " + end;
  if (end) return end + " 까지";
  if (start) return start + " 부터 (마감일 확인 필요)";
  return "기간 확인 필요";
}

/**
 * 자동 갱신 결과(data/auto.js 의 window.FINDER_AUTO)를 팀이 정리한 항목 위에 덧씌운다.
 * - period_updates: 학사일정에서 읽은 새 기간으로 해당 항목의 시작·마감을 바꾼다.
 * - new_items, college_items: 장학 게시판·단과대 게시판의 새 공지(후보). 같은 id가 이미 있으면 넣지 않는다.
 * 원래 items 배열은 바꾸지 않고 새 배열을 돌려준다.
 */
function applyAuto(items, auto) {
  if (!auto || typeof auto !== "object") return items.slice();
  const updates = auto.period_updates || {};
  const out = items.map(function (item) {
    const u = updates[item.id];
    if (!u) return item;
    const copy = JSON.parse(JSON.stringify(item));
    copy.period = Object.assign({}, copy.period, { start: u.start || null, end: u.end || null });
    const memo = "기간은 학사일정에서 자동으로 고침(" + String(auto.updated_at || "").slice(0, 10) + ")";
    copy.note = copy.note ? copy.note + " · " + memo : memo;
    return copy;
  });
  const ids = {};
  out.forEach(function (item) { ids[item.id] = true; });
  const added = [].concat(Array.isArray(auto.new_items) ? auto.new_items : [],
    Array.isArray(auto.college_items) ? auto.college_items : []);
  added.forEach(function (item) {
    if (item && item.id && !ids[item.id]) { ids[item.id] = true; out.push(item); }
  });
  return out;
}

function isHttpUrl(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url.trim());
}

const InfoFinder = {
  ALL: ALL, FOREIGN_STUDENT: FOREIGN_STUDENT, STALE_DAYS: STALE_DAYS, CATEGORIES: CATEGORIES, YEAR_OPTIONS: YEAR_OPTIONS,
  emptySelection: emptySelection, parseDate: parseDate, daysBetween: daysBetween,
  matchesList: matchesList, matchesCategory: matchesCategory, matchesKeyword: matchesKeyword, matchesSelection: matchesSelection,
  isUnlikelyForSelection: isUnlikelyForSelection, deadlineStatus: deadlineStatus, sortByDeadline: sortByDeadline,
  classifyItems: classifyItems, isStale: isStale, latestCheckedDate: latestCheckedDate,
  outsideNotices: outsideNotices, formatPeriod: formatPeriod, isHttpUrl: isHttpUrl, applyAuto: applyAuto
};

if (typeof module !== "undefined" && module.exports) module.exports = InfoFinder;
if (typeof window !== "undefined") window.InfoFinder = InfoFinder;

/* =========================================================================
 * 2부. 화면 (브라우저에서만 실행)
 *     - 사용자가 고른 조건은 아래 state.selection 변수에만 있으며,
 *       localStorage·쿠키·외부 전송 어디에도 기록하지 않는다.
 * ========================================================================= */

if (typeof document !== "undefined") {
  (function () {
    const VIEWS = ["home", "conditions", "results", "item", "outside", "about"];
    const POSSIBLE_LABEL = "해당 가능성 있음 — 공식 원문 확인 필요";
    const state = { items: [], colleges: [], selection: emptySelection(), firstRender: true };

    const $ = function (id) { return document.getElementById(id); };

    /** 요소 생성 도우미. 데이터는 항상 텍스트로만 넣는다(innerHTML 미사용). */
    function h(tag, attrs) {
      const node = document.createElement(tag);
      Object.keys(attrs || {}).forEach(function (key) {
        const value = attrs[key];
        if (value === null || value === undefined || value === false) return;
        if (key === "class") node.className = value;
        else node.setAttribute(key, value === true ? "" : value);
      });
      Array.prototype.slice.call(arguments, 2).forEach(function append(child) {
        if (child === null || child === undefined || child === false) return;
        if (Array.isArray(child)) { child.forEach(append); return; }
        node.appendChild(child.nodeType ? child : document.createTextNode(String(child)));
      });
      return node;
    }

    function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

    /** http(s) 주소면 새 창 링크 버튼, 아니면(예: "#") 눌리지 않는 안내 문구. */
    function linkButton(url, text, missingText, extraClass) {
      const cls = "btn btn-block " + (extraClass || "");
      if (!isHttpUrl(url)) return h("span", { class: cls + " btn-disabled" }, missingText);
      return h("a", { class: cls + " btn-primary", href: url.trim(), target: "_blank", rel: "noopener noreferrer" },
        text, h("span", { class: "visually-hidden" }, " (새 창)"));
    }

    function today() { return new Date(); }

    function findItem(id) {
      return state.items.filter(function (item) { return String(item.id) === id; })[0] || null;
    }

    /* ---------- 조건 선택 ---------- */

    function buildForm() {
      const collegeSelect = $("f-college");
      state.colleges.forEach(function (name) {
        collegeSelect.appendChild(h("option", { value: name }, name));
      });
      const yearSelect = $("f-year");
      YEAR_OPTIONS.forEach(function (opt) {
        yearSelect.appendChild(h("option", { value: opt.value }, opt.label));
      });
      const catBox = $("f-categories");
      // 항목이 하나도 없는 분야는 고를 칸을 만들지 않는다(항목이 생기면 자동으로 나타난다).
      CATEGORIES.filter(function (cat) {
        return state.items.some(function (item) { return item.category === cat; });
      }).forEach(function (cat) {
        catBox.appendChild(h("label", { class: "choice" },
          h("input", { type: "checkbox", name: "categories", value: cat }), " " + cat));
      });
    }

    function readForm() {
      const form = $("conditions-form");
      const checked = function (name) {
        return Array.prototype.slice.call(form.querySelectorAll('input[name="' + name + '"]:checked'))
          .map(function (input) { return input.value; });
      };
      return {
        college: form.elements.college.value,
        year: form.elements.year.value,
        nationality: checked("nationality")[0] || "",
        categories: checked("categories"),
        address: checked("address")[0] || "",
        keyword: state.selection.keyword
      };
    }

    /* ---------- 결과 목록 ---------- */

    function deadlineLine(item, status) {
      const en = item.name_en
        ? h("span", { class: "en-inline", lang: "en" },
            status.type === "always" ? " · Always open" : (parseDate((item.period || {}).end) ? " · Due " + item.period.end : ""))
        : null;
      const label = status.type === "always" ? "신청 기간: 상시"
        : status.type === "unknown" ? "신청 기간: 확인 필요"
        : "마감일: " + item.period.end;
      return h("p", { class: "deadline" }, label, en);
    }

    function ddayBadge(status) {
      let cls = "badge badge-dday";
      if (status.type === "dated" && status.daysLeft <= URGENT_DAYS) cls += " is-urgent";
      if (status.type !== "dated") cls += " is-muted";
      return h("span", { class: cls }, status.label);
    }

    function conditionBadges(item) {
      const badges = (item.extra_conditions || []).map(function (text) {
        return h("li", {}, h("span", { class: "badge" }, text));
      });
      if (item.foreign_eligible === "원문 확인") {
        badges.push(h("li", {}, h("span", { class: "badge badge-check" }, "외국인 유학생 가능 여부: 원문 확인")));
      }
      if (item.foreign_eligible === "불가") {
        badges.push(h("li", {}, h("span", { class: "badge badge-check" }, "외국인 유학생 불가로 표기됨")));
      }
      return badges.length ? h("ul", { class: "badge-list", "aria-label": "추가 조건" }, badges) : null;
    }

    function renderCard(item) {
      const status = deadlineStatus(item, today());
      return h("article", { class: "card" },
        h("div", { class: "card-top" },
          h("span", { class: "badge badge-category" }, item.category),
          ddayBadge(status),
          status.notStarted ? h("span", { class: "badge" }, "신청 시작 전") : null),
        h("h3", {},
          h("a", { href: "#/item/" + encodeURIComponent(item.id) }, item.name),
          item.name_en ? h("span", { class: "en", lang: "en" }, item.name_en) : null),
        deadlineLine(item, status),
        h("p", { class: "summary" }, item.summary),
        conditionBadges(item),
        h("p", { class: "possible-label" }, POSSIBLE_LABEL),
        h("p", { class: "card-more", "aria-hidden": "true" }, "신청 방법 보기 ›"));
    }

    function fold(title, items, description) {
      if (!items.length) return null;
      return h("details", { class: "fold" },
        h("summary", {}, title + " (" + items.length + "개)"),
        h("div", { class: "fold-body" },
          description ? h("p", { class: "hint" }, description) : null,
          items.map(renderCard)));
    }

    function selectionSummary(sel) {
      const yearLabel = (YEAR_OPTIONS.filter(function (o) { return o.value === sel.year; })[0] || {}).label;
      const rows = [
        ["단과대학", sel.college],
        ["학년·학기", yearLabel],
        ["구분", sel.nationality],
        ["분야", sel.categories.join(", ")]
      ];
      return h("ul", { class: "selection-summary", "aria-label": "선택한 조건" }, rows.map(function (row) {
        return h("li", {}, h("span", { class: "badge" }, row[0] + ": " + (row[1] || "선택 안 함")));
      }));
    }

    function renderResults() {
      const body = $("results-body");
      clear(body);
      const groups = classifyItems(state.items, state.selection, today());
      const hasPlaceholder = state.items.some(function (item) {
        return String(item.name).indexOf(PLACEHOLDER_MARK) !== -1;
      });

      body.appendChild(selectionSummary(state.selection));
      if (state.selection.keyword) {
        body.appendChild(h("p", { class: "hint" }, "검색어: \"" + state.selection.keyword + "\""));
      }
      body.appendChild(h("div", { class: "result-tools" },
        h("a", { class: "btn btn-ghost", href: "#/conditions" }, "조건 다시 고르기"),
        h("a", { class: "btn btn-ghost", href: "#/outside" }, "학교 밖 혜택 보기")));
      if (hasPlaceholder) {
        body.appendChild(h("p", { class: "notice notice-warn" },
          "현재 일부 항목은 구조를 보여주기 위한 예시(자리표시)이며 실제 정보가 아닙니다."));
      }

      if (groups.active.length) {
        body.appendChild(h("p", { class: "count" }, "마감일이 가까운 순 · " + groups.active.length + "개"));
        groups.active.forEach(function (item) { body.appendChild(renderCard(item)); });
      } else {
        body.appendChild(h("div", { class: "notice stack" },
          h("p", {}, h("strong", {}, "조건에 맞는 진행 중 항목이 없습니다.")),
          h("p", {}, "조건을 줄여서 다시 찾아보세요. \"선택 안 함\"으로 둔 조건은 거르지 않습니다."),
          h("a", { class: "btn btn-primary btn-block", href: "#/conditions" }, "조건 줄이기"),
          h("p", {}, "찾던 항목이 빠져 있다면 ", h("a", { href: "#/about" }, "오류 제보"), "로 알려 주세요.")));
      }

      [
        fold("조건상 해당되지 않을 수 있는 항목", groups.unlikely,
          "외국인 유학생은 신청할 수 없다고 표기된 항목입니다. 표기가 틀렸을 수 있으니 원문을 확인하세요."),
        fold("마감된 항목", groups.expired, "오늘 기준으로 신청 기간이 지난 항목입니다.")
      ].forEach(function (node) { if (node) body.appendChild(node); });
    }

    /* ---------- 항목 상세 ---------- */

    function listOrEmpty(tag, values, emptyText) {
      if (!Array.isArray(values) || values.length === 0) return h("p", { class: "hint" }, emptyText);
      return h(tag, { class: "detail-list" }, values.map(function (v) { return h("li", {}, v); }));
    }

    function targetText(values, suffix) {
      if (!Array.isArray(values) || values.length === 0) return "확인 필요";
      if (values.indexOf(ALL) !== -1) return ALL;
      return values.map(function (v) { return typeof v === "number" ? v + suffix : v; }).join(", ");
    }

    function renderItem(id) {
      const body = $("item-body");
      clear(body);
      const item = findItem(id);
      const back = h("a", { class: "back-link", href: "#/results" }, "‹ 결과 목록으로");
      if (!item) {
        body.appendChild(back);
        body.appendChild(h("h1", { id: "item-title", tabindex: "-1" }, "항목을 찾을 수 없습니다"));
        body.appendChild(h("p", {}, "주소가 바뀌었거나 삭제된 항목일 수 있습니다."));
        return;
      }
      const now = today();
      const status = deadlineStatus(item, now);
      const contact = item.contact || {};
      const checkedOk = parseDate(item.checked_date) !== null;

      body.appendChild(back);
      body.appendChild(h("div", { class: "card-top" },
        h("span", { class: "badge badge-category" }, item.category), ddayBadge(status),
        status.notStarted ? h("span", { class: "badge" }, "신청 시작 전") : null));
      body.appendChild(h("h1", { id: "item-title", tabindex: "-1" }, item.name,
        item.name_en ? h("span", { class: "en", lang: "en" }, item.name_en) : null));
      body.appendChild(h("p", { class: "possible-label" }, POSSIBLE_LABEL));

      if (item.status === UNVERIFIED_STATUS) {
        body.appendChild(h("p", { class: "notice notice-warn", role: "note" },
          "팀원이 아직 원문과 대조하지 않은 후보 항목입니다. 아래 공식 원문을 꼭 확인하세요"));
      }
      if (isStale(item.checked_date, now)) {
        body.appendChild(h("p", { class: "notice notice-warn", role: "note" },
          "정보 확인 후 30일이 지났습니다. 원문을 꼭 확인하세요"));
      } else if (!checkedOk) {
        body.appendChild(h("p", { class: "notice notice-warn", role: "note" },
          "확인 날짜가 기록되지 않은 항목입니다. 원문을 꼭 확인하세요"));
      }

      body.appendChild(h("h2", {}, "대상"));
      body.appendChild(h("p", {}, item.summary));
      if (item.note) body.appendChild(h("p", { class: "hint" }, "참고: " + item.note));
      body.appendChild(h("dl", { class: "info-list" },
        h("dt", {}, "단과대학"), h("dd", {}, targetText(item.colleges, "")),
        h("dt", {}, "학년·이수 학기"), h("dd", {}, targetText(item.years, "학년")),
        h("dt", {}, "외국인 유학생"), h("dd", {}, item.foreign_eligible || "원문 확인")));
      const extra = (item.extra_conditions || []).map(function (text) {
        return h("li", {}, h("span", { class: "badge" }, text));
      });
      if (extra.length) body.appendChild(h("ul", { class: "badge-list", "aria-label": "추가 조건" }, extra));

      body.appendChild(h("h2", {}, "신청 기간"));
      body.appendChild(h("p", {}, formatPeriod(item) + (status.type === "always" ? "" : " (" + status.label + ")")));

      body.appendChild(h("h2", {}, "필요 서류"));
      body.appendChild(listOrEmpty("ul", item.documents, "등록된 서류 정보가 없습니다. 원문을 확인하세요."));

      body.appendChild(h("h2", {}, "신청 순서"));
      body.appendChild(listOrEmpty("ol", item.steps, "등록된 신청 순서가 없습니다. 원문을 확인하세요."));

      body.appendChild(h("h2", {}, "막혔을 때 문의처"));
      body.appendChild(h("dl", { class: "info-list" },
        h("dt", {}, "담당 부서"), h("dd", {}, contact.department || "공개 자료로 확인되지 않음"),
        h("dt", {}, "연락 경로"), h("dd", {}, contact.route || "공개 자료로 확인되지 않음"),
        h("dt", {}, "근거 링크"),
        h("dd", {}, isHttpUrl(contact.source_url)
          ? h("a", { href: contact.source_url.trim(), target: "_blank", rel: "noopener noreferrer" }, "근거 자료 열기 (새 창)")
          : "근거 링크 미등록"),
        h("dt", {}, "확인 날짜"), h("dd", {}, parseDate(contact.checked_date) ? contact.checked_date : "기록 없음")));

      body.appendChild(h("h2", {}, "공식 원문"));
      body.appendChild(linkButton(item.official_url, "공식 원문 열기", "공식 원문 링크 미등록"));
      body.appendChild(h("p", { class: "hint", style: "margin-top:12px" },
        "항목 마지막 확인: " + (checkedOk ? item.checked_date : "기록 없음") +
        " · 확인한 사람: " + (item.checked_by || "기록 없음")));
    }

    /* ---------- 학교 밖 혜택 / 출처 ---------- */

    function renderOutside() {
      const box = $("outside-notices");
      clear(box);
      const flags = outsideNotices(state.selection);
      if (flags.dongdaemun) {
        box.appendChild(h("p", { class: "notice" }, "동대문구 혜택도 위 서비스에서 확인할 수 있습니다"));
      }
      box.appendChild(h("p", { class: "notice notice-warn" },
        "지자체 혜택은 대개 주민등록 주소를 기준으로 합니다. 자취 중이어도 전입신고를 하지 않았다면 대상이 아닐 수 있으니 혜택별 원문을 확인하세요."));
      if (flags.foreign) {
        box.appendChild(h("p", { class: "notice" }, "보조금24는 외국인등록번호가 있어야 이용할 수 있습니다."));
      }
      box.className = "stack";
    }

    function renderAbout() {
      $("about-updated").textContent = latestCheckedDate(window.FINDER_ITEMS || []) || "기록 없음"; // 팀이 확인한 항목 기준
      const autoBox = $("about-auto");
      if (autoBox) {
        const auto = window.FINDER_AUTO;
        autoBox.textContent = auto && auto.updated_at
          ? auto.updated_at + " (매일 0시 학사일정·장학 게시판 확인)"
          : "아직 실행 기록 없음";
      }
      const box = $("about-feedback");
      clear(box);
      const url = typeof FEEDBACK_URL === "string" ? FEEDBACK_URL : "#";
      box.appendChild(linkButton(url, "의견 남기기 (외부 설문)", "의견 남기기 — 설문 링크 준비 중"));
    }

    /* ---------- 화면 전환 ---------- */

    function route() {
      const parts = (location.hash || "#/").replace(/^#\/?/, "").split("/");
      let view = parts[0] || "home";
      if (VIEWS.indexOf(view) === -1) view = "home";

      if (view === "results") renderResults();
      if (view === "item") renderItem(decodeURIComponent(parts.slice(1).join("/")));
      if (view === "outside") renderOutside();
      if (view === "about") renderAbout();

      VIEWS.forEach(function (name) { $("view-" + name).hidden = name !== view; });
      Array.prototype.forEach.call(document.querySelectorAll("[data-nav]"), function (link) {
        if (link.getAttribute("data-nav") === view) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
      });

      if (!state.firstRender) {
        window.scrollTo(0, 0);
        const heading = $("view-" + view).querySelector("h1");
        if (heading) heading.focus({ preventScroll: true });
      }
      state.firstRender = false;
    }

    function init() {
      $("skip-link").addEventListener("click", function (event) {
        event.preventDefault(); // 주소의 # 경로를 건드리지 않고 본문으로 이동
        $("main").focus();
      });
      $("conditions-form").addEventListener("submit", function (event) {
        event.preventDefault();
        state.selection = readForm();
        if (location.hash === "#/results") route(); else location.hash = "#/results";
      });
      $("conditions-form").addEventListener("reset", function () {
        state.selection = emptySelection();
      });
      window.addEventListener("hashchange", route);
      $("f-search").addEventListener("input", function (event) {
        state.selection.keyword = event.target.value;
        renderResults();
      });
      $("f-search-form").addEventListener("submit", function (event) { event.preventDefault(); });

      if (Array.isArray(window.FINDER_ITEMS) && Array.isArray(window.FINDER_COLLEGES)) {
        state.items = applyAuto(window.FINDER_ITEMS, window.FINDER_AUTO);
        state.colleges = window.FINDER_COLLEGES;
      } else {
        const box = $("load-error");
        box.textContent = "데이터를 불러오지 못했습니다. data/items.js 또는 data/colleges.js에 쉼표·따옴표 같은 문법 오류가 없는지 확인해 주세요.";
        box.hidden = false;
      }
      buildForm();
      route();
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
  })();
}
