// About page. The scroll moment: one coloured layer per subject area settles onto the stack, then today's
// papers land on top. One requestAnimationFrame loop reads the stage's progress and writes styles directly.
// Pattern after Scrolltide AI Studio's engine and layered stage (MIT): beats are windows of progress.
document.documentElement.classList.add("js"); // runs in <head>, so hidden-until-shown content never flashes

(() => {
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const range = (v, a, b) => clamp((v - a) / (b - a));
  const ease = (t) => 1 - (1 - t) ** 3; // easeOutCubic: arrives and settles
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  // Bottom to top. Neighbours are kept apart in colour.
  const ORDER = ["general", "arts", "earth", "society", "physical", "health", "life", "tech"];

  // Beats, as windows of the stage's progress (0 = stage pinned, 1 = about to unpin)
  // 0.00–0.04  the scroll hint fades
  // 0.06–0.72  the eight areas settle, one after another
  // 0.70–0.76  the first headline leaves
  // 0.74–0.84  today's layer lands on top; the second headline arrives
  // 0.84–1.00  hold
  const LAYER = (i) => [0.06 + i * 0.075, 0.06 + i * 0.075 + 0.13];
  const TODAY = [0.74, 0.84], COPY_A_OUT = [0.7, 0.76], COPY_B_IN = [0.76, 0.84], HINT_OUT = [0, 0.04];

  document.addEventListener("DOMContentLoaded", () => {
    watchReveals();
    const areas = window.STRATUM?.areas;
    const stage = document.getElementById("strata");
    if (!areas || !stage) { document.documentElement.classList.remove("js"); return; } // show the page plainly

    // real counts from the journal list
    const count = (a) => new Set(a.topics.flatMap(t => t.journals.map(j => j[0]))).size;
    const nJournals = areas.reduce((s, a) => s + count(a), 0), nSubjects = areas.reduce((s, a) => s + a.topics.length, 0);
    document.querySelectorAll(".n-journals").forEach(el => { el.textContent = nJournals; });
    document.querySelectorAll(".n-subjects").forEach(el => { el.textContent = nSubjects; });

    const pin = stage.querySelector(".strata-pin"), box = stage.querySelector(".layers");
    const copyA = stage.querySelector(".copy-a"), copyB = stage.querySelector(".copy-b");
    const hint = stage.querySelector(".scroll-hint"), readout = stage.querySelector(".readout");
    const ordered = ORDER.map(id => areas.find(a => a.id === id)).filter(Boolean)
      .concat(areas.filter(a => !ORDER.includes(a.id)));

    const crest = (k) => { // a gentle wave along the top of a layer, different for each
      let d = "M0 40";
      for (let x = 0; x <= 1200; x += 20) d += ` L${x} ${(20 + 9 * Math.sin(x / (190 + k * 23) + k * 1.3) + 5 * Math.sin(x / (430 + k * 37) + k * 2.1)).toFixed(1)}`;
      return `<svg class="crest" viewBox="0 0 1200 40" preserveAspectRatio="none"><path d="${d} L1200 40 Z"/></svg>`;
    };
    const layers = ordered.map((a, i) => {
      const el = document.createElement("div");
      el.className = "layer";
      el.style.setProperty("--c", `var(--t${a.color})`);
      el.style.zIndex = String(30 - i); // lower layers cover the bodies of the ones above
      el.innerHTML = `${crest(i)}<div class="ab-tag"><span class="name"></span><span class="count"></span></div>`;
      el.querySelector(".name").textContent = a.id === "general" ? "Across all subjects" : a.label;
      el.querySelector(".count").textContent = `${count(a)} journals`;
      box.append(el);
      return { el, tag: el.querySelector(".ab-tag"), n: count(a), win: LAYER(i) };
    });
    const today = document.createElement("div");
    today.className = "layer today";
    today.style.zIndex = "1";
    today.innerHTML = `${crest(9)}<div class="ab-tag"><span class="name">Today</span><span class="count">the newest papers</span></div>`;
    box.append(today);
    const todayTag = today.querySelector(".ab-tag");

    // label ink: dark or light, whichever reads better on that layer's colour
    const lum = (rgb) => { const [r, g, b] = rgb.match(/[\d.]+/g).map(Number).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const inks = () => [...layers.map(l => l.el), today].forEach(el => {
      const L = lum(getComputedStyle(el).backgroundColor);
      el.style.color = (L + 0.05) / 0.05 > 1.05 / (L + 0.05) ? "#0f1a16" : "#ffffff";
    });

    // geometry, measured on resize only
    let H = 0, band = 0, tBand = 0, drop = 0;
    const layout = () => {
      H = pin.clientHeight;
      const portrait = window.innerHeight > window.innerWidth;
      band = Math.round(H * (portrait ? 0.06 : 0.046));
      tBand = Math.max(22, Math.round(band * 0.55));
      drop = Math.round(H * 0.22);
      pin.classList.toggle("tight", band < 44);
      layers.forEach((l, i) => { l.top = H - (i + 1) * band; l.el.style.top = `${l.top}px`; l.el.style.height = `${i ? band + 24 : band + 80}px`; }); // one band each; the bottom one runs off the stage
      today.top = H - layers.length * band - tBand;
      today.style.top = `${today.top}px`; today.style.height = `${tBand + 24}px`;
      last = -1;
    };

    // one loop for the page; it only writes when the stage's progress moved
    let last = -1, landed = -1;
    const place = (el, top, t) => {
      if (reduced.matches) { el.style.transform = ""; el.style.opacity = String(t); return; } // fade instead of falling
      // a short drop that fades in, so the bands settle below the headline instead of sweeping across it
      el.style.opacity = String(Math.min(1, t * 2.5));
      el.style.transform = `translate3d(0, ${(-drop * (1 - t)).toFixed(1)}px, 0)`;
    };
    const frame = () => {
      requestAnimationFrame(frame);
      const r = stage.getBoundingClientRect(), vh = window.innerHeight;
      if (r.bottom < 0 || r.top > vh) return;
      const p = clamp(-r.top / Math.max(1, r.height - vh));
      if (Math.abs(p - last) < 0.00005) return;
      last = p;

      let n = 0, journals = 0;
      layers.forEach(l => {
        const t = ease(range(p, ...l.win));
        place(l.el, l.top, t);
        l.tag.style.opacity = String(range(p, l.win[1] - 0.04, l.win[1]));
        if (t > 0.97) { n++; journals += l.n; }
      });
      const tt = ease(range(p, ...TODAY));
      place(today, today.top, tt);
      todayTag.style.opacity = String(range(p, TODAY[1] - 0.03, TODAY[1]));

      const out = range(p, ...COPY_A_OUT), inn = ease(range(p, ...COPY_B_IN));
      copyA.style.opacity = String(1 - out);
      copyA.style.transform = `translate3d(0, ${(-out * 3).toFixed(2)}vh, 0)`;
      copyA.style.visibility = out >= 1 ? "hidden" : "visible";
      copyB.style.opacity = String(inn);
      copyB.style.transform = `translate3d(0, ${((1 - inn) * 3).toFixed(2)}vh, 0)`;
      copyB.style.visibility = inn <= 0 ? "hidden" : "visible";
      hint.style.opacity = String(1 - range(p, ...HINT_OUT));

      // the readout rides on top of the stack, and changes only when a layer lands
      const step = n + (tt > 0.97 ? 1 : 0);
      if (step !== landed) {
        landed = step;
        readout.textContent = step > n ? `${n} areas · ${nSubjects} subjects · ${nJournals} journals`
          : n ? `${n} of ${layers.length} areas · ${journals} journals` : "";
        const stackTop = H - n * band - (step > n ? tBand : 0);
        readout.style.transform = `translate3d(0, ${stackTop - 34}px, 0)`;
      }
    };

    layout(); inks();
    window.addEventListener("resize", layout);
    reduced.addEventListener?.("change", () => { last = -1; });
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", inks);
    requestAnimationFrame(frame);
  });

  // Quiet entrances for the sections below the stage: shown once, the first time they're seen.
  function watchReveals() {
    const els = document.querySelectorAll("[data-reveal]");
    if (!("IntersectionObserver" in window)) { els.forEach(el => el.classList.add("is-in")); return; }
    const io = new IntersectionObserver((entries) => entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
    }), { rootMargin: "0px 0px -10% 0px" });
    els.forEach(el => io.observe(el));
  }
})();
