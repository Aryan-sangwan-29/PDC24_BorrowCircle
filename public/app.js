const SESSION_KEY = "bc_session_v1";
const THEME_PREFIX = "bc_theme_";

let currentUser = null;
let allLoans = [];
let activeFilter = "all";
let pendingRoute = null;
let activeReminderLoan = null;
let activeTone = "polite";

// Full-site animated particle + shooting-streak canvas
(function initCanvas() {
  const canvas = document.getElementById("bgCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  let w = 0, h = 0;
  const nodes = Array.from({ length: 48 }, () => ({
    x: Math.random(), y: Math.random(),
    vx: (Math.random() - 0.5) * 0.0006, vy: (Math.random() - 0.5) * 0.0006,
    r: 1.5 + Math.random() * 2.2,
  }));
  const streaks = Array.from({ length: 4 }, () => ({
    x: Math.random(), y: Math.random() * 0.6, len: 80 + Math.random() * 110, speed: 0.003 + Math.random() * 0.004,
  }));

  function resize() { w = canvas.width = window.innerWidth; h = canvas.height = window.innerHeight; }
  resize();
  window.addEventListener("resize", resize);

  function loop() {
    ctx.clearRect(0, 0, w, h);
    const isDark = document.documentElement.getAttribute("data-theme") !== "light";
    const nodeCol = isDark ? "rgba(34,211,238,0.55)" : "rgba(24,52,92,0.28)";
    const lineCol = isDark ? "rgba(245,158,11,0.13)" : "rgba(217,155,0,0.16)";

    for (const n of nodes) {
      n.x += n.vx; n.y += n.vy;
      if (n.x < 0 || n.x > 1) n.vx *= -1;
      if (n.y < 0 || n.y > 1) n.vy *= -1;
      ctx.beginPath(); ctx.arc(n.x * w, n.y * h, n.r, 0, Math.PI * 2);
      ctx.fillStyle = nodeCol; ctx.fill();
    }
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const d = Math.hypot((nodes[i].x - nodes[j].x) * w, (nodes[i].y - nodes[j].y) * h);
        if (d < 135) {
          ctx.beginPath(); ctx.moveTo(nodes[i].x * w, nodes[i].y * h); ctx.lineTo(nodes[j].x * w, nodes[j].y * h);
          ctx.strokeStyle = lineCol; ctx.stroke();
        }
      }
    }
    for (const s of streaks) {
      s.x += s.speed; s.y += s.speed * 0.45;
      if (s.x > 1.2 || s.y > 1.1) { s.x = -0.15; s.y = Math.random() * 0.5; }
      const grad = ctx.createLinearGradient(s.x * w, s.y * h, (s.x * w) - s.len, (s.y * h) - s.len * 0.45);
      grad.addColorStop(0, isDark ? "rgba(245,158,11,0.5)" : "rgba(24,52,92,0.22)");
      grad.addColorStop(1, "transparent");
      ctx.strokeStyle = grad; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(s.x * w, s.y * h); ctx.lineTo((s.x * w) - s.len, (s.y * h) - s.len * 0.45); ctx.stroke();
    }
    requestAnimationFrame(loop);
  }
  loop();
})();

function escapeHtml(v) {
  return String(v || "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[m]));
}

function receiptCode(loan) {
  const seed = `${loan.id || 0}-${loan.item_name || ""}-${loan.borrower_name || ""}`;
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return "BC-" + (h >>> 0).toString(16).toUpperCase().slice(0, 6);
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  document.getElementById("themeToggle").textContent = theme === "dark" ? "Light Mode" : "Dark Mode";
  localStorage.setItem(THEME_PREFIX + (currentUser?.email || "guest"), theme);
}

function openAuthModal(targetRoute = null) {
  pendingRoute = targetRoute;
  document.getElementById("authMsg").textContent = "";
  document.getElementById("authModal").classList.remove("hidden");
}
function closeAuthModal() { document.getElementById("authModal").classList.add("hidden"); }

function showPage(route) {
  document.querySelectorAll(".page").forEach((p) => p.classList.remove("active"));
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.route === route));
  const el = document.getElementById("page-" + route);
  if (el) { el.classList.remove("anim-in"); void el.offsetWidth; el.classList.add("anim-in", "active"); }
}

function navigate(route) {
  if (route !== "home" && !currentUser) { openAuthModal(route); return; }
  showPage(route);
}

function setSession(user) {
  currentUser = user;
  const authBtn = document.getElementById("authOpenBtn");
  const logoutBtn = document.getElementById("logoutBtn");
  const footer = document.getElementById("footerStatus");
  if (user) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    authBtn.classList.add("hidden"); logoutBtn.classList.remove("hidden");
    footer.textContent = `Signed in as ${user.name}`;
    document.getElementById("profileName").textContent = user.name;
    document.getElementById("profileEmail").textContent = user.email;
    document.getElementById("profileAvatar").textContent = (user.name || "U").charAt(0).toUpperCase();
    applyTheme(localStorage.getItem(THEME_PREFIX + user.email) || "dark");
    loadLoans();
    if (pendingRoute) { showPage(pendingRoute); pendingRoute = null; }
  } else {
    localStorage.removeItem(SESSION_KEY);
    allLoans = [];
    authBtn.classList.remove("hidden"); logoutBtn.classList.add("hidden");
    footer.textContent = "Guest Mode — Sign in for full access";
    applyTheme(localStorage.getItem(THEME_PREFIX + "guest") || "dark");
    showPage("home");
    renderAllData();
  }
}

document.querySelectorAll("[data-route]").forEach((el) => el.addEventListener("click", (e) => { e.preventDefault(); navigate(el.dataset.route); }));
document.getElementById("heroStartBtn").addEventListener("click", () => currentUser ? showPage("ledger") : openAuthModal("ledger"));
document.getElementById("authOpenBtn").addEventListener("click", () => openAuthModal());
document.getElementById("closeAuthBtn").addEventListener("click", closeAuthModal);
document.getElementById("logoutBtn").addEventListener("click", () => setSession(null));
document.getElementById("themeToggle").addEventListener("click", () => applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark"));

const tabLogin = document.getElementById("tabLogin"), tabSignup = document.getElementById("tabSignup");
const loginForm = document.getElementById("loginForm"), signupForm = document.getElementById("signupForm"), authMsg = document.getElementById("authMsg");
tabLogin.addEventListener("click", () => { tabLogin.classList.add("active"); tabSignup.classList.remove("active"); loginForm.classList.remove("hidden"); signupForm.classList.add("hidden"); authMsg.textContent = ""; });
tabSignup.addEventListener("click", () => { tabSignup.classList.add("active"); tabLogin.classList.remove("active"); signupForm.classList.remove("hidden"); loginForm.classList.add("hidden"); authMsg.textContent = ""; });

signupForm.addEventListener("submit", async (e) => {
  e.preventDefault(); authMsg.textContent = "";
  const res = await fetch("/api/auth/signup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: signupName.value.trim(), email: signupEmail.value.trim(), password: signupPass.value }) });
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

document.querySelectorAll(".chip").forEach((chip) => chip.addEventListener("click", () => {
  document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
  chip.classList.add("active"); activeFilter = chip.dataset.filter; renderLedger();
}));

function isOverdue(loan) {
  if (loan.status === "returned") return false;
  return String(loan.due_date).slice(0, 10) < new Date().toISOString().slice(0, 10);
}

function buildReminder(loan, tone) {
  const due = String(loan.due_date).slice(0, 10);
  if (tone === "hostel") return `Hey ${loan.borrower_name}, hostel reminder: "${loan.item_name}" (${receiptCode(loan)}) was due on ${due}. Please return it to my room today.`;
  if (tone === "final") return `Final call for ${loan.borrower_name}: "${loan.item_name}" (${receiptCode(loan)}, due ${due}) is still pending. Let's settle this before end of day.`;
  return `Hey ${loan.borrower_name}, quick reminder that "${loan.item_name}" is due on ${due}. Share a ping whenever you're free to return it.`;
}

window.openReminder = (id) => {
  activeReminderLoan = allLoans.find((l) => l.id === id);
  if (!activeReminderLoan) return;
  activeTone = "polite";
  document.querySelectorAll(".tone-btn").forEach((b) => b.classList.toggle("active", b.dataset.tone === "polite"));
  document.getElementById("reminderText").value = buildReminder(activeReminderLoan, "polite");
  document.getElementById("reminderModal").classList.remove("hidden");
};
document.getElementById("closeReminderBtn").addEventListener("click", () => document.getElementById("reminderModal").classList.add("hidden"));
document.querySelectorAll(".tone-btn").forEach((b) => b.addEventListener("click", () => {
  activeTone = b.dataset.tone;
  document.querySelectorAll(".tone-btn").forEach((x) => x.classList.toggle("active", x === b));
  if (activeReminderLoan) document.getElementById("reminderText").value = buildReminder(activeReminderLoan, activeTone);
}));
document.getElementById("copyReminderBtn").addEventListener("click", () => {
  navigator.clipboard?.writeText(document.getElementById("reminderText").value);
  document.getElementById("copyReminderBtn").textContent = "Copied!";
  setTimeout(() => (document.getElementById("copyReminderBtn").textContent = "Copy Message"), 1200);
});

function renderAllData() {
  const total = allLoans.length;
  const returned = allLoans.filter((l) => l.status === "returned").length;
  const overdue = allLoans.filter(isOverdue).length;
  const active = total - returned - overdue;
  const rate = total ? Math.round((returned / total) * 100) : 100;
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);

  // KPI cards now live on Analytics page (removed from Home)
  document.getElementById("analyticsKpiCards").innerHTML = [
    ["Total Logged", total, 100],
    ["Active Loans", active, pct(active)],
    ["Overdue", overdue, pct(overdue)],
    ["Return Rate", `${total ? pct(returned) : 0}%`, total ? pct(returned) : 0],
  ].map(([lbl, val, bar]) => `
    <div class="kpi-tile glass-tile">
      <div class="kpi-val">${val}</div>
      <div class="kpi-lbl">${lbl}</div>
      <div class="mini-meter"><span style="width:${bar}%"></span></div>
    </div>
  `).join("");

  // Donut Chart
  const segments = [
    { label: "Returned", value: returned, color: "#34d399" },
    { label: "Active", value: active, color: "#22d3ee" },
    { label: "Overdue", value: overdue, color: "#fb7185" },
  ];
  const r = 78, circ = 2 * Math.PI * r;
  let offset = 0;
  const svg = document.getElementById("donutChart");
  svg.innerHTML = total === 0
    ? `<circle cx="110" cy="110" r="${r}" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="26" />`
    : segments.map((s) => {
        const len = (s.value / total) * circ;
        const c = `<circle cx="110" cy="110" r="${r}" fill="none" stroke="${s.color}" stroke-width="26" stroke-dasharray="${len} ${circ}" stroke-dashoffset="${-offset}" />`;
        offset += len; return c;
      }).join("");
  document.getElementById("donutLegend").innerHTML = segments.map((s) => `<div class="legend-item"><span class="dot" style="background:${s.color}"></span><span>${s.label}: <strong>${s.value}</strong> (${pct(s.value)}%)</span></div>`).join("");

  const barsHtml = segments.map((s) => `
    <div>
      <div class="bar-row-head"><span>${s.label}</span><strong>${s.value} (${pct(s.value)}%)</strong></div>
      <div class="bar-track"><div class="bar-fill" style="width:${pct(s.value)}%;background:${s.color}"></div></div>
    </div>
  `).join("");
  document.getElementById("barGraph").innerHTML = barsHtml;
  document.getElementById("profileChart").innerHTML = barsHtml;

  // Borrower Karma Leaderboard
  const map = new Map();
  for (const l of allLoans) {
    const key = l.borrower_name || "Unknown";
    const entry = map.get(key) || { name: key, score: 100, items: 0 };
    entry.items += 1;
    if (isOverdue(l)) entry.score -= 22;
    else if (l.status === "returned") entry.score = Math.min(100, entry.score + 4);
    entry.score = Math.max(10, entry.score);
    map.set(key, entry);
  }
  const karmaRows = [...map.values()].sort((a, b) => b.score - a.score);
  document.getElementById("karmaBoard").innerHTML = karmaRows.length
    ? karmaRows.map((k) => `<div class="karma-row"><div><strong>${escapeHtml(k.name)}</strong> <span class="muted">(${k.items} items)</span></div><span class="karma-score">${k.score} KARMA</span></div>`).join("")
    : `<p class="muted">Add records in Ledger to compute borrower trust scores.</p>`;

  // Profile Reliability Gauge
  const trust = total ? Math.max(15, Math.min(100, rate + (overdue === 0 ? 10 : -overdue * 12))) : 100;
  document.getElementById("reliabilityScore").textContent = `${trust}%`;
  const gr = 46, gcirc = 2 * Math.PI * gr, gdash = (trust / 100) * gcirc;
  document.getElementById("reliabilityGauge").innerHTML = `
    <circle cx="60" cy="60" r="${gr}" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="11" />
    <circle cx="60" cy="60" r="${gr}" fill="none" stroke="#f59e0b" stroke-width="11" stroke-dasharray="${gdash} ${gcirc}" stroke-linecap="round" />
  `;

  renderLedger();
}

function renderLedger() {
  const rows = allLoans.filter((l) => {
    if (activeFilter === "returned") return l.status === "returned";
    if (activeFilter === "overdue") return isOverdue(l);
    if (activeFilter === "borrowed") return l.status !== "returned";
    return true;
  });
  const el = document.getElementById("loanList");
  if (!rows.length) { el.innerHTML = `<p class="muted">No records match this filter yet.</p>`; return; }
  el.innerHTML = rows.map((l) => {
    const overdue = isOverdue(l);
    return `
      <div class="record-row glass-tile ${overdue ? "overdue" : ""} ${l.status === "returned" ? "returned" : ""}">
        <div>
          <strong>${escapeHtml(l.item_name)}</strong> <span class="muted">— ${escapeHtml(l.borrower_name)}</span>
          <span class="receipt-code">${receiptCode(l)}</span>
          <div class="record-meta">Due: ${String(l.due_date).slice(0, 10)}${l.borrower_contact ? " • " + escapeHtml(l.borrower_contact) : ""}${l.note ? " • " + escapeHtml(l.note) : ""}</div>
        </div>
        <div class="row-actions">
          ${l.status !== "returned" ? `<button class="btn-outline" onclick="openReminder(${l.id})">Reminder</button><button class="btn-outline" onclick="markReturned(${l.id})">Mark Returned</button>` : ""}
          <button class="btn-danger" onclick="removeLoan(${l.id})">Delete</button>
        </div>
      </div>
    `;
  }).join("");
}

async function loadLoans() {
  try {
    const q = currentUser?.email ? `?owner=${encodeURIComponent(currentUser.email)}` : "";
    const res = await fetch(`/api/loans${q}`);
    allLoans = res.ok ? await res.json() : [];
  } catch { allLoans = []; }
  renderAllData();
}

document.getElementById("dueDate").value = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
document.getElementById("loanForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = { ownerEmail: currentUser?.email || "", itemName: itemName.value, borrowerName: borrowerName.value, borrowerContact: borrowerContact.value, dueDate: dueDate.value, note: note.value };
  const res = await fetch("/api/loans", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  if (res.ok) { e.target.reset(); document.getElementById("dueDate").value = new Date(Date.now() + 86400000).toISOString().slice(0, 10); loadLoans(); }
});
window.markReturned = async (id) => { await fetch(`/api/loans/${id}/return`, { method: "PATCH" }); loadLoans(); };
window.removeLoan = async (id) => { await fetch(`/api/loans/${id}`, { method: "DELETE" }); loadLoans(); };

const savedSession = (() => { try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch { return null; } })();
setSession(savedSession);
