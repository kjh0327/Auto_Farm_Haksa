/*
 * 언어 선택(한국어 · English · 中文)
 *
 * - 화면은 한국어로 그려지고, 이 파일이 화면에 나온 글자를 번역표(i18n/dict.js)대로 바꾼다.
 *   app.js가 화면을 다시 그릴 때마다(MutationObserver) 새로 나온 글자도 바꾼다.
 * - 번역표에 없는 글(자동 수집된 새 공지 제목 등)은 한국어 그대로 둔다.
 * - 고른 언어는 주소의 ?lang=en 과 이 브라우저에만 기억한다(서버로 보내지 않음).
 */
(function () {
  "use strict";

  var LANGS = [
    { code: "ko", label: "한국어", html: "ko" },
    { code: "en", label: "English", html: "en" },
    { code: "zh", label: "中文", html: "zh-Hans" }
  ];
  var DICT = window.I18N_DICT || {};

  function pickLang() {
    var m = /[?&]lang=(ko|en|zh)\b/.exec(location.search);
    if (m) return m[1];
    try {
      var saved = localStorage.getItem("finder-lang");
      if (saved === "en" || saved === "zh" || saved === "ko") return saved;
    } catch (e) { /* 저장소를 못 쓰는 브라우저 */ }
    return "ko";
  }

  var lang = pickLang();
  var idx = lang === "en" ? 0 : 1;

  function word(ko) {
    var hit = DICT[ko];
    return hit ? hit[idx] : null;
  }

  /* 번역표에 통째로 없는 글은 아래 꼴을 보고 나눠서 번역한다. */
  var RULES = [
    [/^신청 기간: (.+)$/, function (m) { return L("Application period: ", "申请期限：") + tr(m[1]); }],
    [/^마감일: (.+)$/, function (m) { return L("Deadline: ", "截止日期：") + m[1]; }],
    [/^마감일이 가까운 순 · (\d+)개$/, function (m) { return L("Closest deadline first · " + m[1] + " items", "按截止日期排序 · " + m[1] + "项"); }],
    [/^(.+) \((\d+)개\)$/, function (m) { return tr(m[1]) + L(" (" + m[2] + ")", "（" + m[2] + "项）"); }],
    [/^검색어: "(.*)"$/, function (m) { return L('Search: "', "搜索词：“") + m[1] + L('"', "”"); }],
    [/^참고: (.+)$/, function (m) { return L("Note: ", "参考：") + tr(m[1]); }],
    [/^(단과대학|학년·학기|구분|분야): (.*)$/, function (m) { return tr(m[1]) + L(": ", "：") + tr(m[2]); }],
    [/^항목 마지막 확인: (.+) · 확인한 사람: (.+)$/, function (m) {
      return L("Last checked: ", "最后确认：") + tr(m[1]) + L(" · Checked by: ", " · 确认人：") + tr(m[2]);
    }],
    [/^(\d{4}-\d{2}-\d{2}) 까지$/, function (m) { return L("until " + m[1], "截至 " + m[1]); }],
    [/^(\d{4}-\d{2}-\d{2}) 부터 \(마감일 확인 필요\)$/, function (m) { return L("from " + m[1] + " (deadline to be checked)", "自 " + m[1] + " 起（截止日期待确认）"); }],
    [/^(\d+)학년$/, function (m) { return L("Year " + m[1], m[1] + "年级"); }],
    [/^(.+) \(매일 0시 학사일정·장학 게시판 확인\)$/, function (m) {
      return m[1] + L(" KST (checked daily at midnight)", "（韩国时间，每天0点自动检查）");
    }],
    [/^장학 게시판 새 공지\((.*)\)\. 대상·조건은 원문에서 확인$/, function (m) {
      m[1] = boardCategory(m[1]);
      return L("New notice on the scholarship board (" + m[1] + "). Check eligibility in the original (Korean)",
        "奖学金公告板新公告（" + m[1] + "）。申请对象和条件请查看原文（韩文）");
    }],
    [/^(.+) 공지 게시판 새 글\. 대상·조건은 원문에서 확인$/, function (m) {
      return L("New post on the " + tr(m[1]) + " notice board. Check eligibility in the original (Korean)",
        tr(m[1]) + "公告板新帖子。申请对象和条件请查看原文（韩文）");
    }],
    [/^(.+) 공지 게시판에 올라온 글\. 대상·조건은 원문에서 확인$/, function (m) {
      return L("Posted on the notice boards of " + tr(m[1]) + ". Check eligibility in the original (Korean)",
        "发布于" + tr(m[1]) + "的公告板。申请对象和条件请查看原文（韩文）");
    }],
    [/^(.+) 공지 원문과 첨부 파일에서 신청 방법 확인$/, function (m) {
      return L("Check how to apply in the " + tr(m[1]) + " notice and attachments", "请在" + tr(m[1]) + "公告原文及附件中确认申请方法");
    }],
    [/^(.+) 행정실\(원문 확인\)$/, function (m) { return L(tr(m[1]) + " office (see the original)", tr(m[1]) + "行政室（请查看原文）"); }],
    [/^매일 0시 (.+?)에서 자동으로 가져온 (?:공지|글)\. 게시일 (\S+?)\. (기간은 제목에서 읽음|신청 기간은 원문 확인)$/, function (m) {
      var where = m[1] === "장학 게시판" ? L("the scholarship board", "奖学金公告板") : tr(m[1].replace(/ 공지 게시판$/, "")) + L(" notice board", "公告板");
      var tail = m[3] === "기간은 제목에서 읽음"
        ? L("Dates were read from the title.", "期限取自标题。")
        : L("Check the application period in the original.", "申请期限请查看原文。");
      return L("Collected automatically from " + where + " at midnight. Posted " + m[2] + ". " + tail,
        "每天0点从" + where + "自动收集。发布日期 " + m[2] + "。" + tail);
    }],
    [/^(.+) · 기간은 학사일정에서 자동으로 고침\((.+)\)$/, function (m) {
      return tr(m[1]) + L(" · Dates updated from the academic calendar (" + m[2] + ")", " · 期限已根据学务日程自动更新（" + m[2] + "）");
    }]
  ];

  /* 장학 게시판 분류(예: 공통_교내장학)를 풀어 쓴다. */
  var CAMPUS = { "공통": ["All campuses", "全校区"], "서울": ["Seoul", "首尔校区"], "국제": ["Global campus", "国际校区"] };
  var KIND = {
    "교내장학": ["on-campus scholarship", "校内奖学金"], "교외장학": ["outside scholarship", "校外奖学金"],
    "국가장학": ["national scholarship", "国家奖学金"], "국가근로": ["national work-study", "国家勤工助学"],
    "기타": ["other", "其他"], "분류 없음": ["uncategorized", "未分类"]
  };
  function boardCategory(code) {
    var parts = code.split("_");
    var c = CAMPUS[parts[0]], k = KIND[parts[parts.length - 1]];
    if (parts.length === 2 && c && k) return c[idx] + L(" · ", "·") + k[idx];
    return k ? k[idx] : code;
  }

  function L(en, zh) { return lang === "en" ? en : zh; }

  /* 쉼표로 이어진 목록(단과대 여러 개, 학년 여러 개)은 하나씩 번역한다. */
  function trList(text) {
    if (text.indexOf(", ") === -1) return null;
    var parts = text.split(", ");
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var t = tr(parts[i]);
      if (t === parts[i] && /[가-힣]/.test(t)) return null;
      out.push(t);
    }
    return out.join(lang === "en" ? ", " : "、");
  }

  function tr(text) {
    var w = word(text);
    if (w !== null) return w;
    for (var i = 0; i < RULES.length; i++) {
      var m = RULES[i][0].exec(text);
      if (m) return RULES[i][1](m);
    }
    var list = trList(text);
    return list !== null ? list : text;
  }

  function translateText(node) {
    var raw = node.nodeValue;
    if (!raw || !/[가-힣]/.test(raw)) return;
    var core = raw.trim();
    var out = tr(core);
    if (out !== core) node.nodeValue = raw.replace(core, out);
  }

  var ATTRS = ["placeholder", "aria-label", "title"];

  function translateTree(root) {
    if (root.nodeType === 3) { translateText(root); return; }
    if (root.nodeType !== 1) return;
    if (root.id === "lang-switch") return;
    ATTRS.forEach(function (a) {
      var v = root.getAttribute && root.getAttribute(a);
      if (v && /[가-힣]/.test(v)) {
        var t = tr(v.trim());
        if (t !== v.trim()) root.setAttribute(a, t);
      }
    });
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, null);
    var n = walker.nextNode();
    while (n) {
      if (n.nodeType === 3) translateText(n);
      else if (n.id !== "lang-switch") {
        ATTRS.forEach(function (a) {
          var v = n.getAttribute(a);
          if (v && /[가-힣]/.test(v)) {
            var t = tr(v.trim());
            if (t !== v.trim()) n.setAttribute(a, t);
          }
        });
      }
      n = walker.nextNode();
    }
  }

  function addSwitcher() {
    var wrap = document.querySelector(".site-header .wrap");
    if (!wrap || document.getElementById("lang-switch")) return;
    var box = document.createElement("div");
    box.id = "lang-switch";
    box.className = "lang-switch";
    var label = document.createElement("label");
    label.className = "visually-hidden";
    label.htmlFor = "lang-select";
    label.textContent = "Language / 언어 / 语言";
    var sel = document.createElement("select");
    sel.id = "lang-select";
    LANGS.forEach(function (l) {
      var o = document.createElement("option");
      o.value = l.code;
      o.textContent = l.label;
      o.lang = l.html;
      if (l.code === lang) o.selected = true;
      sel.appendChild(o);
    });
    sel.addEventListener("change", function () {
      try { localStorage.setItem("finder-lang", sel.value); } catch (e) { /* 무시 */ }
      var url = new URL(location.href);
      if (sel.value === "ko") url.searchParams.delete("lang");
      else url.searchParams.set("lang", sel.value);
      location.replace(url.toString()); // 같은 화면(#주소)을 새 언어로 다시 연다
    });
    box.appendChild(label);
    box.appendChild(sel);
    wrap.appendChild(box);
  }

  function start() {
    addSwitcher();
    if (lang === "ko") return;
    // 브라우저 자동 번역 팝업이 끼어들지 않게 한다(이미 번역된 화면)
    document.documentElement.setAttribute("translate", "no");
    document.documentElement.lang = LANGS.filter(function (l) { return l.code === lang; })[0].html;
    document.title = tr(document.title);
    translateTree(document.body);
    new MutationObserver(function (records) {
      records.forEach(function (r) {
        if (r.type === "characterData") translateText(r.target);
        r.addedNodes && Array.prototype.forEach.call(r.addedNodes, translateTree);
      });
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  window.FinderI18n = { lang: lang, tr: tr };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
