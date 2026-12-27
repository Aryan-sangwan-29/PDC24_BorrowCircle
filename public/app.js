const SESSION_KEY = "bc_session_v1";
const THEME_PREFIX = "bc_theme_";

let currentUser = null;
let allLoans = [];
let activeFilter = "all";

const authGate = document.getElementById("authGate");
const appShell = document.getElementById("appShell");
const authMsg = document.getElementById("authMsg");
const tabLogin = document.getElementById("tabLogin");
const tabSignup = document.getElementById("tabSignup");
const loginForm = document.getElementById("loginForm");
const signupForm = document.getElementById("signupForm");

// Subtle animated compiler-grid canvas
(function initCanvas() {
  const canvas = document.getElementById("studioCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  let w = 0, h = 0, t = 0;

  function resize() {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
  }
  resize();
  window.addEventListener("resize", resize);

  function draw() {
    t += 0.008;
    ctx.clearRect(0, 0, w, h);
    const isDark = document.documentElement.getAttribute("data-theme") !== "light";
    ctx.strokeStyle = isDark ? "rgba(148,163,184,0.06)" : "rgba(24,52,92,0.06)";
    ctx.lineWidth = 1;
    const step = 48;
    const ox = (Math.sin(t) * 8) % step;
    const oy = (Math.cos(t * 0.8) * 8) % step;
    for (let x = ox; x < w; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = oy; y < h; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    requestAnimationFrame(draw);
  }
  draw();
})();

function escapeHtml(v) {
  return String(v || "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[m]));
}

function pushConsole(line) {
  const el = document.getElementById("consoleTicker");
  if (!el) return;
  const div = document.createElement("div");
  div.textContent = `> ${line}`;
  el.appendChild(div);
  while (el.children.length > 5) el.removeChild(el.firstChild);
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const btn = document.getElementById("themeToggle");
  if (btn) btn.textContent = theme === "dark" ? "Light Mode" : "Dark Mode";
  if (currentUser?.email) localStorage.setItem(THEME_PREFIX + currentUser.email, theme);
}

function setSession(user) {
  currentUser = user;
  if (user) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    const savedTheme = localStorage.getItem(THEME_PREFIX + user.email) || "dark";
    applyTheme(savedTheme);
    authGate.classList.add("hidden");
    appShell.classList.remove("hidden");
    document.getElementById("activeUserBadge").textContent = `${user.name} • ${user.email}`;
    document.getElementById("consoleUser").textContent = user.email.toUpperCase();
    document.getElementById("footerStatus").textContent = `ACTIVE SESSION: ${user.email}`;
    pushConsole(`authenticated ${user.email}`);
    refreshUsersDirectory();
    loadLoans();
  } else {
    localStorage.removeItem(SESSION_KEY);
    appShell.classList.add("hidden");
    authGate.classList.remove("hidden");
    document.getElementById("footerStatus").textContent = "SESSION LOCKED";
  }
}

tabLogin.addEventListener("click", () => {
  tabLogin.classList.add("active"); tabSignup.classList.remove("active");
  loginForm.classList.remove("hidden"); signupForm.classList.add("hidden");
  authMsg.textContent = "";
});
tabSignup.addEventListener("click", () => {
  tabSignup.classList.add("active"); tabLogin.classList.remove("active");
  signupForm.classList.remove("hidden"); loginForm.classList.add("hidden");
  authMsg.textContent = "";
});

signupForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  authMsg.textContent = "";
  const res = await fetch("/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: document.getElementById("signupName").value.trim(),
      email: document.getElementById("signupEmail").value.trim(),
      password: document.getElementById("signupPass").value,
    }),
  });
  const data = await res.json();
  if (!res.ok) return (authMsg.textContent = data.error || "Signup failed.");
  setSession(data.user);
});

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  authMsg.textContent = "";
  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: document.getElementById("loginEmail").value.trim(),
      password: document.getElementById("loginPass").value,
    }),
  });
  const data = await res.json();
  if (!res.ok) return (authMsg.textContent = data.error || "Login failed.");
  setSession(data.user);
});

document.getElementById("logoutBtn").addEventListener("click", () => setSession(null));

document.getElementById("themeToggle").addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
  applyTheme(next);
  pushConsole(`theme switched -> ${next}`);
});

function navigate(route) {
  document.querySelectorAll(".page").forEach((p) => p.classList.remove("active"));
  document.querySelectorAll(".route-btn").forEach((b) => b.classList.toggle("active", b.dataset.route === route));
  const target = document.getElementById("page-" + route);
  if (target) {
    target.classList.remove("anim-switch");
    void target.offsetWidth;
    target.classList.add("anim-switch");
    target.classList.add("active");
  }
  pushConsole(`route -> /${route}`);
}

document.querySelectorAll("[data-route], [data-jump]").forEach((el) => {
  el.addEventListener("click", (e) => {
    e.preventDefault();
    navigate(el.dataset.route || el.dataset.jump);
  });
});

document.querySelectorAll(".filter-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeFilter = btn.dataset.filter;
    renderLedger();
  });
});

function isOverdue(loan) {
  if (loan.status === "returned") return false;
  return String(loan.due_date).slice(0, 10) < new Date().toISOString().slice(0, 10);
}

function renderMetrics() {
  const total = allLoans.length;
  const active = allLoans.filter((l) => l.status !== "returned").length;
  const overdue = allLoans.filter(isOverdue).length;
  const returned = total - active;

  document.getElementById("homeMetrics").innerHTML = [
    ["Total Records", total],
    ["Active Loans", active],
    ["Overdue", overdue],
    ["Returned", returned],
  ].map(([lbl, val]) => `<div class="kpi-box"><div class="kpi-val">${val}</div><div class="kpi-lbl">${lbl}</div></div>`).join("");

  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);
  document.getElementById("analyticsBars").innerHTML = [
    ["Returned / Settled", returned, pct(returned)],
    ["Active Borrowed", active, pct(active)],
    ["Overdue Risk", overdue, pct(overdue)],
  ].map(([label, count, p]) => `
    <div class="bar-card">
      <div class="bar-top"><span>${label}</span><strong class="mono">${count} (${p}%)</strong></div>
      <div class="bar-rail"><div class="bar-fill" style="width:${p}%"></div></div>
    </div>
  `).join("");
}

function renderLedger() {
  const rows = allLoans.filter((l) => {
    if (activeFilter === "returned") return l.status === "returned";
    if (activeFilter === "overdue") return isOverdue(l);
    if (activeFilter === "borrowed") return l.status !== "returned";
    return true;
  });
  const el = document.getElementById("loanList");
  if (!rows.length) {
    el.innerHTML = `<div class="dir-card"><span class="row-meta">No entries match this filter.</span></div>`;
    return;
  }
  el.innerHTML = rows.map((l) => {
    const overdue = isOverdue(l);
    return `
      <div class="stream-row ${overdue ? "overdue" : ""} ${l.status === "returned" ? "returned" : ""}">
        <div>
          <strong>${escapeHtml(l.item_name)}</strong> <span class="row-meta">— ${escapeHtml(l.borrower_name)}</span>
          <div class="row-meta mono">DUE: ${String(l.due_date).slice(0, 10)}${l.borrower_contact ? " • " + escapeHtml(l.borrower_contact) : ""}${l.note ? " • " + escapeHtml(l.note) : ""}</div>
        </div>
        <div class="row-actions">
          ${l.status !== "returned" ? `<button class="pill-btn" onclick="markReturned(${l.id})">Mark Returned</button>` : ""}
          <button class="pill-btn danger" onclick="removeLoan(${l.id})">Delete</button>
        </div>
      </div>
    `;
  }).join("");
}

async function refreshUsersDirectory() {
  const el = document.getElementById("userDirectory");
  try {
    const res = await fetch("/api/auth/users");
    const users = res.ok ? await res.json() : [];
    el.innerHTML = users.length
      ? users.map((u) => `
          <div class="dir-card">
            <div><strong>${escapeHtml(u.name)}</strong> <span class="row-meta mono">${escapeHtml(u.email)}</span></div>
            <span class="session-chip mono">${escapeHtml(u.role || "member")}</span>
          </div>
        `).join("")
      : `<div class="dir-card"><span class="row-meta">No users in Neon yet.</span></div>`;
  } catch {
    el.innerHTML = `<div class="dir-card"><span class="row-meta">Could not load users.</span></div>`;
  }
}

async function loadLoans() {
  try {
    const q = currentUser?.email ? `?owner=${encodeURIComponent(currentUser.email)}` : "";
    const res = await fetch(`/api/loans${q}`);
    allLoans = res.ok ? await res.json() : [];
    pushConsole(`synced ${allLoans.length} ledger rows`);
  } catch {
    allLoans = [];
  }
  renderMetrics();
  renderLedger();
}

document.getElementById("dueDate").value = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

document.getElementById("loanForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    ownerEmail: currentUser?.email || "",
    itemName: document.getElementById("itemName").value,
    borrowerName: document.getElementById("borrowerName").value,
    borrowerContact: document.getElementById("borrowerContact").value,
    dueDate: document.getElementById("dueDate").value,
    note: document.getElementById("note").value,
  };
  const res = await fetch("/api/loans", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (res.ok) {
    e.target.reset();
    document.getElementById("dueDate").value = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    pushConsole(`committed loan: ${payload.itemName}`);
    loadLoans();
  }
});

window.markReturned = async (id) => {
  await fetch(`/api/loans/${id}/return`, { method: "PATCH" });
  pushConsole(`settled loan #${id}`);
  loadLoans();
};
window.removeLoan = async (id) => {
  await fetch(`/api/loans/${id}`, { method: "DELETE" });
  pushConsole(`deleted loan #${id}`);
  loadLoans();
};

const savedSession = (() => {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch { return null; }
})();
setSession(savedSession);
