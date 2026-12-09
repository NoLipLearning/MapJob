// 70-jobs: real openings (spec 4.2). Reads the `jobs` collection that a Claude refresh fills (docs/REFRESH.md); never calls AI.
// Exposes app.jobs and the event "jobs-changed". Falls back to localStorage `reston-map-jobs` when the db capability is missing.
PARTS.push(function (app) {
  const esc = app.esc, $ = app.$, KEY = "reston-map-jobs", SEEN = "reston-map-jobs-seen";
  const TIMING = Object.assign({ timeout: 10000, retry: 15000 }, window.RESTON_JOBS_TIMING || {});
  const CL_TAG = { none: "No clearance", sponsor: "Clearance can be sponsored", required: "Needs clearance", unknown: "Clearance not stated" };
  const EN_TAG = { yes: "Entry level", maybe: "Some experience asked" };
  const SRC = { indeed: "Indeed", usajobs: "USAJOBS", greenhouse: "Greenhouse", lever: "Lever", careers: "Careers page", web: "Web", linkedin: "LinkedIn alert", handshake: "Handshake alert", "saved-linkedin": "LinkedIn (saved)", "saved-handshake": "Handshake (saved)", "saved-other": "Saved" };
  // ---- facets (Indeed-style filters with counts) and sorting ----
  const FKEY = "reston-map-jobfacets2";  // 2: new default view (2026-12 rules), so an old saved filter set does not bring back the hidden groups
  const  SKEY = "reston-map-sort-jobs";
  const F_SRC = [["indeed", "Indeed"], ["linkedin", "LinkedIn"], ["handshake", "Handshake"], ["usajobs", "USAJOBS"], ["greenhouse", "Greenhouse"], ["lever", "Lever"], ["careers", "Careers"], ["saved", "Saved"]];
  const F_CL = [["none", "No clearance"], ["sponsor", "Can be sponsored"], ["unknown", "Not stated"], ["required", "Needs clearance"]];
  const F_EN = [["yes", "Entry level"], ["maybe", "Some experience"], ["unknown", "Not stated"], ["no", "Experienced"]];
  const F_POSTED = [["any", "Any"], ["7", "7 days"], ["30", "30 days"]];
  const SORTS = [["apply", "Apply order"], ["fit", "Best fit"], ["new", "Newest"], ["close", "Closing soon"], ["near", "Closest"]];
  const F_CG = [["likely", "Likely"], ["stretch", "Stretch"], ["unread", "Not read yet"], ["long shot", "Long shot"], ["not a fit", "Not a fit"], ["closed", "Closed"]];
  const CG_DEFAULT = ["likely", "stretch", "unread"];  // the shortlist: open jobs he could get, plus ones nobody has read yet
  const F_PAY = [["50", "$50k+"], ["low", "Under $50k"], ["unk", "Not listed"]];
  const fdefaults = () => ({ src: F_SRC.map(o => o[0]), cl: ["none", "sponsor", "unknown"], en: F_EN.map(o => o[0]), posted: "any", pb: ["50", "unk"], cg: CG_DEFAULT.slice() });
  const payKey = j => j.payMin == null ? "unk" : j.payMin >= 50000 ? "50" : "low";
  let FS = fdefaults(), sortBy = "apply", facetsOpen = !matchMedia("(max-width: 900px)").matches, refocus = null; // phones start with the facets folded away
  (function loadFacets() {
    const sub = (k, all, s0) => { if (Array.isArray(s0[k])) FS[k] = s0[k].filter(v => all.includes(v)); };
    try {
      const s0 = JSON.parse(localStorage.getItem(FKEY) || "null");
      if (s0 && typeof s0 === "object") { sub("src", F_SRC.map(o => o[0]), s0); sub("cl", F_CL.map(o => o[0]), s0); sub("en", F_EN.map(o => o[0]), s0); if (F_POSTED.some(o => o[0] === s0.posted)) FS.posted = s0.posted; sub("pb", F_PAY.map(o => o[0]), s0); sub("cg", F_CG.map(o => o[0]), s0); }
      const so = JSON.parse(localStorage.getItem(SKEY) || "null"); if (SORTS.some(o => o[0] === so)) sortBy = so;
      const fo = localStorage.getItem(FKEY + "-open"); if (fo === "false" || fo === "true") facetsOpen = fo === "true";
    } catch (_) {}
  })();
  const saveFacets = () => { try { localStorage.setItem(FKEY, JSON.stringify(FS)); } catch (_) {} };
  const srcTags = j => { const s0 = String(j.source || ""), k = s0.indexOf("saved-") === 0 ? "saved" : s0 === "web" ? "careers" : s0, out = F_SRC.some(o => o[0] === k) ? [k] : []; if (j.status === "saved" && k !== "saved") out.push("saved"); return out; };
  const clKey = j => F_CL.some(o => o[0] === j.clearance) ? j.clearance : "unknown";
  const enKey = j => F_EN.some(o => o[0] === j.entry) ? j.entry : "unknown";
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const dayNum = str => { const m = ISO.exec(str || ""); return m ? Math.floor(Date.UTC(+str.slice(0, 4), +str.slice(5, 7) - 1, +str.slice(8, 10)) / 864e5) : null; };
  const ageDays = j => { const d = dayNum(j.posted || j.firstSeen), t = dayNum(today()); return d == null ? null : Math.max(0, t - d); };
  const fmtDate = str => { const m = ISO.exec(str || ""); return m ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+str.slice(5, 7) - 1] + " " + (+str.slice(8, 10)) + ", " + str.slice(0, 4) : String(str || ""); };
  // ov overrides some facet values: "how many openings would I get with only this option?"
  function passes(j, ov) {
    const v = k => ov && k in ov ? ov[k] : FS[k];
    const st = srcTags(j); if (st.length && !st.some(t => v("src").includes(t))) return false;
    if (!v("cl").includes(clKey(j)) || !v("en").includes(enKey(j))) return false;
    const pd = v("posted"); if (pd !== "any") { const a = ageDays(j); if (a == null || a > +pd) return false; }
    if (!v("pb").includes(payKey(j))) return false;
    if (!v("cg").includes(cgKey(j))) return false;
    return true;
  }
  const facetsDefault = () => { const d = fdefaults(); return ["src", "cl", "en", "pb", "cg"].every(k => d[k].length === FS[k].length && d[k].every(x => FS[k].includes(x))) && FS.posted === "any"; };
  const closeOf = j => { const d = (j.read && j.read.deadline) || j.deadline; return ISO.test(d || "") ? d : ""; };
  const isUnread = j => !j.read || j.read.from === "title";
  const isClosed = j => { const c = closeOf(j); return !!c && c < today(); };
  // one group per job: closed wins, then "not a fit" (from the title), then unread (no verdict yet), then the posting's verdict
  const cgLabel = j => { const l = j.canGet && j.canGet.label; return l === "not a fit" ? l : isUnread(j) ? "unread" : (l && l !== "unread" ? l : "likely"); };
  const cgKey = j => isClosed(j) && j.status !== "saved" && j.status !== "applied" ? "closed" : cgLabel(j);
  // Apply order = fit, marked down when the verdict is weaker, so a strong unread job still beats a weak likely one
  const CG_PENALTY = { likely: 0, unread: 5, stretch: 10, "long shot": 40, "not a fit": 60 };
  const applyScore = j => (j.fit == null ? 0 : j.fit) - (CG_PENALTY[cgLabel(j)] || 0);
  function distOf(j) {
    const ll = j.loc && typeof j.loc.lat === "number" ? j.loc : (empOf(j) || null); if (!ll) return Infinity;
    const h = app.homeLL(), lon = ll.lon; return typeof lon === "number" ? app.miles(h[0], h[1], ll.lat, lon) : Infinity;
  }
  const newest = (a, b) => String(b.posted || b.firstSeen || "").localeCompare(String(a.posted || a.firstSeen || ""));
  const SORT_FN = {
    apply: (a, b) => (isClosed(a) - isClosed(b)) || ((a.status === "applied") - (b.status === "applied")) || (applyScore(b) - applyScore(a))
      || (() => { const x = closeOf(a), y = closeOf(b); return x && y ? x.localeCompare(y) : x ? -1 : y ? 1 : 0; })() || byFit(a, b),
    fit: (a, b) => byFit(a, b),
    new: (a, b) => newest(a, b) || byFit(a, b),
    close: (a, b) => { const x = closeOf(a), y = closeOf(b); return x && y ? x.localeCompare(y) || byFit(a, b) : x ? -1 : y ? 1 : byFit(a, b); },
    near: (a, b) => { const x = distOf(a), y = distOf(b); return x === y ? byFit(a, b) : x - y; }
  };
  const safeUrl = u => { try { const x = new URL(u); return x.protocol === "https:" ? x.href : null; } catch (_) { return null; } };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const today = () => { const d = new Date(), p = n => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); };

  // ---------- storage ----------
  const jobs = new Map(); let meta = null, state = "loading", cloud = null, empFilter = null;
  const loadLocal = () => { try { const s = JSON.parse(localStorage.getItem(KEY) || "{}"); (s.jobs || []).forEach(j => j && j.id && jobs.set(j.id, j)); meta = s.meta || null; } catch (_) {} };
  const saveLocal = () => { try { localStorage.setItem(KEY, JSON.stringify({ jobs: [...jobs.values()], meta })); } catch (_) {} };
  let seen = new Set(); try { seen = new Set(JSON.parse(localStorage.getItem(SEEN) || "[]")); } catch (_) {}
  const saveSeen = () => { try { localStorage.setItem(SEEN, JSON.stringify([...seen].slice(-2000))); } catch (_) {} };
  const changed = () => { saveLocal(); app.emit("jobs-changed"); app.refresh(); };
  // Writes: a new job is `set` whole; a change to an existing one is an `update` of just the changed fields, so it cannot
  // overwrite fields a refresh wrote meanwhile. Until a change is confirmed, `pend` keeps it on top of incoming snapshots.
  const queue = [], pend = new Map(); let writing = false, retried = false;
  function write(op, id, patch) {
    if (op === "update") pend.set(id, Object.assign(pend.get(id) || {}, patch));
    if (!cloud) return; queue.push([op, id, patch]); drain();
  }
  async function drain() {
    if (writing || !cloud) return; writing = true;
    while (queue.length) {
      const [o, i, patch] = queue[0], ref = cloud.db.collection("jobs").doc(i);
      try {
        if (o === "set") await ref.set(jobs.get(i)); else await ref.update(patch);
        queue.shift(); retried = false;
        if (o === "update" && !queue.some(q => q[1] === i)) pend.delete(i);
      } catch (e) {
        console.error("[jobs] write failed", e);
        if (!retried) { retried = true; writing = false; setTimeout(drain, TIMING.retry); return; }
        queue.shift(); retried = false; app.toast("Could not save that change to the cloud. It is kept on this device.");
      }
    }
    writing = false;
  }
  function connect(isRetry) {
    if (typeof claude === "undefined" || !claude.use) { state = "device"; return Promise.resolve(state); }
    const timeout = new Promise(res => setTimeout(() => res("timeout"), TIMING.timeout));
    const attempt = (async () => {
      const db = await claude.use("db"); if (!db) return "none";
      await new Promise((res, rej) => {
        db.collection("jobs").onSnapshot(snap => {
          let did = false;
          snap.docChanges().forEach(ch => { const id = ch.doc.id; if (ch.type === "removed") { if (jobs.delete(id)) did = true; } else { jobs.set(id, Object.assign({ id }, ch.doc.data(), pend.get(id) || {})); did = true; } });
          if (did && state === "cloud") changed(); res();
        }, rej);
      });
      try { const m = await db.collection("meta").doc("refresh").get(); if (m && m.exists) meta = m.data(); } catch (_) {}
      cloud = { db }; return "cloud";
    })().catch(() => "none");
    return Promise.race([attempt, timeout]).then(r => {
      state = r === "cloud" ? "cloud" : "device";
      if (r === "timeout" && !isRetry) setTimeout(() => connect(true), TIMING.retry);
      changed(); return state;
    });
  }

  // ---------- queries ----------
  const visible = j => j && j.status !== "dismissed";
  const byFit = (a, b) => (b.fit == null ? -1 : b.fit) - (a.fit == null ? -1 : a.fit) || String(b.posted || b.firstSeen || "").localeCompare(String(a.posted || a.firstSeen || ""));
  const all = () => [...jobs.values()].map(j => Object.assign({}, j));
  const byEmp = id => [...jobs.values()].filter(j => j.empId === id && visible(j)).sort(byFit);
  const empOf = j => j.empId ? app.E.find(e => e.id === j.empId) : null;
  function drive(j) {
    if (j.minutes != null) return j.minutes + " min est.";
    const ll = j.loc && typeof j.loc.lat === "number" ? j.loc : null;
    if (!ll) return null; const h = app.homeLL(); return Math.round(app.miles(h[0], h[1], ll.lat, ll.lon) * 2.4) + " min est.";
  }
  function setStatus(id, status, opt) {
    const j = jobs.get(id); if (!j || j.status === status) return;
    const prev = j.status; j.status = status; changed(); write("update", id, { status });
    if (status === "dismissed" && !(opt && opt.quiet)) app.toast("Removed from your openings.", { undo: () => setStatus(id, prev, { quiet: true }) });
  }
  function assign(ids, empId) {
    let n = 0; (ids || []).forEach(id => { const j = jobs.get(id); if (j && j.empId !== empId) { j.empId = empId; n++; write("update", id, { empId }); } });
    if (n) changed(); return n;
  }
  function save(raw) {
    const url = safeUrl(raw && raw.url); if (!url) throw new Error("Use a full https:// link");
    const src = ["saved-linkedin", "saved-handshake", "saved-other"].includes(raw.source) ? raw.source : "saved-other";
    const text = String(raw.text || "").trim(), t = today();
    const j = { id: "saved-" + uuid(), title: "Saved job", employer: "", empId: null, loc: { text: "" }, url, source: src, posted: null, pay: null, jobType: null,
      clearance: "unknown", entry: "unknown", fit: null, fitWhy: [], summary: text ? text.slice(0, 280) : null, pasted: text || null, status: "saved", firstSeen: t, lastSeen: t, verified: false };
    jobs.set(j.id, j); changed(); write("set", j.id); return Object.assign({}, j);
  }

  // ---------- rendering ----------
  const tags = j => [CL_TAG[j.clearance] || CL_TAG.unknown, EN_TAG[j.entry]].filter(Boolean).map(t => `<span class="tag">${esc(t)}</span>`).join("");
  const metaLine = j => { const bits = []; if (j.checked) bits.push("Checked " + fmtDate(j.checked)); if (closeOf(j)) bits.push("Closes " + fmtDate(closeOf(j))); return bits.length ? `<div class="jmeta">${bits.map(esc).join(" &middot; ")}</div>` : ""; };
  const CG_LABEL = { likely: "Likely", stretch: "Stretch", "long shot": "Long shot", unread: "Not read yet", "not a fit": "Not a fit" };
  const CG_CLASS = { likely: "likely", stretch: "stretch", "long shot": "long", unread: "unread", "not a fit": "long" };
  const DEG = { none: "No degree", bachelor: "Bachelor's", master: "Master's", doctorate: "Doctorate", specialist: "Specialist degree" };
  const HOW = { usajobs: "via USAJOBS", "employer site": "via employer site", indeed: "via Indeed" };
  function factsLine(r) {
    if (!r) return "";
    const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], bits = [];
    if (typeof r.years === "number") bits.push(r.years + " yrs");
    if (r.clearance === "none") bits.push("no clearance"); else if (r.clearance === "preferred") bits.push("clearance preferred"); else if (r.clearance === "sponsor") bits.push("clearance: ability to obtain"); else if (r.clearance === "required") bits.push(r.activeAtHire ? "active clearance" : "clearance required");
    if (DEG[r.degree]) bits.push(DEG[r.degree]);
    if (ISO.test(r.deadline || "")) bits.push("apply by " + MON[+r.deadline.slice(5, 7) - 1] + " " + (+r.deadline.slice(8, 10)));
    if (HOW[r.howApply]) bits.push(HOW[r.howApply]);
    return bits.join(" · ");
  }
  const applyHref = j => safeUrl((j.read && j.read.applyUrl) || "") || safeUrl(j.url);
  function row(j) {
    const isNew = j.status === "new" && !seen.has(j.id), d = drive(j);
    const where = [j.employer, j.loc && j.loc.text, d].filter(Boolean).map(esc).join(" &middot; ");
    const title = j.title === "Saved job" && !j.summary ? "Saved job &middot; Details not added yet" : esc(j.title);
    return `<div class="jobrow" data-job="${esc(j.id)}">
      <div class="jt">${safeUrl(j.url) ? `<a class="jlink" href="${esc(safeUrl(j.url))}" target="_blank" rel="noopener noreferrer" title="Open the posting">${title} <span aria-hidden="true">↗</span></a>` : `<b>${title}</b>`}${isNew ? ' <span class="pill soft jnew">New</span>' : ""}${j.status === "applied" ? ' <span class="pill st-applied">✓ Applied</span>' : ""}</div>
      <div class="jfit" title="Fit with your background (0 to 100)">${j.fit == null ? "–" : j.fit}</div>
      <div class="js">${where || esc(SRC[j.source] || "")}</div>
      <div class="jtags">${tags(j)}${j.pay ? `<span class="tag">${esc(j.pay)}</span>` : ""}</div>
      ${(() => { const l = j.canGet || isUnread(j) ? cgLabel(j) : "", why = l === "unread" ? "Nobody has read this posting yet. Open it before you count on it." : (j.canGet && j.canGet.why) || "", cg = CG_LABEL[l] ? `<span class="pill jcan cg-${CG_CLASS[l]}" title="${esc(why)}">${CG_LABEL[l]}</span>` : "", bits = [cg, isClosed(j) ? '<span class="pill soft">Closed</span>' : "", isUnread(j) ? '<span class="tag jtitleonly">Unread (title only)</span>' : ""].filter(Boolean); return bits.length ? `<div class="jcanrow">${bits.join(" ")}</div>` : ""; })()}
      ${j.read && j.read.what ? `<div class="jwhat">${esc(j.read.what)}</div>` : ""}
      ${factsLine(j.read) ? `<div class="jfacts">${esc(factsLine(j.read))}</div>` : ""}
      ${metaLine(j)}
      ${asking && j.status !== "applied" && pendNow.has(j.id) ? `<div class="btn-row jact jasked" role="group" aria-label="Did you apply?"><span class="jask-q">Applied?</span><button type="button" class="btn sm primary" data-a="applied-yes">Yes</button><button type="button" class="btn sm" data-a="applied-no">Not yet</button></div>` : `<div class="btn-row jact">${applyHref(j) && j.status !== "applied" ? '<button type="button" class="btn sm primary" data-a="apply">Apply ↗</button><a href="#" class="jdetails" data-a="open">Details</a>' : '<button type="button" class="btn sm" data-a="open">Open</button>'}${j.status === "new" ? '<button type="button" class="btn sm" data-a="save">Save</button>' : ""}${j.status !== "applied" ? '<button type="button" class="btn sm quiet" data-a="dismiss">Not for me</button>' : ""}</div>`}
    </div>`;
  }
  // openings before facets (dismissed hidden, one employer if "Show all N" was tapped), then after facets
  const poolJobs = () => { const emp = empFilter && app.E.find(e => e.id === empFilter); return [...jobs.values()].filter(j => visible(j) && (!emp || j.empId === emp.id)); };
  const shownJobs = () => poolJobs().filter(j => passes(j, null));
  const chipHTML = (g, v, label, on, n) => `<button type="button" class="chip${n === 0 ? " zero" : ""}" data-fg="${g}" data-fv="${esc(v)}" data-fk="${g}:${esc(v)}" aria-pressed="${on}"><span class="cl">${esc(label)}</span> <span class="cn">${n}</span></button>`;
  function facetsHTML(pool, shown) {
    const cnt = ov => pool.filter(j => passes(j, ov)).length;
    const grp = (title, g, opts) => `<fieldset class="fgrp"><legend>${title}</legend><div class="chips">${opts.map(o => chipHTML(g, o[0], o[1], FS[g].includes(o[0]), cnt({ [g]: [o[0]] }))).join("")}</div></fieldset>`;
    return `<details class="jfacets" id="jfacets"${facetsOpen ? " open" : ""}><summary>Filter openings <span class="jfs" role="status">${shown.length} of ${pool.length} shown</span></summary>
      <div class="jfbody">${grp("Source", "src", F_SRC)}${grp("Clearance", "cl", F_CL)}${grp("Entry", "en", F_EN)}${grp("Can you get it", "cg", F_CG)}
      <fieldset class="fgrp"><legend>Posted</legend><div class="chips">${F_POSTED.map(o => chipHTML("posted", o[0], o[1], FS.posted === o[0], cnt({ posted: o[0] }))).join("")}</div></fieldset>
      <fieldset class="fgrp"><legend>Pay</legend><div class="chips">${F_PAY.map(o => chipHTML("pb", o[0], o[1], FS.pb.includes(o[0]), cnt({ pb: [o[0]] }))).join("")}</div></fieldset>
      <div class="btn-row"><button type="button" class="btn quiet sm" id="jf-reset"${facetsDefault() ? " disabled" : ""}>Reset filters</button></div></div></details>`;
  }
  function render(el) {
    const keepFk = refocus; refocus = null; // the core clears the list before calling render, so the control that changed the list says so itself
    pendNow = new Set(pendGet());
    const pool = poolJobs(), list = pool.filter(j => passes(j, null)), cmp = SORT_FN[sortBy];
    const emp = empFilter && app.E.find(e => e.id === empFilter);
    const saved = list.filter(j => j.status === "saved").sort(cmp), rest0 = list.filter(j => j.status !== "saved").sort(cmp);
    // the same job listed several times (other towns, other sites): show the first in the current order, fold the rest
    const dupKey = j => (String(j.employer || "") + "|" + String(j.title || "")).toLowerCase().replace(/[^a-z0-9|]+/g, " ").trim(), seenKeys = new Set();
    const rest = rest0.filter(j => { const k = dupKey(j); if (j.status === "applied" || k === "|" || !j.employer) return true; if (seenKeys.has(k)) return false; seenKeys.add(k); return true; }), folded = rest0.length - rest.length;
    const when = meta && meta.lastRun ? "Last refreshed " + esc(meta.lastRun) + "." : "Not refreshed yet.";
    const unread = pool.filter(isUnread).length;
    let h = `<p class="jcounter" role="status">Applied this week: ${weekApplied()} · Unread: ${unread}</p><div class="jhead"><p class="intro">${when} Ask Claude to “refresh my map” for new openings.</p><button type="button" class="btn sm" id="job-save">Save a job</button></div>`;
    if (state === "device") h += `<p class="kit-note">Openings sync only on the published page. Here they are kept on this device.</p>`;
    if (emp) h += `<p class="jfilter">Jobs at ${esc(emp.name)} <button type="button" class="btn sm quiet" id="job-allemp">Show all openings</button></p>`;
    if (pool.length) h += facetsHTML(pool, list) + `<div class="sortbar"><label for="sort-jobs">Sort by</label><select id="sort-jobs">${SORTS.map(o => `<option value="${o[0]}"${o[0] === sortBy ? " selected" : ""}>${o[1]}</option>`).join("")}</select></div>`;
    if (!pool.length) h += `<div class="kit-empty"><b>No openings loaded yet.</b>Ask Claude to “refresh my map”, or save a job you found.</div>`;
    else if (!list.length) h += `<div class="kit-empty"><b>No openings match these filters.</b>Turn a filter off, or <button type="button" class="btn sm" id="jf-reset2">Reset filters</button></div>`;
    if (saved.length) h += `<h3 class="jsec">Saved by you</h3>` + saved.map(row).join("");
    if (rest.length) h += (saved.length ? `<h3 class="jsec">Openings</h3>` : "") + rest.map(row).join("");
    if (folded) h += `<p class="kit-note">${folded} repeat listing${folded === 1 ? "" : "s"} of the same job at the same employer ${folded === 1 ? "is" : "are"} folded into the row above.</p>`;
    el.innerHTML = h;
    const fd = el.querySelector("#jfacets"); if (fd) fd.addEventListener("toggle", () => { facetsOpen = fd.open; try { localStorage.setItem(FKEY + "-open", String(fd.open)); } catch (_) {} });
    el.querySelectorAll("[data-fg]").forEach(b => b.onclick = () => {
      const g = b.dataset.fg, v = b.dataset.fv; refocus = b.dataset.fk;
      if (g === "posted") FS.posted = v; else if (g === "pay") FS.pay = !FS.pay; else { const i = FS[g].indexOf(v); i < 0 ? FS[g].push(v) : FS[g].splice(i, 1); }
      saveFacets(); app.refresh();
    });
    const clearF = () => { FS = fdefaults(); saveFacets(); app.refresh(); };
    ["#jf-reset", "#jf-reset2"].forEach(q => { const b = el.querySelector(q); if (b) b.onclick = clearF; });
    const ss = el.querySelector("#sort-jobs"); if (ss) ss.onchange = () => { refocus = "sort-jobs"; sortBy = ss.value; try { localStorage.setItem(SKEY, JSON.stringify(sortBy)); } catch (_) {} app.refresh(); };
    if (scrollTo) { const r = el.querySelector(`.jobrow[data-job="${CSS.escape(scrollTo)}"]`); scrollTo = null; if (r) { r.scrollIntoView({ block: "center" }); const f = r.querySelector("[data-a=applied-yes], [data-a=apply]"); if (f) f.focus({ preventScroll: true }); } }
    if (keepFk) { const t = [...el.querySelectorAll("[data-fk]")].find(x => x.dataset.fk === keepFk) || el.querySelector("#" + keepFk); if (t) t.focus(); }
    el.querySelector("#job-save").onclick = openSave;
    const ae = el.querySelector("#job-allemp"); if (ae) ae.onclick = () => { empFilter = null; app.refresh(); };
    el.querySelectorAll(".jobrow [data-a]").forEach(b => b.onclick = ev => { if (ev) ev.preventDefault();
      const id = b.closest(".jobrow").dataset.job;
      if (b.dataset.a === "applied-yes") answer(id, true); else if (b.dataset.a === "applied-no") answer(id, false); else if (b.dataset.a === "apply") applyJob(id); else if (b.dataset.a === "open") openJob(id); else if (b.dataset.a === "save") setStatus(id, "saved"); else setStatus(id, "dismissed");
    });
  }

  // ---------- apply ----------
  const PKEY = "reston-map-apply-pending";
  const pendGet = () => { try { const v = JSON.parse(localStorage.getItem(PKEY) || "[]"); return Array.isArray(v) ? v.filter(x => typeof x === "string") : []; } catch (_) { return []; } };
  const pendSet = v => { try { localStorage.setItem(PKEY, JSON.stringify(v)); } catch (_) {} };
  let asking = pendGet().length > 0, scrollTo = null, pendNow = new Set(); // pendNow: read once per render, not per row
  function applyJob(id) {
    const j = jobs.get(id); const u = j && applyHref(j); if (!u) return;
    window.open(u, "_blank", "noopener");
    const pend = pendGet().filter(x => x !== id); pend.push(id); pendSet(pend);
  }
  let askedSig = null;
  // drop ids that were applied, dismissed or removed some other way (tracker, details sheet, another device)
  const pendLive = () => { if (!jobs.size) return pendGet(); const live = pendGet().filter(id => { const j = jobs.get(id); return j && j.status !== "applied" && j.status !== "dismissed"; }); pendSet(live); return live; };
  function askNow() {
    const pend = pendLive(), sig = pend.join("|");
    if (sig === askedSig) return; // already asking about exactly these: don't re-render or jump the list again
    askedSig = sig; if (!pend.length) { asking = false; return; }
    asking = true; scrollTo = pend[pend.length - 1]; app.refresh();
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "hidden") askNow(); });
  window.addEventListener("focus", askNow);
  function answer(id, yes) {
    pendSet(pendGet().filter(x => x !== id)); askedSig = pendGet().join("|");
    if (yes) {
      const j = jobs.get(id);
      if (j && app.tracker && app.tracker.upsert && !app.tracker.all().some(r => r.jobId === id)) {
        app.tracker.upsert({ empId: j.empId || "job:" + id, role: j.title || "", postingUrl: applyHref(j) || "", status: "applied", jobId: id, dates: { applied: today() } });
      }
      const order = [...document.querySelectorAll("#list .jobrow")].map(r => r.dataset.job), i = order.indexOf(id);
      scrollTo = order.slice(i + 1).find(x => { const n = jobs.get(x); return n && n.status !== "applied"; }) || null;
      setStatus(id, "applied");
    }
    app.refresh();
  }
  function weekApplied() {
    if (!app.tracker || !app.tracker.all) return 0;
    const t = dayNum(today()), mon = t - (((new Date(t * 864e5).getUTCDay()) + 6) % 7);
    return app.tracker.all().filter(r => { const d = dayNum(r.dates && r.dates.applied); return d != null && d >= mon && d <= mon + 6; }).length;
  }

  // ---------- sheets ----------
  function sheet(id, inner, onReady) {
    let back = document.getElementById(id); if (back) back.remove();
    const opener = document.activeElement;
    back = document.createElement("div"); back.id = id; back.className = "sheet-back";
    back.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="${id}-h">${inner}</div>`;
    document.body.appendChild(back);
    const close = () => { back.remove(); if (opener && opener.isConnected) opener.focus(); };
    back.addEventListener("mousedown", ev => { if (ev.target === back) close(); });
    back.addEventListener("keydown", ev => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); close(); } });
    back.querySelectorAll("[data-close]").forEach(b => b.onclick = close);
    onReady(back, close);
    const f = back.querySelector("input, textarea, button.primary, button"); if (f) f.focus();
  }
  function openJob(id) {
    const j = jobs.get(id); if (!j) return;
    const url = safeUrl(j.url), e = empOf(j), d = drive(j);
    const canApply = !!(app.apply && app.apply.startFromJob) && j.status !== "applied";
    sheet("job-sheet", `<h2 id="job-sheet-h">${esc(j.title)}</h2>
      <p class="kit-note">${[j.employer, j.loc && j.loc.text, d].filter(Boolean).map(esc).join(" &middot; ")}</p>
      <div class="jtags">${tags(j)}${j.pay ? `<span class="tag">${esc(j.pay)}</span>` : ""}</div>
      ${j.fit != null ? `<p class="jwhy"><b>Fit ${j.fit}</b>${(j.fitWhy || []).length ? ": " + j.fitWhy.map(esc).join(" · ") : ""}</p>` : ""}
      ${j.summary ? `<p class="jsum">${esc(j.summary)}</p>` : `<p class="kit-note">Details not added yet. The next refresh fills them in from any text you pasted.</p>`}
      <p class="kit-note">From ${esc(SRC[j.source] || j.source || "unknown")}${j.posted ? ", posted " + esc(j.posted) : ""}${j.verified === false ? ". Not checked by a refresh yet" : ""}.</p>
      <div class="sheet-actions"><button type="button" class="btn quiet" data-close>Close</button>
        ${url ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener noreferrer">View posting ↗</a>` : ""}
        ${e ? '<button type="button" class="btn" id="job-map">Show on map</button>' : ""}
        ${canApply ? '<button type="button" class="btn primary" id="job-apply">Start applying</button>' : ""}</div>`, (back, close) => {
      const m = back.querySelector("#job-map"); if (m) m.onclick = () => { close(); app.select(e.id, true); };
      const a = back.querySelector("#job-apply"); if (a) a.onclick = () => { close(); app.apply.startFromJob(j.id); };
    });
  }
  function openSave() {
    sheet("jobsave-sheet", `<h2 id="jobsave-sheet-h">Save a job</h2>
      <p class="kit-note">Paste the link to a job you found. Pasting the posting text helps the next refresh score it.</p>
      <div class="field"><label for="js-url">Job link</label><input type="url" id="js-url" inputmode="url" placeholder="https://"><small id="js-err" class="links-err"></small></div>
      <div class="field"><span>Where you found it</span><div class="seg" role="group" aria-label="Where you found it">
        <button type="button" aria-pressed="true" data-s="saved-linkedin">LinkedIn</button><button type="button" aria-pressed="false" data-s="saved-handshake">Handshake</button><button type="button" aria-pressed="false" data-s="saved-other">Other</button></div></div>
      <div class="field"><label for="js-text">Posting text (optional)</label><textarea id="js-text" placeholder="Paste the job description"></textarea></div>
      <div class="sheet-actions"><button type="button" class="btn quiet" data-close>Cancel</button><button type="button" class="btn primary" id="js-go">Save job</button></div>`, (back, close) => {
      let src = "saved-linkedin";
      back.querySelectorAll(".seg button").forEach(b => b.onclick = () => { src = b.dataset.s; back.querySelectorAll(".seg button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); });
      back.querySelector("#js-go").onclick = () => {
        try { save({ url: back.querySelector("#js-url").value.trim(), text: back.querySelector("#js-text").value, source: src }); close(); app.toast("Saved. It is at the top of Openings."); }
        catch (err) { back.querySelector("#js-err").textContent = "Use a full https:// link."; back.querySelector("#js-url").focus(); }
      };
    });
  }

  // ---------- wiring ----------
  const calm = () => getComputedStyle(document.documentElement).getPropertyValue("--calm").trim() || "#2c6bb5";
  app.hooks.markers.push(e => { const n = byEmp(e.id).length; return n ? { color: calm(), glyph: n > 9 ? "+" : String(n), pos: "tl" } : null; });
  // "Where to apply": the employer's own careers page first, then every loaded opening linked straight to its posting
  app.hooks.card.push(e => {
    const L = byEmp(e.id), careers = safeUrl(e.url), more = L.length > 5;
    const jobLink = j => safeUrl(j.url) ? `<a class="jlink t" href="${esc(safeUrl(j.url))}" target="_blank" rel="noopener noreferrer">${esc(j.title)} <span aria-hidden="true">↗</span></a>` : `<span class="t">${esc(j.title)}</span>`;
    return { slot: "top", html: `<div class="kit-sec jcard jwhere"><h3>Where to apply</h3>
      ${careers ? `<a class="btn primary jcareers" href="${esc(careers)}" target="_blank" rel="noopener noreferrer">${esc(e.name.length > 34 ? "Their careers page" : e.name + " careers")} ↗</a>` : ""}
      ${L.length ? `<p class="kit-note">${L.length} ${L.length === 1 ? "opening" : "openings"} found. Tap a title to open the posting.</p>` + L.slice(0, 5).map(j => `<div class="kit-row"><span class="jfit">${j.fit == null ? "–" : j.fit}</span>${jobLink(j)}<button type="button" class="btn sm" data-jopen="${esc(j.id)}">Details</button><span class="s">${[j.pay, j.loc && j.loc.text].filter(Boolean).map(esc).join(" · ")}</span></div>`).join("")
        : `<p class="kit-note">No openings loaded for them yet. Their careers page lists everything they are hiring for.</p>`}
      ${more ? `<button type="button" class="btn sm quiet" data-jall>Show all ${L.length}</button>` : ""}</div>`,
      bind: root => { root.querySelectorAll("[data-jopen]").forEach(b => b.onclick = () => openJob(b.dataset.jopen)); const a = root.querySelector("[data-jall]"); if (a) a.onclick = () => { empFilter = e.id; const t = $("tab-jobs"); if (t) t.click(); }; } };
  });
  if (app.filters && app.filters.addToggle) app.filters.addToggle({ id: "openings", label: "Has openings", test: e => byEmp(e.id).length > 0 });
  const shownEmpIds = () => [...new Set(shownJobs().filter(j => j.empId).map(j => j.empId))];
  app.addTab({ id: "jobs", label: "Openings", render, count: () => shownJobs().length,
    items: () => shownEmpIds().map(id => ({ kind: "emp", id })),
    markers: () => shownEmpIds().map(id => app.E.find(e => e.id === id)).filter(Boolean).map(e => ({ e, label: shownJobs().filter(j => j.empId === e.id).length })) });
  // "New" clears once Eric leaves the tab after seeing the list
  let wasOn = false;
  app.on("refreshed", () => { const on = app.tab === "jobs"; if (wasOn && !on) { [...jobs.values()].forEach(j => seen.add(j.id)); saveSeen(); empFilter = null; } wasOn = on; });

  // a tracker record started from a job, once applied, marks that job applied too
  app.on("tracker-changed", () => {
    if (!app.tracker) return;
    app.tracker.all().forEach(r => { if (r.jobId && ["applied", "interviewing", "offer"].includes(r.status)) { const j = jobs.get(r.jobId); if (j && j.status !== "applied") { j.status = "applied"; saveLocal(); write("update", r.jobId, { status: "applied" }); app.emit("jobs-changed"); } } });
  });
  loadLocal();
  app.jobs = { facets: { get: () => JSON.parse(JSON.stringify(FS)), reset: () => { FS = fdefaults(); saveFacets(); app.refresh(); } }, shown: () => shownJobs().map(j => j.id), ready: connect(false).then(() => {}), all, byEmp, assign, get: id => jobs.has(id) ? Object.assign({}, jobs.get(id)) : null, setStatus, save, open: openJob,
    lastRefresh: () => meta && meta.lastRun || null, syncState: () => state };
});
