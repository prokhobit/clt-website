/* ════════════════════════════════════════════════════════════════════════════
   CLT · FORM GUARD — site footer (after clt-core, before clt-tracking)
   ────────────────────────────────────────────────────────────────────────────
   Client-side spam traps for every Webflow form (.w-form form). A submission
   that trips one is never sent: the form shows its normal success message so
   the bot moves on, and the wrapper gets data-clt-spam="<reason>" (clt-tracking
   skips the Meta "Lead" for it).
   · honeypot   — an off-screen "website" field people never see or reach;
                  taken out of the form while Webflow reads the fields.
   · too-fast   — sent sooner after page load than a person could fill it in
                  (1.5 s per required text field, at least 2 s).
   · random-text — two or more fields of random mixed-case letters with no
                  spaces ("kqPfyrIljFowpVgZesv"), the signature of the bot that
                  hit /contact and /pinocchio-for-schools in Oct 2026.
   Also checks formats, shown through clt-core's field errors:
   · phone (input[type=tel])  — 10 US digits, optional leading 1
   · state (autocomplete="address-level1") — 2-letter code or full name
   These only stop bots running a real browser; anything posting straight to
   Webflow skips them — that is what reCAPTCHA (site settings) is for.
   Under Node it only exports the pure helpers (tests/form-guard.test.mjs).
   ════════════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  var STATES = {
    al: "alabama", ak: "alaska", az: "arizona", ar: "arkansas", ca: "california",
    co: "colorado", ct: "connecticut", de: "delaware", dc: "district of columbia",
    fl: "florida", ga: "georgia", hi: "hawaii", id: "idaho", il: "illinois",
    in: "indiana", ia: "iowa", ks: "kansas", ky: "kentucky", la: "louisiana",
    me: "maine", md: "maryland", ma: "massachusetts", mi: "michigan", mn: "minnesota",
    ms: "mississippi", mo: "missouri", mt: "montana", ne: "nebraska", nv: "nevada",
    nh: "new hampshire", nj: "new jersey", nm: "new mexico", ny: "new york",
    nc: "north carolina", nd: "north dakota", oh: "ohio", ok: "oklahoma", or: "oregon",
    pa: "pennsylvania", pr: "puerto rico", ri: "rhode island", sc: "south carolina",
    sd: "south dakota", tn: "tennessee", tx: "texas", ut: "utah", vt: "vermont",
    va: "virginia", wa: "washington", wv: "west virginia", wi: "wisconsin", wy: "wyoming",
  };
  var STATE_NAMES = Object.keys(STATES).map(function (k) { return STATES[k]; });
  var PHONE_MSG = "Enter a 10-digit phone number, e.g. (617) 555-0123.";
  var STATE_MSG = "Enter your state's 2-letter code, e.g. MA.";

  // Empty passes: "required" is the native check's job.
  function stateOk(value) {
    var v = String(value || "").trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, " ");
    if (!v) return true;
    return STATES.hasOwnProperty(v) || STATE_NAMES.indexOf(v) > -1;
  }

  function phoneOk(value) {
    var v = String(value || "").trim();
    if (!v) return true;
    if (!/^[\d\s().+\-]+$/.test(v)) return false;
    var d = v.replace(/\D/g, "");
    if (d.length === 11 && d.charAt(0) === "1") d = d.slice(1);
    return d.length === 10 && /^[2-9]/.test(d);
  }

  // One run of 10+ letters, no spaces, with 3+ lowercase and 3+ capitals after
  // the first letter. Real names, towns and messages don't look like that.
  function looksRandom(value) {
    var v = String(value || "").trim();
    if (!/^[A-Za-z]{10,}$/.test(v)) return false;
    var upper = (v.slice(1).match(/[A-Z]/g) || []).length;
    var lower = (v.match(/[a-z]/g) || []).length;
    return upper >= 3 && lower >= 3;
  }

  function minFillMs(requiredTextFields) {
    return Math.max(2000, 1500 * requiredTextFields);
  }

  // { honeypot, elapsedMs, requiredTextFields, values: [..] } → reason or "".
  function verdict(s) {
    if (s.honeypot) return "honeypot";
    if (s.elapsedMs < minFillMs(s.requiredTextFields)) return "too-fast";
    if ((s.values || []).filter(looksRandom).length >= 2) return "random-text";
    return "";
  }

  if (typeof module === "object" && module.exports) {
    module.exports = {
      stateOk: stateOk, phoneOk: phoneOk, looksRandom: looksRandom,
      minFillMs: minFillMs, verdict: verdict,
    };
    return;
  }

  // ── Browser ────────────────────────────────────────────────────────────────
  if (window.__cltFormGuard) return;
  window.__cltFormGuard = true;

  var TRAP = "clt-hp";

  function addTrap(form) {
    if (form.querySelector("." + TRAP)) return;
    var box = document.createElement("div");
    box.className = TRAP;
    box.setAttribute("aria-hidden", "true");
    box.style.cssText = "position:absolute;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden;";
    box.innerHTML =
      '<label>Leave this field empty <input type="text" name="website" value="" tabindex="-1" ' +
      'autocomplete="off" data-lpignore="true" data-1p-ignore="" data-bwignore="" data-form-type="other"></label>';
    form.insertBefore(box, form.firstChild);
  }

  function checkFormat(input) {
    if (input.type === "tel") input.setCustomValidity(phoneOk(input.value) ? "" : PHONE_MSG);
    else input.setCustomValidity(stateOk(input.value) ? "" : STATE_MSG);
  }

  function formatInputs(form) {
    return form.querySelectorAll('input[type="tel"], input[autocomplete="address-level1"]');
  }

  // What the visitor typed (not hidden fields, not the trap).
  function typed(form) {
    return Array.prototype.filter.call(form.querySelectorAll("input, textarea"), function (el) {
      return el.type !== "hidden" && el.type !== "submit" && !el.closest("." + TRAP);
    });
  }

  function fakeSuccess(form, reason) {
    var wrap = form.closest(".w-form") || form.parentNode;
    var done = wrap.querySelector(".w-form-done");
    wrap.setAttribute("data-clt-spam", reason);
    if (!done) return;
    form.style.display = "none";
    done.style.display = "block";
  }

  function onSubmit(e) {
    var form = e.target;
    if (!form || !form.matches || !form.matches(".w-form form")) return;
    Array.prototype.forEach.call(formatInputs(form), checkFormat);
    var trap = form.querySelector("." + TRAP);
    var fields = typed(form);
    var reason = verdict({
      honeypot: !!(trap && trap.querySelector("input").value),
      elapsedMs: performance.now(),
      requiredTextFields: fields.filter(function (el) { return el.required; }).length,
      values: fields.map(function (el) { return el.value; }),
    });
    if (reason) {
      e.preventDefault();
      e.stopImmediatePropagation(); // capture on document: Webflow and clt-core never see it
      fakeSuccess(form, reason);
      return;
    }
    // Webflow reads every field synchronously in its own submit handler.
    if (trap) {
      trap.remove();
      setTimeout(function () { form.insertBefore(trap, form.firstChild); }, 0);
    }
  }

  function start() {
    document.querySelectorAll(".w-form form").forEach(function (form) {
      addTrap(form);
      formatInputs(form).forEach(function (input) {
        input.addEventListener("input", function () { checkFormat(input); });
        input.addEventListener("change", function () { checkFormat(input); });
      });
    });
    document.addEventListener("submit", onSubmit, true);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
