const SESSION_KEY = "bc_session_v1";
const THEME_PREFIX = "bc_theme_";

let currentUser = null;
let allLoans = [];
let activeFilter = "all";
let pendingRoute = null;

// Full-site animated particle network background
(function initParticles() {
  const canvas = document.getElementById("bgCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  let w = 0, h = 0;
  const dots = Array.from({ length: 42 }, () => ({
    x: Math.random(),
    y: Math.random(),
    vx: (Math.random() - 0.5) * 0.00045,
    vy: (Math.random() - 0.5) * 0.00045,
    r: 1.5 + Math.random() * 2,
  }));

  function resize() {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
  }
  resize();
  window.addEventListener("resize", resize);

  function loop() {
    ctx.clearRect(0, 0, w, h);
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    const dotColor = dark ? "rgba(240,180,41,0.45)" : "rgba(24,52,92,0.22)";
    const lineColor = dark ? "rgba(147,197,253,0.12)" : "rgba(24,52,92,0.08)";

    for (const d of dots) {
      d.x += d.vx; d.y += d.vy;
      if (d.x < 0 || d.x > 1) d.vx *= -1;
      if (d.y < 0 || d.y > 1) d.vy *= -1;
      ctx.beginPath();
      ctx.arc(d.x * w, d.y * h, d.r, 0, Math.PI * 2);
      ctx.fillStyle = dotColor;
      ctx.fill();
    }

    for (let i = 0; i < dots.length; i++) {
      for (let j = i + 1; j < dots.length; j++) {
        const dx = (dots[i].x - dots[j].x) * w;
        const dy = (dots[i].y - dots[j].y) * h;
        const dist = Math.hypot(dx, dy);
        if (dist < 140) {
          ctx.beginPath();
          ctx.moveTo(dots[i].x * w, dots[i].y * h);
          ctx.lineTo(dots[j].x * w, dots[j].y * h);
          ctx.strokeStyle = lineColor;
          ctx.stroke();
        }
      }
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

function closeAuthModal() {
  document.getElementById("authModal").classList.add("hidden");
}

function showPage(route) {
  document.querySelectorAll(".page").forEach((p) => p.classList.remove("active"));
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.route === route));
  const el = document.getElementById("page-" + route);
  if (el) {
    el.classList.remove("anim-in");
    void el.offsetWidth;
    el.classList.add("anim-in", "active");
  }
}

function navigate(route) {
  if (route !== "home" && !currentUser) {
    openAuthModal(route);
    return;
  }
  showPage(route);
}

function setSession(user) {
  currentUser = user;
  const authBtn = document.getElementById("authOpenBtn");
  const logoutBtn = document.getElementById("logoutBtn");
  const footer = document.getElementById("footerStatus");

  if (user) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    authBtn.classList.add("hidden");
    logoutBtn.classList.remove("hidden");
    footer.textContent = `Signed in as ${user.name}`;
    document.getElementById("profileName").textContent = user.name;
    document.getElementById("profileEmail").textContent = user.email;
    document.getElementById("profileAvatar").textContent = (user.name || "U").charAt(0).toUpperCase();
    applyTheme(localStorage.getItem(THEME_PREFIX + user.email) || "light");
    loadLoans();
    if (pendingRoute) {
      showPage(pendingRoute);
      pendingRoute = null;
    }
  } else {
    localStorage.removeItem(SESSION_KEY);
    allLoans = [];
    authBtn.classList.remove("hidden");
    logoutBtn.classList.add("hidden");
    footer.textContent = "Guest Mode — Sign in for full access";
    applyTheme(localStorage.getItem(THEME_PREFIX + "guest") || "light");
    showPage("home");
    renderAllData();
  }
}

// Nav & Auth events
document.querySelectorAll("[data-route]").forEach((el) => {
  el.addEventListener("click", (e) => {
    e.preventDefault();
    navigate(el.dataset.route);
  });
});

document.getElementById("heroStartBtn").addEventListener("click", () => {
  if (currentUser) showPage("ledger");
  else openAuthModal("ledger");
});
document.getElementById("authOpenBtn").addEventListener("click", () => openAuthModal());
document.getElementById("closeAuthBtn").addEventListener("click", closeAuthModal);
document.getElementById("logoutBtn").addEventListener("click", () => setSession(null));
document.getElementById("themeToggle").addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  applyTheme(next);
});

const tabLogin = document.getElementById("tabLogin");
const tabSignup = document.getElementById("tabSignup");
const loginForm = document.getElementById("loginForm");
const signupForm = document.getElementById("signupForm");
const authMsg = document.getElementById("authMsg");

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
  closeAuthModal();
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
  closeAuthModal();
  setSession(data.user);
});

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    activeFilter = chip.dataset.filter;
    renderLedger();
  });
});

function isOverdue(loan) {
  if (loan.status === "returned") return false;
  return String(loan.due_date).slice(0, 10) < new Date().toISOString().slice(0, 10);
}

function renderAllData() {
  const total = allLoans.length;
  const returned = allLoans.filter((l) => l.status === "returned").length;
  const overdue = allLoans.filter(isOverdue).length;
  const active = total - returned - overdue;
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);

  document.getElementById("homeKpis").innerHTML = [
    ["Total Logged", total],
    ["Active Loans", active],
    ["Overdue", overdue],
    ["Return Rate", `${pct(returned)}%`],
  ].map(([lbl, num]) => `<div><div class="kpi-num">${num}</div><div class="kpi-lbl">${lbl}</div></div>`).join("");

  document.getElementById("profileMetrics").innerHTML = [
    ["Total", total],
    ["Returned", returned],
    ["Active", active],
    ["Overdue", overdue],
  ].map(([lbl, num]) => `<div><div class="kpi-num">${num}</div><div class="kpi-lbl">${lbl}</div></div>`).join("");

  // SVG Donut Chart
  const segments = [
    { label: "Returned", value: returned, color: "#15803d" },
    { label: "Active", value: active, color: "#18345c" },
    { label: "Overdue", value: overdue, color: "#b91c1c" },
  ];
  const radius = 78;
  const circ = 2 * Math.PI * radius;
  let offset = 0;
  const svg = document.getElementById("donutChart");
  if (total === 0) {
    svg.innerHTML = `<circle cx="110" cy="110" r="${radius}" fill="none" stroke="rgba(24,52,92,0.16)" stroke-width="26" />`;
  } else {
    svg.innerHTML = segments.map((s) => {
      const len = (s.value / total) * circ;
      const circle = `<circle cx="110" cy="110" r="${radius}" fill="none" stroke="${s.color}" stroke-width="26" stroke-dasharray="${len} ${circ}" stroke-dashoffset="${-offset}" />`;
      offset += len;
      return circle;
    }).join("");
  }
  document.getElementById("donutLegend").innerHTML = segments
    .map((s) => `<div class="legend-item"><span class="dot" style="background:${s.color}"></span><span>${s.label}: <strong>${s.value}</strong> (${pct(s.value)}%)</span></div>`)
    .join("");

  const barsHtml = segments.map((s) => `
    <div>
      <div class="bar-row-head"><span>${s.label}</span><strong>${s.value} (${pct(s.value)}%)</strong></div>
      <div class="bar-track"><div class="bar-fill" style="width:${pct(s.value)}%;background:${s.color}"></div></div>
    </div>
  `).join("");
  document.getElementById("barGraph").innerHTML = barsHtml;
  document.getElementById("profileChart").innerHTML = barsHtml;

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
  if (!rows.length) {
    el.innerHTML = `<p class="muted">No records match this filter yet.</p>`;
    return;
  }
  el.innerHTML = rows.map((l) => {
    const overdue = isOverdue(l);
    return `
      <div class="record-row ${overdue ? "overdue" : ""} ${l.status === "returned" ? "returned" : ""}">
        <div>
          <strong>${escapeHtml(l.item_name)}</strong> — <span>${escapeHtml(l.borrower_name)}</span>
          <div class="record-meta">Due: ${String(l.due_date).slice(0, 10)}${l.borrower_contact ? " • " + escapeHtml(l.borrower_contact) : ""}${l.note ? " • " + escapeHtml(l.note) : ""}</div>
        </div>
        <div class="row-actions">
          ${l.status !== "returned" ? `<button class="btn-outline" onclick="markReturned(${l.id})">Mark Returned</button>` : ""}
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
  } catch {
    allLoans = [];
  }
  renderAllData();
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
    loadLoans();
  }
});

window.markReturned = async (id) => {
  await fetch(`/api/loans/${id}/return`, { method: "PATCH" });
  loadLoans();
};
window.removeLoan = async (id) => {
  await fetch(`/api/loans/${id}`, { method: "DELETE" });
  loadLoans();
};

const savedSession = (() => {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch { return null; }
})();
setSession(savedSession);
