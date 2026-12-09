/* ============================================================================
 * StudyTok v2: 8-Type Interactive Shorts Visual Renderer + 1-Page Neon Client
 * - Clean Shorts UI (no distracting comments overlay).
 * - Zero raw LLM SVG: renders crisp, animated Shorts visuals from compact JSON.
 * - Includes StudyTokV2.createPageClient: SHA-256 PDF hash + 5-page mini-batch + prefetch.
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
      .replace(/==(.+?)==/g, '<mark class="stv2-hl">$1</mark>')
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  }

  var RENDERERS = {
    vs_battle: function (d) {
      var L = (d && d.left) || {}, R = (d && d.right) || {};
      return (
        '<div class="stv2-vs">' +
          '<div class="stv2-vs-card stv2-vs-l">' +
            '<div class="stv2-vs-name">' + esc(L.name) + "</div>" +
            '<div class="stv2-vs-stat">' + esc(L.stat) + "</div>" +
            '<div class="stv2-vs-sub">' + esc(L.sub) + "</div>" +
          "</div>" +
          '<div class="stv2-vs-badge">VS</div>' +
          '<div class="stv2-vs-card stv2-vs-r">' +
            '<div class="stv2-vs-name">' + esc(R.name) + "</div>" +
            '<div class="stv2-vs-stat">' + esc(R.stat) + "</div>" +
            '<div class="stv2-vs-sub">' + esc(R.sub) + "</div>" +
          "</div>" +
        "</div>" +
        (d && d.winner ? '<div class="stv2-vs-win">' + richText(d.winner) + "</div>" : "")
      );
    },

    dm_chat: function (d) {
      var msgs = Array.isArray(d && d.msgs) ? d.msgs : [];
      return (
        '<div class="stv2-chat">' +
        msgs
          .map(function (m, idx) {
            var side = m.side === "R" ? "r" : "l";
            return (
              '<div class="stv2-msg stv2-msg-' + side + '" style="--st-i:' + idx + '">' +
                '<span class="stv2-msg-who">' + esc(m.who) + "</span>" +
                '<div class="stv2-msg-bub">' + richText(m.text) + "</div>" +
              "</div>"
            );
          })
          .join("") +
        "</div>"
      );
    },

    payoff_chart: function (d) {
      var lines = Array.isArray(d && d.lines) ? d.lines : [];
      var allX = [], allY = [];
      lines.forEach(function (ln) {
        (ln.pts || []).forEach(function (p) {
          if (Array.isArray(p) && p.length >= 2) {
            allX.push(Number(p[0]) || 0);
            allY.push(Number(p[1]) || 0);
          }
        });
      });
      var minX = allX.length ? Math.min.apply(null, allX) : 0;
      var maxX = allX.length ? Math.max.apply(null, allX) : 10;
      var minY = allY.length ? Math.min.apply(null, allY) : -10;
      var maxY = allY.length ? Math.max.apply(null, allY) : 10;
      if (minX === maxX) maxX = minX + 1;
      if (minY === maxY) maxY = minY + 1;

      var W_SVG = 320, H_SVG = 180, PAD = 28;
      var sx = function (x) { return PAD + ((x - minX) / (maxX - minX)) * (W_SVG - PAD * 2); };
      var sy = function (y) { return H_SVG - PAD - ((y - minY) / (maxY - minY)) * (H_SVG - PAD * 2); };
      var y0 = minY <= 0 && maxY >= 0 ? sy(0) : H_SVG - PAD;

      var colors = { accent: "var(--stv2-accent,#2563EB)", bad: "#EF4444", ink: "#111827" };
      var paths = lines
        .map(function (ln) {
          var pts = (ln.pts || [])
            .map(function (p) { return sx(Number(p[0]) || 0).toFixed(1) + "," + sy(Number(p[1]) || 0).toFixed(1); })
            .join(" ");
          var col = colors[ln.color] || colors.accent;
          return '<polyline fill="none" stroke="' + col + '" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="' + pts + '"/>';
        })
        .join("");

      var legend = lines
        .map(function (ln) {
          var col = colors[ln.color] || colors.accent;
          return '<span class="stv2-leg"><i style="background:' + col + '"></i>' + esc(ln.name) + "</span>";
        })
        .join("");

      return (
        '<div class="stv2-chart">' +
          '<svg viewBox="0 0 ' + W_SVG + " " + H_SVG + '" class="stv2-chart-svg">' +
            '<line x1="' + PAD + '" y1="' + y0.toFixed(1) + '" x2="' + (W_SVG - PAD) + '" y2="' + y0.toFixed(1) + '" stroke="#CBD5E1" stroke-dasharray="4 3"/>' +
            '<line x1="' + PAD + '" y1="' + PAD + '" x2="' + PAD + '" y2="' + (H_SVG - PAD) + '" stroke="#94A3B8" stroke-width="1.5"/>' +
            paths +
            '<text x="' + (W_SVG - PAD) + '" y="' + (H_SVG - 6) + '" text-anchor="end" font-size="11" fill="#64748B">' + esc(d && d.xLabel) + "</text>" +
            '<text x="' + PAD + '" y="16" font-size="11" fill="#64748B">' + esc(d && d.yLabel) + "</text>" +
          "</svg>" +
          '<div class="stv2-chart-foot">' + legend + "</div>" +
          (d && d.callout ? '<div class="stv2-callout">' + richText(d.callout) + "</div>" : "") +
        "</div>"
      );
    },

    metric_bar: function (d) {
      var bars = Array.isArray(d && d.bars) ? d.bars : [];
      var maxV = Math.max.apply(null, [1].concat(bars.map(function (b) { return Math.abs(Number(b.val) || 0); })));
      return (
        '<div class="stv2-bars">' +
        bars
          .map(function (b, idx) {
            var pct = Math.max(8, Math.round((Math.abs(Number(b.val) || 0) / maxV) * 100));
            return (
              '<div class="stv2-bar-row" style="--st-i:' + idx + '">' +
                '<div class="stv2-bar-head"><span>' + esc(b.label) + "</span><b>" + esc(b.val) + esc(b.unit || "") + "</b></div>" +
                '<div class="stv2-bar-track"><div class="stv2-bar-fill' + (b.hi ? " is-hi" : "") + '" style="width:' + pct + '%"></div></div>' +
              "</div>"
            );
          })
          .join("") +
        "</div>"
      );
    },

    timeline_flow: function (d) {
      var steps = Array.isArray(d && d.steps) ? d.steps : [];
      return (
        '<div class="stv2-flow">' +
        steps
          .map(function (s, idx) {
            return (
              '<div class="stv2-step" style="--st-i:' + idx + '">' +
                '<span class="stv2-step-badge">' + esc(s.badge || String(idx + 1)) + "</span>" +
                '<div class="stv2-step-body"><b>' + richText(s.title) + "</b>" + (s.sub ? "<p>" + richText(s.sub) + "</p>" : "") + "</div>" +
              "</div>"
            );
          })
          .join("") +
        "</div>"
      );
    },

    formula_xray: function (d) {
      var parts = Array.isArray(d && d.parts) ? d.parts : [];
      return (
        '<div class="stv2-xray">' +
          '<div class="stv2-xray-eq">' + esc((d && d.formula) || "").replace(/\$/g, "") + "</div>" +
          '<div class="stv2-xray-grid">' +
          parts
            .map(function (p) {
              return '<div class="stv2-xray-item"><span class="stv2-xray-sym">' + esc(p.sym) + '</span><span class="stv2-xray-mean">' + richText(p.mean) + "</span></div>";
            })
            .join("") +
          "</div>" +
        "</div>"
      );
    },

    trap_alert: function (d) {
      return (
        '<div class="stv2-trap">' +
          '<div class="stv2-trap-box is-bad"><span>흔한 오답 함정</span><p>' + richText(d && d.wrong) + "</p></div>" +
          '<div class="stv2-trap-box is-ok"><span>진짜 정답</span><p>' + richText(d && d.right) + "</p></div>" +
          (d && d.tip ? '<div class="stv2-trap-tip">1초 구분: ' + richText(d.tip) + "</div>" : "") +
        "</div>"
      );
    },

    zoom_number: function (d) {
      return (
        '<div class="stv2-zoom">' +
          '<div class="stv2-zoom-label">' + esc(d && d.label) + "</div>" +
          '<div class="stv2-zoom-big">' + esc(d && d.big) + "</div>" +
          '<div class="stv2-zoom-sub">' + richText(d && d.sub) + "</div>" +
        "</div>"
      );
    },
  };

  function renderVisual(visual) {
    if (!visual || !visual.type) return "";
    var fn = RENDERERS[visual.type];
    if (!fn) return "";
    var accent = (visual.look && visual.look.accent) || "#2563EB";
    return '<div class="stv2-vis" style="--stv2-accent:' + esc(accent) + '">' + fn(visual.data || {}) + "</div>";
  }

  /* ---------- Render Clean 3-Beat Dopamine Short Card (No Comments Clutter) ---------- */
  function renderDopamineShort(sh, pageNum, onSourceClick) {
    var look = (sh.visual && sh.visual.look) || {};
    var el = document.createElement("article");
    el.className = "stv2-card" + (sh.calm ? " is-calm" : "");
    el.dataset.page = String(pageNum);
    el.style.setProperty("--stv2-bg", look.bg || "#111318");
    el.style.setProperty("--stv2-title", look.title || "#FFE14D");
    el.style.setProperty("--stv2-hook", look.hook || "#FFFFFF");
    el.style.setProperty("--stv2-panel", look.panel || "#FFFFFF");
    el.style.setProperty("--stv2-accent", look.accent || "#2563EB");

    var beats = Array.isArray(sh.beats) ? sh.beats : [];
    var beatsHTML = beats
      .map(function (b, idx) {
        return '<p class="stv2-beat stv2-beat-' + esc(b.role || "setup") + '" style="--st-i:' + idx + '">' + richText(b.text) + "</p>";
      })
      .join("");

    var anaHTML = sh.analogy && sh.analogy.scene
      ? '<div class="stv2-ana"><span class="stv2-ana-k">20대 비유</span><p>' + richText(sh.analogy.scene) + "</p>" +
        (sh.analogy.limit ? "<small>여기까진 달라요: " + richText(sh.analogy.limit) + "</small>" : "") + "</div>"
      : "";

    el.innerHTML =
      '<header class="stv2-top">' +
        '<div class="stv2-meta"><span>p.' + pageNum + "</span>" + (sh.tag ? '<span class="stv2-tag">' + esc(sh.tag) + "</span>" : "") + "</div>" +
        '<p class="stv2-hook">' + richText(sh.hook) + "</p>" +
        '<h3 class="stv2-title">' + esc(sh.title) + "</h3>" +
      "</header>" +
      '<div class="stv2-body">' +
        renderVisual(sh.visual) +
        '<div class="stv2-beats">' + beatsHTML + "</div>" +
        anaHTML +
        '<div class="stv2-keep"><span>기억할 것</span><b>' + richText(sh.keep) + "</b></div>" +
      "</div>" +
      '<footer class="stv2-foot">' +
        '<button type="button" class="stv2-src-btn">원문 p.' + pageNum + " 형광펜 보기</button>" +
      "</footer>";

    var btn = el.querySelector(".stv2-src-btn");
    if (btn && typeof onSourceClick === "function") {
      btn.addEventListener("click", function () {
        onSourceClick({ page: pageNum, quote: sh.sourceQuote || "" });
      });
    }
    return el;
  }

  /* ---------- Browser 1-Page Client (SHA-256 + 5-Page Mini-Batch + Prefetch) ---------- */
  async function hashArrayBuffer(buf) {
    var digest = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(digest))
      .map(function (b) { return b.toString(16).padStart(2, "0"); })
      .join("")
      .slice(0, 32);
  }

  function createPageClient(opts) {
    var pdfHash = opts.pdfHash;
    var title = opts.title || "";
    var endpoint = opts.endpoint || "/api/shorts/page";
    var batchSize = Math.max(1, Math.min(5, opts.batchSize || 5));
    var cache = new Map();
    var inflight = new Map();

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
        if (!cache.has(p) && !inflight.has(p)) {
          toFetch.push(p);
        }
      }
      if (!toFetch.length) return { fromMemory: true, pages: [] };

      var slices = await Promise.all(toFetch.map(function (p) { return getPageSliceFn(p); }));
      var promise = fetchBatch(slices).finally(function () {
        toFetch.forEach(function (p) { inflight.delete(p); });
      });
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
    renderVisual: renderVisual,
    renderDopamineShort: renderDopamineShort,
    hashArrayBuffer: hashArrayBuffer,
    createPageClient: createPageClient,
  };
})(window);
