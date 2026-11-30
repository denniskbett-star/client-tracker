// Client Detail Tracker — live checklist for copy, design and client service.
// Runs in two modes:
//   demo  – no Supabase config; data lives in this browser (localStorage)
//   live  – Supabase config set; shared data, sign-in, realtime updates, AI check
const CFG = window.TRACKER_CONFIG || {};
const LIVE = Boolean(CFG.supabaseUrl && CFG.supabaseAnonKey);

const ROLE_LABEL = { copy: "Copywriter", design: "Designer", cs: "Client service", all: "Everyone" };
const ROLE_ORDER = ["cs", "copy", "design", "all"];
const JOB_TYPES = {
  social: "Social post / carousel", video: "Video / animation", print: "Print (menu, poster, board)",
  "digital-screen": "Digital screen", report: "Report / content calendar", event: "Event coverage",
  website: "Website / landing page", presentation: "Deck / presentation",
};
const DEFAULT_FORMATS = {
  social: ["1080×1080 feed", "1080×1350 portrait", "1080×1920 story/reel"],
  video: ["16:9 landscape", "9:16 vertical", "1:1 square"],
  print: ["A4", "A3"],
  "digital-screen": ["Landscape 1920×1080", "Portrait 1080×1920"],
  report: [], event: [], website: ["Desktop", "Mobile"], presentation: ["16:9"],
};

// Agency-wide pre-fillers. These apply to every client (client rules are added on top).
const ROLE_CHECKS = [
  // Client service
  { role: "cs", t: [], text: "Brief confirmed in writing (email) with deliverables, formats and deadline." },
  { role: "cs", t: [], text: "Approver and stand-in approver confirmed for this job." },
  { role: "cs", t: [], text: "Deadline added to the team calendar; risk flagged to the client before the date if it may slip." },
  { role: "cs", t: [], text: "Internal review done by someone other than the maker before sending." },
  { role: "cs", t: [], text: "Every feedback point from the last round is ticked off below before resending." },
  { role: "cs", t: ["social", "video", "event"], text: "Proof of flighting (links/screenshots) shared once live." },
  { role: "cs", t: ["event"], text: "On-ground crew, roles, backup crew and transport confirmed 24h before." },
  { role: "cs", t: ["event"], text: "Pre / during / post content prepared so platforms stay active whatever happens." },
  { role: "cs", t: ["report"], text: "Report shared on its own thread; numbers cross-checked against the platform dashboards." },
  // Copy
  { role: "copy", t: [], text: "Brand and product names spelt exactly as in the client's guidelines." },
  { role: "copy", t: [], text: "Spell-check and grammar check done (English and Swahili where used)." },
  { role: "copy", t: [], text: "Copy matches the approved script/brief word for word where it was approved." },
  { role: "copy", t: [], text: "Every claim and figure can be backed by a source the client has given us." },
  { role: "copy", t: ["social", "video"], text: "CTA fits the channel (e.g. 'link in bio' only on Instagram)." },
  { role: "copy", t: ["social"], text: "Caption length fits each platform; hashtags/tags checked." },
  { role: "copy", t: ["print", "digital-screen"], text: "Prices and product names checked line by line against the client's latest sheet." },
  // Design
  { role: "design", t: [], text: "Correct logo version, clear space and brand colours used." },
  { role: "design", t: [], text: "Fonts match the brand guidelines (no substitutes)." },
  { role: "design", t: [], text: "Text inside the artwork proofread against the approved copy." },
  { role: "design", t: [], text: "Files named client_job_format_v# and open files packaged." },
  { role: "design", t: ["print"], text: "Bleed, crop marks and CMYK/Pantone set for print." },
  { role: "design", t: ["video"], text: "Audio levels, subtitles and end card checked on a phone." },
  { role: "design", t: ["website"], text: "Checked on mobile and desktop; links work." },
];

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const today = () => new Date().toISOString().slice(0, 10);
const safeGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const safeSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2600);
}
function ruleApplies(rule, jobType) {
  const t = rule.job_types || [];
  return !t.length || !jobType || t.includes(jobType);
}

// ---------- data layer ----------
const TABLES = ["clients", "rules", "jobs", "items", "feedback"];
let db = Object.fromEntries(TABLES.map((t) => [t, []]));
let sb = null; // supabase client
let me = { email: "", name: safeGet("cdt-name", "") };

const store = {
  async load() {
    if (!LIVE) {
      db = Object.assign(Object.fromEntries(TABLES.map((t) => [t, []])), safeGet("cdt-data", {}));
      return;
    }
    const results = await Promise.all(TABLES.map((t) => sb.from(t).select("*")));
    results.forEach((r, i) => { if (r.error) throw r.error; db[TABLES[i]] = r.data; });
  },
  saveLocal() { if (!LIVE) safeSet("cdt-data", db); },
  async insert(table, rows) {
    rows = (Array.isArray(rows) ? rows : [rows]).map((r) => ({ id: uid(), created_at: new Date().toISOString(), ...r }));
    if (LIVE) { const { error } = await sb.from(table).insert(rows); if (error) throw error; }
    db[table].push(...rows); this.saveLocal(); return rows;
  },
  async update(table, id, patch) {
    if (LIVE) { const { error } = await sb.from(table).update(patch).eq("id", id); if (error) throw error; }
    const row = db[table].find((r) => r.id === id); if (row) Object.assign(row, patch);
    this.saveLocal();
  },
  async remove(table, id) {
    if (LIVE) { const { error } = await sb.from(table).delete().eq("id", id); if (error) throw error; }
    db[table] = db[table].filter((r) => r.id !== id); this.saveLocal();
  },
  subscribe(onChange) {
    if (!LIVE) return;
    const ch = sb.channel("tracker");
    TABLES.forEach((table) => ch.on("postgres_changes", { event: "*", schema: "public", table }, (p) => {
      const rows = db[table];
      if (p.eventType === "DELETE") db[table] = rows.filter((r) => r.id !== p.old.id);
      else {
        const i = rows.findIndex((r) => r.id === p.new.id);
        if (i >= 0) rows[i] = p.new; else rows.push(p.new);
      }
      onChange(table);
    }));
    ch.subscribe();
  },
};
async function act(fn, okMsg) {
  try { await fn(); if (okMsg) toast(okMsg); }
  catch (e) { console.error(e); toast("Couldn't save: " + (e.message || e)); }
}

// ---------- state ----------
const ui = { tab: "jobs", jobId: null, formats: [], ruleClient: "", detailRole: "" };
const clientById = (id) => db.clients.find((c) => c.id === id);
const clientName = (id) => clientById(id)?.name || "—";
const whoAmI = () => me.name || me.email || "someone";

// ---------- tabs ----------
function showTab(tab) {
  ui.tab = tab;
  $$("#tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  $$(".view").forEach((v) => (v.hidden = v.id !== "view-" + tab));
  render();
}
$("#tabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) showTab(b.dataset.tab); });

function fillClientSelect(sel, withAll) {
  const cur = sel.value;
  sel.innerHTML = (withAll ? `<option value="">All clients</option>` : "") +
    db.clients.slice().sort((a, b) => a.name.localeCompare(b.name)).map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("");
  if ([...sel.options].some((o) => o.value === cur)) sel.value = cur;
}

function render() {
  fillClientSelect($("#f-client"), true);
  fillClientSelect($("#nj-client"));
  fillClientSelect($("#ck-client"));
  fillClientSelect($("#r-client"));
  if (ui.tab === "jobs") renderJobs();
  if (ui.tab === "new") renderNewPreview();
  if (ui.tab === "check") renderCheckSetup();
  if (ui.tab === "rules") renderRules();
  if (ui.tab === "settings") renderSettings();
}

// ---------- jobs board ----------
function jobStats(job) {
  const items = db.items.filter((i) => i.job_id === job.id);
  const done = items.filter((i) => i.done).length;
  return { total: items.length, done, openFeedback: items.filter((i) => !i.done && i.kind === "feedback").length };
}
function dueClass(job) {
  if (job.status === "done" || !job.due) return "";
  if (job.due < today()) return "due-bad";
  const days = (new Date(job.due) - new Date(today())) / 864e5;
  return days <= 2 ? "due-warn" : "";
}
function renderJobs() {
  const fc = $("#f-client").value, fr = $("#f-role").value, fs = $("#f-status").value, q = $("#f-search").value.toLowerCase();
  let jobs = db.jobs.slice();
  if (fc) jobs = jobs.filter((j) => j.client_id === fc);
  if (fs === "open") jobs = jobs.filter((j) => j.status !== "done");
  if (fs === "done") jobs = jobs.filter((j) => j.status === "done");
  if (fs === "overdue") jobs = jobs.filter((j) => j.status !== "done" && j.due && j.due < today());
  if (q) jobs = jobs.filter((j) => (j.title + " " + clientName(j.client_id) + " " + (j.owner || "")).toLowerCase().includes(q));
  if (fr) jobs = jobs.filter((j) => db.items.some((i) => i.job_id === j.id && !i.done && (i.role === fr || i.role === "all")));
  jobs.sort((a, b) => (a.due || "9").localeCompare(b.due || "9"));

  $("#jobs-list").innerHTML = jobs.length ? jobs.map((j) => {
    const s = jobStats(j), pct = s.total ? Math.round((s.done / s.total) * 100) : 0, c = clientById(j.client_id);
    const roleOpen = fr ? db.items.filter((i) => i.job_id === j.id && !i.done && (i.role === fr || i.role === "all")).length : null;
    return `<div class="job" data-id="${j.id}">
      <div class="bar" style="background:${esc(c?.color || "#999")}"></div>
      <div><strong>${esc(j.title)}</strong>
        <div class="meta">${esc(clientName(j.client_id))} · ${esc(JOB_TYPES[j.job_type] || j.job_type)} · owner ${esc(j.owner || "—")}
        ${s.openFeedback ? ` · <span class="due-warn">${s.openFeedback} feedback open</span>` : ""}
        ${roleOpen !== null ? ` · ${roleOpen} open for ${ROLE_LABEL[fr]}` : ""}</div></div>
      <div class="right"><div class="meta ${dueClass(j)}">${j.status === "done" ? "Done" : "Due " + esc(j.due || "—")}</div>
        <div class="progress" title="${s.done}/${s.total}"><span style="width:${pct}%"></span></div></div>
    </div>`;
  }).join("") : `<div class="empty">${db.clients.length ? "No jobs match. Create one under <b>New job</b>." : "No clients yet — import your rulebooks under <b>Settings</b>."}</div>`;
  renderJobDetail();
}
["#f-client", "#f-role", "#f-status"].forEach((s) => $(s).addEventListener("change", renderJobs));
$("#f-search").addEventListener("input", renderJobs);
$("#jobs-list").addEventListener("click", (e) => {
  const j = e.target.closest(".job"); if (!j) return;
  ui.jobId = ui.jobId === j.dataset.id ? null : j.dataset.id; renderJobDetail();
  if (ui.jobId) $("#job-detail").scrollIntoView({ behavior: "smooth", block: "start" });
});

function renderJobDetail() {
  const el = $("#job-detail"), job = db.jobs.find((j) => j.id === ui.jobId);
  if (!job) { el.hidden = true; return; }
  el.hidden = false;
  const items = db.items.filter((i) => i.job_id === job.id && (!ui.detailRole || i.role === ui.detailRole || i.role === "all"));
  const fb = db.feedback.filter((f) => f.job_id === job.id).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const groups = ROLE_ORDER.map((r) => [r, items.filter((i) => i.role === r)]).filter(([, l]) => l.length);
  el.innerHTML = `
    <div class="row" style="justify-content:space-between">
      <div><h2>${esc(job.title)}</h2>
        <div class="muted">${esc(clientName(job.client_id))} · ${esc(JOB_TYPES[job.job_type] || job.job_type)} ·
          <span class="${dueClass(job)}">due ${esc(job.due || "—")}</span> · approver ${esc(job.approver || "—")}${job.backup_approver ? ` (stand-in ${esc(job.backup_approver)})` : ""}</div>
        ${(job.formats || []).length ? `<div class="chips" style="margin-top:.4rem">${job.formats.map((f) => `<span class="chip">${esc(f)}</span>`).join("")}</div>` : ""}
      </div>
      <div class="row">
        <select id="jd-role" style="width:auto">
          <option value="">All roles</option>${["copy", "design", "cs"].map((r) => `<option value="${r}" ${ui.detailRole === r ? "selected" : ""}>${ROLE_LABEL[r]}</option>`).join("")}
        </select>
        <button id="jd-status">${job.status === "done" ? "Reopen" : "Mark job done"}</button>
        <button id="jd-delete" class="small">Delete</button>
      </div>
    </div>
    ${groups.map(([r, list]) => `<div class="group"><h4>${ROLE_LABEL[r]} · ${list.filter((i) => i.done).length}/${list.length}</h4>
      ${list.sort((a, b) => (a.kind === "feedback" ? -1 : 0) - (b.kind === "feedback" ? -1 : 0)).map(itemHtml).join("")}</div>`).join("") || `<p class="muted">No items for this role.</p>`}
    <div class="group"><h4>Client feedback</h4>
      ${fb.map((f, i) => `<div class="item"><span>R${i + 1}</span><div><div class="txt">${esc(f.text).replace(/\n/g, "<br>")}</div><div class="by">${esc(f.added_by || "")} · ${esc(f.created_at.slice(0, 10))}</div></div></div>`).join("") || `<p class="muted">No feedback logged yet.</p>`}
      <form id="fb-form" class="stack" style="margin-top:.75rem">
        <label>Log a feedback round — one point per line. Each point becomes a checklist item for every format.
          <textarea id="fb-text" rows="4" placeholder="e.g. Update bacon topping price to 370&#10;Remove the word 'menu' from the cover"></textarea></label>
        <div class="row">
          <select id="fb-role" style="width:auto"><option value="design">Designer</option><option value="copy">Copywriter</option><option value="cs">Client service</option><option value="all">Everyone</option></select>
          <label class="chip" style="flex-direction:row"><input type="checkbox" id="fb-rule"> Also save as a standing rule for ${esc(clientName(job.client_id))}</label>
          <button class="primary">Add feedback</button>
        </div>
      </form>
    </div>`;
}
function itemHtml(i) {
  const tag = i.kind === "feedback" ? `<span class="tag feedback">feedback</span>` : i.kind === "rule" ? `<span class="tag">client rule</span>` : i.kind === "format" ? `<span class="tag">format</span>` : "";
  return `<div class="item ${i.done ? "done" : ""}">
    <input type="checkbox" data-item="${i.id}" ${i.done ? "checked" : ""} aria-label="Done">
    <div><div class="txt">${esc(i.text)}${tag}${i.format ? `<span class="tag">${esc(i.format)}</span>` : ""}</div>
      ${i.why ? `<div class="why">Why: ${esc(i.why)}</div>` : ""}
      ${i.done ? `<div class="by">✓ ${esc(i.done_by || "")} ${esc((i.done_at || "").slice(0, 16).replace("T", " "))}</div>` : ""}</div></div>`;
}
$("#job-detail").addEventListener("change", (e) => {
  const id = e.target.dataset.item;
  if (id) act(() => store.update("items", id, { done: e.target.checked, done_by: e.target.checked ? whoAmI() : null, done_at: e.target.checked ? new Date().toISOString() : null })).then(renderJobs);
  if (e.target.id === "jd-role") { ui.detailRole = e.target.value; renderJobDetail(); }
});
$("#job-detail").addEventListener("click", (e) => {
  const job = db.jobs.find((j) => j.id === ui.jobId); if (!job) return;
  if (e.target.id === "jd-status") act(() => store.update("jobs", job.id, { status: job.status === "done" ? "open" : "done" })).then(renderJobs);
  if (e.target.id === "jd-delete" && confirm(`Delete "${job.title}" and its checklist? This can't be undone.`)) {
    act(async () => {
      for (const i of db.items.filter((x) => x.job_id === job.id)) await store.remove("items", i.id);
      for (const f of db.feedback.filter((x) => x.job_id === job.id)) await store.remove("feedback", f.id);
      await store.remove("jobs", job.id); ui.jobId = null;
    }, "Job deleted").then(renderJobs);
  }
});
$("#job-detail").addEventListener("submit", (e) => {
  if (e.target.id !== "fb-form") return;
  e.preventDefault();
  const job = db.jobs.find((j) => j.id === ui.jobId), text = $("#fb-text").value.trim();
  if (!job || !text) return;
  const role = $("#fb-role").value, asRule = $("#fb-rule").checked;
  const points = text.split("\n").map((s) => s.replace(/^[-*•\d.)\s]+/, "").trim()).filter(Boolean);
  const formats = (job.formats || []).length ? job.formats : [null];
  act(async () => {
    await store.insert("feedback", { job_id: job.id, text, added_by: whoAmI() });
    await store.insert("items", points.flatMap((p) => formats.map((f) => ({ job_id: job.id, role, kind: "feedback", text: p, format: f, done: false }))));
    if (asRule) await store.insert("rules", points.map((p) => ({ client_id: job.client_id, role, category: "From feedback", text: p, why: `Client feedback on "${job.title}"`, source: today(), job_types: [] })));
  }, `${points.length} point(s) added${formats[0] ? ` × ${formats.length} formats` : ""}`).then(renderJobs);
});

// ---------- new job ----------
function buildChecklist(clientId, jobType, formats) {
  const items = [];
  db.rules.filter((r) => r.client_id === clientId && ruleApplies(r, jobType))
    .forEach((r) => items.push({ role: r.role, kind: "rule", text: r.text, why: r.why ? `${r.why}${r.source ? ` (${r.source})` : ""}` : r.source || "" }));
  ROLE_CHECKS.filter((c) => !c.t.length || c.t.includes(jobType)).forEach((c) => items.push({ role: c.role, kind: "role", text: c.text, why: "" }));
  formats.forEach((f) => items.push({ role: "design", kind: "format", text: `Exported and checked at ${f}`, format: f, why: "" }));
  return items;
}
function renderFormats() {
  const type = $("#nj-type").value;
  const all = [...new Set([...(DEFAULT_FORMATS[type] || []), ...ui.formats])];
  $("#nj-formats").innerHTML = all.map((f) => `<label class="chip ${ui.formats.includes(f) ? "on" : ""}"><input type="checkbox" value="${esc(f)}" ${ui.formats.includes(f) ? "checked" : ""}>${esc(f)}</label>`).join("");
}
function renderNewPreview() {
  renderFormats();
  const items = buildChecklist($("#nj-client").value, $("#nj-type").value, ui.formats);
  $("#nj-count").textContent = `(${items.length} items)`;
  $("#nj-preview").innerHTML = ROLE_ORDER.map((r) => {
    const l = items.filter((i) => i.role === r); if (!l.length) return "";
    return `<div class="group"><h4>${ROLE_LABEL[r]}</h4>${l.map((i) => `<div class="item"><span class="role ${r}">${r}</span><div><div class="txt">${esc(i.text)}${i.kind === "rule" ? `<span class="tag">client rule</span>` : ""}</div>${i.why ? `<div class="why">Why: ${esc(i.why)}</div>` : ""}</div></div>`).join("")}</div>`;
  }).join("");
}
$("#nj-client").addEventListener("change", renderNewPreview);
$("#nj-type").addEventListener("change", () => { ui.formats = []; renderNewPreview(); });
$("#nj-formats").addEventListener("change", (e) => {
  const v = e.target.value; ui.formats = e.target.checked ? [...ui.formats, v] : ui.formats.filter((f) => f !== v); renderNewPreview();
});
$("#nj-format-add").addEventListener("click", () => {
  const v = $("#nj-format-custom").value.trim(); if (!v) return;
  if (!ui.formats.includes(v)) ui.formats.push(v); $("#nj-format-custom").value = ""; renderNewPreview();
});
$("#new-job").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  if (!f.client_id) return toast("Add a client first (Settings → import rulebooks).");
  const job = { client_id: f.client_id, job_type: f.job_type, title: f.title.trim(), due: f.due, owner: f.owner.trim(), approver: f.approver.trim(), backup_approver: f.backup_approver.trim(), formats: ui.formats.slice(), status: "open", created_by: whoAmI() };
  act(async () => {
    const [row] = await store.insert("jobs", job);
    await store.insert("items", buildChecklist(job.client_id, job.job_type, job.formats).map((i) => ({ ...i, job_id: row.id, done: false })));
    ui.jobId = row.id; ui.formats = []; e.target.reset();
  }, "Job created").then(() => showTab("jobs"));
});

// ---------- rulebooks ----------
function renderRules() {
  if (!$("#r-client").value && db.clients[0]) $("#r-client").value = db.clients[0].id;
  const cid = $("#r-client").value, role = $("#r-role").value, q = $("#r-search").value.toLowerCase();
  let rules = db.rules.filter((r) => r.client_id === cid);
  if (role) rules = rules.filter((r) => r.role === role);
  if (q) rules = rules.filter((r) => (r.text + r.why + r.category).toLowerCase().includes(q));
  const cats = [...new Set(rules.map((r) => r.category || "General"))].sort();
  $("#rules-list").innerHTML = cats.map((c) => `<div class="card"><h3>${esc(c)}</h3>${rules.filter((r) => (r.category || "General") === c).map((r) => `
    <div class="rule"><span class="role ${r.role}">${esc(ROLE_LABEL[r.role] || r.role)}</span> ${esc(r.text)}
      ${(r.job_types || []).length ? `<span class="tag">${esc(r.job_types.join(", "))}</span>` : ""}
      ${r.auto_check ? `<span class="tag">auto-checked</span>` : ""}
      <div class="why">${r.why ? "Why: " + esc(r.why) : ""}${r.source ? ` · ${esc(r.source)}` : ""}
        <button class="link small" data-del-rule="${r.id}">remove</button></div></div>`).join("")}</div>`).join("")
    || `<div class="empty">No rules for this client yet.</div>`;
}
["#r-client", "#r-role"].forEach((s) => $(s).addEventListener("change", renderRules));
$("#r-search").addEventListener("input", renderRules);
$("#r-add").addEventListener("click", () => ($("#rule-form").hidden = false));
$("#rule-cancel").addEventListener("click", () => ($("#rule-form").hidden = true));
$("#rule-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  const cid = $("#r-client").value; if (!cid) return toast("Pick a client first.");
  act(() => store.insert("rules", { client_id: cid, role: f.role, category: f.category.trim(), text: f.text.trim(), why: f.why.trim(), source: f.source.trim(),
    job_types: f.job_types.split(",").map((s) => s.trim()).filter(Boolean) }), "Rule saved").then(() => { e.target.reset(); e.target.hidden = true; renderRules(); });
});
$("#rules-list").addEventListener("click", (e) => {
  const id = e.target.dataset.delRule;
  if (id && confirm("Remove this rule? New jobs won't include it.")) act(() => store.remove("rules", id), "Rule removed").then(renderRules);
});

// ---------- check my work ----------
let ckFile = null;
function renderCheckSetup() {
  const sel = $("#ck-type");
  if (!sel.options.length) sel.innerHTML = Object.entries(JOB_TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
  $("#ck-ai-note").textContent = LIVE ? "Uses AI to compare against every rule — review its notes, it can be wrong." : "Demo mode: only automatic text checks run. Connect Supabase for the full AI check.";
}
$("#ck-file").addEventListener("change", (e) => {
  const file = e.target.files[0]; ckFile = null; $("#ck-thumb").innerHTML = "";
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) { toast("Please use a file under 5 MB (export a smaller preview)."); e.target.value = ""; return; }
  const r = new FileReader();
  r.onload = () => {
    ckFile = { media_type: file.type, data: String(r.result).split(",")[1], name: file.name };
    $("#ck-thumb").innerHTML = file.type.startsWith("image/") ? `<img src="${r.result}" alt="Uploaded asset preview">` : `<span class="tag">${esc(file.name)}</span>`;
  };
  r.readAsDataURL(file);
});
function localChecks(rules, text) {
  return rules.filter((r) => r.auto_check && text).map((r) => {
    let hit = false;
    try { hit = new RegExp(r.auto_check.pattern, r.auto_check.flags || "").test(text); } catch { return null; }
    const pass = r.auto_check.type === "forbid" ? !hit : hit;
    return { rule: r.text, verdict: pass ? "pass" : "fail", note: pass ? "Automatic text check passed." : r.auto_check.message };
  }).filter(Boolean);
}
$("#ck-run").addEventListener("click", async () => {
  const cid = $("#ck-client").value, type = $("#ck-type").value, text = $("#ck-text").value.trim();
  if (!cid) return toast("Pick a client.");
  if (!text && !ckFile) return toast("Paste some copy or upload a file.");
  const rules = db.rules.filter((r) => r.client_id === cid && ruleApplies(r, type));
  const auto = localChecks(rules, text);
  const out = $("#ck-result");
  const draw = (items, summary) => {
    out.innerHTML = (summary ? `<p><strong>${esc(summary)}</strong></p>` : "") + items.map((i) => `<div class="verdict ${i.verdict === "pass" ? "pass" : i.verdict === "fail" ? "fail" : "check"}">
      <span class="lbl">${i.verdict === "pass" ? "Looks right" : i.verdict === "fail" ? "Fix this" : "Check yourself"}</span><div>${esc(i.rule)}</div>${i.note ? `<div class="muted">${esc(i.note)}</div>` : ""}</div>`).join("");
  };
  const manual = rules.filter((r) => !r.auto_check).map((r) => ({ rule: r.text, verdict: "unclear", note: r.why || "" }));
  if (!LIVE) { draw([...auto.filter((a) => a.verdict === "fail"), ...auto.filter((a) => a.verdict === "pass"), ...manual], `${clientName(cid)} · ${rules.length} rules`); return; }
  out.innerHTML = `<p class="muted">Checking against ${rules.length} ${esc(clientName(cid))} rules…</p>`;
  $("#ck-run").disabled = true;
  try {
    const { data, error } = await sb.functions.invoke("check-asset", { body: {
      client: clientName(cid), job_type: JOB_TYPES[type], text, file: ckFile ? { media_type: ckFile.media_type, data: ckFile.data } : null,
      rules: rules.map((r) => ({ role: r.role, category: r.category, text: r.text })),
    } });
    if (error) throw error;
    const ai = data.items || [];
    const order = { fail: 0, unclear: 1, pass: 2 };
    draw([...auto.filter((a) => a.verdict === "fail"), ...ai.sort((a, b) => order[a.verdict] - order[b.verdict])], data.summary);
  } catch (e) {
    console.error(e);
    draw([...auto, ...manual], "The AI check isn't available right now — showing the automatic checks and the rules to check by hand.");
  } finally { $("#ck-run").disabled = false; }
});

// ---------- settings ----------
function renderSettings() {
  $("#settings-body").innerHTML = `
    <p>Mode: <strong>${LIVE ? "Live (shared with the team)" : "Demo (only in this browser)"}</strong></p>
    ${LIVE ? "" : `<label>Your name (shown when you tick items) <input id="st-name" value="${esc(me.name)}" placeholder="e.g. Joan"></label>`}
    <div class="stack">
      <h3>Rulebooks</h3>
      <p class="muted">Import the private rulebook file (rulebooks.json). Clients with the same name are merged; existing rules are kept.</p>
      <input type="file" id="st-import" accept="application/json">
      <div class="row"><button id="st-export">Export all data (JSON)</button>${LIVE ? "" : `<button id="st-reset">Clear demo data</button>`}</div>
      <h3>Appearance</h3>
      <div class="row"><button data-theme-set="">System</button><button data-theme-set="light">Light</button><button data-theme-set="dark">Dark</button></div>
    </div>`;
}
$("#settings-body").addEventListener("input", (e) => { if (e.target.id === "st-name") { me.name = e.target.value.trim(); safeSet("cdt-name", me.name); } });
$("#settings-body").addEventListener("click", (e) => {
  if (e.target.id === "st-export") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(db, null, 2)], { type: "application/json" }));
    a.download = `tracker-export-${today()}.json`; a.click();
  }
  if (e.target.id === "st-reset" && confirm("Clear all demo data in this browser?")) { db = Object.fromEntries(TABLES.map((t) => [t, []])); store.saveLocal(); render(); }
  if (e.target.dataset.themeSet !== undefined) {
    const t = e.target.dataset.themeSet; t ? document.documentElement.setAttribute("data-theme", t) : document.documentElement.removeAttribute("data-theme"); safeSet("cdt-theme", t);
  }
});
$("#settings-body").addEventListener("change", async (e) => {
  if (e.target.id !== "st-import" || !e.target.files[0]) return;
  let json; try { json = JSON.parse(await e.target.files[0].text()); } catch { return toast("That file isn't valid JSON."); }
  await act(async () => {
    const keyToId = {}; let added = 0;
    for (const c of json.clients || []) {
      let row = db.clients.find((x) => x.name.toLowerCase() === c.name.toLowerCase());
      if (!row) [row] = await store.insert("clients", { name: c.name, color: c.color || "#888" });
      keyToId[c.key || c.name] = row.id;
    }
    const fresh = (json.rules || []).filter((r) => keyToId[r.client]).map((r) => ({ client_id: keyToId[r.client], role: r.role, category: r.category, text: r.text, why: r.why || "", source: r.source || "", job_types: r.job_types || [], auto_check: r.check || null }))
      .filter((r) => !db.rules.some((x) => x.client_id === r.client_id && x.text === r.text));
    if (fresh.length) { await store.insert("rules", fresh); added = fresh.length; }
    toast(`Imported: ${Object.keys(keyToId).length} clients, ${added} new rules`);
  });
  e.target.value = ""; render();
});

// ---------- boot ----------
const th = safeGet("cdt-theme", ""); if (th) document.documentElement.setAttribute("data-theme", th);
$("#mode-badge").textContent = LIVE ? "live" : "demo";
$("[name=due]").value = today();

async function start() {
  await store.load();
  store.subscribe(() => render());
  render();
}

if (!LIVE) {
  $("#who").textContent = me.name ? `Ticking as ${me.name}` : "Set your name in Settings";
  start();
} else {
  const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm");
  sb = createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);
  const showSignin = () => { $$(".view").forEach((v) => (v.hidden = v.id !== "view-signin")); $("#tabs").hidden = true; };
  $("#signin-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("#signin-email").value.trim().toLowerCase();
    if (CFG.allowedEmailDomain && !email.endsWith("@" + CFG.allowedEmailDomain)) { $("#signin-msg").textContent = `Use your @${CFG.allowedEmailDomain} email.`; return; }
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
    $("#signin-msg").textContent = error ? "Couldn't send the link: " + error.message : "Check your inbox for the sign-in link.";
  });
  $("#signout").addEventListener("click", async () => { await sb.auth.signOut(); location.reload(); });
  const { data: { session } } = await sb.auth.getSession();
  if (!session) showSignin();
  else {
    me.email = session.user.email; me.name = session.user.email.split("@")[0];
    $("#who").textContent = me.email; $("#signout").hidden = false;
    try { await start(); } catch (e) { toast("Couldn't load data: " + e.message); }
  }
  sb.auth.onAuthStateChange((evt) => { if (evt === "SIGNED_IN" && !me.email) location.reload(); });
}
