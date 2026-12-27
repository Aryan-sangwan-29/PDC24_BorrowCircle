const SESSION_KEY = "bc_session_v1";
const THEME_PREFIX = "bc_theme_";

let currentUser = null;
let allLoans = [];
let allReminders = [];
let activeFilter = "all";
let activeBox = "inbox";
let pendingRoute = null;
let activeReminderLoan = null;
let activeTone = "polite";

(function initWaveCanvas() {
  const canvas = document.getElementById("bgCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  let w = 0, h = 0, phase = 0;
  function resize() { w = canvas.width = window.innerWidth; h = canvas.height = window.innerHeight; }
  resize(); window.addEventListener("resize", resize);
  function loop() {
    phase += 0.012; ctx.clearRect(0, 0, w, h);
    const dark = document.documentElement.getAttribute("data-theme") !== "light";
    const waves = [
      { yBase: h * .28, amp: 34, freq: .0055, speed: 1, stroke: dark ? "rgba(56,189,248,.16)" : "rgba(24,52,92,.10)" },
      { yBase: h * .56, amp: 46, freq: .0042, speed: -.7, stroke: dark ? "rgba(245,158,11,.14)" : "rgba(217,155,0,.12)" },
      { yBase: h * .82, amp: 28, freq: .0068, speed: .55, stroke: dark ? "rgba(192,132,252,.12)" : "rgba(2,132,199,.09)" },
    ];
    for (const rv of waves) {
      ctx.beginPath();
      for (let x = 0; x <= w; x += 18) {
        const y = rv.yBase + Math.sin(x * rv.freq + phase * rv.speed) * rv.amp;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rv.stroke; ctx.lineWidth = 1.6; ctx.stroke();
    }
    requestAnimationFrame(loop);
  }
  loop();
})();

function escapeHtml(v) { return String(v || "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m])); }
function receiptCode(loan) {
  const seed = `${loan.id || 0}-${loan.item_name || ""}-${loan.borrower_code || ""}`;
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return "BC-" + (h >>> 0).toString(16).toUpperCase().slice(0, 6);
}
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  document.getElementById("themeToggle").textContent = theme === "dark" ? "Light Mode" : "Dark Mode";
  localStorage.setItem(THEME_PREFIX + (currentUser?.email || "guest"), theme);
}
function openAuthModal(targetRoute = null) { pendingRoute = targetRoute; authMsg.textContent = ""; authModal.classList.remove("hidden"); }
function closeAuthModal() { authModal.classList.add("hidden"); }
function showPage(route) {
  document.querySelectorAll(".page").forEach((p) => p.classList.remove("active"));
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.route === route));
  const el = document.getElementById("page-" + route);
  if (el) { el.classList.remove("anim-in"); void el.offsetWidth; el.classList.add("anim-in", "active"); }
}
function navigate(route) { if (route !== "home" && !currentUser) { openAuthModal(route); return; } showPage(route); }

function setSession(user) {
  currentUser = user;
  if (user) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    authOpenBtn.classList.add("hidden"); logoutBtn.classList.remove("hidden");
    footerStatus.textContent = `Signed in as ${user.name} • Code ${user.member_code || "—"}`;
    profileName.textContent = user.name; profileEmail.textContent = user.email;
    profilePhone.textContent = user.phone ? `Phone: ${user.phone}` : "";
    profileCode.textContent = user.member_code || "------";
    profileAvatar.textContent = (user.name || "U").charAt(0).toUpperCase();
    applyTheme(localStorage.getItem(THEME_PREFIX + user.email) || "dark");
    loadLoans(); loadReminders();
    if (pendingRoute) { showPage(pendingRoute); pendingRoute = null; }
  } else {
    localStorage.removeItem(SESSION_KEY);
    allLoans = []; allReminders = [];
    authOpenBtn.classList.remove("hidden"); logoutBtn.classList.add("hidden");
    footerStatus.textContent = "Guest Mode — Sign in for full access";
    unreadBadge.classList.add("hidden");
    applyTheme(localStorage.getItem(THEME_PREFIX + "guest") || "dark");
    showPage("home"); renderAllData(); renderReminders();
  }
}

document.querySelectorAll("[data-route]").forEach((el) => el.addEventListener("click", (e) => { e.preventDefault(); navigate(el.dataset.route); }));
heroStartBtn.addEventListener("click", () => currentUser ? showPage("ledger") : openAuthModal("ledger"));
authOpenBtn.addEventListener("click", () => openAuthModal());
closeAuthBtn.addEventListener("click", closeAuthModal);
logoutBtn.addEventListener("click", async () => { await fetch("/api/auth/logout", { method: "POST" }); setSession(null); });
themeToggle.addEventListener("click", () => applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark"));
copyCodeBtn.addEventListener("click", () => { navigator.clipboard?.writeText(profileCode.textContent); copyCodeBtn.textContent = "Copied!"; setTimeout(() => (copyCodeBtn.textContent = "Copy Code"), 1200); });

tabLogin.addEventListener("click", () => { tabLogin.classList.add("active"); tabSignup.classList.remove("active"); loginForm.classList.remove("hidden"); signupForm.classList.add("hidden"); authMsg.textContent = ""; });
tabSignup.addEventListener("click", () => { tabSignup.classList.add("active"); tabLogin.classList.remove("active"); signupForm.classList.remove("hidden"); loginForm.classList.add("hidden"); authMsg.textContent = ""; });

signupForm.addEventListener("submit", async (e) => {
  e.preventDefault(); authMsg.textContent = "";
  const res = await fetch("/api/auth/signup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: signupName.value.trim(), email: signupEmail.value.trim(), phone: signupPhone.value.trim(), password: signupPass.value }) });
  const data = await res.json();
  if (!res.ok) return (authMsg.textContent = data.error || "Signup failed.");
  closeAuthModal(); setSession(data.user);
});
loginForm.addEventListener("submit", async (e) => {
  e.preventDefault(); authMsg.textContent = "";
  const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: loginEmail.value.trim(), password: loginPass.value }) });
  const data = await res.json();
  if (!res.ok) return (authMsg.textContent = data.error || "Login failed.");
  closeAuthModal(); setSession(data.user);
});

// Code-based privacy-safe lookup preview
let lookupTimer = null;
borrowerCode.addEventListener("input", () => {
  clearTimeout(lookupTimer);
  const code = borrowerCode.value.trim();
  if (code.length !== 6) { lookupPreview.textContent = ""; return; }
  lookupTimer = setTimeout(async () => {
    const res = await fetch(`/api/users/lookup?code=${encodeURIComponent(code)}`);
    const data = await res.json();
    lookupPreview.textContent = res.ok ? `Verified Member: ${data.name} (${data.masked_email} • ${data.masked_phone})` : "No user found for this 6-digit code.";
  }, 250);
});

document.querySelectorAll(".chip[data-filter]").forEach((chip) => chip.addEventListener("click", () => {
  document.querySelectorAll(".chip[data-filter]").forEach((c) => c.classList.remove("active"));
  chip.classList.add("active"); activeFilter = chip.dataset.filter; renderLedger();
}));
categoryFilter.addEventListener("change", renderLedger);
blockFilter.addEventListener("change", renderLedger);

document.querySelectorAll(".chip[data-box]").forEach((chip) => chip.addEventListener("click", () => {
  document.querySelectorAll(".chip[data-box]").forEach((c) => c.classList.remove("active"));
  chip.classList.add("active"); activeBox = chip.dataset.box; loadReminders();
}));

exportCsvBtn.addEventListener("click", () => {
  const header = ["id,receipt,item,borrower,code,email,phone,category,block,pool,confirmed,due_date,status,condition"];
  const lines = allLoans.map((l) => [
    l.id, receiptCode(l), JSON.stringify(l.item_name || ""), JSON.stringify(l.borrower_name || ""),
    l.borrower_code || "", l.borrower_email || "", l.borrower_contact || "", l.category || "",
    l.hostel_block || "", l.pool_mode, l.handover_confirmed, String(l.due_date || "").slice(0, 10),
    l.status, JSON.stringify(l.return_condition || ""),
  ].join(","));
  const blob = new Blob([header.concat(lines).join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "borrowcircle-ledger.csv"; a.click();
});

function isOverdue(loan) {
  if (loan.status === "returned") return false;
  return String(loan.due_date).slice(0, 10) < new Date().toISOString().slice(0, 10);
}
function buildReminder(loan, tone) {
  const due = String(loan.due_date).slice(0, 10);
  if (tone === "hostel") return `Hostel warning: "${loan.item_name}" (${receiptCode(loan)}) was due on ${due}. Return to ${loan.hostel_block || "room"} today.`;
  if (tone === "final") return `Final call: "${loan.item_name}" (${receiptCode(loan)}, due ${due}) is still pending.`;
  return `Reminder: "${loan.item_name}" is due on ${due}. Please return it when free.`;
}

window.openReminder = (id) => {
  activeReminderLoan = allLoans.find((l) => l.id === id);
  if (!activeReminderLoan) return;
  activeTone = "polite"; reminderMsg.textContent = "";
  document.querySelectorAll(".tone-btn").forEach((b) => b.classList.toggle("active", b.dataset.tone === "polite"));
  reminderText.value = buildReminder(activeReminderLoan, "polite");
  reminderModal.classList.remove("hidden");
};
closeReminderBtn.addEventListener("click", () => reminderModal.classList.add("hidden"));
document.querySelectorAll(".tone-btn").forEach((b) => b.addEventListener("click", () => {
  activeTone = b.dataset.tone;
  document.querySelectorAll(".tone-btn").forEach((x) => x.classList.toggle("active", x === b));
  if (activeReminderLoan) reminderText.value = buildReminder(activeReminderLoan, activeTone);
}));
sendReminderBtn.addEventListener("click", async () => {
  if (!activeReminderLoan) return;
  const res = await fetch("/api/reminders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ loanId: activeReminderLoan.id, tone: activeTone, message: reminderText.value.trim() }) });
  const data = await res.json();
  if (!res.ok) return (reminderMsg.textContent = data.error || "Send failed.");
  reminderModal.classList.add("hidden"); loadReminders();
});

async function loadReminders() {
  if (!currentUser) return;
  try {
    const res = await fetch(`/api/reminders?box=${activeBox}`);
    allReminders = res.ok ? await res.json() : [];
  } catch { allReminders = []; }
  renderReminders();
}

function renderReminders() {
  const unread = activeBox === "inbox" ? allReminders.filter((r) => !r.is_read).length : 0;
  if (unread > 0) { unreadBadge.textContent = unread; unreadBadge.classList.remove("hidden"); }
  else unreadBadge.classList.add("hidden");

  if (!allReminders.length) { remindersList.innerHTML = `<p class="muted">No items in ${activeBox}.</p>`; return; }
  remindersList.innerHTML = allReminders.map((r) => `
    <div class="record-row glass-tile ${r.is_read ? "returned" : "unread"}">
      <div>
        <strong>${escapeHtml(r.item_name)}</strong> <span class="receipt-code">${escapeHtml(r.kind.toUpperCase())}</span>
        <div class="record-meta">${escapeHtml(r.message)}</div>
        <div class="record-meta">${activeBox === "sent" ? "To: " + escapeHtml(r.receiver_email) : "From: " + escapeHtml(r.sender_email)} • Due: ${String(r.due_date).slice(0, 10)}</div>
      </div>
      <div class="row-actions">
        ${activeBox === "inbox" && !r.is_read ? `<button class="btn-outline" onclick="markReminderRead(${r.id})">Mark as Read</button>` : ""}
      </div>
    </div>
  `).join("");
}

window.markReminderRead = async (id) => { await fetch(`/api/reminders/${id}/read`, { method: "PATCH" }); loadReminders(); };
window.confirmHandover = async (id) => { await fetch(`/api/loans/${id}/confirm-handover`, { method: "PATCH" }); loadLoans(); };
window.requestExtension = async (id) => {
  const reason = prompt("Reason for +2 days extension?", "Need +2 days");
  if (reason === null) return;
  await fetch(`/api/loans/${id}/request-extension`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }) });
  loadLoans();
};
window.decideExtension = async (id, approve) => {
  await fetch(`/api/loans/${id}/extension-decision`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approve }) });
  loadLoans();
};
window.markReturned = async (id) => {
  const condition = prompt("Return condition (Same Condition / Minor Scratch / Missing Cable)?", "Same Condition") || "Same Condition";
  await fetch(`/api/loans/${id}/return`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ condition }) });
  loadLoans();
};
window.removeLoan = async (id) => { await fetch(`/api/loans/${id}`, { method: "DELETE" }); loadLoans(); };

function renderHeatmap() {
  const days = []; const today = new Date();
  for (let i = 0; i < 7; i++) {
    const dt = new Date(today.getTime() + i * 86400000); const key = dt.toISOString().slice(0, 10);
    const count = allLoans.filter((l) => l.status !== "returned" && String(l.due_date).slice(0, 10) === key).length;
    const label = i === 0 ? "Today" : dt.toLocaleDateString("en-US", { weekday: "short" });
    days.push(`<div class="heat-cell ${count >= 3 ? "hot" : count >= 1 ? "warm" : ""}"><div class="heat-day">${label}</div><div class="heat-count">${count}</div></div>`);
  }
  dueHeatmap.innerHTML = days.join("");
}

function renderAllData() {
  const total = allLoans.length;
  const returned = allLoans.filter((l) => l.status === "returned").length;
  const overdue = allLoans.filter(isOverdue).length;
  const active = total - returned - overdue;
  const rate = total ? Math.round((returned / total) * 100) : 100;
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);

  analyticsKpiCards.innerHTML = [
    ["Total Logged", total, 100], ["Active Loans", active, pct(active)],
    ["Overdue", overdue, pct(overdue)], ["Return Rate", `${total ? pct(returned) : 0}%`, total ? pct(returned) : 0],
  ].map(([lbl, val, bar]) => `<div class="kpi-tile glass-tile"><div class="kpi-val">${val}</div><div class="kpi-lbl">${lbl}</div><div class="mini-meter"><span style="width:${bar}%"></span></div></div>`).join("");

  const segments = [
    { label: "Returned", value: returned, color: "#34d399" },
    { label: "Active", value: active, color: "#38bdf8" },
    { label: "Overdue", value: overdue, color: "#fb7185" },
  ];
  const r = 78, circ = 2 * Math.PI * r; let offset = 0;
  donutChart.innerHTML = total === 0
    ? `<circle cx="110" cy="110" r="${r}" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="26" />`
    : segments.map((s) => { const len = (s.value / total) * circ; const c = `<circle cx="110" cy="110" r="${r}" fill="none" stroke="${s.color}" stroke-width="26" stroke-dasharray="${len} ${circ}" stroke-dashoffset="${-offset}" />`; offset += len; return c; }).join("");
  donutLegend.innerHTML = segments.map((s) => `<div class="legend-item"><span class="dot" style="background:${s.color}"></span><span>${s.label}: <strong>${s.value}</strong> (${pct(s.value)}%)</span></div>`).join("");

  const cats = ["Electronics", "Books", "Sports", "Lab Gear"];
  const catHtml = cats.map((cat) => {
    const c = allLoans.filter((l) => (l.category || "Electronics") === cat).length;
    const p = total ? Math.round((c / total) * 100) : 0;
    return `<div><div class="bar-row-head"><span>${cat}</span><strong>${c} (${p}%)</strong></div><div class="bar-track"><div class="bar-fill" style="width:${p}%;background:var(--primary)"></div></div></div>`;
  }).join("");
  barGraph.innerHTML = catHtml;
  profileChart.innerHTML = segments.map((s) => `<div><div class="bar-row-head"><span>${s.label}</span><strong>${s.value} (${pct(s.value)}%)</strong></div><div class="bar-track"><div class="bar-fill" style="width:${pct(s.value)}%;background:${s.color}"></div></div></div>`).join("");

  const map = new Map();
  for (const l of allLoans) {
    const key = `${l.borrower_name || "Unknown"} (${l.borrower_code || "—"})`;
    const e = map.get(key) || { name: key, score: 100, items: 0 };
    e.items += 1;
    if (isOverdue(l)) e.score -= 22; else if (l.status === "returned") e.score = Math.min(100, e.score + 4);
    e.score = Math.max(10, e.score); map.set(key, e);
  }
  const karmaRows = [...map.values()].sort((a, b) => b.score - a.score);
  karmaBoard.innerHTML = karmaRows.length ? karmaRows.map((k) => `<div class="karma-row"><div><strong>${escapeHtml(k.name)}</strong> <span class="muted">(${k.items} items)</span></div><span class="karma-score">${k.score} KARMA</span></div>`).join("") : `<p class="muted">No karma data yet.</p>`;

  const trust = total ? Math.max(15, Math.min(100, rate + (overdue === 0 ? 10 : -overdue * 12))) : 100;
  reliabilityScore.textContent = `${trust}%`;
  const gr = 46, gcirc = 2 * Math.PI * gr, gdash = (trust / 100) * gcirc;
  reliabilityGauge.innerHTML = `<circle cx="60" cy="60" r="${gr}" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="11" /><circle cx="60" cy="60" r="${gr}" fill="none" stroke="#f59e0b" stroke-width="11" stroke-dasharray="${gdash} ${gcirc}" stroke-linecap="round" />`;

  renderHeatmap(); renderLedger();
}

function renderLedger() {
  const rows = allLoans.filter((l) => {
    if (activeFilter === "returned" && l.status !== "returned") return false;
    if (activeFilter === "overdue" && !isOverdue(l)) return false;
    if (activeFilter === "borrowed" && l.status === "returned") return false;
    if (categoryFilter.value !== "all" && (l.category || "Electronics") !== categoryFilter.value) return false;
    if (blockFilter.value !== "all" && (l.hostel_block || "Hostel A") !== blockFilter.value) return false;
    return true;
  });
  if (!rows.length) { loanList.innerHTML = `<p class="muted">No records match these filters.</p>`; return; }
  const me = (currentUser?.email || "").toLowerCase();
  loanList.innerHTML = rows.map((l) => {
    const overdue = isOverdue(l);
    const isOwner = (l.owner_email || "").toLowerCase() === me;
    const isBorrower = (l.borrower_email || "").toLowerCase() === me;
    return `
      <div class="record-row glass-tile ${overdue ? "overdue" : ""} ${l.status === "returned" ? "returned" : ""}">
        <div class="record-left">
          <div class="matrix-badge"></div>
          <div>
            <strong>${escapeHtml(l.item_name)}</strong> <span class="muted">— ${escapeHtml(l.borrower_name)}</span>
            <span class="receipt-code">${receiptCode(l)}</span>
            ${l.borrower_code ? `<span class="receipt-code">ID:${escapeHtml(l.borrower_code)}</span>` : ""}
            <span class="receipt-code">${escapeHtml(l.category || "Electronics")} • ${escapeHtml(l.hostel_block || "Hostel A")}</span>
            ${l.pool_mode ? `<span class="receipt-code">POOL</span>` : ""}
            <span class="receipt-code">${l.handover_confirmed ? "VERIFIED" : "UNCONFIRMED"}</span>
            <div class="record-meta">Due: ${String(l.due_date).slice(0, 10)}${l.return_condition ? " • Cond: " + escapeHtml(l.return_condition) : ""}${l.extension_status === "pending" ? " • Ext Pending" : ""}</div>
          </div>
        </div>
        <div class="row-actions">
          ${l.status !== "returned" && isBorrower && !l.handover_confirmed ? `<button class="btn-outline" onclick="confirmHandover(${l.id})">Confirm Handover</button>` : ""}
          ${l.status !== "returned" && isBorrower && l.extension_status !== "pending" ? `<button class="btn-outline" onclick="requestExtension(${l.id})">+2d Ext</button>` : ""}
          ${l.status !== "returned" && isOwner && l.extension_status === "pending" ? `<button class="btn-solid" onclick="decideExtension(${l.id},true)">Approve Ext</button><button class="btn-danger" onclick="decideExtension(${l.id},false)">Decline</button>` : ""}
          ${l.status !== "returned" ? `<button class="btn-outline" onclick="openReminder(${l.id})">Reminder</button><button class="btn-outline" onclick="markReturned(${l.id})">Return</button>` : ""}
          <button class="btn-outline" onclick="window.print()">Print Slip</button>
          ${isOwner ? `<button class="btn-danger" onclick="removeLoan(${l.id})">Delete</button>` : ""}
        </div>
      </div>
    `;
  }).join("");
}

async function loadLoans() {
  try {
    const res = await fetch("/api/loans");
    if (res.status === 401) { setSession(null); return; }
    allLoans = res.ok ? await res.json() : [];
  } catch { allLoans = []; }
  renderAllData();
}

dueDate.value = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
loanForm.addEventListener("submit", async (e) => {
  e.preventDefault(); loanMsg.textContent = "";
  const res = await fetch("/api/loans", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      itemName: itemName.value, borrowerCode: borrowerCode.value, borrowerEmail: borrowerEmail.value,
      borrowerContact: borrowerContact.value, category: category.value, hostelBlock: hostelBlock.value,
      poolMode: poolMode.checked, dueDate: dueDate.value, note: note.value,
    }),
  });
  const data = await res.json();
  if (!res.ok) return (loanMsg.textContent = data.error || "Verification failed.");
  e.target.reset(); lookupPreview.textContent = "";
  dueDate.value = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  loadLoans();
});

(async () => {
  try {
    const res = await fetch("/api/auth/me");
    if (res.ok) { const data = await res.json(); setSession(data.user); return; }
  } catch {}
  setSession(null);
})();
