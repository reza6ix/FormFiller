// Injected on demand (activeTab). Idempotent: guard against double-injection.
(() => {
  if (window.__formFillerLoaded) return;
  window.__formFillerLoaded = true;

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.action === "fill") {
      sendResponse(fillPage(msg.entries));
    } else if (msg.action === "capture") {
      sendResponse(capturePage(msg.entries || []));
    }
  });

  // ---------- field discovery ----------

  const FILLABLE_TYPES = new Set([
    "text", "email", "tel", "url", "number", "search", "date", "month", ""
  ]);

  function candidateInputs() {
    const els = [];
    for (const el of document.querySelectorAll("input, textarea, select")) {
      if (el.disabled || el.readOnly) continue;
      if (el.tagName === "INPUT") {
        const type = (el.getAttribute("type") || "").toLowerCase();
        // Never touch passwords, checkboxes (consent!), radios, hidden, files.
        if (!FILLABLE_TYPES.has(type)) continue;
      }
      if (!isVisible(el)) continue;
      els.push(el);
    }
    return els;
  }

  function isVisible(el) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    const style = getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden";
  }

  // ---------- descriptor: all text that hints at what the field is ----------

  function normalize(s) {
    return (s || "")
      .toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // strip accents
      .replace(/[_\-\[\]\.]/g, " ")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/\s+/g, " ")
      .trim();
  }

  // Two tiers of hints: "direct" text explicitly attached to the input
  // (attributes, <label>, ARIA) and "nearby" text from preceding siblings,
  // ordered nearest-first. Nearby text can belong to a neighboring field,
  // so matches there are worth less the farther away they are.
  function getDescriptor(el) {
    const parts = [
      el.name,
      el.id,
      el.getAttribute("placeholder"),
      el.getAttribute("aria-label"),
      el.getAttribute("title")
    ];
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      for (const id of labelledBy.split(/\s+/)) {
        const ref = document.getElementById(id);
        if (ref) parts.push(ref.textContent);
      }
    }
    if (el.id) {
      const lab = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lab) parts.push(lab.textContent);
    }
    const wrappingLabel = el.closest("label");
    if (wrappingLabel) parts.push(wrappingLabel.textContent);
    return {
      direct: normalize(parts.filter(Boolean).join(" | ")),
      chunks: nearbyChunks(el).map(normalize)
    };
  }

  // Many styled forms (like the screenshots) put the label in a heading or div
  // above the input rather than a <label>. Walk up a few ancestors and grab
  // short text from preceding siblings, nearest first.
  function nearbyChunks(el) {
    const texts = [];
    let node = el;
    for (let depth = 0; depth < 3 && node; depth++) {
      let sib = node.previousElementSibling;
      let hops = 0;
      while (sib && hops < 3) {
        // A sibling that holds its own form control belongs to a *different*
        // field — stop before its label leaks in and causes a wrong match.
        if (sib.matches("input, select, textarea") ||
            sib.querySelector("input, select, textarea")) {
          return texts.slice(0, 6);
        }
        const t = sib.textContent.trim();
        if (t && t.length <= 120) texts.push(t);
        sib = sib.previousElementSibling;
        hops++;
      }
      node = node.parentElement;
      if (node && (node.tagName === "FORM" || node.tagName === "BODY")) break;
    }
    return texts.slice(0, 6);
  }

  // Short human label for capture suggestions.
  function bestLabel(el) {
    if (el.id) {
      const lab = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lab && lab.textContent.trim()) return lab.textContent.trim();
    }
    const wrapping = el.closest("label");
    if (wrapping && wrapping.textContent.trim()) return wrapping.textContent.trim();
    const aria = el.getAttribute("aria-label");
    if (aria) return aria.trim();
    const ph = el.getAttribute("placeholder");
    if (ph) return ph.trim();
    const near = nearbyChunks(el)[0];
    if (near) return near.split("\n")[0].trim().slice(0, 60);
    return el.name || el.id || "Unnamed field";
  }

  // ---------- matching ----------

  function termRegex(t) {
    // Word-boundary match so "name" doesn't fire on "username".
    return new RegExp(`(^|[^a-z])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z])`);
  }

  function scoreEntry(el, descriptor, entry) {
    let score = 0;
    const ac = normalize(el.getAttribute("autocomplete"));
    if (ac && entry.autocomplete.some((a) => ac.includes(a))) score += 100;

    const type = (el.getAttribute("type") || "").toLowerCase();
    if (type === "email" && entry.key === "email") score += 80;
    if (type === "tel" && entry.key === "phone") score += 80;

    for (const term of entry.terms) {
      const t = normalize(term);
      if (!t) continue;
      const re = termRegex(t);
      if (re.test(descriptor.direct)) {
        score = Math.max(score, 50 + t.length);
        continue;
      }
      // Nearby text decays with distance: a heading/label directly above the
      // input (idx 0) is trusted enough to be "confident"; matches from farther
      // up the block stay "unsure" so neighboring fields can't masquerade.
      const idx = descriptor.chunks.findIndex((c) => re.test(c));
      if (idx >= 0) score = Math.max(score, Math.max(1, 40 + t.length - 12 * idx));
    }
    return score;
  }

  const MATCH_MIN = 12;     // below this: no confident match at all
  const CONFIDENT_MIN = 50; // at/above this: direct attribute/label hit → green

  function bestEntryFor(el, entries) {
    const descriptor = getDescriptor(el);
    let best = null;
    let bestScore = 0;
    for (const entry of entries) {
      const s = scoreEntry(el, descriptor, entry);
      if (s > bestScore) {
        bestScore = s;
        best = entry;
      }
    }
    // entry is null when nothing cleared the threshold; score is still returned
    // so the caller can colour confident vs. unsure fills differently.
    return { entry: bestScore >= MATCH_MIN ? best : null, score: bestScore };
  }

  // ---------- filling ----------

  function setNativeValue(el, value) {
    const proto =
      el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype :
      el.tagName === "SELECT" ? HTMLSelectElement.prototype :
      HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  function fillSelect(el, value) {
    const want = normalize(value);
    for (const opt of el.options) {
      if (normalize(opt.value) === want || normalize(opt.textContent) === want) {
        setNativeValue(el, opt.value);
        return true;
      }
    }
    // Fall back to partial match ("Ontario" vs "Ontario (ON)").
    for (const opt of el.options) {
      const text = normalize(opt.textContent);
      if (text && (text.includes(want) || want.includes(text))) {
        setNativeValue(el, opt.value);
        return true;
      }
    }
    return false;
  }

  function toISODate(value) {
    const d = new Date(value);
    if (isNaN(d)) return null;
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  // ---------- visual feedback: coloured rings + a small legend ----------

  const RINGS = {
    green:  "0 0 0 2px #2e9e44, 0 0 0 5px rgba(46,158,68,.25)",
    yellow: "0 0 0 2px #e0a400, 0 0 0 5px rgba(224,164,0,.28)",
    red:    "0 0 0 2px #d64545, 0 0 0 5px rgba(214,69,69,.22)"
  };

  function marks() {
    return (window.__formFillerMarks = window.__formFillerMarks || []);
  }

  function mark(el, color) {
    if (el.__ffOrig === undefined) {
      el.__ffOrig = { boxShadow: el.style.boxShadow, transition: el.style.transition };
    }
    el.style.transition = "box-shadow .15s ease";
    el.style.boxShadow = RINGS[color];
    marks().push(el);
  }

  function clearMarks() {
    const list = marks();
    while (list.length) {
      const el = list.pop();
      if (el.__ffOrig) {
        el.style.boxShadow = el.__ffOrig.boxShadow;
        el.style.transition = el.__ffOrig.transition;
        delete el.__ffOrig;
      }
    }
    const legend = document.getElementById("__ffLegend");
    if (legend) legend.remove();
    clearTimeout(window.__ffTimer);
  }

  function showLegend({ filled, uncertain, unmatched }) {
    const existing = document.getElementById("__ffLegend");
    if (existing) existing.remove();
    const box = document.createElement("div");
    box.id = "__ffLegend";
    box.style.cssText =
      "position:fixed;top:16px;right:16px;z-index:2147483647;background:#fff;color:#222;" +
      "font:13px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;border:1px solid #ddd;" +
      "border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.18);padding:12px 14px;max-width:250px;";
    const row = (color, label, n) =>
      `<div style="display:flex;align-items:center;gap:8px;margin:4px 0;opacity:${n ? 1 : .4};">
         <span style="width:13px;height:13px;border-radius:3px;background:${color};flex:none;display:inline-block;"></span>
         <span><b>${n}</b> ${label}</span>
       </div>`;
    box.innerHTML =
      `<div style="font-weight:700;margin-bottom:6px;">FormFiller</div>` +
      row("#2e9e44", "filled for you", filled) +
      row("#e0a400", "filled — double-check", uncertain) +
      row("#d64545", "couldn't fill — do these yourself", unmatched) +
      `<button id="__ffClose" style="margin-top:8px;width:100%;padding:6px;border:1px solid #ccc;
         border-radius:6px;background:#f6f6f6;cursor:pointer;font:inherit;">Dismiss</button>`;
    document.documentElement.appendChild(box);
    box.querySelector("#__ffClose").addEventListener("click", clearMarks);
  }

  function fillPage(entries) {
    clearMarks(); // wipe any rings/legend from a previous run
    let filled = 0, uncertain = 0, unmatched = 0, skipped = 0;

    for (const el of candidateInputs()) {
      // Already has something typed → leave it, no ring (we never overwrite,
      // and a field you filled yourself shouldn't be flagged).
      if (el.value && el.value.trim() !== "") { skipped++; continue; }

      const { entry, score } = bestEntryFor(el, entries);

      // No value in your profile fits this field → red, you fill it yourself.
      if (!entry) { mark(el, "red"); unmatched++; continue; }

      let ok = true;
      if (el.tagName === "SELECT") {
        ok = fillSelect(el, entry.value);
      } else if ((el.getAttribute("type") || "").toLowerCase() === "date") {
        const iso = toISODate(entry.value);
        if (iso) setNativeValue(el, iso); else ok = false;
      } else {
        setNativeValue(el, entry.value);
      }

      if (!ok) { mark(el, "red"); unmatched++; continue; } // matched but couldn't set
      if (score >= CONFIDENT_MIN) { mark(el, "green"); filled++; }
      else { mark(el, "yellow"); uncertain++; } // matched on weaker, nearby text
    }

    showLegend({ filled, uncertain, unmatched });
    window.__ffTimer = setTimeout(clearMarks, 9000); // auto-clean after a few seconds
    return { filled, uncertain, unmatched, skipped };
  }

  // ---------- capture: harvest what the user already typed ----------

  function capturePage(entries) {
    const known = new Set(entries.map((e) => e.value.trim().toLowerCase()));
    const found = [];
    for (const el of candidateInputs()) {
      if (el.tagName === "SELECT") continue;
      const value = el.value && el.value.trim();
      if (!value) continue;
      if (known.has(value.toLowerCase())) continue; // already in profile
      found.push({ label: bestLabel(el), value });
    }
    return { fields: found };
  }
})();
