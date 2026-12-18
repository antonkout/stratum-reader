(() => {
  const API = "https://api.crossref.org";
  const KEY = "stratum.v1";
  const VERSION = 3;
  const FRONT_MATTER = /^(editorial board|issue information|cover( image)?|front matter|back matter|table of contents|masthead|contents|ifc|ibc)\b/i;

  // Subjects and journals live in journals.js
  const AREAS = window.STRATUM.areas;
  const TOPICS = AREAS.flatMap(a => a.topics).map(t => ({ id: t.id, label: t.label, short: t.short, c: t.color, start: t.start }))
    .concat({ id: "other", label: "Other", short: "Other", c: 0, start: [] });
  const topicById = Object.fromEntries(TOPICS.map(t => [t.id, t]));
  const CATALOG = AREAS.flatMap(a => a.topics).flatMap(t => t.journals.map(([issn, title, short, perMonth, alt]) =>
    ({ topic: t.id, issn, title, short, perMonth, alt: alt ? alt.split(" ") : [] })));
  const catalogByIssn = new Map(CATALOG.flatMap(e => [e.issn, ...e.alt].map(i => [i, e])));
  const asJournal = (e) => {
    const j = { issn: e.issn, title: e.title, topic: e.topic || "other" };
    if (e.short) j.short = e.short;
    if (!catalogByIssn.has(e.issn)) { if (e.alt?.length) j.alt = e.alt; if (e.perMonth) j.perMonth = e.perMonth; }
    return j;
  };
  const PLOS_ISSN = "1932-6203";

  // A followed journal can be narrowed down with j.filter:
  //   none         every paper
  //   "interests"  only papers that mention one of the reader's interests
  //   "topics"     only papers matching EARLY_MATCH: how the first version treated PLOS ONE, kept for people who had it
  const EARLY_MATCH = /\b(archaeolog\w*|pastoral(?! care)\w*|herders?\b|herding|nomad\w*|rangelands?|drylands?|arid lands?|remote(ly)?[- ]sens\w*|satellites?(?! (cells?|dna|rna|repeats?|glia\w*|sequences?|clinics?))\b|lidar|landsat|sentinel-?[12]|geospatial|gis\b|spatial analysis|compositional data|log-?ratio)/i;
  const EARLY_WORDS = ["archaeology", "archaeological", "pastoral", "pastoralism", "herder", "herding", "nomad", "nomadic", "rangeland", "dryland", "arid land", "arid lands", "remote sensing", "remotely sensed", "satellite", "lidar", "landsat", "sentinel-1", "sentinel-2", "geospatial", "gis", "spatial analysis", "compositional data", "log-ratio", "logratio"];
  const EARLY_LABEL = "Archaeology & drylands";
  const isBroad = (issn) => catalogByIssn.get(issn)?.topic === "broad";
  const isBig = (e) => isBroad(e.issn) || (catalogByIssn.get(e.issn)?.perMonth || e.perMonth || 0) >= 300; // worth offering a filter for

  // what the first version of Stratum followed; only used to upgrade data from that time
  const DEFAULT_JOURNALS = [
    "2514-8362", "1075-2196", "2212-0548", "1556-4673",
    "0305-4403", "2352-409X", "1072-5369", "0003-813X",
    "0034-4257", "0924-2716", "1569-8432",
    "1365-8816", "1361-1682",
    "2041-7136", "0822-7942", "0140-1963", "1085-3278", "1550-7424",
    "0162-8828", "0920-5691", "0031-3203", "0885-6125",
    "1874-8961", "0098-3004",
    PLOS_ISSN
  ].map(i => asJournal(catalogByIssn.get(i)));
  const DEFAULT_INTERESTS = ["pastoralism", "herding", "drylands", "remote sensing", "lidar", "satellite", "computer vision", "deep learning", "machine learning", "compositional data", "log-ratio", "GIS"];

  const defaults = {
    v: VERSION, hasPlos: true, hasFilters: true, figuresOn: true,
    journals: [], // new visitors choose theirs on the welcome screen
    known: {}, // journals followed in the past, so saved papers keep their journal name
    read: [], saved: {}, proxy: "", email: "", windowDays: 14, layout: "list", layoutChosen: false, volume: 45, showImages: true, elsevierImages: true, figuresAsked: false, theme: "auto",
    notes: {}, interests: [], sort: "new", lastBackup: 0
  };

  let state = load();
  let view = "unread";
  let topicFilter = null;
  let journalFilter = null;
  let interestOnly = false;
  let query = "";
  const openAbstracts = new Set();

  function load() {
    let s = null;
    try { const raw = localStorage.getItem(KEY); if (raw) s = JSON.parse(raw); } catch (e) {}
    const out = s ? upgrade(s) : structuredClone(defaults);
    if (!out.layoutChosen) out.layout = "list"; // list is the default until the user picks one
    return out;
  }
  // brings data from any earlier version, or an older backup file, up to date
  function upgrade(s) {
    if ((s.v || 1) < 2) {
      // bring in the new topic list, keep anything added by hand, keep read and saved
      const known = new Set(DEFAULT_JOURNALS.map(j => j.issn));
      const extras = (s.journals || []).filter(j => !known.has(j.issn)).map(j => ({ issn: j.issn, title: j.title, topic: "other" }));
      s.journals = DEFAULT_JOURNALS.map(j => ({ ...j })).concat(extras);
    } else if (!s.hasPlos) {
      // version 3 adds PLOS ONE (once, so removing it later sticks)
      s.journals = (s.journals || []).filter(j => j.issn !== PLOS_ISSN).concat([asJournal(catalogByIssn.get(PLOS_ISSN))]);
    }
    if (!s.hasFilters) {
      // the general journals used to be limited to a fixed set of topics: keep it that way for people who followed them
      [...(s.journals || []), ...Object.values(s.known || {})].forEach(j => { if (isBroad(j.issn)) j.filter = "topics"; });
    }
    if (!s.interests) s.interests = DEFAULT_INTERESTS.slice(); // saved before interests existed
    if (!s.figuresOn) { if (!s.figuresAsked) s.elsevierImages = true; s.figuresOn = true; } // figures were briefly off by default; keep an explicit "off"
    delete s.cache;
    return Object.assign(structuredClone(defaults), s, { v: VERSION, hasPlos: true, hasFilters: true, figuresOn: true });
  }
  let saveWarned = false;
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); saveWarned = false; }
    catch (e) {
      if (!saveWarned) { saveWarned = true; toast("Your browser couldn't save that change. Its storage may be full or blocked."); }
    }
  }

  // ---------- article store ----------
  // Articles live in IndexedDB, one record per journal: a year of papers is far too big for localStorage.
  const store = new Map(); // issn -> { issn, at, days, covers, total, items }
  let merged = null;
  const touch = () => { merged = null; }; // call after the store or the list of followed journals changes
  const dbReady = new Promise((res) => {
    try {
      const rq = indexedDB.open("stratum", 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore("articles", { keyPath: "issn" });
      rq.onsuccess = () => res(rq.result);
      rq.onerror = rq.onblocked = () => res(null);
    } catch (e) { res(null); }
  });
  async function db(mode, fn) {
    const d = await dbReady;
    if (!d) return null; // no IndexedDB (some private windows): articles are kept for this visit only
    return new Promise((res) => {
      try {
        const tx = d.transaction("articles", mode), rq = fn(tx.objectStore("articles"));
        tx.oncomplete = () => res(rq.result);
        tx.onerror = tx.onabort = () => res(null);
      } catch (e) { res(null); }
    });
  }
  async function loadStore() {
    const rows = await db("readonly", s => s.getAll()) || [];
    rows.forEach(r => {
      if (!journalFor(r.issn)) db("readwrite", s => s.delete(r.issn));
      else if (!store.has(r.issn)) store.set(r.issn, r);
    });
    try {
      // articles saved by the previous version: show them at once, then load them again
      const old = localStorage.getItem(KEY + ".cache");
      if (old && !store.size) JSON.parse(old).items.forEach(x => {
        if (!store.has(x.issn)) store.set(x.issn, { issn: x.issn, at: 0, days: 0, covers: Infinity, total: 0, items: [] });
        store.get(x.issn).items.push(x);
      });
      localStorage.removeItem(KEY + ".cache");
    } catch (e) {}
    touch();
  }
  function allItems() {
    if (merged) return merged;
    const seen = new Set(), out = [];
    for (const j of state.journals) for (const x of store.get(j.issn)?.items || []) {
      if (!seen.has(x.doi)) { seen.add(x.doi); out.push(x); }
    }
    return (merged = out.sort((a, b) => b.date - a.date));
  }

  // ---------- helpers ----------
  const $ = (s) => document.querySelector(s);
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "style") el.setAttribute("style", v);
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  }
  const parser = new DOMParser();
  function plain(html) {
    if (!html) return "";
    const doc = parser.parseFromString(String(html), "text/html");
    return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
  }
  function issnOk(s) { return /^\d{4}-?\d{3}[\dXx]$/.test(s.trim()); }
  function normIssn(s) { const c = s.trim().replace("-", "").toUpperCase(); return c.slice(0, 4) + "-" + c.slice(4); }
  function journalFor(issn) { return state.journals.find(j => j.issn === issn); }
  // name and topic of a journal, also when it is no longer followed (saved papers and exports need it)
  function infoFor(issn) { return journalFor(issn) || state.known[issn] || catalogByIssn.get(issn) || null; }
  function topicOf(issn) { return topicById[infoFor(issn)?.topic] || topicById.other; }
  function colorVar(issn) { return `--jc: var(--t${topicOf(issn).c})`; }
  function shortOf(j) {
    if (!j) return "";
    if (j.short) return j.short;
    const t = j.title || "";
    if (t.length <= 28) return t;
    return t.split(/\s+/).filter(w => !/^(of|the|and|in|for|on|&|:)$/i.test(w)).map(w => w[0]).join("").toUpperCase();
  }

  function dateOf(it) {
    const po = it["published-online"]?.["date-parts"]?.[0];
    if (po && po.length === 3) return Date.UTC(po[0], po[1] - 1, po[2]);
    if (it.created?.["date-time"]) return Date.parse(it.created["date-time"]);
    const is = it.issued?.["date-parts"]?.[0];
    if (is && is[0]) return Date.UTC(is[0], (is[1] || 1) - 1, is[2] || 1);
    return 0;
  }
  function rel(ts) {
    if (!ts) return "";
    const d = Math.floor((Date.now() - ts) / 86400000);
    if (d <= 0) return "Today";
    if (d === 1) return "Yesterday";
    if (d < 14) return `${d} days ago`;
    return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }
  function ago(ts) {
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return "just now";
    if (m < 60) return `${m} min ago`;
    const hr = Math.round(m / 60);
    if (hr < 24) return `${hr} h ago`;
    return `${Math.round(hr / 24)} d ago`;
  }
  function authorLine(list) {
    if (!list || !list.length) return "";
    const names = list.map(a => a.family ? (a.given ? `${a.given} ${a.family}` : a.family) : (a.name || "")).filter(Boolean);
    if (names.length <= 3) return names.join(", ");
    return `${names.slice(0, 3).join(", ")} +${names.length - 3} more`;
  }

  function normalize(it, issn) {
    const title = plain(Array.isArray(it.title) ? it.title[0] : it.title);
    if (!title || FRONT_MATTER.test(title)) return null;
    if (it.type && it.type !== "journal-article") return null;
    // publishers also register decades-old issues; those are not new papers
    const year = it.issued?.["date-parts"]?.[0]?.[0], added = new Date(it.created?.["date-time"] || Date.now()).getUTCFullYear();
    if (year && year < added - 1) return null;
    const abs = plain(it.abstract).replace(/^(?:Abstract|ABSTRACT)\s*[:.]?\s+(?=[A-Z0-9])/, "");
    return {
      doi: it.DOI, issn, title, abstract: abs,
      authors: authorLine(it.author),
      au: (it.author || []).map(a => a.family ? (a.given ? `${a.family}, ${a.given}` : a.family) : (a.name || "")).filter(Boolean).slice(0, 60),
      date: dateOf(it),
      url: it.DOI ? `https://doi.org/${it.DOI}` : it.URL,
      pii: /^10\.1016\//.test(it.DOI || "") ? ((it["alternative-id"] || []).find(x => /^S/i.test(x)) || null) : null
    };
  }

  // ---------- fetching ----------
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const ymd = (ts) => new Date(ts).toISOString().slice(0, 10);
  const daysAgo = (n) => Date.now() - n * 86400000;

  const offline = () => navigator.onLine === false;
  async function getJSON(url, tries = 4) {
    for (let a = 0; a < tries; a++) {
      let res;
      try { res = await fetch(url, { signal: AbortSignal.timeout?.(45000) }); }
      catch (e) { if (a === tries - 1 || offline()) throw e; await sleep(1500 * (a + 1)); continue; }
      if (res.ok) return res.json();
      if (res.status === 429 || res.status >= 500) { await sleep(2500 * (a + 1)); continue; }
      const err = new Error(`HTTP ${res.status}`); err.status = res.status; throw err;
    }
    throw new Error("Busy");
  }

  // Crossref allows one request at a time without an email, three with one. Everything goes through this queue;
  // urgent requests (someone is waiting for a search) go first.
  const queue = [];
  let active = 0;
  function crossref(path, params = {}, urgent = false) {
    return new Promise((res, rej) => {
      const job = { path, params, res, rej };
      urgent ? queue.unshift(job) : queue.push(job);
      pump();
    });
  }
  function pump() {
    while (active < (state.email ? 3 : 1) && queue.length) {
      const job = queue.shift();
      const p = new URLSearchParams(job.params);
      if (state.email) p.set("mailto", state.email);
      active++;
      getJSON(`${API}${job.path}?${p}`).then(job.res, job.rej).finally(() => { active--; pump(); });
    }
  }

  const PAGE = 1000, MAX_PAPERS = 5000; // Crossref sends at most 1,000 papers per request
  // key: the ISSN this journal is stored under, when its papers are listed under another one
  async function fetchCrossref(issn, days, key = issn) {
    const params = {
      sort: "created", order: "desc", rows: PAGE,
      filter: `from-created-date:${ymd(daysAgo(days))},type:journal-article`,
      select: "DOI,title,author,created,issued,published-online,abstract,URL,type,alternative-id"
    };
    const path = `/journals/${encodeURIComponent(issn)}/works`;
    const items = [];
    let got = 0, total = 0, oldest = Date.now();
    do {
      let data;
      try { data = await crossref(path, { ...params, offset: got }); }
      catch (e) {
        if (e.status !== 400 || !params.select) throw e;
        delete params.select;
        continue;
      }
      const page = data.message?.items || [];
      total = data.message?.["total-results"] || 0;
      if (!page.length) break;
      got += page.length;
      oldest = Date.parse(page[page.length - 1].created?.["date-time"]) || oldest;
      page.forEach(it => { const x = normalize(it, key); if (x) items.push(x); });
    } while (!total || (got < total && got < MAX_PAPERS));
    // covers: how many days back the list really reaches, when there were too many papers to load them all
    return { items, total, covers: got < total ? (Date.now() - oldest) / 86400000 : Infinity };
  }

  // PLOS ONE publishes about 50 papers a day. When it is narrowed down to certain words,
  // PLOS's own search finds the matching papers in one request.
  async function fetchPlos(words, days) {
    const terms = words.map(w => fold(w).replace(/[^a-z0-9\s-]/g, " ").trim()).filter(Boolean).slice(0, 60)
      .map(w => /[\s-]/.test(w) ? `"${w}"` : `(${w} OR ${w}*)`);
    if (!terms.length) return { items: [], total: 0, covers: Infinity };
    const anyWord = (field) => terms.map(t => `${field}:${t}`).join(" OR ");
    const p = new URLSearchParams({
      q: `${anyWord("title")} OR ${anyWord("abstract")}`,
      fl: "id,title,abstract,author_display,publication_date,article_type",
      sort: "publication_date desc", rows: PAGE, wt: "json"
    });
    [`publication_date:[${ymd(daysAgo(days))}T00:00:00Z TO *]`, "doc_type:full", 'journal:"PLOS ONE"'].forEach(f => p.append("fq", f));
    const r = (await getJSON(`https://api.plos.org/search?${p}`)).response;
    const items = r.docs.filter(d => !/correction|retraction|editorial note|expression of concern/i.test(d.article_type || "")).map(d => {
      const names = d.author_display || [];
      return {
        doi: d.id, issn: PLOS_ISSN, title: plain(d.title), abstract: plain([].concat(d.abstract || []).join(" ")),
        authors: authorLine(names.map(name => ({ name }))), au: names.map(familyFirst).slice(0, 60),
        date: Date.parse(d.publication_date), url: `https://doi.org/${d.id}`, pii: null
      };
    });
    const last = r.docs[r.docs.length - 1];
    return { items, total: r.numFound, covers: r.numFound > r.docs.length ? (Date.now() - Date.parse(last.publication_date)) / 86400000 : Infinity };
  }

  // what a journal is narrowed down to, as text: papers are loaded again when this changes
  const filterKey = (j) => j.filter === "interests" ? "interests:" + (state.interests || []).join("|") : j.filter || "";

  async function fetchJournal(j, days) {
    const { issn, filter } = j, cat = catalogByIssn.get(issn);
    let r;
    if (filter === "interests" && !(state.interests || []).length) return { items: [], total: 0, covers: Infinity };
    const keep = filter === "topics" ? (t) => EARLY_MATCH.test(t) : filter === "interests" ? anyInterest() : null;
    if (issn === PLOS_ISSN && keep) r = await fetchPlos(filter === "topics" ? EARLY_WORDS : state.interests, days);
    else {
      r = await fetchCrossref(j.via || cat?.issn || issn, days, issn); // it may be followed under another of its ISSNs
      // Crossref lists some journals' papers under only one of their ISSNs. The built-in list has the right one;
      // for a journal someone added, try the others and remember which one works.
      if (!r.total && !cat && !j.via) for (const other of j.alt || []) {
        const a = await fetchCrossref(other, days, issn);
        if (a.total) { r = a; j.via = other; save(); break; }
      }
    }
    if (keep) r.items = r.items.filter(x => keep(fold(x.title + " " + x.abstract)));
    r.items.forEach(x => { if (x.abstract.length > 1500) x.abstract = x.abstract.slice(0, 1500) + "…"; });
    return r;
  }
  function anyInterest() { const ms = interestMatchers().slice(); return (t) => ms.some(m => m.re.test(t)); }

  // The loader keeps asking "which journal needs papers now?", so journals added or a longer time window
  // chosen while it is running are picked up straight away.
  const STALE_MS = 30 * 60 * 1000, RETRY_MS = 5 * 60 * 1000;
  let loading = false, loaded = 0;
  const busy = new Set(), forced = new Set(), failed = new Map();
  function needsLoad(j) {
    const r = store.get(j.issn);
    if (forced.has(j.issn)) return true;
    if (Date.now() - (failed.get(j.issn) || 0) < RETRY_MS) return false;
    return !r || r.days < state.windowDays || Date.now() - r.at > STALE_MS || (r.filter || "") !== filterKey(j);
  }
  function nextJournal() {
    const todo = state.journals.filter(j => !busy.has(j.issn) && needsLoad(j));
    return todo.find(j => !store.has(j.issn)) || todo[0];
  }
  function loadText() {
    const left = state.journals.filter(j => busy.has(j.issn) || needsLoad(j)).length;
    return `Loading papers… ${loaded} of ${loaded + left} journal${loaded + left === 1 ? "" : "s"}`;
  }
  async function refresh(force) {
    if (force === true) state.journals.forEach(j => forced.add(j.issn));
    if (loading) { setStatus(loadText()); syncPicker(); return; }
    if (!nextJournal()) return;
    loading = true; loaded = 0;
    let lastPaint = 0;
    $("#refreshBtn").classList.add("loading");
    $("#refreshBtn").disabled = true;
    const worker = async () => {
      let j;
      while ((j = nextJournal())) {
        const { issn } = j, days = state.windowDays, filter = filterKey(j);
        busy.add(issn); forced.delete(issn);
        setStatus(loadText()); syncPicker();
        try {
          const r = await fetchJournal(j, days);
          failed.delete(issn);
          if (journalFor(issn)) {
            const rec = { issn, at: Date.now(), days, filter, ...r };
            store.set(issn, rec); touch();
            db("readwrite", s => s.put(rec));
          }
        } catch (e) { failed.set(issn, Date.now()); }
        busy.delete(issn); loaded++;
        setStatus(loadText()); syncPicker();
        if (Date.now() - lastPaint > 1200) { lastPaint = Date.now(); render(); }
      }
    };
    await Promise.all(Array.from({ length: state.email ? 3 : 1 }, worker));
    loading = false;
    $("#refreshBtn").classList.remove("loading");
    $("#refreshBtn").disabled = false;
    render(); syncPicker();
  }

  // ---------- rendering ----------
  function setStatus(t) { $("#status").textContent = t; }
  const num = (n) => n.toLocaleString("en");
  function renderNotices() {
    const out = [];
    const bad = state.journals.filter(j => failed.has(j.issn));
    if (offline()) lastUpdated() && out.push(h("div", { class: "notice info", role: "status" },
      "You're offline. Papers loaded earlier are still here, and new ones load when you're connected again."));
    else if (bad.length) out.push(h("div", { class: "notice", role: "status" },
      `Couldn't load ${bad.map(shortOf).join(", ")} this time. Any papers loaded earlier are still shown. Press Refresh to try again.`));
    state.journals.forEach(j => {
      const r = store.get(j.issn);
      if (r && r.covers < state.windowDays) out.push(h("div", { class: "notice info", role: "status" },
        `${j.title} published ${num(r.total)} papers in this period, too many to load at once. You're seeing about the last ${Math.max(1, Math.floor(r.covers))} days of it.`));
    });
    $("#notices").replaceChildren(...out);
  }
  function lastUpdated() {
    const ats = state.journals.map(j => store.get(j.issn)?.at).filter(Boolean);
    return ats.length ? Math.min(...ats) : 0;
  }

  function inFeed() {
    const since = daysAgo(state.windowDays);
    return allItems().filter(x => x.date >= since);
  }

  function visibleItems() {
    const readSet = new Set(state.read);
    let list;
    if (view === "saved") list = Object.values(state.saved).sort((a, b) => b.date - a.date);
    else {
      list = inFeed();
      if (view === "unread") list = list.filter(x => !readSet.has(x.doi));
    }
    return sortList(applyFilters(list));
  }

  const fold = (s) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  function terms() { return fold(query).split(/\s+/).filter(Boolean); }
  // ---------- my interests ----------
  let interestKey = null, interestRes = [];
  const scoreCache = new Map();
  function interestMatchers() {
    const key = (state.interests || []).join("|");
    if (key === interestKey) return interestRes;
    interestKey = key; scoreCache.clear();
    interestRes = (state.interests || []).map(k => {
      const f = fold(k).trim();
      if (!f) return null;
      const pat = f.split(/[\s-]+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s-]*");
      return { label: k, re: new RegExp("\\b" + pat + "\\w*", "i") };
    }).filter(Boolean);
    return interestRes;
  }
  function interestScore(it) {
    const ms = interestMatchers();
    if (!ms.length) return { score: 0, hits: [] };
    const c = scoreCache.get(it.doi);
    if (c) return c;
    const t = fold(it.title), a = fold(it.abstract);
    let score = 0; const hits = [];
    ms.forEach(m => {
      const inT = m.re.test(t), inA = m.re.test(a);
      if (inT || inA) { score += (inT ? 3 : 0) + (inA ? 1 : 0); hits.push(m.label); }
    });
    const r = { score, hits };
    scoreCache.set(it.doi, r);
    return r;
  }
  function sortList(list) {
    if (state.sort !== "best") return list;
    return list.slice().sort((a, b) => (interestScore(b).score - interestScore(a).score) || (b.date - a.date));
  }

  const hayCache = new WeakMap(); // searchable text per paper, so typing stays quick with thousands of papers
  function haystack(x) {
    let t = hayCache.get(x);
    if (!t) { const j = infoFor(x.issn); t = fold(`${x.title} ${x.abstract} ${x.authors} ${(x.au || []).join(" ")} ${j?.title || ""} ${shortOf(j)}`); hayCache.set(x, t); }
    return t;
  }
  function applyFilters(list) {
    if (topicFilter) list = list.filter(x => topicOf(x.issn).id === topicFilter);
    if (interestOnly) list = list.filter(x => interestScore(x).score > 0);
    if (journalFilter) list = list.filter(x => x.issn === journalFilter);
    const ts = terms();
    if (ts.length) list = list.filter(x => {
      const note = state.notes?.[x.doi];
      const hay = haystack(x) + (note ? " " + fold(note) : "");
      return ts.every(t => hay.includes(t));
    });
    return list;
  }
  function highlight(text) {
    const ts = terms().filter(t => t.length > 1);
    if (!ts.length) return text;
    const re = new RegExp("(" + ts.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "gi");
    return text.split(re).map((part, i) => i % 2 ? h("mark", {}, part) : part);
  }

  // ---------- welcome: pick subjects, start with a few key journals each ----------
  // Areas are shown as cards; opening one shows its subjects. Big general journals are a separate choice.
  const chosen = new Set();
  let openArea = null;
  const AREA_ICONS = {
    health: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/><path d="M8 12h2l1-2 2 4 1-2h2"/>',
    life: '<path d="M5 19c0-8 5-13 14-14 0 9-5 14-13 14"/><path d="M5 19c3-4 6-7 10-9"/>',
    physical: '<circle cx="12" cy="12" r="1.5"/><ellipse cx="12" cy="12" rx="9" ry="3.6"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(120 12 12)"/>',
    earth: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5s1.2-6.1 3.8-8.5z"/>',
    tech: '<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M10 7V4M14 7V4M10 20v-3M14 20v-3M7 10H4M7 14H4M20 10h-3M20 14h-3"/>',
    society: '<circle cx="9" cy="9" r="3"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="16.5" cy="8" r="2.4"/><path d="M15.5 13.2c2.6-.3 4.6 1.3 5 4.3"/>',
    arts: '<path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z"/><path d="M12 6.5v13"/>',
    general: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>'
  };
  function areaIcon(id) {
    const span = h("span", { class: "area-icon", "aria-hidden": "true" });
    span.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${AREA_ICONS[id] || ""}</svg>`;
    return span;
  }
  const areaOf = (topicId) => AREAS.find(a => a.topics.some(t => t.id === topicId));
  const startsWith = (t) => {
    const names = t.start.map(i => catalogByIssn.get(i)).map(e => e.short || e.title);
    return names.slice(0, 2).join(", ") + (names.length > 2 ? ` and ${names.length - 2} more` : "");
  };

  function welcome() {
    const picked = () => TOPICS.filter(t => chosen.has(t.id)).flatMap(t => t.start).map(i => catalogByIssn.get(i));
    const boxes = new Map(), cards = [];
    const sync = () => { cards.forEach(c => c.sync()); syncBar(); };
    const toggle = (id, on) => { on ? chosen.add(id) : chosen.delete(id); const b = boxes.get(id); if (b) b.checked = on; sync(); };
    const subjectRow = (t) => {
      const box = h("input", { type: "checkbox" });
      box.checked = chosen.has(t.id);
      box.addEventListener("change", () => toggle(t.id, box.checked));
      boxes.set(t.id, box);
      return h("label", { class: "subject" }, box, h("span", {}, h("b", {}, t.label), h("small", {}, "Starts with " + startsWith(t))));
    };

    const main = AREAS.filter(a => a.id !== "general"), general = AREAS.find(a => a.id === "general");
    const grid = h("div", { class: "area-grid" }, ...main.map(a => {
      const id = `area-${a.id}`, count = h("span", { class: "area-count" });
      const head = h("button", { class: "area-head", type: "button", "aria-controls": id, onclick: () => { openArea = openArea === a.id ? null : a.id; sync(); } },
        areaIcon(a.id),
        h("span", { class: "area-text" }, h("b", {}, a.label), h("small", {}, a.topics.map(t => t.label).join(" · "))),
        count, h("span", { class: "chev", "aria-hidden": "true" }));
      const panel = h("fieldset", { class: "area-panel", id }, h("legend", { class: "sr-only" }, a.label), ...a.topics.map(subjectRow));
      const card = h("div", { class: "area-card", style: `--ac: var(--t${a.color})` }, head, panel);
      cards.push({ sync: () => {
        const open = openArea === a.id, n = a.topics.filter(t => chosen.has(t.id)).length;
        card.classList.toggle("open", open); card.classList.toggle("has-picks", n > 0);
        head.setAttribute("aria-expanded", String(open)); panel.hidden = !open;
        count.textContent = n ? `${n} picked` : "";
      } });
      return card;
    }));
    const broad = general?.topics[0];
    const extra = broad ? h("div", { class: "area-card general", style: `--ac: var(--t${general.color})` },
      h("label", { class: "general-row" }, (() => { const b = h("input", { type: "checkbox" }); b.checked = chosen.has(broad.id); b.addEventListener("change", () => toggle(broad.id, b.checked)); boxes.set(broad.id, b); return b; })(),
        areaIcon("general"),
        h("span", { class: "area-text" }, h("b", {}, "Also follow the big general journals"),
          h("small", {}, `${broad.start.map(i => catalogByIssn.get(i).title).join(" and ")}, which cover every subject. About ${num(broad.start.reduce((s, i) => s + catalogByIssn.get(i).perMonth, 0))} papers a month.`)))) : null;

    const go = h("button", { class: "btn primary", type: "button", onclick: () => {
      const list = picked();
      list.forEach(e => setFollow(e, true));
      chosen.clear(); openArea = null; touch(); save();
      window.scrollTo({ top: 0 });
      render(); refresh();
      toast(`Following ${list.length} journals. Change them any time in Journals & settings.`, { label: "Open", run: () => openDialog("journals") });
    } }, "Start reading");
    const sum = h("b", { class: "bar-sum", role: "status" }), picks = h("div", { class: "picks" });
    function syncBar() {
      const es = picked(), rate = es.reduce((s, e) => s + e.perMonth, 0);
      go.disabled = !es.length;
      sum.replaceChildren(es.length ? `${es.length} journals · about ${num(rate)} papers a month` : "Pick one or more subjects",
        rate > 500 ? h("span", { class: "warn" }, " · that's a lot") : "");
      const ts = TOPICS.filter(t => chosen.has(t.id));
      picks.replaceChildren(...(ts.length ? ts.map(t => h("span", { class: "pick", style: `--ac: var(--t${areaOf(t.id).color})` }, t.label,
        h("button", { type: "button", "aria-label": `Remove ${t.label}`, onclick: () => toggle(t.id, false) }, "×")))
        : [h("small", {}, "Open an area to see its subjects. You'll start with a few key journals in each.")]));
    }
    sync();
    return h("section", { class: "welcome", "aria-labelledby": "welcomeTitle" },
      h("div", {}, h("h2", { id: "welcomeTitle" }, "What do you want to follow?"),
        h("p", {}, "Choose your subjects and Stratum will gather new papers from their key journals in one place. You can change your journals at any time.")),
      grid, extra,
      h("div", { class: "welcome-bar" }, sum, picks, go),
      h("div", { class: "row" },
        h("button", { class: "btn", type: "button", onclick: () => openDialog("journals") }, "Choose journals myself"),
        h("button", { class: "btn quiet", type: "button", onclick: () => openDialog("backup") }, "Restore a backup")),
      h("p", { class: "hint" }, "No account needed. Your choices are stored only in this browser. ", h("a", { href: "/about" }, "How Stratum works")));
  }

  // the feed is drawn a screenful at a time; more is added as you scroll
  const STEP = 60;
  let shown = STEP, feedKey = "", lastGroup = "";
  const moreObserver = "IntersectionObserver" in window
    ? new IntersectionObserver((es) => { if (es.some(e => e.isIntersecting)) showMore(); }, { rootMargin: "900px 0px" }) : null;
  function paintCards(from, to) {
    const feed = $("#feed"), readSet = new Set(state.read);
    moreObserver?.disconnect();
    feed.querySelector(".more")?.remove();
    lastList.slice(from, to).forEach(it => {
      const g = state.sort === "best" ? matchGroup(it) : groupLabel(it.date);
      if (g !== lastGroup) { feed.append(h("h2", { class: "day-group" }, g)); lastGroup = g; }
      feed.append(card(it, readSet.has(it.doi)));
    });
    if (lastList.length > to) {
      const more = h("div", { class: "more" }, h("button", { class: "btn", type: "button", onclick: showMore }, `Show more (${num(lastList.length - to)} left)`));
      feed.append(more);
      moreObserver?.observe(more);
    }
    watchCovers();
  }
  function showMore() {
    if (shown >= lastList.length) return;
    const from = shown;
    shown += STEP;
    paintCards(from, shown);
    applySelection(false);
  }

  // light or dark: "auto" follows the device; theme.js applies the choice early on page load
  function applyTheme() {
    const t = state.theme === "light" || state.theme === "dark" ? state.theme : null, root = document.documentElement;
    if ((root.getAttribute("data-theme") || null) !== t) t ? root.setAttribute("data-theme", t) : root.removeAttribute("data-theme");
    document.querySelectorAll("#themeSeg button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.themeChoice === (t || "auto"))));
  }
  function render() {
    applyTheme(); // also covers restoring a backup
    const readSet = new Set(state.read);
    const feedAll = inFeed();
    const unreadAll = feedAll.filter(x => !readSet.has(x.doi));
    $("#tab-unread").textContent = `Unread ${unreadAll.length}`;
    $("#tab-all").textContent = "All";
    $("#tab-saved").textContent = `Saved ${Object.keys(state.saved).length}`;
    document.querySelectorAll(".views button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.view === view)));
    $("#windowSel").value = String(state.windowDays);
    $("#sortSel").value = state.sort || "new";

    if (!loading) {
      const at = lastUpdated(), when = at ? `Updated ${ago(at)}` : "Not updated yet";
      setStatus(`${when} · ${state.journals.length} journal${state.journals.length === 1 ? "" : "s"}`);
    }

    // topic chips, with unread counts
    const base = view === "saved" ? Object.values(state.saved) : (view === "unread" ? unreadAll : feedAll);
    const countBy = {};
    base.forEach(x => { const t = topicOf(x.issn).id; countBy[t] = (countBy[t] || 0) + 1; });
    const usedTopics = TOPICS.filter(t => state.journals.some(j => (j.topic || "other") === t.id));
    $("#chips").replaceChildren(
      h("button", { class: "chip", type: "button", "aria-pressed": String(!topicFilter), onclick: () => { topicFilter = null; render(); } }, "All subjects"),
      h("button", { class: "chip star", type: "button", "aria-pressed": String(interestOnly), title: (state.interests || []).length ? "Only papers matching your interests" : "Choose words to highlight in new papers",
        onclick: () => { if (!(state.interests || []).length) { openDialog("interests"); return; } interestOnly = !interestOnly; render(); } },
        ...((state.interests || []).length ? ["★ My interests", h("span", { class: "n" }, String(base.filter(x => interestScore(x).score > 0).length))] : ["★ Add interests"])),
      ...usedTopics.map(t => h("button", {
        class: "chip", type: "button", style: `--jc: var(--t${t.c})`, "aria-pressed": String(topicFilter === t.id), title: t.label,
        onclick: () => { topicFilter = topicFilter === t.id ? null : t.id; if (topicFilter) journalFilter = null; render(); }
      }, h("span", { class: "swatch" }), t.short, h("span", { class: "n" }, String(countBy[t.id] || 0))))
    );

    updateChipArrows();
    renderNotices();
    renderJournalSelect();
    $("#clearQ").hidden = !query;
    $("#qHint").hidden = !!query;
    document.querySelectorAll(".layout button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.layout === state.layout)));

    const feed = $("#feed"), none = !state.journals.length, start = none && view !== "saved";
    $(".bar").hidden = none && !Object.keys(state.saved).length;
    $("#refreshBtn").hidden = $("#focusBtn").hidden = $("#keysBtn").hidden = none;
    $("#soundBtn").hidden = none && !Sound.mode; // it would cover the topics on a phone
    feed.classList.toggle("welcoming", start);
    feed.classList.toggle("list", !start && state.layout === "list");
    feed.classList.toggle("network", !start && state.layout === "network");
    if (start) {
      setStatus("New papers from the journals you choose");
      $("#markAllBtn").hidden = true;
      lastList = [];
      feed.replaceChildren(welcome());
      return;
    }
    if (state.layout === "network") {
      $("#markAllBtn").hidden = true;
      renderNetwork(feed);
      return;
    }
    if (net && net.sim) net.sim.stop();
    const list = visibleItems();
    const key = [view, topicFilter, journalFilter, interestOnly, query, state.sort, state.windowDays, state.layout].join("|");
    if (key !== feedKey) { feedKey = key; shown = STEP; }
    lastList = list; lastGroup = "";
    feed.replaceChildren();

    if (!list.length) {
      if (view === "saved") feed.append(emptyState("Nothing saved", "Press Save on an article to keep it here for later."));
      else if (offline() && !lastUpdated()) feed.append(emptyState("No papers yet", "Connect to the internet to load your journals for the first time."));
      else if (loading || !lastUpdated()) feed.append(emptyState("Fetching articles…", "This takes a few seconds the first time."));
      else if (query || journalFilter) feed.append(emptyState("No papers match", query ? `Nothing here contains “${query}”. Try fewer words, the All tab, or a longer time window.` : "This journal has nothing in this view and time window.", "Clear search and journal", clearSearch));
      else if (view === "unread") feed.append(emptyState("You're all caught up", "Nothing unread in this time window.", "Show all articles", () => setView("all")));
      else feed.append(emptyState("No articles in this window", "Try a longer time window above."));
    } else {
      if (view === "saved") feed.append(savedTools(list));
      paintCards(0, shown);
    }
    applySelection(false);

    const unread = view === "saved" ? 0 : list.filter(x => !readSet.has(x.doi)).length;
    $("#markAllBtn").hidden = !unread;
    $("#markAllBtn").textContent = `Mark ${unread === 1 ? "this paper" : `all ${num(unread)} papers`} as read`;
  }

  function matchGroup(it) {
    const sc = interestScore(it).score;
    return sc >= 4 ? "Strong match" : sc > 0 ? "Some match" : "Everything else";
  }
  function groupLabel(ts) {
    if (!ts) return "Undated";
    const d = Math.floor((Date.now() - ts) / 86400000);
    if (d <= 0) return "Today";
    if (d === 1) return "Yesterday";
    if (d < 7) return "This week";
    if (d < 14) return "Last week";
    return new Date(ts).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  }

  // ---------- cover art: a unique layered "stratigraphy" for each paper ----------
  function hashStr(str) {
    let x = 2166136261;
    for (let i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619); }
    return x >>> 0;
  }
  function rng(seed) {
    return () => {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function drawWaves(ctx, w, hgt, seed, color) {
    const r = rng(hashStr(seed || "x"));
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.07;
    ctx.fillRect(0, 0, w, hgt);
    const n = 4 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
      const baseY = hgt * (i + 0.6) / (n + 0.4) + (r() - 0.5) * 6;
      const waves = [0, 1, 2].map(() => ({ a: (r() * 5 + 1) / (1 + i * 0.15), f: (r() * 3 + 0.5) * Math.PI * 2 / w, p: r() * Math.PI * 2 }));
      const tilt = (r() - 0.5) * 10;
      ctx.beginPath();
      ctx.moveTo(0, hgt);
      for (let x = 0; x <= w; x += 4) {
        let y = baseY + tilt * (x / w - 0.5);
        for (const wv of waves) y += wv.a * Math.sin(x * wv.f + wv.p);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, hgt);
      ctx.closePath();
      ctx.globalAlpha = 0.07 + 0.06 * i;
      ctx.fill();
    }
    ctx.globalAlpha = 0.75;
    const finds = 2 + Math.floor(r() * 5);
    for (let k = 0; k < finds; k++) {
      const x = r() * w, y = hgt * (0.45 + r() * 0.5), rad = 1.2 + r() * 2.3;
      ctx.beginPath();
      if (r() < 0.5) ctx.arc(x, y, rad, 0, Math.PI * 2);
      else { ctx.moveTo(x, y - rad * 1.4); ctx.lineTo(x + rad * 1.3, y + rad); ctx.lineTo(x - rad * 1.3, y + rad); ctx.closePath(); }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // the figure floats on the strata: soft shadow, rounded corners, and the waves faintly showing through
  function drawFigure(ctx, w, hgt, img, alpha) {
    const pad = Math.max(12, Math.min(w, hgt) * 0.09);
    const s = Math.min((w - 2 * pad) / img.naturalWidth, (hgt - 2 * pad) / img.naturalHeight);
    const iw = img.naturalWidth * s, ih = img.naturalHeight * s;
    const x = (w - iw) / 2, y = (hgt - ih) / 2, rad = 7;
    const path = () => { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, iw, ih, rad) : ctx.rect(x, y, iw, ih); };
    ctx.save();
    ctx.globalAlpha = alpha * 0.9;
    ctx.shadowColor = "rgba(0, 0, 0, 0.28)"; ctx.shadowBlur = 18; ctx.shadowOffsetY = 5;
    path(); ctx.fillStyle = "#ffffff"; ctx.fill();
    ctx.restore();
    ctx.save();
    path(); ctx.clip();
    ctx.globalAlpha = alpha * 0.93;
    ctx.drawImage(img, x, y, iw, ih);
    ctx.restore();
  }

  const imgCache = new Map();
  function loadImg(url) {
    if (imgCache.has(url)) return imgCache.get(url);
    const p = new Promise((res, rej) => {
      const im = new Image();
      im.referrerPolicy = "no-referrer";
      im.decoding = "async";
      im.onload = () => (im.naturalWidth < 60 || im.naturalHeight < 40) ? rej(new Error("tiny")) : res(im);
      im.onerror = () => rej(new Error("load"));
      im.src = url;
    });
    p.catch(() => badImages.add(url));
    imgCache.set(url, p);
    return p;
  }
  async function firstImage(urls) {
    for (const u of urls) { try { return await loadImg(u); } catch (e) {} }
    throw new Error("none");
  }
  const shownOnce = new Set();

  function drawCover(cv) {
    const w = cv.clientWidth, hgt = cv.clientHeight;
    if (!w || !hgt) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(w * dpr); cv.height = Math.round(hgt * dpr);
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const color = getComputedStyle(cv).getPropertyValue("--jc").trim() || getComputedStyle(cv).color;
    const seed = cv.dataset.seed;
    drawWaves(ctx, w, hgt, seed, color);
    const urls = cv.dataset.imgs ? JSON.parse(cv.dataset.imgs).filter(u => !badImages.has(u)) : [];
    if (!urls.length) return;
    firstImage(urls).then(img => {
      if (!cv.isConnected) return;
      cv.dataset.src = img.src;
      cv.classList.add("zoomable");
      cv.setAttribute("title", "Click to enlarge the figure");
      const paint = (a) => { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, hgt); drawWaves(ctx, w, hgt, seed, color); drawFigure(ctx, w, hgt, img, a); };
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (shownOnce.has(img.src) || reduce) { paint(1); return; }
      shownOnce.add(img.src);
      const t0 = performance.now();
      const step = (now) => {
        const k = Math.min(1, (now - t0) / 450);
        paint(1 - Math.pow(1 - k, 3));
        if (k < 1 && cv.isConnected) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }).catch(() => {
      if (!cv.isConnected) return;
      cv.removeAttribute("data-imgs");
      if (cv.classList.contains("has-img")) { cv.classList.remove("has-img"); requestAnimationFrame(() => drawCover(cv)); }
    });
  }
  let coverObserver = null;
  function watchCovers() {
    if (coverObserver) coverObserver.disconnect();
    const cvs = document.querySelectorAll("canvas.cover:not([data-drawn])");
    if (!("IntersectionObserver" in window)) { cvs.forEach(drawCover); return; }
    coverObserver = new IntersectionObserver((entries) => {
      entries.forEach(e => { if (e.isIntersecting) { e.target.dataset.drawn = "1"; drawCover(e.target); coverObserver.unobserve(e.target); } });
    }, { rootMargin: "400px 0px" });
    cvs.forEach(cv => coverObserver.observe(cv));
  }
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => { if (!state.theme || state.theme === "auto") { render(); netDraw(); } });
  $("#themeSeg")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-theme-choice]");
    if (!b || b.dataset.themeChoice === (state.theme || "auto")) return;
    state.theme = b.dataset.themeChoice; save(); render(); netDraw(); // pictures and the network are redrawn in the new colours
  });
  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (state.layout === "network") netResize(); else render(); }, 250);
  });

  // ---------- topic chip scrolling ----------
  function updateChipArrows() {
    const c = $("#chips");
    const max = c.scrollWidth - c.clientWidth;
    $("#chipsLeft").hidden = c.scrollLeft <= 2;
    $("#chipsRight").hidden = c.scrollLeft >= max - 2;
  }
  $("#chips").addEventListener("scroll", updateChipArrows, { passive: true });
  $("#chipsLeft").addEventListener("click", () => { const c = $("#chips"); c.scrollBy({ left: -c.clientWidth * 0.7 }); });
  $("#chipsRight").addEventListener("click", () => { const c = $("#chips"); c.scrollBy({ left: c.clientWidth * 0.7 }); });
  window.addEventListener("resize", updateChipArrows);
  document.fonts?.ready?.then(updateChipArrows);

  document.querySelectorAll(".layout button").forEach(b => b.addEventListener("click", () => {
    if (state.layout === b.dataset.layout) return;
    state.layout = b.dataset.layout; state.layoutChosen = true; save(); render();
  }));

  // ---------- figure images ----------
  // Elsevier: graphical abstract, then figure 1. PLOS ONE: figure 1. Everything else: the strata pattern.
  // Elsevier's figures load from the publisher's website; they are on unless turned off in Settings → Reading.
  function imageCandidates(it) {
    if (it.pii) {
      if (!state.elsevierImages) return [];
      const id = it.pii.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
      return [`https://ars.els-cdn.com/content/image/1-s2.0-${id}-ga1.jpg`, `https://ars.els-cdn.com/content/image/1-s2.0-${id}-gr1.jpg`];
    }
    if (state.showImages && /^10\.1371\/journal\.pone\./i.test(it.doi || "")) return [`https://journals.plos.org/plosone/article/figure/image?size=medium&id=${it.doi}.g001`];
    return [];
  }
  const badImages = new Set();
  function coverFor(it) {
    const urls = imageCandidates(it).filter(u => !badImages.has(u));
    const cv = h("canvas", { class: "cover" + (urls.length ? " has-img" : ""), "data-seed": it.doi || it.title, "aria-hidden": "true",
      "data-imgs": urls.length ? JSON.stringify(urls) : null });
    cv.addEventListener("click", () => {
      if (!cv.dataset.src) return;
      const lb = $("#lightbox"), big = lb.querySelector("img");
      big.onerror = function () { this.onerror = null; this.src = cv.dataset.src; };
      big.src = cv.dataset.src.replace(/-(ga1|gr1)\.jpg$/, "-$1_lrg.jpg").replace("size=medium", "size=large");
      $("#figNote").textContent = (it.pii ? "Figure © the publisher." : "Figure from the paper in PLOS ONE, an open-access journal.") + " Click anywhere to close.";
      lb.showModal();
    });
    return cv;
  }

  // ---------- search and journal filter ----------
  let lastJournalKey = "";
  function renderJournalSelect() {
    const sel = $("#journalSel");
    if (journalFilter && !journalFor(journalFilter)) journalFilter = null;
    const key = state.journals.map(j => j.issn + j.topic).join(",");
    if (key !== lastJournalKey) {
      lastJournalKey = key;
      const groups = TOPICS.map(t => ({ t, js: state.journals.filter(j => (j.topic || "other") === t.id).sort((a, b) => a.title.localeCompare(b.title)) })).filter(g => g.js.length);
      sel.replaceChildren(h("option", { value: "" }, "All journals"),
        ...groups.map(g => h("optgroup", { label: g.t.label }, ...g.js.map(j => h("option", { value: j.issn }, j.title)))));
    }
    sel.value = journalFilter || "";
  }
  $("#lightbox").addEventListener("click", () => $("#lightbox").close());
  $("#journalSel").addEventListener("change", (e) => {
    journalFilter = e.target.value || null;
    if (journalFilter) topicFilter = null;
    render();
  });
  let qTimer;
  $("#q").addEventListener("input", (e) => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { query = e.target.value.trim(); render(); }, 160);
  });
  $("#q").addEventListener("keydown", (e) => { if (e.key === "Escape") { clearSearch(); e.target.blur(); } });
  function clearSearch() { query = ""; journalFilter = null; $("#q").value = ""; render(); }
  $("#clearQ").addEventListener("click", () => { query = ""; $("#q").value = ""; render(); $("#q").focus(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && !e.metaKey && !e.ctrlKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "") && !$("#journalsDlg").open) {
      e.preventDefault(); $("#q").focus();
    }
  });

  function emptyState(title, text, btnLabel, action) {
    return h("div", { class: "empty" },
      h("strong", {}, title), h("span", {}, text),
      btnLabel ? h("button", { class: "btn", type: "button", onclick: action }, btnLabel) : null);
  }

  function linkFor(it) {
    const p = (state.proxy || "").trim();
    const u = p ? p + it.url : it.url;
    return /^https?:/i.test(u) ? u : "#";
  }

  function card(it, isRead) {
    const saved = !!state.saved[it.doi];
    const open = openAbstracts.has(it.doi);
    const j = infoFor(it.issn);
    const absEl = it.abstract
      ? [h("p", { class: "abstract" + (open ? "" : " clamp") }, it.abstract),
         it.abstract.length > 240 ? h("button", { class: "text-btn", type: "button", onclick: () => { open ? openAbstracts.delete(it.doi) : openAbstracts.add(it.doi); render(); } }, open ? "Show less" : "Read abstract") : null]
      : []; // most publishers send no abstract to Crossref; saying so on every card is just noise

    const hits = interestScore(it).hits;
    // in the list, the drawn landscape is left out unless there is a real figure: a coloured edge marks the journal instead
    const cover = state.layout === "list" && !imageCandidates(it).some(u => !badImages.has(u)) ? null : coverFor(it);
    return h("article", { class: "card" + (isRead ? " is-read" : "") + (cover ? "" : " no-cover"), style: colorVar(it.issn), "data-doi": it.doi },
      cover,
      h("div", { class: "meta" },
        !isRead ? h("span", { class: "new-dot", title: "Unread" }) : null,
        h("span", { class: "jname", title: j ? j.title : "" }, shortOf(j) || "Journal"),
        h("span", { "aria-hidden": "true" }, "·"),
        h("time", { datetime: it.date ? new Date(it.date).toISOString().slice(0, 10) : null }, rel(it.date)),
        hits.length ? h("span", { class: "match", title: "Matches your interests" }, "★ " + hits.slice(0, 3).join(" · ")) : null),
      h("h3", { class: "title" }, h("a", { href: linkFor(it), target: "_blank", rel: "noopener", onclick: () => markRead(it.doi, true) }, highlight(it.title))),
      it.authors ? h("p", { class: "authors" }, it.authors) : null,
      ...absEl,
      h("div", { class: "actions" },
        h("a", { class: "btn primary", href: linkFor(it), target: "_blank", rel: "noopener", tabindex: "-1", "aria-hidden": "true", onclick: () => markRead(it.doi, true) }, "Open article ↗"),
        h("button", { class: "btn", type: "button", "aria-pressed": String(saved), onclick: () => toggleSave(it) }, saved ? "Saved" : "Save"),
        h("button", { class: "btn quiet", type: "button", onclick: () => markRead(it.doi, !isRead) }, isRead ? "Mark unread" : "Mark read")),
      saved ? noteInput(it) : null
    );
  }

  let noteTimer;
  function noteInput(it) {
    const inp = h("input", { class: "note", type: "text", placeholder: "Why did you save this? (optional note)", "aria-label": "Note for this paper", maxlength: "500" });
    inp.value = state.notes?.[it.doi] || "";
    inp.addEventListener("input", () => {
      state.notes = state.notes || {};
      const v = inp.value.trim();
      if (v) state.notes[it.doi] = v; else delete state.notes[it.doi];
      clearTimeout(noteTimer); noteTimer = setTimeout(save, 400);
    });
    return inp;
  }

  // ---------- export saved papers (Zotero, Mendeley, EndNote) ----------
  function download(name, text, mime) {
    const blob = new Blob([text], { type: mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  function familyFirst(n) { const p = n.split(" "); const fam = p.pop(); return p.length ? `${fam}, ${p.join(" ")}` : fam; }
  function authorsOf(it) {
    if (it.au && it.au.length) return it.au;
    return splitAuthors(it.authors).map(familyFirst);
  }
  function ymdSlash(ts) { const d = new Date(ts); return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}`; }
  function toRIS(items) {
    const L = [];
    items.forEach(it => {
      const j = infoFor(it.issn);
      L.push("TY  - JOUR", `TI  - ${it.title}`);
      authorsOf(it).forEach(a => L.push(`AU  - ${a}`));
      if (j) L.push(`T2  - ${j.title}`, `SN  - ${j.issn}`);
      if (it.date) L.push(`PY  - ${new Date(it.date).getUTCFullYear()}`, `DA  - ${ymdSlash(it.date)}`);
      if (it.doi) L.push(`DO  - ${it.doi}`);
      if (it.url) L.push(`UR  - ${it.url}`);
      if (it.abstract) L.push(`AB  - ${it.abstract}`);
      const note = state.notes?.[it.doi];
      if (note) L.push(`N1  - ${note}`);
      interestScore(it).hits.forEach(k => L.push(`KW  - ${k}`));
      L.push("ER  - ", "");
    });
    return L.join("\r\n");
  }
  function toBib(items) {
    const used = new Set();
    const esc = (t) => String(t || "").replace(/[{}]/g, "").replace(/([&%$#_])/g, "\\$1");
    return items.map(it => {
      const au = authorsOf(it);
      const fam = fold((au[0] || "anon").split(",")[0]).replace(/[^a-z]/g, "") || "anon";
      const yr = it.date ? new Date(it.date).getUTCFullYear() : "nd";
      const w = fold(it.title).split(/\s+/).find(x => x.length > 3 && !STOP.has(x))?.replace(/[^a-z]/g, "") || "paper";
      let key = `${fam}${yr}${w}`, n = 2;
      while (used.has(key)) key = `${fam}${yr}${w}${n++}`;
      used.add(key);
      const f = [
        `  title = {${esc(it.title)}}`,
        au.length ? `  author = {${au.map(esc).join(" and ")}}` : null,
        `  journal = {${esc(infoFor(it.issn)?.title)}}`,
        `  year = {${yr}}`,
        it.doi ? `  doi = {${it.doi}}` : null,
        it.url ? `  url = {${it.url}}` : null,
        it.abstract ? `  abstract = {${esc(it.abstract)}}` : null,
        state.notes?.[it.doi] ? `  note = {${esc(state.notes[it.doi])}}` : null
      ].filter(Boolean);
      return `@article{${key},\n${f.join(",\n")}\n}`;
    }).join("\n\n") + "\n";
  }
  function savedTools(list) {
    const stamp = ymd(Date.now());
    return h("div", { class: "saved-tools" },
      h("span", { class: "grow" }, `${list.length} saved paper${list.length === 1 ? "" : "s"} shown. Export them for Zotero (File → Import…), Mendeley or EndNote. Your notes come along.`),
      h("button", { class: "btn primary", type: "button", onclick: () => { download(`stratum-saved-${stamp}.ris`, toRIS(list), "application/x-research-info-systems"); toast(`Exported ${list.length} papers as RIS`); } }, "Export for Zotero (.ris)"),
      h("button", { class: "btn", type: "button", onclick: () => { download(`stratum-saved-${stamp}.bib`, toBib(list), "application/x-bibtex"); toast(`Exported ${list.length} papers as BibTeX`); } }, "BibTeX (.bib)"));
  }

  let toastTimer;
  function toast(msg, action) {
    const el = document.querySelector(".toast") || h("div", { class: "toast", role: "status" });
    (document.querySelector("dialog[open]") || document.body).append(el); // an open dialog covers everything outside it
    el.replaceChildren(msg, action ? h("button", { type: "button", onclick: () => { el.hidden = true; action.run(); } }, action.label) : "");
    el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, action ? 7000 : 2600);
  }

  // ---------- actions ----------
  const READ_MAX = 20000;
  function markRead(doi, yes) {
    const s = new Set(state.read);
    yes ? s.add(doi) : s.delete(doi);
    state.read = [...s].slice(-READ_MAX);
    save();
    setTimeout(render, 120); // let the link open before the card moves away
  }
  function toggleSave(it) {
    if (state.saved[it.doi]) delete state.saved[it.doi];
    else state.saved[it.doi] = it;
    save(); render();
    if (state.saved[it.doi]) {
      const el = cardEls().find(x => x.dataset.doi === it.doi);
      el?.querySelector(".note")?.focus({ preventScroll: true });
    }
  }
  function setView(v) { view = v; window.scrollTo({ top: 0 }); render(); }

  document.querySelectorAll(".views button").forEach(b => b.addEventListener("click", () => setView(b.dataset.view)));
  $("#windowSel").addEventListener("change", (e) => {
    state.windowDays = Number(e.target.value) || 14;
    save(); render();
    refresh(); // loads only the journals that don't reach back far enough yet
  });
  $("#refreshBtn").addEventListener("click", () => refresh(true));
  $("#markAllBtn").addEventListener("click", () => {
    const s = new Set(state.read);
    visibleItems().forEach(x => s.add(x.doi));
    state.read = [...s].slice(-READ_MAX);
    save(); render();
  });

  // ---------- settings ----------
  const dlg = $("#journalsDlg");
  const TABS = ["journals", "interests", "reading", "backup"];
  let tab = "journals";
  function showTab(name) {
    tab = name;
    TABS.forEach(t => {
      const b = $(`#settab-${t}`), on = t === name;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
      $(`#panel-${t}`).hidden = !on;
    });
    if (name === "interests") renderInterests();
    if (name === "backup") updateBackupInfo();
  }
  function openDialog(which) { // also used directly as a click handler, so "which" can be an event
    pick.q = ""; pick.remote = null; $("#pickQ").value = "";
    pick.first = new Set(state.journals.map(j => j.topic)); // subjects this reader follows are listed first
    $("#restoreConfirm").replaceChildren(); $("#bulkResult").textContent = "";
    fillReading(); renderPicker();
    showTab(TABS.includes(which) ? which : "journals");
    if (!dlg.open) dlg.showModal();
    $("#pickList").scrollTop = 0;
  }
  $("#journalsBtn").addEventListener("click", openDialog);
  $("#closeDlg").addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }); // a click outside the box
  dlg.addEventListener("close", () => { const t = document.querySelector(".toast"); if (t) document.body.append(t); render(); });
  $("#setNav").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) showTab(b.dataset.tab); });
  $("#setNav").addEventListener("keydown", (e) => {
    const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    showTab(TABS[(TABS.indexOf(tab) + d + TABS.length) % TABS.length]);
    $(`#settab-${tab}`).focus();
  });

  // ---------- settings: choosing journals ----------
  const pick = { q: "", show: "all", topic: "", remote: null, first: new Set(), rows: [], groups: [] };
  const issnsOf = (e) => [e.issn, ...(e.alt || [])];
  const followedAs = (e) => state.journals.find(j => issnsOf(e).includes(j.issn));
  const topicIdOf = (e) => { const t = followedAs(e)?.topic || e.topic; return topicById[t] ? t : "other"; };

  function setFollow(e, on) {
    const cur = followedAs(e);
    if (on && !cur) {
      const j = asJournal({ ...e, topic: topicIdOf(e) }), before = state.known[j.issn];
      if (before?.filter) j.filter = before.filter;
      if (before?.via) j.via = before.via;
      state.journals.push(j);
    }
    if (!on && cur) {
      state.known[cur.issn] = cur;
      state.journals = state.journals.filter(j => j !== cur);
      failed.delete(cur.issn);
    }
  }
  let followTimer;
  function followChanged() {
    touch(); save(); syncPicker();
    // wait a moment, so ticking several journals in a row doesn't redraw the feed each time
    clearTimeout(followTimer);
    followTimer = setTimeout(() => { render(); refresh(); }, 500);
  }
  function followMany(list, on, label) {
    const before = state.journals.slice();
    list.forEach(e => setFollow(e, on));
    followChanged();
    toast(`${on ? "Following" : "Unfollowed"} ${label}`, { label: "Undo", run: () => { state.journals = before; followChanged(); } });
  }

  // everything on offer: the built-in list plus journals this person added or followed before
  function offered() {
    const seen = new Set();
    const own = [...state.journals, ...Object.values(state.known)].filter(j => !catalogByIssn.has(j.issn) && !seen.has(j.issn) && seen.add(j.issn));
    return CATALOG.concat(own.map(j => ({ ...j, own: true })));
  }
  const plainWords = (q) => q.split(/[\s&,]+/).filter(w => w && w !== "and"); // Crossref finds nothing when a search contains "&"
  const sortName = (e) => e.title.replace(/^the /i, "");
  function matchesPick(e) {
    const q = fold(pick.q);
    if (!q) return true;
    if (issnOk(pick.q)) return issnsOf(e).includes(normIssn(pick.q));
    const hay = fold(`${e.title} ${e.short || ""} ${issnsOf(e).join(" ")} ${topicById[topicIdOf(e)].label}`);
    return plainWords(q).every(w => hay.includes(w));
  }
  function aboutJournal(e) {
    if (e.quiet) return "No papers in the last two years";
    const rate = e.perMonth ? `About ${num(e.perMonth)} paper${e.perMonth === 1 ? "" : "s"} a month` : "";
    return [rate, e.publisher].filter(Boolean).join(" · ") || `ISSN ${e.issn}`;
  }
  function topicOptions() {
    return [...AREAS.map(a => h("optgroup", { label: a.label }, ...a.topics.map(t => h("option", { value: t.id }, t.label)))), h("option", { value: "other" }, "Other")];
  }
  function journalRow(e) {
    const box = h("input", { type: "checkbox" });
    box.addEventListener("change", () => { setFollow(e, box.checked); followChanged(); });
    const note = h("span", { class: "jstate" });
    const sel = e.own ? h("select", { "aria-label": `Subject for ${e.title}` }, ...topicOptions()) : null;
    sel?.addEventListener("change", () => {
      const j = followedAs(e);
      if (j) { j.topic = sel.value; save(); render(); syncPicker(); }
    });
    const old = (followedAs(e) || state.known[e.issn])?.filter === "topics";
    const only = isBig(e) ? h("select", { "aria-label": `Which papers from ${e.title}` },
      h("option", { value: "" }, "All papers"), h("option", { value: "interests" }, "Only my interests"),
      old ? h("option", { value: "topics" }, EARLY_LABEL) : null) : null;
    only?.addEventListener("change", () => {
      const j = followedAs(e);
      if (!j) return;
      if (only.value) j.filter = only.value; else delete j.filter;
      followChanged();
    });
    pick.rows.push({ e, box, note, sel, only });
    return h("li", { class: "jpick" },
      h("label", { title: `ISSN ${issnsOf(e).join(", ")}` }, box, h("span", { class: "jt" }, h("b", {}, e.title), h("small", {}, aboutJournal(e), note))), only, sel);
  }

  function renderPicker() {
    pick.rows = []; pick.groups = [];
    const list = offered().filter(e => matchesPick(e) && (pick.show === "all" || followedAs(e)) && (!pick.topic || topicIdOf(e) === pick.topic));
    const order = [...TOPICS.filter(t => pick.first.has(t.id)), ...TOPICS.filter(t => !pick.first.has(t.id))];
    const groups = order.map(t => ({ t, es: list.filter(e => topicIdOf(e) === t.id).sort((a, b) => sortName(a).localeCompare(sortName(b))) })).filter(g => g.es.length);
    $("#pickGroups").replaceChildren(...groups.map(({ t, es }) => {
      const count = h("span", { class: "n" }), all = h("button", { class: "text-btn", type: "button" });
      all.addEventListener("click", () => {
        const on = !es.every(followedAs);
        followMany(es, on, `${es.length} ${es.length === 1 ? "journal" : "journals"} in ${t.short}`);
      });
      pick.groups.push({ es, count, all });
      return h("section", { "aria-label": t.label, style: `--jc: var(--t${t.c})` },
        h("div", { class: "jgroup-head" }, h("span", { class: "swatch" }), h("h4", {}, t.label), count, pick.q ? null : all),
        h("ul", { class: "jpicks" }, ...es.map(journalRow)));
    }));
    renderRemote(list);
    $("#pickClear").hidden = !pick.q;
    $("#bulkBox").hidden = !!pick.q || pick.show === "mine";
    document.querySelectorAll("#pickShow button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.show === pick.show)));
    $("#pickTopic").value = pick.topic;
    syncPicker();
  }

  // below the built-in list: matches from Crossref, or a line explaining why the list is empty
  function renderRemote(list) {
    const box = $("#pickMore"), r = pick.remote, out = [];
    const note = (...kids) => out.push(h("p", { class: "pick-note" }, ...kids));
    const shown = new Set(list.flatMap(issnsOf));
    if (!pick.q) {
      if (!list.length) note(pick.show === "mine"
        ? (pick.topic ? "You're not following any journals in this subject." : "You're not following any journals yet.")
        : "No journals are listed under this subject.",
        h("button", { class: "btn", type: "button", onclick: () => { pick.show = "all"; pick.topic = ""; renderPicker(); } }, "Show all journals"));
    } else if (r?.state === "wait") note(list.length ? "Looking for more in Crossref…" : "Not in the list here. Looking in Crossref…");
    else if (r?.state === "error") note("Couldn't reach Crossref to look for more.", h("button", { class: "btn", type: "button", onclick: searchCrossref }, "Try again"));
    else if (r?.state === "done") {
      const more = r.found.filter(e => !issnsOf(e).some(i => shown.has(i)));
      if (more.length) out.push(h("section", { "aria-label": "More journals from Crossref", style: "--jc: var(--t0)" },
        h("div", { class: "jgroup-head" }, h("h4", {}, "More journals from Crossref"), h("span", { class: "n" }, String(more.length))),
        h("ul", { class: "jpicks" }, ...more.map(journalRow))));
      else if (!list.length) note(`No journal matches “${pick.q}”. Check the spelling, or try its ISSN.`);
    } else if (!list.length) note("Not in the list here. Type at least three letters to look in Crossref.");
    box.replaceChildren(...out);
  }

  function syncPicker() {
    const mine = state.journals.length;
    $("#navJournals").textContent = String(mine);
    $("#navInterests").textContent = String((state.interests || []).length);
    if (!dlg.open && !pick.rows.length) return;
    $("#pickShow [data-show=mine]").textContent = `Following ${mine}`;
    const since = daysAgo(state.windowDays);
    pick.rows.forEach(({ e, box, note, sel, only }) => {
      const j = followedAs(e);
      box.checked = !!j;
      if (sel) { sel.hidden = !j; sel.value = topicIdOf(e); }
      if (only) { only.hidden = !j; only.value = j?.filter || ""; }
      let text = "", bad = false;
      if (j) {
        const r = store.get(j.issn);
        if (j.filter === "interests" && !(state.interests || []).length) text = "Add words under Interests first";
        else if (busy.has(j.issn) || (needsLoad(j) && (!r || (r.filter || "") !== filterKey(j)))) text = "Loading papers…";
        else if (failed.has(j.issn)) { text = "Couldn't load, press Refresh to retry"; bad = true; }
        else if (r) text = `${num(r.items.filter(x => x.date >= since).length)} in your feed`;
      }
      note.textContent = text ? ` · ${text}` : "";
      note.classList.toggle("bad", bad);
    });
    pick.groups.forEach(({ es, count, all }) => {
      const n = es.filter(followedAs).length;
      count.textContent = `${n} of ${es.length}`;
      all.textContent = n === es.length ? "Unfollow all" : "Follow all";
    });
    const rate = state.journals.filter(j => !j.filter).reduce((s, j) => s + (catalogByIssn.get(j.issn)?.perMonth || j.perMonth || 0), 0);
    $("#footFollow").replaceChildren("Following ", h("b", {}, `${mine} journal${mine === 1 ? "" : "s"}`), rate ? `, about ${num(rate)} papers a month` : "");
    $("#footLoad").textContent = loading ? loadText() : !mine ? "Tick a journal to start" : state.journals.some(j => failed.has(j.issn)) ? "Some journals couldn't load" : "Feed is up to date";
  }

  function fromCrossref(m) {
    const issns = [...new Set(m.ISSN || [])];
    const known = issns.map(i => catalogByIssn.get(i)).find(Boolean);
    if (known) return known;
    const y = new Date().getUTCFullYear(), by = Object.fromEntries(m.breakdowns?.["dois-by-issued-year"] || []);
    const year = Math.max(by[y] || 0, by[y - 1] || 0);
    return { issn: issns[0], alt: issns.slice(1), title: plain(m.title) || issns[0], publisher: plain(m.publisher), topic: pick.topic || "other", perMonth: year ? Math.max(1, Math.round(year / 12)) : 0, quiet: !year, own: true };
  }
  async function searchCrossref() {
    const q = pick.q, run = (pick.remote = { state: "wait" });
    renderPicker();
    try {
      let ms;
      if (issnOk(q)) {
        try { ms = [(await crossref(`/journals/${normIssn(q)}`, {}, true)).message]; }
        catch (e) { if (e.status !== 404) throw e; ms = []; }
      } else ms = (await crossref("/journals", { query: plainWords(q).join(" ") || q, rows: 20 }, true)).message.items;
      run.found = ms.filter(m => m.ISSN?.length).map(fromCrossref);
      run.state = "done";
    } catch (e) { run.state = "error"; }
    if (pick.remote === run) renderPicker(); // ignore answers to an older search
  }
  let pickTimer;
  $("#pickQ").addEventListener("input", (e) => {
    pick.q = e.target.value.trim(); pick.remote = null;
    if (pick.q) { pick.show = "all"; pick.topic = ""; } // search everything, not just the current filter
    clearTimeout(pickTimer);
    if (pick.q.length >= 3) { pick.remote = { state: "wait" }; pickTimer = setTimeout(searchCrossref, 500); }
    renderPicker();
    $("#pickList").scrollTop = 0;
  });
  $("#pickQ").addEventListener("keydown", (e) => { if (e.key === "Escape" && pick.q) { e.preventDefault(); $("#pickClear").click(); } });
  $("#pickForm").addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(pickTimer); if (pick.q && pick.remote?.state !== "done") searchCrossref(); });
  $("#pickClear").addEventListener("click", () => { clearTimeout(pickTimer); pick.q = ""; pick.remote = null; $("#pickQ").value = ""; renderPicker(); $("#pickQ").focus(); });
  const clearPickSearch = () => { clearTimeout(pickTimer); pick.q = ""; pick.remote = null; $("#pickQ").value = ""; };
  $("#pickShow").addEventListener("click", (e) => { const b = e.target.closest("[data-show]"); if (b) { clearPickSearch(); pick.show = b.dataset.show; renderPicker(); $("#pickList").scrollTop = 0; } });
  $("#pickTopic").replaceChildren(h("option", { value: "" }, "All subjects"), ...topicOptions());
  $("#pickTopic").addEventListener("change", (e) => { clearPickSearch(); pick.topic = e.target.value; renderPicker(); $("#pickList").scrollTop = 0; });

  $("#bulkBtn").addEventListener("click", async () => {
    const btn = $("#bulkBtn"), out = $("#bulkResult");
    const found = [...new Set(($("#bulkInput").value.match(/\b\d{4}-?\d{3}[\dXx]\b/g) || []).map(normIssn))];
    if (!found.length) { out.textContent = "No ISSNs found. An ISSN looks like 1234-5678, and the last digit can be X."; return; }
    const wanted = found.filter(i => !followedAs(catalogByIssn.get(i) || { issn: i }) && !state.journals.some(j => j.alt?.includes(i)));
    if (!wanted.length) { out.textContent = "You already follow all of these."; return; }
    btn.disabled = true;
    const added = [], missing = [], unsure = [];
    for (const [k, issn] of wanted.entries()) {
      out.textContent = `Looking up ${k + 1} of ${wanted.length}…`;
      try {
        const e = catalogByIssn.get(issn) || fromCrossref((await crossref(`/journals/${issn}`, {}, true)).message);
        if (!followedAs(e)) { setFollow(e, true); added.push(e.title); }
      } catch (err) { (err.status === 404 ? missing : unsure).push(issn); }
    }
    btn.disabled = false;
    if (added.length) { followChanged(); renderPicker(); }
    $("#bulkInput").value = [...missing, ...unsure].join("\n");
    out.textContent = [
      added.length ? `Now following ${added.join(", ")}.` : "",
      missing.length ? `Not in Crossref: ${missing.join(", ")}. Check the numbers, which are still in the box.` : "",
      unsure.length ? `Couldn't look up ${unsure.join(", ")} just now. Try those again.` : ""
    ].filter(Boolean).join(" ");
  });

  // ---------- settings: interests ----------
  function setInterests(list) {
    const seen = new Set();
    state.interests = list.map(x => x.trim()).filter(x => x && !seen.has(fold(x)) && seen.add(fold(x)));
    interestKey = null; if (net) net.key = null;
    if (!state.interests.length) interestOnly = false;
    save(); renderInterests(); syncPicker(); render();
    clearTimeout(followTimer);
    followTimer = setTimeout(refresh, 800); // journals narrowed to your interests load again
  }
  function renderInterests() {
    const list = state.interests || [], feed = inFeed(), counts = {};
    let any = 0;
    feed.forEach(x => { const { hits } = interestScore(x); if (hits.length) any++; hits.forEach(k => { counts[k] = (counts[k] || 0) + 1; }); });
    $("#interestTags").replaceChildren(...list.map(k => h("span", { class: "tag" }, k, h("small", { title: "Papers in your feed that mention it" }, num(counts[k] || 0)),
      h("button", { type: "button", "aria-label": `Remove ${k}`, onclick: () => setInterests(list.filter(x => x !== k)) }, "×"))));
    $("#interestInfo").textContent = !list.length ? "Nothing added yet, so no papers get a ★."
      : feed.length ? `${num(any)} of the ${num(feed.length)} papers in your feed mention at least one of these. The number beside each word is how many mention it.` : "";
  }
  $("#interestForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const inp = $("#interestInput"), add = inp.value.split(/[\n,;]+/);
    if (inp.value.trim()) setInterests([...(state.interests || []), ...add]);
    inp.value = ""; inp.focus();
  });
  $("#interestInput").addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text") || "";
    if (/[\n,;]/.test(text)) { e.preventDefault(); setInterests([...(state.interests || []), ...text.split(/[\n,;]+/)]); }
  });

  // ---------- settings: reading ----------
  const isWeb = (s) => /^https?:\/\/[^\s/]+/i.test(s);
  const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
  function feedback(sel, text, bad) { const el = $(sel); el.textContent = text; el.classList.toggle("bad", !!bad); }
  function fillReading() {
    $("#imgToggle").checked = state.showImages !== false; $("#elsToggle").checked = !!state.elsevierImages;
    $("#proxyInput").value = state.proxy || ""; $("#emailInput").value = state.email || "";
    checkProxy(); checkEmail();
  }
  function checkProxy() {
    const v = $("#proxyInput").value.trim();
    if (!v) feedback("#proxyInfo", "Off. Papers open on the publisher's site.");
    else if (isWeb(v)) feedback("#proxyInfo", `On. Links will look like ${v}https://doi.org/10.1016/…`);
    else feedback("#proxyInfo", "Not saved yet. The link has to start with https://", true);
    return !v || isWeb(v) ? v : null;
  }
  function checkEmail() {
    const v = $("#emailInput").value.trim();
    if (!v) feedback("#emailInfo", "Off. Journals load one at a time.");
    else if (isEmail(v)) feedback("#emailInfo", "On. Journals load three at a time.");
    else feedback("#emailInfo", "Not saved yet. Finish typing the address.", true);
    return !v || isEmail(v) ? v : null;
  }
  $("#imgToggle").addEventListener("change", (e) => { state.showImages = e.target.checked; save(); });
  $("#elsToggle").addEventListener("change", (e) => { state.elsevierImages = e.target.checked; state.figuresAsked = true; save(); render(); });
  $("#proxyInput").addEventListener("input", () => { const v = checkProxy(); if (v !== null) { state.proxy = v; save(); } });
  $("#emailInput").addEventListener("input", () => { const v = checkEmail(); if (v !== null) { state.email = v; save(); } });

  // ---------- network view ----------
  const STOP = new Set(("a an the and or of in on for to with by from at as is are was were be been being this that these those it its into than then their there which who whom whose what when where how why we our us they them he she his her not no but also can may might could would should will shall has have had do does did using use used based via between among across within without over under after before during through about such more most less least other others both each any all some many much very new two three four five first second one however while thus therefore here study studies paper article research result results finding findings method methods approach approaches analysis analyses data show shows shown present presents presented provide provides provided propose proposed novel different various several further well high low large small significant significantly important key main overall towards toward including include includes included across case cases effect effects factor factors level levels model models time year years area areas region regions process processes role impact impacts").split(" "));
  const NET_MAX = 700;
  let net = null;
  let d3Ready = null;

  function loadD3() {
    if (window.d3) return Promise.resolve();
    if (!d3Ready) d3Ready = new Promise((res, rej) => {
      const sc = document.createElement("script");
      sc.src = "https://cdnjs.cloudflare.com/ajax/libs/d3/7.9.0/d3.min.js";
      sc.crossOrigin = "anonymous"; // the browser refuses the file if it was changed
      sc.integrity = "sha512-vc58qvvBdrDR4etbxMdlTt4GBQk1qjvyORR2nrsPsFPyrs+/u5c3+1Ct6upOgdZoIl7eq6k3a1UPDSNAQi/32A==";
      sc.onload = res;
      sc.onerror = () => { d3Ready = null; rej(new Error("d3")); };
      document.head.append(sc);
    });
    return d3Ready;
  }

  function netItems() {
    let list = applyFilters(view === "saved" ? Object.values(state.saved) : inFeed());
    return list.slice().sort((a, b) => b.date - a.date).slice(0, NET_MAX);
  }
  function splitAuthors(s) {
    return (s || "").replace(/ \+\d+ more$/, "").split(", ").map(x => x.trim()).filter(Boolean);
  }

  function buildGraph(items) {
    const docs = items.map(it => {
      const tf = new Map();
      const add = (txt, w) => (txt.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) || []).forEach(t => {
        t = t.replace(/-+$/, "");
        if (t.length < 3 || STOP.has(t)) return;
        if (t.length > 4 && t.endsWith("s") && !t.endsWith("ss") && !t.endsWith("is")) t = t.slice(0, -1);
        if (STOP.has(t)) return;
        tf.set(t, (tf.get(t) || 0) + w);
      });
      add(it.title, 3); add(it.abstract || "", 1);
      return tf;
    });
    const N = docs.length, df = new Map();
    docs.forEach(tf => tf.forEach((_, t) => df.set(t, (df.get(t) || 0) + 1)));
    const maxDf = Math.max(3, N * 0.2);
    const vecs = docs.map(tf => {
      const v = new Map(); let norm = 0;
      tf.forEach((c, t) => {
        const d = df.get(t);
        if (d < 2 || d > maxDf) return;
        const w = (1 + Math.log(c)) * Math.log(N / d);
        v.set(t, w); norm += w * w;
      });
      norm = Math.sqrt(norm) || 1;
      v.forEach((w, t) => v.set(t, w / norm));
      return v;
    });
    const inv = new Map();
    vecs.forEach((v, i) => v.forEach((w, t) => { if (!inv.has(t)) inv.set(t, []); inv.get(t).push([i, w]); }));
    const byAuthor = new Map();
    items.forEach((it, i) => splitAuthors(it.authors).forEach(a => { if (!byAuthor.has(a)) byAuthor.set(a, []); byAuthor.get(a).push(i); }));
    const links = [], seen = new Set(), shared = new Map();
    for (let i = 0; i < N; i++) {
      const acc = new Map();
      vecs[i].forEach((w, t) => inv.get(t).forEach(([j, w2]) => { if (j !== i) acc.set(j, (acc.get(j) || 0) + w * w2); }));
      splitAuthors(items[i].authors).forEach(a => (byAuthor.get(a) || []).forEach(j => { if (j !== i) acc.set(j, (acc.get(j) || 0) + 0.35); }));
      [...acc.entries()].filter(e => e[1] >= 0.14).sort((a, b) => b[1] - a[1]).slice(0, 3).forEach(([j, sc]) => {
        const k = i < j ? i + "-" + j : j + "-" + i;
        if (seen.has(k)) return;
        seen.add(k);
        links.push({ source: i, target: j, w: Math.min(1, sc) });
      });
    }
    // what each linked pair has in common, for the reading panel
    links.forEach(l => {
      const a = vecs[l.source], b = vecs[l.target];
      const common = [...a.keys()].filter(t => b.has(t)).sort((x, y) => (b.get(y) * a.get(y)) - (b.get(x) * a.get(x))).slice(0, 3);
      shared.set(l.source + "-" + l.target, common);
      shared.set(l.target + "-" + l.source, common);
    });
    const keywords = vecs.map(v => [...v.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(e => e[0]));
    return { links, keywords, shared };
  }

  function renderNetwork(feed) {
    const items = netItems();
    if (!items.length) {
      feed.replaceChildren(emptyState(view === "saved" ? "Nothing saved" : "No articles in this window",
        view === "saved" ? "Save a few papers and they'll show up here as a network." : "Try a longer time window above."));
      return;
    }
    const key = (view === "saved" ? "s|" : "f|") + (topicFilter || "") + "|" + (journalFilter || "") + "|" + query + "|" + (interestOnly ? "i|" : "") + items.map(x => x.doi).join("|");
    if (!net || net.key !== key) buildNetwork(items, key);
    feed.replaceChildren(net.el);
    requestAnimationFrame(() => { netResize(); });
    renderDetail();
  }

  function buildNetwork(items, key) {
    if (net && net.sim) net.sim.stop();
    const canvas = h("canvas", { class: "net-canvas", "aria-label": "Network of papers. Use the reading panel to see the selected paper." });
    const tip = h("div", { class: "net-tip", hidden: true });
    const wait = h("div", { class: "net-wait" }, "Arranging papers…");
    const zoom = h("div", { class: "net-zoom" },
      h("button", { type: "button", "aria-label": "Zoom in", onclick: () => net.zoom && d3.select(canvas).call(net.zoom.scaleBy, 1.5) }, "+"),
      h("button", { type: "button", "aria-label": "Zoom out", onclick: () => net.zoom && d3.select(canvas).call(net.zoom.scaleBy, 1 / 1.5) }, "−"),
      h("button", { type: "button", onclick: () => netFit() }, "Fit"));
    const stage = h("div", { class: "net-stage" }, canvas, tip, zoom, wait);
    const detail = h("div", { class: "net-detail" });
    const hint = h("p", { class: "net-hint" },
      `${items.length} papers${items.length === NET_MAX ? " (the newest 700; pick a subject to narrow it down)" : ""}. Papers that share key terms or authors are linked, and colours are topics. Faded dots are already read. Drag to move, scroll to zoom, click a dot to read the paper.`);
    const el = h("div", { class: "net" }, hint, h("div", { class: "net-body" }, stage, detail));
    net = { key, el, canvas, tip, wait, detail, stage, items, nodes: [], links: [], adj: new Map(), selected: null, hover: null, transform: null };
    const me = net;
    loadD3().then(() => { if (net === me) startSim(me); })
      .catch(() => { wait.textContent = "The network view needs an internet connection to load its drawing tools. Check your connection, then switch views again."; });
  }

  function startSim(n) {
    const { links, keywords, shared } = buildGraph(n.items);
    n.keywords = keywords; n.shared = shared;
    n.nodes = n.items.map((it, i) => ({ id: i, it, topic: topicOf(it.issn) }));
    n.links = links;
    links.forEach(l => {
      [[l.source, l.target], [l.target, l.source]].forEach(([a, b]) => { if (!n.adj.has(a)) n.adj.set(a, []); n.adj.get(a).push({ id: b, w: l.w }); });
    });
    n.adj.forEach(list => list.sort((a, b) => b.w - a.w));
    const tids = [...new Set(n.nodes.map(d => d.topic.id))];
    const R = tids.length > 1 ? 240 : 0;
    const anchor = Object.fromEntries(tids.map((t, k) => [t, { x: Math.cos(2 * Math.PI * k / tids.length - Math.PI / 2) * R, y: Math.sin(2 * Math.PI * k / tids.length - Math.PI / 2) * R }]));
    n.nodes.forEach(d => { const a = anchor[d.topic.id]; d.x = a.x + (Math.random() - 0.5) * 80; d.y = a.y + (Math.random() - 0.5) * 80; });
    n.radius = R;
    n.sim = d3.forceSimulation(n.nodes)
      .force("link", d3.forceLink(n.links).id(d => d.id).distance(26).strength(l => 0.15 + 0.6 * l.w))
      .force("charge", d3.forceManyBody().strength(-20).distanceMax(200))
      .force("x", d3.forceX(d => anchor[d.topic.id].x).strength(0.07))
      .force("y", d3.forceY(d => anchor[d.topic.id].y).strength(0.07))
      .force("collide", d3.forceCollide(5.5))
      .on("tick", () => netDraw());
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { n.sim.stop(); for (let i = 0; i < 300; i++) n.sim.tick(); }
    n.zoom = d3.zoom().scaleExtent([0.15, 8]).on("zoom", (e) => { n.transform = e.transform; if (e.sourceEvent) n.userMoved = true; netDraw(); });
    let ticks = 0;
    n.sim.on("tick.fit", () => { if (++ticks % 40 === 0 && !n.userMoved) netFit(); });
    n.sim.on("end", () => { if (!n.userMoved) netFit(); });
    d3.select(n.canvas).call(n.zoom).on("dblclick.zoom", null);
    n.wait.remove();
    netResize();
    netFit();

    const pick = (ev) => {
      const [px, py] = d3.pointer(ev, n.canvas);
      const [x, y] = n.transform.invert([px, py]);
      return { d: n.sim.find(x, y, 12 / n.transform.k), px, py };
    };
    n.canvas.addEventListener("mousemove", (ev) => {
      const { d, px, py } = pick(ev);
      const id = d ? d.id : null;
      if (id !== n.hover) { n.hover = id; netDraw(); }
      n.canvas.style.cursor = d ? "pointer" : "";
      if (d) {
        const j = infoFor(d.it.issn);
        n.tip.replaceChildren(d.it.title, h("small", {}, `${shortOf(j)} · ${rel(d.it.date)}`));
        n.tip.hidden = false;
        const w = n.stage.clientWidth;
        n.tip.style.left = Math.min(px + 14, w - 330) + "px";
        n.tip.style.top = (py + 14) + "px";
      } else n.tip.hidden = true;
    });
    n.canvas.addEventListener("mouseleave", () => { n.hover = null; n.tip.hidden = true; netDraw(); });
    n.canvas.addEventListener("click", (ev) => {
      const { d } = pick(ev);
      selectNode(d ? d.id : null);
    });
  }

  function selectNode(id, focus) {
    if (!net) return;
    net.selected = id;
    renderDetail();
    netDraw();
    if (focus && id != null && net.zoom) {
      const d = net.nodes[id], k = Math.max(net.transform.k, 1.6);
      const w = net.stage.clientWidth, hh = net.stage.clientHeight;
      d3.select(net.canvas).call(net.zoom.transform, d3.zoomIdentity.translate(w / 2 - d.x * k, hh / 2 - d.y * k).scale(k));
    }
    if (window.innerWidth < 1000 && id != null) net.detail.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  function netFit() {
    if (!net || !net.zoom) return;
    const w = net.stage.clientWidth, hh = net.stage.clientHeight;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    net.nodes.forEach(d => { x0 = Math.min(x0, d.x); x1 = Math.max(x1, d.x); y0 = Math.min(y0, d.y); y1 = Math.max(y1, d.y); });
    if (!isFinite(x0)) return;
    const k = Math.min(w / (x1 - x0 + 90), hh / (y1 - y0 + 90), 3);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    d3.select(net.canvas).call(net.zoom.transform, d3.zoomIdentity.translate(w / 2 - cx * k, hh / 2 - cy * k).scale(k));
  }

  function netResize() {
    if (!net || !net.el.isConnected) return;
    const w = net.stage.clientWidth, hh = net.stage.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    net.canvas.width = Math.round(w * dpr); net.canvas.height = Math.round(hh * dpr);
    netDraw();
  }

  function netDraw() {
    const n = net;
    if (!n || !n.transform || !n.el.isConnected) return;
    const cv = n.canvas, ctx = cv.getContext("2d");
    const dpr = cv.width / (cv.clientWidth || 1);
    const css = getComputedStyle(document.documentElement);
    const col = (v) => css.getPropertyValue(v).trim();
    const line = col("--muted"), ink = col("--ink"), bg = col("--surface");
    const t = n.transform;
    const readSet = new Set(state.read);
    const sel = n.selected, nb = sel != null ? new Set((n.adj.get(sel) || []).map(x => x.id)) : null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.save();
    ctx.translate(t.x, t.y); ctx.scale(t.k, t.k);
    ctx.lineWidth = 1 / t.k;
    ctx.strokeStyle = line;
    for (const l of n.links) {
      const on = sel != null && (l.source.id === sel || l.target.id === sel);
      ctx.globalAlpha = sel == null ? 0.18 + 0.3 * l.w : (on ? 0.9 : 0.05);
      ctx.lineWidth = (on ? 2 : 1) / t.k;
      ctx.beginPath(); ctx.moveTo(l.source.x, l.source.y); ctx.lineTo(l.target.x, l.target.y); ctx.stroke();
    }
    for (const d of n.nodes) {
      const isRead = readSet.has(d.it.doi);
      const dim = sel != null && d.id !== sel && !nb.has(d.id);
      ctx.globalAlpha = dim ? 0.12 : (isRead ? 0.35 : 1);
      ctx.fillStyle = col(`--t${d.topic.c}`);
      const r = d.id === sel ? 8 : (nb && nb.has(d.id) ? 6 : 4.5);
      ctx.beginPath(); ctx.arc(d.x, d.y, r, 0, Math.PI * 2); ctx.fill();
      if (state.saved[d.it.doi]) { ctx.globalAlpha = dim ? 0.12 : 1; ctx.strokeStyle = ink; ctx.lineWidth = 1.2 / t.k; ctx.stroke(); ctx.strokeStyle = line; }
    }
    ctx.globalAlpha = 1;
    [sel, n.hover].forEach(id => {
      if (id == null) return;
      const d = n.nodes[id];
      ctx.strokeStyle = ink; ctx.lineWidth = 2 / t.k;
      ctx.beginPath(); ctx.arc(d.x, d.y, (id === sel ? 8 : 4.5) + 3 / t.k, 0, Math.PI * 2); ctx.stroke();
    });
    ctx.restore();
    // labels in screen space so they stay readable at any zoom
    const labelIds = sel != null ? [sel, ...(n.adj.get(sel) || []).slice(0, 5).map(x => x.id)] : [];
    ctx.font = "12px " + col("--f-ui");
    ctx.textBaseline = "middle";
    labelIds.forEach((id, k) => {
      const d = n.nodes[id];
      const x = t.applyX(d.x) + (k === 0 ? 13 : 10), y = t.applyY(d.y);
      let text = d.it.title; if (text.length > 48) text = text.slice(0, 46) + "…";
      const wdt = ctx.measureText(text).width;
      ctx.globalAlpha = 0.9; ctx.fillStyle = bg; ctx.fillRect(x - 4, y - 9, wdt + 8, 18);
      ctx.globalAlpha = 1; ctx.fillStyle = ink; ctx.fillText(text, x, y);
    });
  }

  function renderDetail() {
    if (!net) return;
    const box = net.detail;
    box.replaceChildren();
    if (net.selected == null || !net.nodes[net.selected]) {
      box.append(h("div", { class: "net-empty" }, "Click a dot to read that paper here, with the papers most related to it."));
      return;
    }
    const d = net.nodes[net.selected];
    box.append(card(d.it, new Set(state.read).has(d.it.doi)));
    if (net.keywords?.[d.id]?.length) box.append(h("p", { class: "net-kw" }, "Key terms: ", h("b", {}, net.keywords[d.id].join(", "))));
    const nbs = (net.adj.get(d.id) || []).slice(0, 8).map(x => x.id);
    if (nbs.length) {
      box.append(h("div", { class: "net-related" }, h("h4", {}, "Most related papers"),
        ...nbs.map(j => {
          const o = net.nodes[j];
          const why = net.shared.get(d.id + "-" + j) || [];
          return h("button", { type: "button", style: colorVar(o.it.issn), onclick: () => selectNode(j, true) },
            h("small", {}, shortOf(infoFor(o.it.issn))), o.it.title,
            why.length ? h("span", { class: "net-kw" }, "Shared: " + why.join(", ")) : null);
        })));
    } else box.append(h("p", { class: "net-kw" }, "No closely related papers in this set yet."));
    watchCovers();
  }

  // ---------- back to top ----------
  const toTop = $("#toTop");
  window.addEventListener("scroll", () => { toTop.hidden = window.scrollY < 700 || $("#feed").classList.contains("welcoming"); }, { passive: true });
  toTop.addEventListener("click", () => {
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
  });

  // ---------- background sound (generated with the Web Audio API) ----------
  const Sound = (() => {
    let ctx = null, master = null, reverb = null, mode = null, nodes = [], timers = [], noise = {};
    const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const CHORDS = [[45, 52, 55, 59, 60], [41, 48, 52, 57, 64], [48, 55, 59, 64, 67], [40, 47, 50, 55, 62]];
    const BELLS = [69, 72, 74, 76, 79, 81, 84];

    function init() {
      if (ctx) return;
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = 0;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp); comp.connect(ctx.destination);
      reverb = ctx.createConvolver();
      const len = ctx.sampleRate * 4.5, ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const dd = ir.getChannelData(ch); for (let i = 0; i < len; i++) dd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
      reverb.buffer = ir;
      const wet = ctx.createGain(); wet.gain.value = 0.6;
      reverb.connect(wet); wet.connect(master);
    }
    function noiseBuf(kind) {
      if (noise[kind]) return noise[kind];
      const len = ctx.sampleRate * 4, b = ctx.createBuffer(1, len, ctx.sampleRate), dd = b.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (kind === "brown") { last = (last + 0.02 * w) / 1.02; dd[i] = last * 3.5; } else dd[i] = w;
      }
      return (noise[kind] = b);
    }
    function loop(kind) {
      const src = ctx.createBufferSource(); src.buffer = noiseBuf(kind); src.loop = true; src.start();
      nodes.push(src); return src;
    }
    function filt(type, f, q = 0.7) { const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; return x; }
    function gain(v) { const g = ctx.createGain(); g.gain.value = v; return g; }

    function pad(notes, t, dur) {
      const env = gain(0), lp = filt("lowpass", 600, 0.4);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(0.16, t + 3.5);
      env.gain.setValueAtTime(0.16, t + dur - 3);
      env.gain.linearRampToValueAtTime(0, t + dur + 1);
      lp.frequency.setValueAtTime(450, t); lp.frequency.linearRampToValueAtTime(950, t + dur / 2); lp.frequency.linearRampToValueAtTime(500, t + dur);
      env.connect(lp); lp.connect(master); lp.connect(reverb);
      notes.forEach(m => [-5, 5].forEach((det, k) => {
        const o = ctx.createOscillator(); o.type = k ? "triangle" : "sine";
        o.frequency.value = midi(m); o.detune.value = det;
        const g = gain(0.9 / notes.length / 2); o.connect(g); g.connect(env);
        o.start(t); o.stop(t + dur + 1.5);
      }));
    }
    function bell() {
      if (mode !== "pads") return;
      const t = ctx.currentTime + 0.02, o = ctx.createOscillator(), g = gain(0.0001);
      o.type = "sine"; o.frequency.value = midi(BELLS[Math.floor(Math.random() * BELLS.length)]);
      g.gain.exponentialRampToValueAtTime(0.05, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5);
      o.connect(g); g.connect(reverb); g.connect(master); o.start(t); o.stop(t + 3.6);
      timers.push(setTimeout(bell, 2500 + Math.random() * 5000));
    }
    function drop() {
      if (mode !== "rain") return;
      const t = ctx.currentTime + 0.01, src = ctx.createBufferSource(), bp = filt("bandpass", 1800 + Math.random() * 3500, 3), g = gain(0.0001);
      src.buffer = noiseBuf("white");
      g.gain.exponentialRampToValueAtTime(0.03 + Math.random() * 0.04, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      src.connect(bp); bp.connect(g); g.connect(master); src.start(t, Math.random() * 3); src.stop(t + 0.1);
      timers.push(setTimeout(drop, 30 + Math.random() * 160));
    }
    function begin(m) {
      if (m === "pads") {
        let i = 0;
        const step = () => { if (mode !== "pads") return; pad(CHORDS[i++ % CHORDS.length], ctx.currentTime + 0.05, 10); timers.push(setTimeout(step, 8000)); };
        step(); timers.push(setTimeout(bell, 3000));
      } else if (m === "rain") {
        const a = loop("white"), hp = filt("highpass", 500), lp = filt("lowpass", 2600), g1 = gain(0.22);
        a.connect(hp); hp.connect(lp); lp.connect(g1); g1.connect(master);
        const b = loop("brown"), lp2 = filt("lowpass", 500), g2 = gain(0.35);
        b.connect(lp2); lp2.connect(g2); g2.connect(master);
        drop();
      } else if (m === "brown") {
        const b = loop("brown"), lp = filt("lowpass", 900), g = gain(0.8);
        b.connect(lp); lp.connect(g); g.connect(master);
      }
    }
    function clear() {
      timers.forEach(clearTimeout); timers = [];
      nodes.forEach(n => { try { n.stop(); } catch (e) {} }); nodes = [];
    }
    function level() { return Math.pow((state.volume ?? 45) / 100, 2) * 0.9; }
    return {
      get mode() { return mode; },
      play(m) {
        init(); ctx.resume();
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(master.gain.value, now);
        master.gain.linearRampToValueAtTime(0, now + 0.4);
        const prev = mode;
        mode = m;
        setTimeout(() => {
          if (mode !== m) return;
          clear(); begin(m);
          const t = ctx.currentTime;
          master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(0, t); master.gain.linearRampToValueAtTime(level(), t + 2);
        }, prev ? 450 : 0);
      },
      stop() {
        if (!ctx || !mode) return;
        mode = null;
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now); master.gain.setValueAtTime(master.gain.value, now); master.gain.linearRampToValueAtTime(0, now + 0.8);
        setTimeout(() => { if (!mode) clear(); }, 900);
      },
      setVolume() { if (ctx && mode) master.gain.setTargetAtTime(level(), ctx.currentTime, 0.1); }
    };
  })();

  const soundBtn = $("#soundBtn"), soundPanel = $("#soundPanel");
  const MODE_NAMES = { pads: "Calm pads", rain: "Soft rain", brown: "Brown noise" };
  function syncSoundUI() {
    const m = Sound.mode;
    soundBtn.classList.toggle("on", !!m);
    $("#soundLabel").textContent = m ? MODE_NAMES[m] : "Sounds";
    document.querySelectorAll("#modes button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.mode === m)));
  }
  soundBtn.addEventListener("click", () => {
    soundPanel.hidden = !soundPanel.hidden;
    soundBtn.setAttribute("aria-expanded", String(!soundPanel.hidden));
  });
  document.addEventListener("click", (e) => {
    if (!soundPanel.hidden && !soundPanel.contains(e.target) && !soundBtn.contains(e.target)) { soundPanel.hidden = true; soundBtn.setAttribute("aria-expanded", "false"); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !soundPanel.hidden) { soundPanel.hidden = true; soundBtn.setAttribute("aria-expanded", "false"); soundBtn.focus(); } });
  document.querySelectorAll("#modes button").forEach(b => b.addEventListener("click", () => {
    if (Sound.mode === b.dataset.mode) Sound.stop(); else Sound.play(b.dataset.mode);
    syncSoundUI();
  }));
  $("#volume").value = String(state.volume ?? 45);
  $("#volume").addEventListener("input", (e) => { state.volume = Number(e.target.value); Sound.setVolume(); save(); });

  // ---------- backup and restore ----------
  function updateBackupInfo() {
    $("#backupInfo").textContent = state.lastBackup
      ? `Last backup: ${new Date(state.lastBackup).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}.`
      : "No backup yet.";
  }
  $("#backupBtn").addEventListener("click", () => {
    state.lastBackup = Date.now(); save();
    const data = { app: "stratum", version: VERSION, exportedAt: new Date().toISOString(), data: state };
    download(`stratum-backup-${ymd(Date.now())}.json`, JSON.stringify(data, null, 1), "application/json");
    updateBackupInfo();
    toast("Backup downloaded");
  });
  $("#restoreBtn").addEventListener("click", () => $("#restoreFile").click());
  $("#restoreFile").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    const box = $("#restoreConfirm");
    if (!file) return;
    let obj;
    try { obj = JSON.parse(await file.text()); } catch (err) { obj = null; }
    if (!obj || obj.app !== "stratum" || !obj.data || !Array.isArray(obj.data.journals)) {
      box.replaceChildren(h("div", { class: "confirm" }, "That file isn't a Stratum backup. Choose the .json file you downloaded with Download backup."));
      return;
    }
    const d = obj.data;
    const when = obj.exportedAt ? new Date(obj.exportedAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "an unknown date";
    box.replaceChildren(h("div", { class: "confirm" },
      `Backup from ${when}: ${d.journals.length} journals, ${Object.keys(d.saved || {}).length} saved papers, ${(d.read || []).length} read marks. Restoring replaces what's in this browser now.`,
      h("div", { class: "row" },
        h("button", { class: "btn primary", type: "button", onclick: () => {
          state = upgrade(structuredClone(d));
          interestKey = null; if (net) net.key = null;
          failed.clear();
          $("#volume").value = String(state.volume ?? 45);
          fillReading(); renderPicker(); followChanged(); updateBackupInfo();
          box.replaceChildren(h("div", { class: "confirm" }, "Restored. Your papers are loading now."));
          toast("Backup restored");
        } }, "Replace with backup"),
        h("button", { class: "btn", type: "button", onclick: () => box.replaceChildren() }, "Cancel"))));
  });

  // ---------- focus mode ----------
  let fq = null;
  function quietRead(doi) {
    if (!doi || state.read.includes(doi)) return;
    state.read.push(doi); if (state.read.length > READ_MAX) state.read = state.read.slice(-READ_MAX);
    save();
  }
  function openFocus() {
    if (state.layout === "network") { toast("Focus mode works from List or Grid view"); }
    const items = visibleItems();
    if (!items.length) { toast("Nothing to go through here"); return; }
    let start = 0;
    if (selDoi) { const k = items.findIndex(x => x.doi === selDoi); if (k >= 0) start = k; }
    fq = { items, i: start, seen: new Set(), marked: 0, savedNow: new Set() }; // what this session went through
    document.body.classList.add("no-scroll");
    $("#focus").hidden = false;
    drawFocus();
  }
  function closeFocus() {
    if (!fq) return;
    const cur = fq.items[Math.min(fq.i, fq.items.length - 1)];
    const n = fq.seen.size, done = fq.i >= fq.items.length, saved = fq.savedNow.size;
    if (n && !done) setTimeout(() => toast(`You went through ${num(n)} paper${n === 1 ? "" : "s"}${saved ? ` and saved ${saved}` : ""}`), 50);
    fq = null;
    $("#focus").hidden = true;
    document.body.classList.remove("no-scroll");
    if (cur) selDoi = cur.doi;
    render();
    applySelection(true);
  }
  function drawFocus() {
    const total = fq.items.length;
    $("#focusCount").textContent = fq.i < total ? `${fq.i + 1} of ${total}` : `${total} of ${total}`;
    paintStrata(Math.min(fq.i, total));
    const box = $("#focusCard");
    const btns = $("#focusBarBtns");
    if (fq.i >= total) {
      btns.hidden = true;
      box.removeAttribute("style");
      box.replaceChildren(sessionSummary());
      box.querySelector(".btn.primary")?.focus();
      return;
    }
    btns.hidden = false;
    const it = fq.items[fq.i];
    const j = infoFor(it.issn);
    const saved = !!state.saved[it.doi];
    const hits = interestScore(it).hits;
    const cv = coverFor(it);
    box.setAttribute("style", colorVar(it.issn));
    box.replaceChildren(...[
      cv,
      h("div", { class: "meta" },
        h("span", { class: "jname", title: j ? j.title : "" }, j ? j.title : "Journal"),
        h("span", { "aria-hidden": "true" }, "·"),
        h("time", {}, rel(it.date)),
        hits.length ? h("span", { class: "match" }, "★ " + hits.join(" · ")) : null),
      h("h2", { class: "focus-title" }, it.title),
      authorsOf(it).length ? h("p", { class: "authors" }, authorsOf(it).map(a => a.split(", ").reverse().join(" ")).join(", ")) : null,
      it.abstract ? h("p", { class: "focus-abs" }, it.abstract) : h("p", { class: "no-abs" }, "No abstract provided by the publisher. Press O to open the paper."),
      saved ? noteInput(it) : null].filter(Boolean));
    $(".focus-body").scrollTop = 0;
    $("#fSave").replaceChildren(saved ? "Saved ✓ " : "Save ", h("kbd", {}, "S"));
    $("#fSave").setAttribute("aria-pressed", String(saved));
    $("#fPrev").disabled = fq.i === 0;
    requestAnimationFrame(() => drawCover(cv));
  }
  function focusNext() {
    if (!fq) return;
    const it = fq.items[fq.i];
    if (it) { if (!state.read.includes(it.doi)) fq.marked++; quietRead(it.doi); fq.seen.add(it.doi); }
    if (fq.i < fq.items.length) fq.i++;
    drawFocus();
  }

  // The progress bar fills with one sliver per paper behind you, in the colour of its subject.
  // Long sessions are sampled to 240 slivers so the bar stays cheap to draw.
  function paintStrata(passed) {
    const bar = $("#focusBar"), total = fq.items.length;
    bar.style.width = `${Math.min(100, (passed / total) * 100)}%`;
    if (!passed) { bar.style.background = ""; return; }
    const n = Math.min(passed, 240), stops = [];
    let prev = null, from = 0;
    for (let k = 0; k <= n; k++) {
      const c = k < n ? topicOf(fq.items[Math.floor((k * passed) / n)].issn).c : null;
      if (c !== prev) {
        if (prev !== null) stops.push(`var(--t${prev}) ${((from / n) * 100).toFixed(2)}% ${((k / n) * 100).toFixed(2)}%`);
        prev = c; from = k;
      }
    }
    bar.style.background = `linear-gradient(to right, ${stops.join(", ")})`;
  }

  // The end screen: what this session went through, as layers by subject.
  function sessionSummary() {
    const seen = fq.items.filter(x => fq.seen.has(x.doi)), n = seen.length || fq.items.length;
    const groups = new Map();
    (seen.length ? seen : fq.items).forEach(x => { const t = topicOf(x.issn); const g = groups.get(t.id) || { t, n: 0 }; g.n++; groups.set(t.id, g); });
    const sorted = [...groups.values()].sort((a, b) => b.n - a.n);
    const shown = sorted.slice(0, 5), rest = sorted.slice(5).reduce((s, g) => s + g.n, 0);
    const max = sorted[0]?.n || 1;
    const row = (label, count, c) => h("li", { style: `--jc: var(--t${c})` },
      h("span", { class: "layer-bar", style: `width: ${Math.max(4, (count / max) * 100)}%` }),
      h("span", { class: "layer-label" }, h("b", {}, label), ` · ${num(count)}`));
    const saved = fq.savedNow.size;
    const facts = [saved ? `${num(saved)} saved` : null, fq.marked ? `${num(fq.marked)} marked read` : null].filter(Boolean).join(" · ");
    return h("div", { class: "focus-done" },
      h("strong", {}, `You went through ${num(n)} paper${n === 1 ? "" : "s"}`),
      h("ul", { class: "session-layers", "aria-label": "Papers by subject" },
        ...shown.map(g => row(g.t.label, g.n, g.t.c)),
        rest ? row("Other subjects", rest, 0) : null),
      facts ? h("p", { class: "hint" }, facts + (saved ? ". Saved ones are waiting in the Saved tab." : ".")) : null,
      h("button", { class: "btn primary", type: "button", onclick: closeFocus }, "Back to the feed"));
  }
  function focusPrev() { if (!fq || fq.i === 0) return; fq.i--; drawFocus(); }
  function focusSave() {
    if (!fq) return; const it = fq.items[fq.i]; if (!it) return;
    if (state.saved[it.doi]) { delete state.saved[it.doi]; fq.savedNow.delete(it.doi); } else { state.saved[it.doi] = it; fq.savedNow.add(it.doi); }
    save(); drawFocus();
    if (state.saved[it.doi]) setTimeout(() => $("#focusCard .note")?.focus(), 30);
  }
  function focusOpen() {
    if (!fq) return; const it = fq.items[fq.i]; if (!it) return;
    window.open(linkFor(it), "_blank", "noopener");
    quietRead(it.doi);
  }
  $("#focusBtn").addEventListener("click", openFocus);
  $("#focusExit").addEventListener("click", closeFocus);
  $("#fNext").addEventListener("click", focusNext);
  $("#fPrev").addEventListener("click", focusPrev);
  $("#fSave").addEventListener("click", focusSave);
  $("#fOpen").addEventListener("click", focusOpen);

  // ---------- keyboard ----------
  let selDoi = null, lastList = [];
  function cardEls() { return [...document.querySelectorAll("#feed .card[data-doi]")]; }
  function applySelection(scroll) {
    document.querySelectorAll(".card.kbd-sel").forEach(e => e.classList.remove("kbd-sel"));
    if (!selDoi) return;
    if (scroll) { const at = lastList.findIndex(x => x.doi === selDoi); while (at >= shown) showMore(); }
    const el = cardEls().find(e => e.dataset.doi === selDoi);
    if (!el) return;
    el.classList.add("kbd-sel");
    if (scroll) el.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  function moveSel(d) {
    let els = cardEls();
    if (!els.length) return;
    let k = els.findIndex(e => e.dataset.doi === selDoi);
    if (d > 0 && k === els.length - 1 && shown < lastList.length) { showMore(); els = cardEls(); }
    k = k < 0 ? (d > 0 ? 0 : els.length - 1) : Math.max(0, Math.min(els.length - 1, k + d));
    selDoi = els[k].dataset.doi;
    applySelection(true);
  }
  function selItem() { return lastList.find(x => x.doi === selDoi) || state.saved[selDoi]; }
  $("#keysBtn").addEventListener("click", () => $("#keysDlg").showModal());
  $("#keysBtn2").addEventListener("click", () => $("#keysDlg").showModal()); // in Settings, opens on top of it

  // ---------- help menu (header) ----------
  // A simple disclosure: the button shows or hides a short list of links. Escape or a click elsewhere closes it.
  const helpBtn = $("#helpBtn"), helpMenu = $("#helpMenu");
  function setHelp(open, refocus) {
    helpMenu.hidden = !open;
    helpBtn.setAttribute("aria-expanded", String(open));
    helpMenu.classList.remove("to-right");
    if (open && helpMenu.getBoundingClientRect().left < 8) helpMenu.classList.add("to-right"); // keep it on screen
    if (open) helpMenu.querySelector("a, button:not([hidden])")?.focus();
    else if (refocus) helpBtn.focus();
  }
  helpBtn.addEventListener("click", () => setHelp(helpMenu.hidden));
  $("#helpKeys").addEventListener("click", () => { setHelp(false); $("#keysDlg").showModal(); });
  document.addEventListener("click", (e) => { if (!helpMenu.hidden && !e.target.closest(".help")) setHelp(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !helpMenu.hidden) { e.stopPropagation(); setHelp(false, true); } }, true);
  helpMenu.addEventListener("focusout", (e) => { if (!helpMenu.hidden && !e.relatedTarget?.closest?.(".help")) setHelp(false); });
  $("#keysClose").addEventListener("click", () => $("#keysDlg").close());
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "");
    if (fq) {
      if (e.key === "Escape") { e.preventDefault(); if (typing) document.activeElement.blur(); else closeFocus(); return; }
      if (typing) return;
      const k = e.key.toLowerCase();
      if (k === "j" || e.key === "ArrowRight") { e.preventDefault(); focusNext(); }
      else if (k === "k" || e.key === "ArrowLeft") { e.preventDefault(); focusPrev(); }
      else if (k === "s") { e.preventDefault(); focusSave(); }
      else if (k === "o" || e.key === "Enter") { e.preventDefault(); focusOpen(); }
      return;
    }
    if (typing || document.querySelector("dialog[open]")) return;
    const k = e.key;
    if (k === "?") { e.preventDefault(); $("#keysDlg").showModal(); return; }
    if (!state.journals.length) return; // nothing to browse yet
    if (k.toLowerCase() === "f") { e.preventDefault(); openFocus(); return; }
    if (state.layout === "network") return;
    if (k === "j" || k === "J") { e.preventDefault(); moveSel(1); }
    else if (k === "k" || k === "K") { e.preventDefault(); moveSel(-1); }
    else if ((k === "o" || k === "O" || (k === "Enter" && !document.activeElement?.closest("a, button, summary"))) && selDoi) {
      const el = cardEls().find(x => x.dataset.doi === selDoi);
      if (el) { e.preventDefault(); el.querySelector("a.btn.primary")?.click(); }
    }
    else if ((k === "s" || k === "S") && selDoi) { const it = selItem(); if (it) { e.preventDefault(); toggleSave(it); toast(state.saved[it.doi] ? "Saved" : "Removed from saved"); } }
    else if ((k === "r" || k === "R") && selDoi) {
      e.preventDefault();
      const isRead = state.read.includes(selDoi);
      const els = cardEls(), k2 = els.findIndex(x => x.dataset.doi === selDoi);
      if (!isRead && view === "unread" && els[k2 + 1]) selDoi = els[k2 + 1].dataset.doi;
      markRead(isRead ? selDoi : els[k2].dataset.doi, !isRead);
    }
  });
  $("#sortSel").addEventListener("change", (e) => { state.sort = e.target.value; save(); render(); });

  // ---------- start ----------
  // papers saved from a journal that was removed before its name was kept: look the name up once
  async function nameOldSaves() {
    const lost = [...new Set(Object.values(state.saved).map(x => x.issn))].filter(i => i && !infoFor(i));
    for (const issn of lost) {
      try { state.known[issn] = { issn, title: plain((await crossref(`/journals/${encodeURIComponent(issn)}`)).message.title), topic: "other" }; } catch (e) {}
    }
    if (lost.length) { save(); render(); }
  }
  render();
  Promise.race([loadStore(), sleep(3000)]).then(() => { render(); refresh(); nameOldSaves(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  window.addEventListener("offline", renderNotices);
  window.addEventListener("online", () => { failed.clear(); renderNotices(); refresh(); });

  // ---------- installing as an app ----------
  if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {})); // opens offline

  // Chrome, Edge and similar hand us their install prompt; Apple's browsers have no such prompt, so explain the menu.
  let installPrompt = null;
  function fillInstall() {
    const ua = navigator.userAgent, touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1; // iPads say they are Macs
    const phone = /iPhone|iPad|iPod/.test(ua) || touchMac, macSafari = !phone && /Macintosh/.test(ua) && /Version\/[\d.]+ Safari/.test(ua);
    const inApp = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
    // an app stays tied to the address it was installed from, so don't suggest it on Netlify's own address
    const show = !inApp && !location.hostname.endsWith(".netlify.app") && !!(installPrompt || phone || macSafari);
    $("#installOpt").hidden = !show;
    $("#installRow").hidden = !installPrompt;
    if (show) $("#installHint").textContent = installPrompt ? "Gives Stratum its own icon and window, and opens it without a connection. Your journals and saved papers come with you."
      : `${phone ? "Tap your browser's Share button, then Add to Home Screen." : "In Safari's menu bar, choose File, then Add to Dock."} The app keeps its own journals and saved papers, so move yours over with a backup first (Backup, above).`;
  }
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; fillInstall(); });
  window.addEventListener("appinstalled", () => { installPrompt = null; fillInstall(); toast("Stratum is installed"); });
  $("#installBtn").addEventListener("click", async () => {
    if (!installPrompt) return;
    const p = installPrompt; installPrompt = null; // each prompt works once
    p.prompt(); await p.userChoice; fillInstall();
  });
  fillInstall();
})();
