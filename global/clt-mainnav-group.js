/* "Booking / Touring" in the main menu. Desktop: opens on hover, click or Enter. Phones: both links are simply listed. */
(function () {
  document.querySelectorAll("[data-clt-navgroup]").forEach(function (g) {
    var b = g.querySelector("button"), sub = g.querySelector(".clt-mainnav__sub"), wide = matchMedia("(min-width:992px)"), t = 0;
    // Current page: the link is marked, and the button gets the class the main menu script looks for.
    sub.querySelectorAll("a[href]").forEach(function (a) { if (a.pathname.replace(/\/+$/, "") === location.pathname.replace(/\/+$/, "")) { a.setAttribute("aria-current", "page"); b.classList.add("w--current"); } });
    var set = function (on) { clearTimeout(t); g.classList.toggle("is-open", on); b.setAttribute("aria-expanded", String(on || !wide.matches)); };
    b.addEventListener("click", function (e) { if (wide.matches) set(e.detail && matchMedia("(hover:hover)").matches ? true : !g.classList.contains("is-open")); });
    g.addEventListener("pointerenter", function (e) { if (wide.matches && e.pointerType === "mouse") set(true); });
    g.addEventListener("pointerleave", function (e) { if (wide.matches && e.pointerType === "mouse") t = setTimeout(set, 180, false); });
    g.addEventListener("focusout", function (e) { if (wide.matches && !g.contains(e.relatedTarget)) set(false); });
    g.addEventListener("keydown", function (e) { if (e.key === "Escape" && g.classList.contains("is-open")) { set(false); b.focus(); } if (e.key === "ArrowDown" && e.target === b && wide.matches) { e.preventDefault(); set(true); sub.querySelector("a").focus(); } });
    document.addEventListener("pointerdown", function (e) { if (!g.contains(e.target)) set(false); });
    wide.addEventListener("change", function () { set(false); }); set(false);
  });
})();
