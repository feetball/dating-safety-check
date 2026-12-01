const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Build a DOM node. All text goes through textContent — never innerHTML. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const child of children.flat()) if (child) node.append(child);
  return node;
}

function safeLink(url, label) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") throw 0;
    return el("a", { href: u.href, target: "_blank", rel: "noopener noreferrer", text: label || u.hostname + u.pathname });
  } catch {
    return el("span", { text: String(url) });
  }
}

const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
  },
};

/* ───────── Tabs ───────── */
function showTab(name) {
  for (const btn of $$(".tabs button")) btn.setAttribute("aria-selected", String(btn.dataset.tab === name));
  for (const panel of $$(".panel")) panel.hidden = panel.id !== `tab-${name}`;
  window.scrollTo({ top: 0 });
}
for (const btn of $$(".tabs button")) btn.addEventListener("click", () => showTab(btn.dataset.tab));

/* ───────── Background check ───────── */
const form = $("#check-form");
const progress = $("#progress");
const reportBox = $("#report");

// Backend location. Empty = same origin (node server.js). On a static host
// such as GitHub Pages, set <meta name="api-base"> to a deployed backend URL.
const API = (document.querySelector('meta[name="api-base"]')?.content || "").replace(/\/$/, "");

function aiOff() {
  $("#ai-off").hidden = false;
  $("#check-btn").disabled = true;
  $("#msg-ai").disabled = true;
}
fetch(`${API}/api/status`)
  .then((r) => (r.ok ? r.json() : { ai: false }))
  .then(({ ai }) => ai || aiOff())
  .catch(aiOff);

form.addEventListener("input", () => {
  const data = new FormData(form);
  const extras = ["age", "location", "occupation", "handles", "claims"].filter((k) => data.get(k)?.trim()).length;
  const hint = $("#detail-hint");
  hint.classList.toggle("good", extras >= 2);
  hint.textContent = extras >= 2
    ? "Good — enough detail to tell this person apart from others with the same name."
    : "Name only works, but names are shared by many people. Each extra detail makes the match far more reliable.";
});

$("#to-records").addEventListener("click", () => {
  const data = new FormData(form);
  $("#rk-name").value = data.get("name") || "";
  $("#rk-location").value = data.get("location") || "";
  $("#rk-handle").value = (data.get("handles") || "").split(/[,\s]+/)[0] || "";
  renderToolkit();
  showTab("records");
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(form));
  payload.purpose = form.elements.purpose.checked;

  $("#check-btn").disabled = true;
  reportBox.hidden = true;
  reportBox.replaceChildren();
  progress.hidden = false;
  $("#progress-log").replaceChildren();
  $("#progress-status").textContent = "Starting research…";
  $("#progress-count").textContent = "";
  let searches = 0;

  const fail = (message) => {
    reportBox.replaceChildren(el("div", { class: "error", text: message }));
    reportBox.hidden = false;
  };

  try {
    const res = await fetch(`${API}/api/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      fail((await res.json().catch(() => ({}))).error || "The check could not be started.");
      return;
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    let finished = false;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const evt = JSON.parse(line);
        if (evt.type === "status") $("#progress-status").textContent = evt.message;
        else if (evt.type === "search" || evt.type === "fetch") {
          if (evt.type === "search") $("#progress-count").textContent = `${++searches} searches`;
          const log = $("#progress-log");
          log.append(el("li", { text: evt.type === "search" ? `searching: ${evt.query}` : `reading: ${evt.url}` }));
          log.scrollTop = log.scrollHeight;
        } else if (evt.type === "report") {
          finished = true;
          renderReport(evt.report, payload);
        } else if (evt.type === "error") {
          finished = true;
          fail(evt.error);
        }
      }
    }
    if (!finished) fail("The connection dropped before the report finished. Please try again.");
  } catch {
    fail("Network error. Please try again.");
  } finally {
    progress.hidden = true;
    $("#check-btn").disabled = false;
  }
});

const RISK_LABEL = { low: "Low concern", inconclusive: "Inconclusive", elevated: "Elevated concern", high: "High concern" };
const IDENTITY_LABEL = { confirmed: "Identity confirmed", likely: "Identity likely real", uncertain: "Identity uncertain", not_found: "No trace found", suspicious: "Identity looks suspicious" };
const CATEGORY_LABEL = {
  violence: "Violence", sexual_offense: "Sexual offense", stalking_harassment: "Stalking / harassment",
  protective_order: "Protective order", fraud_scam: "Fraud / scam", catfish_identity: "Catfish / fake identity",
  public_warning: "Public warning", inconsistency: "Inconsistency", other: "Other",
};
const MATCH_LABEL = { high: "Likely this person", medium: "Possibly this person", low: "Probably a namesake" };

function renderReport(r, subject) {
  const section = (title, ...body) => el("div", { class: "card" }, el("h2", { text: title }), ...body);
  const order = { serious: 0, caution: 1, info: 2 };
  const findings = [...(r.findings || [])].sort((a, b) => order[a.severity] - order[b.severity]);

  const nodes = [
    el("div", { class: `card verdict r-${r.risk_level}` },
      el("span", { class: "badge", text: RISK_LABEL[r.risk_level] || r.risk_level }),
      el("h2", { text: r.headline }),
      el("p", { text: r.summary }),
      el("p", { class: "muted small", text: `${subject.name} · ${r.searches_run || 0} searches run · ${new Date().toLocaleString()}` }),
    ),
    section(IDENTITY_LABEL[r.identity?.confidence] || "Identity", el("p", { text: r.identity?.explanation })),
    section(
      findings.length ? `Findings (${findings.length})` : "Findings",
      findings.length
        ? findings.map((f) => el("div", { class: "finding" },
            el("div", { class: "meta" },
              el("span", { class: `pill r-${f.severity}`, text: CATEGORY_LABEL[f.category] || f.category }),
              el("span", { class: "pill plain", text: MATCH_LABEL[f.match_confidence] || f.match_confidence }),
            ),
            el("h3", { text: f.title }),
            el("p", { text: f.detail }),
            el("ul", { class: "sources" }, (f.sources || []).map((s) => el("li", {}, safeLink(s)))),
          ))
        : el("p", { class: "muted", text: "Nothing concerning turned up in public sources. That lowers the odds of a known problem; it doesn't rule one out." }),
    ),
  ];

  if (r.verified_claims?.length) {
    nodes.push(section("What they told you",
      el("table", { class: "claims" }, r.verified_claims.map((c) => el("tr", {},
        el("td", { text: c.claim }),
        el("td", { class: `s-${c.status}`, text: c.status[0].toUpperCase() + c.status.slice(1) }),
        el("td", { class: "muted", text: c.note }),
      ))),
    ));
  }
  if (r.next_steps?.length) nodes.push(section("Before you meet", el("ul", { class: "plain" }, r.next_steps.map((s) => el("li", { text: s })))));
  if (r.not_checked?.length) {
    const open = el("button", { class: "ghost", type: "button", text: "Open records toolkit" });
    open.addEventListener("click", () => $("#to-records").click());
    nodes.push(section("Not covered by this search",
      el("ul", { class: "plain" }, r.not_checked.map((s) => el("li", { text: s }))),
      el("div", { class: "actions" }, open),
    ));
  }
  const print = el("button", { class: "ghost", type: "button", text: "Print / save as PDF" });
  print.addEventListener("click", () => window.print());
  nodes.push(el("div", { class: "actions" }, print));

  reportBox.replaceChildren(...nodes);
  reportBox.hidden = false;
  reportBox.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* ───────── Records toolkit ───────── */
const g = (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;

function toolkitGroups({ name, location, handle, phone }) {
  const q = name ? `"${name}"` : "";
  const loc = location ? ` "${location.split(",")[0].trim()}"` : "";
  const state = location.includes(",") ? location.split(",").pop().trim() : location;
  const h = handle.replace(/^@/, "");
  return [
    ["Registries and custody", [
      ["National Sex Offender Public Website", "Official US DOJ search across every state, territory and tribal registry. Search by name.", "https://www.nsopw.gov/"],
      ["Federal inmate locator", "Bureau of Prisons records for anyone in federal custody since 1982.", "https://www.bop.gov/inmateloc/"],
      ["VINELink", "Custody status of offenders in state and county jails.", "https://vinelink.vineapps.com/"],
    ]],
    ["Court records", [
      [`${state || "State"} court case search`, "Find the official state or county court portal, then search criminal, civil and protective-order cases by name.", g(`${state || "state"} official court case search by name`)],
      ["Federal court cases (PACER)", "Federal criminal and civil cases. Free account; small per-page fee.", "https://pcl.uscourts.gov/pcl/"],
    ]],
    ["Violence, arrests and warnings", name ? [
      ["Arrests and charges", "News and public mentions of arrests, charges and convictions.", g(`${q}${loc} arrested OR charged OR convicted OR sentenced OR indicted`)],
      ["Violence and protective orders", "Assault, domestic violence, stalking and restraining orders.", g(`${q}${loc} assault OR "domestic violence" OR stalking OR harassment OR "restraining order" OR "protective order"`)],
      ["News coverage", "Recent and archived news stories.", `https://news.google.com/search?q=${encodeURIComponent(q + loc)}`],
    ] : []],
    ["Scams and fake identities", [
      name && ["Scam and catfish reports", "Mentions on scam-warning sites and forums.", g(`${q} scam OR scammer OR catfish OR fraud OR "romance scam"`)],
      h && ["Username footprint", "Where else this handle appears online.", g(`"${h}"`)],
      phone && ["Phone number reports", "Scam reports and other uses of this number.", g(`"${phone}"`)],
      ["Reverse image search — Google Lens", "Upload their profile photos. Matches under a different name mean a stolen photo.", "https://lens.google.com/"],
      ["Reverse image search — TinEye", "Finds older copies of the same image, including stock and model photos.", "https://tineye.com/"],
      ["Reverse image search — Bing", "A third index; scam photos often appear in only one.", "https://www.bing.com/visualsearch"],
    ].filter(Boolean)],
    ["Verify their story", name ? [
      ["LinkedIn", "Does the job they claimed exist under their name?", g(`site:linkedin.com/in ${q}${loc}`)],
      ["Facebook", "Account age, real friends, consistent history.", g(`site:facebook.com ${q}${loc}`)],
      ["Instagram", "A brand-new or empty account is a warning sign.", g(`site:instagram.com ${q}`)],
      ["Professional licence", "Nurses, doctors, lawyers, realtors and contractors are all in public state licence lookups.", g(`${state || ""} professional license lookup ${q}`)],
    ] : []],
  ].filter(([, items]) => items.length);
}

function renderToolkit() {
  const values = { name: $("#rk-name").value.trim(), location: $("#rk-location").value.trim(), handle: $("#rk-handle").value.trim(), phone: $("#rk-phone").value.trim() };
  $("#rk-links").replaceChildren(...toolkitGroups(values).map(([title, items]) =>
    el("div", { class: "card rk-group" }, el("h2", { text: title }), items.map(([label, desc, url]) =>
      el("div", { class: "rk-item" },
        el("div", {}, el("strong", { text: label }), el("p", { text: desc })),
        el("a", { href: url, target: "_blank", rel: "noopener noreferrer", text: "Open" }),
      )))));
}
for (const id of ["rk-name", "rk-location", "rk-handle", "rk-phone"]) $(`#${id}`).addEventListener("input", renderToolkit);
renderToolkit();

/* ───────── Message scan ───────── */
const PATTERNS = [
  ["Asks for money or financial help", "high", /\b(send (me )?(some )?money|wire (me|transfer)|western union|moneygram|gift ?cards?|cash ?app|zelle|venmo me|paypal me|loan me|lend me|pay (for )?my|bank (account|details)|routing number)\b/i, "Requests for money from someone you haven't met are the defining feature of romance scams."],
  ["Crypto or investment pitch", "high", /\b(crypto|bitcoin|btc|usdt|ethereum|forex|trading platform|investment opportunity|guaranteed returns?|my (uncle|mentor|analyst)|passive income)\b/i, "Steering a match toward an investment is a 'pig butchering' scam pattern."],
  ["Sudden emergency or sob story", "high", /\b(emergency|hospital bill|stranded|stuck (abroad|overseas|at customs)|customs fee|frozen account|lawyer fee|inheritance|medical bills?)\b/i, "Manufactured crises create urgency to pay before you think."],
  ["Can't meet or video call", "medium", /\b(camera (is )?(broken|doesn'?t work)|can'?t (do )?(video|facetime)|no video|bad (connection|signal)|deployed|oil rig|offshore|overseas (for work|contract)|on a (ship|mission)|peacekeeping)\b/i, "Persistent excuses to avoid video usually mean the photos aren't theirs."],
  ["Pushing off the app quickly", "medium", /\b(whats ?app|telegram|signal|google (chat|hangouts)|kik|snap(chat)?|text me (at|on)|my number is|delete(d)? (the|this|my) (app|profile|account))\b/i, "Moving off-platform removes the app's moderation and reporting."],
  ["Love-bombing", "medium", /\b(soul ?mate|i love you|never felt this way|meant to be|my (future )?(wife|husband)|destiny|marry (you|me)|you'?re the one|can'?t live without)\b/i, "Intense early declarations build trust fast — a common manipulation and scam tactic."],
  ["Pressure or guilt", "medium", /\b(if you (really )?(loved|cared|trusted)|don'?t you trust me|prove (it|you)|you owe me|why are you being|stop being (so )?(paranoid|difficult|dramatic)|after (all|everything) i)\b/i, "Guilt and pressure when you set a boundary predict worse behaviour in person."],
  ["Pushing for a private first meeting", "high", /\b(come (over )?to (my|mine)|my (place|apartment|house|hotel)|your place|i'?ll pick you up|pick you up|somewhere (private|quiet)|just us|don'?t tell (anyone|your))\b/i, "First meetings should be public, with your own transport."],
  ["Requests for intimate photos", "high", /\b(send (me )?(a )?(nudes?|pics?|photos?)|something sexy|show me (more|your)|private (pics|photos|snap))\b/i, "Intimate images sent to a stranger can be used for sextortion."],
  ["Secrecy", "medium", /\b(keep (this|it|us) (a )?secret|between us|don'?t tell|nobody (needs|has) to know)\b/i, "Being asked to hide the relationship isolates you from people who'd notice a problem."],
  ["Asks for personal or security details", "medium", /\b(social security|ssn|verification code|the code (i|we) sent|password|home address|where (exactly )?do you live|mother'?s maiden)\b/i, "Verification codes and identity details are used to take over accounts."],
];

function localScan(text) {
  const lines = text.split(/\n+/);
  const flags = [];
  for (const [label, level, regex, why] of PATTERNS) {
    const line = lines.find((l) => regex.test(l));
    if (line) flags.push({ label, level, why, quote: line.trim().slice(0, 220) });
  }
  return flags;
}

function renderMessageResult({ risk, summary, flags, advice, source }) {
  $("#msg-result").replaceChildren(
    el("div", { class: `card verdict r-${risk}` },
      el("span", { class: "badge", text: `${RISK_LABEL[risk]} · ${source}` }),
      el("h2", { text: summary }),
      flags.map((f) => el("div", { class: "finding" },
        el("h3", { text: f.label }),
        el("p", { class: "muted", text: `"${f.quote}"` }),
        el("p", { text: f.why }),
      )),
      advice?.length ? el("ul", { class: "plain" }, advice.map((a) => el("li", { text: a }))) : null,
    ),
  );
}

$("#msg-scan").addEventListener("click", () => {
  const text = $("#msg-text").value;
  if (text.trim().length < 20) return;
  const flags = localScan(text);
  const highs = flags.filter((f) => f.level === "high").length;
  const risk = highs ? "high" : flags.length ? "elevated" : "low";
  renderMessageResult({
    risk, flags, source: "instant scan",
    summary: flags.length ? `${flags.length} red-flag pattern${flags.length > 1 ? "s" : ""} found.` : "No known red-flag phrases found.",
    advice: flags.length ? [] : ["A keyword scan can't read tone. Run the AI review for manipulation and pressure patterns."],
  });
});

$("#msg-ai").addEventListener("click", async (event) => {
  const text = $("#msg-text").value;
  if (text.trim().length < 20) return;
  const btn = event.currentTarget;
  btn.disabled = true;
  btn.textContent = "Reviewing…";
  try {
    const res = await fetch(`${API}/api/messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    renderMessageResult({ risk: data.risk_level, summary: data.summary, flags: data.flags, advice: data.advice, source: "AI review" });
  } catch (err) {
    $("#msg-result").replaceChildren(el("div", { class: "error", text: err.message || "AI review failed." }));
  } finally {
    btn.disabled = false;
    btn.textContent = "AI review";
  }
});

/* ───────── Date plan ───────── */
const PLAN_FIELDS = ["who", "profile", "where", "when", "transport", "checkin", "code"];
const savedPlan = store.get("plan", {});
for (const f of PLAN_FIELDS) {
  const input = $(`#pl-${f}`);
  input.value = savedPlan[f] || "";
  input.addEventListener("input", updatePlan);
}

function planText() {
  const v = Object.fromEntries(PLAN_FIELDS.map((f) => [f, $(`#pl-${f}`).value.trim()]));
  const when = v.when ? new Date(v.when).toLocaleString([], { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  const lines = ["Hey — I'm going on a date and want someone to know where I am."];
  if (v.who) lines.push(`Who: ${v.who}${v.profile ? ` (${v.profile})` : ""}`);
  if (v.where) lines.push(`Where: ${v.where}`);
  if (when) lines.push(`When: ${when}`);
  if (v.transport) lines.push(`Getting there/back: ${v.transport}`);
  if (v.checkin) lines.push(`I'll text you by ${new Date(`2000-01-01T${v.checkin}`).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. If you don't hear from me, call me. If I don't pick up, call again, then treat it as an emergency.`);
  if (v.code) lines.push(`If I text you "${v.code}", call me right away with an excuse to leave.`);
  return { text: lines.join("\n"), values: v };
}
function updatePlan() {
  const { text, values } = planText();
  $("#pl-preview").textContent = text;
  store.set("plan", values);
}
updatePlan();

$("#pl-copy").addEventListener("click", async (event) => {
  const btn = event.currentTarget;
  try {
    await navigator.clipboard.writeText(planText().text);
    btn.textContent = "Copied";
  } catch {
    btn.textContent = "Select the text above to copy";
  }
  setTimeout(() => (btn.textContent = "Copy text"), 2000);
});
$("#pl-share").addEventListener("click", async () => {
  const text = planText().text;
  if (navigator.share) {
    try { await navigator.share({ text }); } catch { /* cancelled */ }
  } else {
    location.href = `sms:?&body=${encodeURIComponent(text)}`;
  }
});

const CHECKLIST = [
  "Video-called them at least once — they look like their photos",
  "Reverse-image-searched their profile photos",
  "Ran their name through the sex offender registry",
  "Meeting in a public place I chose or know",
  "Getting there and back on my own — they don't know my address",
  "A friend has my plan and expects a check-in",
  "Phone charged, location sharing on with a friend",
  "I'll watch my drink being made and keep it with me",
  "I have an exit excuse ready and money for a ride home",
  "I haven't sent them money, codes, or intimate photos",
];
const checked = new Set(store.get("checklist", []));
$("#pl-checklist").replaceChildren(...CHECKLIST.map((item, i) => {
  const box = el("input", { type: "checkbox", checked: checked.has(i) });
  box.addEventListener("change", () => {
    box.checked ? checked.add(i) : checked.delete(i);
    store.set("checklist", [...checked]);
  });
  return el("li", {}, el("label", {}, box, el("span", { text: item })));
}));

/* Check-in timer — survives reloads via a stored deadline. */
let tick;
function stopTimer() {
  clearInterval(tick);
  store.set("deadline", null);
  $("#tm-display").textContent = "";
  $("#tm-ok").hidden = true;
  $("#tm-start").hidden = false;
  $("#alarm").hidden = true;
  document.title = "Dating Safety Check";
}
function fireAlarm() {
  clearInterval(tick);
  $("#alarm").hidden = false;
  document.title = "⚠ CHECK IN NOW";
  navigator.vibrate?.([400, 200, 400, 200, 400]);
  if (window.Notification?.permission === "granted") new Notification("Check-in time", { body: "Your date timer ran out. Text your friend now." });
  try {
    const ctx = new AudioContext();
    for (let i = 0; i < 6; i++) {
      const osc = ctx.createOscillator();
      osc.frequency.value = 880;
      osc.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.5);
      osc.stop(ctx.currentTime + i * 0.5 + 0.25);
    }
  } catch { /* audio blocked */ }
}
function runTimer(deadline) {
  $("#tm-ok").hidden = false;
  $("#tm-start").hidden = true;
  const update = () => {
    const left = deadline - Date.now();
    if (left <= 0) return fireAlarm();
    const s = Math.ceil(left / 1000);
    $("#tm-display").textContent = `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  };
  update();
  clearInterval(tick);
  tick = setInterval(update, 1000);
}
$("#tm-start").addEventListener("click", () => {
  if (window.Notification?.permission === "default") Notification.requestPermission();
  const deadline = Date.now() + Number($("#tm-mins").value) * 60000;
  store.set("deadline", deadline);
  runTimer(deadline);
});
$("#tm-ok").addEventListener("click", stopTimer);
$("#alarm-ok").addEventListener("click", stopTimer);
const pending = store.get("deadline", null);
if (pending) runTimer(pending);
