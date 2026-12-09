/* ============================================================================
 * StudyTok v2: True 9:16 YouTube Shorts Player ("짧은주녘" Style)
 * - Shows 1 cut at a time (auto-advances every 2.4s or tap anywhere to skip cut)
 * - Zero clutter, zero comments overlay, pure 15-second dopamine storytelling
 * ============================================================================ */
(function (W) {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function richText(s) {
    return esc(s)
      .replace(/==(.+?)==/g, '<mark class="yt-hl">$1</mark>')
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  }

  var RENDERERS = {
    vs_battle: function (d) {
      var L = (d && d.left) || {}, R = (d && d.right) || {};
      return (
        '<div class="stv2-vs">' +
          '<div class="stv2-vs-card"><div class="stv2-vs-name">' + esc(L.name) + '</div><div class="stv2-vs-stat">' + esc(L.stat) + '</div><div class="stv2-vs-sub">' + esc(L.sub) + "</div></div>" +
          '<div class="stv2-vs-badge">VS</div>' +
          '<div class="stv2-vs-card stv2-vs-r"><div class="stv2-vs-name">' + esc(R.name) + '</div><div class="stv2-vs-stat">' + esc(R.stat) + '</div><div class="stv2-vs-sub">' + esc(R.sub) + "</div></div>" +
        "</div>" +
        (d && d.winner ? '<div class="stv2-vs-win">' + richText(d.winner) + "</div>" : "")
      );
    },
    dm_chat: function (d) {
      var msgs = Array.isArray(d && d.msgs) ? d.msgs : [];
      return '<div class="stv2-chat">' + msgs.map(function (m) {
        return '<div class="stv2-msg stv2-msg-' + (m.side === "R" ? "r" : "l") + '"><span class="stv2-msg-who">' + esc(m.who) + '</span><div class="stv2-msg-bub">' + richText(m.text) + "</div></div>";
      }).join("") + "</div>";
    },
    payoff_chart: function (d) {
      var lines = Array.isArray(d && d.lines) ? d.lines : [];
      var allX = [], allY = [];
      lines.forEach(function (ln) {
        (ln.pts || []).forEach(function (p) { if (Array.isArray(p) && p.length >= 2) { allX.push(+p[0] || 0); allY.push(+p[1] || 0); } });
      });
      var minX = allX.length ? Math.min.apply(null, allX) : 0, maxX = allX.length ? Math.max.apply(null, allX) : 10;
      var minY = allY.length ? Math.min.apply(null, allY) : -10, maxY = allY.length ? Math.max.apply(null, allY) : 10;
      if (minX === maxX) maxX = minX + 1;
      if (minY === maxY) maxY = minY + 1;
      var W_SVG = 300, H_SVG = 155, PAD = 24;
      var sx = function (x) { return PAD + ((x - minX) / (maxX - minX)) * (W_SVG - PAD * 2); };
      var sy = function (y) { return H_SVG - PAD - ((y - minY) / (maxY - minY)) * (H_SVG - PAD * 2); };
      var y0 = minY <= 0 && maxY >= 0 ? sy(0) : H_SVG - PAD;
      var colors = { accent: "var(--yt-accent,#2563EB)", bad: "#EF4444", ink: "#111827" };
      var paths = lines.map(function (ln) {
        var pts = (ln.pts || []).map(function (p) { return sx(+p[0] || 0).toFixed(1) + "," + sy(+p[1] || 0).toFixed(1); }).join(" ");
        return '<polyline fill="none" stroke="' + (colors[ln.color] || colors.accent) + '" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="' + pts + '"/>';
      }).join("");
      var legend = lines.map(function (ln) {
        return '<span class="stv2-leg"><i style="background:' + (colors[ln.color] || colors.accent) + '"></i>' + esc(ln.name) + "</span>";
      }).join("");
      return '<div class="stv2-chart"><svg viewBox="0 0 ' + W_SVG + " " + H_SVG + '" class="stv2-chart-svg"><line x1="' + PAD + '" y1="' + y0.toFixed(1) + '" x2="' + (W_SVG - PAD) + '" y2="' + y0.toFixed(1) + '" stroke="#CBD5E1" stroke-dasharray="4 3"/><line x1="' + PAD + '" y1="' + PAD + '" x2="' + PAD + '" y2="' + (H_SVG - PAD) + '" stroke="#94A3B8" stroke-width="1.5"/>' + paths + "</svg><div class=\"stv2-chart-foot\">" + legend + "</div>" + (d && d.callout ? '<div class="stv2-callout">' + richText(d.callout) + "</div>" : "") + "</div>";
    },
    metric_bar: function (d) {
      var bars = Array.isArray(d && d.bars) ? d.bars : [];
      var maxV = Math.max.apply(null, [1].concat(bars.map(function (b) { return Math.abs(+b.val || 0); })));
      return '<div class="stv2-bars">' + bars.map(function (b) {
        var pct = Math.max(8, Math.round((Math.abs(+b.val || 0) / maxV) * 100));
        return '<div class="stv2-bar-row"><div class="stv2-bar-head"><span>' + esc(b.label) + "</span><b>" + esc(b.val) + esc(b.unit || "") + '</b></div><div class="stv2-bar-track"><div class="stv2-bar-fill' + (b.hi ? " is-hi" : "") + '" style="width:' + pct + '%"></div></div></div>';
      }).join("") + "</div>";
    },
    timeline_flow: function (d) {
      var steps = Array.isArray(d && d.steps) ? d.steps : [];
      return '<div class="stv2-flow">' + steps.map(function (s, idx) {
        return '<div class="stv2-step"><span class="stv2-step-badge">' + esc(s.badge || String(idx + 1)) + '</span><div class="stv2-step-body"><b>' + richText(s.title) + "</b>" + (s.sub ? "<p>" + richText(s.sub) + "</p>" : "") + "</div></div>";
      }).join("") + "</div>";
    },
    formula_xray: function (d) {
      var parts = Array.isArray(d && d.parts) ? d.parts : [];
      return '<div class="stv2-xray"><div class="stv2-xray-eq">' + esc((d && d.formula) || "").replace(/\$/g, "") + '</div><div class="stv2-xray-grid">' + parts.map(function (p) {
        return '<div class="stv2-xray-item"><span class="stv2-xray-sym">' + esc(p.sym) + '</span><span>' + richText(p.mean) + "</span></div>";
      }).join("") + "</div></div>";
    },
    trap_alert: function (d) {
      return '<div class="stv2-trap"><div class="stv2-trap-box is-bad"><span>흔한 오답 함정</span><p>' + richText(d && d.wrong) + '</p></div><div class="stv2-trap-box is-ok"><span>진짜 정답</span><p>' + richText(d && d.right) + "</p></div>" + (d && d.tip ? '<div class="stv2-trap-tip">1초 컷: ' + richText(d.tip) + "</div>" : "") + "</div>";
    },
    zoom_number: function (d) {
      return '<div class="stv2-zoom"><div class="stv2-zoom-label">' + esc(d && d.label) + '</div><div class="stv2-zoom-big">' + esc(d && d.big) + '</div><div class="stv2-zoom-sub">' + richText(d && d.sub) + "</div></div>";
    },
  };

  function renderVisualHTML(visual) {
    if (!visual || !visual.type || !RENDERERS[visual.type]) return "";
    return '<div class="yt-vis-wrap">' + RENDERERS[visual.type](visual.data || {}) + "</div>";
  }

  var ROLE_LABEL = { hook: "1. 실화냐?", story: "2. 상황 비유", twist: "3. 전공 정체", trap: "4. 시험 함정" };

  function renderDopamineShort(sh, pageNum, onSourceClick) {
    var look = (sh.visual && sh.visual.look) || {};
    var scenes = Array.isArray(sh.scenes) && sh.scenes.length ? sh.scenes : [
      { role: "hook", big: sh.title, sub: sh.hook },
      { role: "twist", big: "핵심 원리", sub: sh.keep || "" },
    ];
    var el = document.createElement("article");
    el.className = "yt-short";
    el.dataset.page = String(pageNum);
    el.style.setProperty("--yt-bg", look.bg || "#0B0D12");
    el.style.setProperty("--yt-accent", look.accent || "#EF4444");

    el.innerHTML =
      '<header class="yt-top">' +
        '<div class="yt-meta-row"><span>p.' + pageNum + " · 탭하면 다음 컷</span>" + (sh.tag ? '<span class="yt-tag">' + esc(sh.tag) + "</span>" : "") + "</div>" +
        '<p class="yt-hook">' + richText(sh.hook) + "</p>" +
        '<h3 class="yt-title">' + esc(sh.title) + "</h3>" +
      "</header>" +
      '<div class="yt-stage"></div>' +
      '<footer class="yt-bottom">' +
        '<div class="yt-sub-box"><p class="yt-sub"></p></div>' +
        '<div class="yt-actions">' +
          '<button type="button" class="yt-pill-btn yt-src-btn">원문 p.' + pageNum + "</button>" +
          '<div class="yt-dots">' + scenes.map(function (_, i) { return '<span class="yt-dot" data-i="' + i + '"></span>'; }).join("") + "</div>" +
          '<button type="button" class="yt-pill-btn yt-play-btn">자동재생 ON</button>' +
        "</div>" +
        '<div class="yt-progress"><div class="yt-progress-fill" style="width:25%"></div></div>' +
      "</footer>";

    var stage = el.querySelector(".yt-stage");
    var subEl = el.querySelector(".yt-sub");
    var dots = el.querySelectorAll(".yt-dot");
    var prog = el.querySelector(".yt-progress-fill");
    var playBtn = el.querySelector(".yt-play-btn");
    var srcBtn = el.querySelector(".yt-src-btn");

    var cur = 0;
    var playing = true;
    var timer = null;

    function showCut(idx) {
      cur = ((idx % scenes.length) + scenes.length) % scenes.length;
      var sc = scenes[cur];
      // Cut 2 (twist) or Cut 1 (story) showcases the visual card; other cuts show huge punchy kinetic text
      var showVis = (cur === 2 || (scenes.length <= 2 && cur === 1)) && sh.visual && RENDERERS[sh.visual.type];
      if (showVis) {
        stage.innerHTML = renderVisualHTML(sh.visual);
      } else {
        stage.innerHTML =
          '<div class="yt-cut-big">' +
            '<span class="yt-cut-role">' + esc(ROLE_LABEL[sc.role] || "핵심") + "</span>" +
            '<div class="yt-cut-word">' + esc(sc.big || sh.title) + "</div>" +
          "</div>";
      }
      subEl.innerHTML = richText(sc.sub || sh.keep || "");
      dots.forEach(function (d, i) { d.classList.toggle("is-on", i === cur); });
      prog.style.width = Math.round(((cur + 1) / scenes.length) * 100) + "%";
    }

    function restartTimer() {
      clearInterval(timer);
      if (!playing) return;
      timer = setInterval(function () {
        if (document.body.contains(el)) showCut(cur + 1);
      }, 2400);
    }

    el.addEventListener("click", function (e) {
      if (e.target.closest("button")) return;
      showCut(cur + 1);
      restartTimer();
    });

    playBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      playing = !playing;
      playBtn.textContent = playing ? "자동재생 ON" : "일시정지";
      restartTimer();
    });

    srcBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (typeof onSourceClick === "function") onSourceClick({ page: pageNum, quote: sh.sourceQuote || "" });
    });

    showCut(0);
    restartTimer();
    return el;
  }

  /* ---------- Browser 1-Page Client ---------- */
  async function hashArrayBuffer(buf) {
    var digest = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(digest)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("").slice(0, 32);
  }

  function createPageClient(opts) {
    var pdfHash = opts.pdfHash, title = opts.title || "", endpoint = opts.endpoint || "/api/shorts/page";
    var batchSize = Math.max(1, Math.min(5, opts.batchSize || 5));
    var cache = new Map(), inflight = new Map();

    async function fetchBatch(pageSlices) {
      var res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pdfHash: pdfHash, title: title, pages: pageSlices }),
      });
      if (!res.ok) {
        var err = await res.json().catch(function () { return {}; });
        throw new Error(err.message || "쇼츠 생성 실패 (" + res.status + ")");
      }
      var data = await res.json();
      (data.pages || []).forEach(function (p) { cache.set(p.page, p); });
      return data;
    }

    async function loadWindow(startPage, getPageSliceFn, totalPages) {
      var toFetch = [];
      for (var p = startPage; p < startPage + batchSize && p <= totalPages; p++) {
        if (!cache.has(p) && !inflight.has(p)) toFetch.push(p);
      }
      if (!toFetch.length) return { fromMemory: true, pages: [] };
      var slices = await Promise.all(toFetch.map(function (p) { return getPageSliceFn(p); }));
      var promise = fetchBatch(slices).finally(function () { toFetch.forEach(function (p) { inflight.delete(p); }); });
      toFetch.forEach(function (p) { inflight.set(p, promise); });
      return promise;
    }

    return {
      getPage: function (p) { return cache.get(p) || null; },
      loadWindow: loadWindow,
      prefetchNext: function (currentPage, getPageSliceFn, totalPages) {
        var nextStart = currentPage + 1;
        if (nextStart <= totalPages && !cache.has(nextStart) && !inflight.has(nextStart)) {
          loadWindow(nextStart, getPageSliceFn, totalPages).catch(function () {});
        }
      },
    };
  }

  W.StudyTokV2 = {
    renderDopamineShort: renderDopamineShort,
    hashArrayBuffer: hashArrayBuffer,
    createPageClient: createPageClient,
  };
})(window);
