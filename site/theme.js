// Applies the reader's chosen look (Settings → Reading → Appearance) before the page is drawn,
// so it never flashes the wrong colours. "auto" leaves it to the device's own light or dark setting.
(function () {
  try {
    var t = (JSON.parse(localStorage.getItem("stratum.v1")) || {}).theme;
    if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
  } catch (e) {}
})();
