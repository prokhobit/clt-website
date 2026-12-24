/* Pinocchio tour booking: video pause, photo viewer, production preselect, floating button on phones. */
(function () {
  "use strict";
  var doc = document, one = function (s, r) { return (r || doc).querySelector(s); }, all = function (s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); };
  var still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Video: plays only while seen; the visitor's pause wins.
  var video = one("[data-ptb-video]"), pause = one("[data-ptb-pause]");
  if (video && pause) {
    var stopped = still || !!(navigator.connection && navigator.connection.saveData), seen = true;
    var sync = function () {
      if (stopped || !seen || doc.hidden) video.pause(); else { var p = video.play(); if (p && p.catch) p.catch(function () {}); }
      pause.classList.toggle("is-paused", stopped);
      pause.setAttribute("aria-label", stopped ? "Play the video" : "Pause the video");
    };
    if (stopped) video.removeAttribute("autoplay");
    pause.addEventListener("click", function () { stopped = !stopped; sync(); });
    doc.addEventListener("visibilitychange", sync);
    new IntersectionObserver(function (e) { seen = e[e.length - 1].isIntersecting; sync(); }).observe(video);
    sync();
  }

  // "Inquire about…" picks the production in the form.
  all("[data-ptb-choose]").forEach(function (a) {
    a.addEventListener("click", function () {
      var value = a.getAttribute("data-ptb-choose");
      all('#ptb-form [name="Production"]').forEach(function (r) { if (r.value === value) { r.checked = true; r.dispatchEvent(new Event("input", { bubbles: true })); } });
    });
  });

  // Photo viewer. Without this script each photo is a plain link to the large file.
  var links = all("[data-ptb-gallery] a"), light = doc.getElementById("ptb-light");
  if (light && links.length && light.showModal) {
    var img = one("[data-ptb-light-img]", light), text = one("[data-ptb-light-text]", light), count = one("[data-ptb-light-count]", light), at = 0;
    var show = function (i) {
      at = (i + links.length) % links.length;
      var small = one("img", links[at]);
      img.src = links[at].href; img.alt = small.alt; text.textContent = small.alt; count.textContent = at + 1 + " / " + links.length;
      new Image().src = links[(at + 1) % links.length].href;
    };
    links.forEach(function (a, i) {
      a.addEventListener("click", function (e) {
        if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault(); show(i);
        if (window.CLT && CLT.dialogs && CLT.dialogs.open) CLT.dialogs.open(light); else light.showModal();
      });
    });
    one("[data-ptb-prev]", light).addEventListener("click", function () { show(at - 1); });
    one("[data-ptb-next]", light).addEventListener("click", function () { show(at + 1); });
    light.addEventListener("keydown", function (e) { if (e.key === "ArrowLeft") show(at - 1); if (e.key === "ArrowRight") show(at + 1); });
    var from = null;
    light.addEventListener("touchstart", function (e) { from = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
    light.addEventListener("touchend", function (e) { if (from === null) return; var d = e.changedTouches[0].clientX - from; if (Math.abs(d) > 50) show(at + (d < 0 ? 1 : -1)); from = null; });
  }

  // Phones: the booking button floats between the hero and the booking section.
  var float = one("[data-ptb-float]"), hero = doc.getElementById("ptb-hero"), book = doc.getElementById("ptb-booking");
  if (float && hero && book) {
    var heroSeen = true, bookSeen = false, update = function () { float.classList.toggle("is-on", !heroSeen && !bookSeen); };
    new IntersectionObserver(function (e) { heroSeen = e[e.length - 1].isIntersecting; update(); }).observe(hero);
    new IntersectionObserver(function (e) { var x = e[e.length - 1]; bookSeen = x.isIntersecting || x.boundingClientRect.top < 0; update(); }).observe(book);
  }
})();
