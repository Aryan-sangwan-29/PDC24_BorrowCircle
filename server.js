require("dotenv").config();
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const { Pool } = require("pg");

const app = express();
app.use(express.json({ limit: "256kb" }));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.DATABASE_URL && process.env.DATABASE_URL.includes("sslmode=require")
      ? { rejectUnauthorized: false }
      : undefined,
});

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  const [salt, key] = String(stored || "").split(":");
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function setSessionCookie(res, token) {
  const isProd = process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
  const attrs = [
    `bc_session=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${60 * 60 * 24 * 7}`,
  ];
  if (isProd) attrs.push("Secure");
  res.setHeader("Set-Cookie", attrs.join("; "));
}

function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", "bc_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
  await pool.query("INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)", [token, userId, expiresAt]);
  return token;
}

async function requireAuth(req, res, next) {
  try {
    const cookies = parseCookies(req);
    const token = cookies.bc_session || (req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return res.status(401).json({ error: "Authentication required." });
    const { rows } = await pool.query(
      `SELECT u.id, u.name, u.email, u.phone, u.member_code, u.role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = $1 AND s.expires_at > NOW()`,
      [token]
    );
    if (!rows[0]) return res.status(401).json({ error: "Session expired. Please login again." });
    req.user = rows[0];
    next();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function generateUniqueMemberCode() {
  for (let i = 0; i < 12; i++) {
    const code = String(crypto.randomInt(100000, 999999));
    const existing = await pool.query("SELECT id FROM users WHERE member_code = $1", [code]);
    if (!existing.rows.length) return code;
  }
  return String(Date.now()).slice(-6);
}

function maskEmail(email) {
  const [user, dom] = String(email || "").split("@");
  if (!user || !dom) return "***";
  return `${user.slice(0, 1)}***@${dom}`;
}

function maskPhone(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  if (d.length < 4) return "****";
  return `${d.slice(0, 2)}XXXX${d.slice(-2)}`;
}

app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Auth: Session check
app.get("/api/auth/me", requireAuth, (req, res) => res.json({ user: req.user }));

// Auth: Signup
app.post("/api/auth/signup", async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const phone = String(req.body?.phone || "").trim();
    const password = String(req.body?.password || "");
    if (!name || !email || !phone || password.length < 6) {
      return res.status(400).json({ error: "Name, email, phone number, and 6+ char password are required." });
    }
    const existing = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
    if (existing.rows.length) {
      return res.status(409).json({ error: "Account already exists for this email. Please login." });
    }
    const memberCode = await generateUniqueMemberCode();
    const passwordHash = hashPassword(password);
    const { rows } = await pool.query(
      `INSERT INTO users (name, email, phone, member_code, password_hash)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, email, phone, member_code, role, created_at`,
      [name, email, phone, memberCode, passwordHash]
    );
    const user = rows[0];
    const token = await createSession(user.id);
    setSessionCookie(res, token);
    res.status(201).json({ user, token });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Auth: Login
app.post("/api/auth/login", async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const { rows } = await pool.query(
      "SELECT id, name, email, phone, member_code, password_hash, role, created_at FROM users WHERE email = $1",
      [email]
    );
    let user = rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: "Invalid email or password." });
    }
    if (!user.member_code) {
      const code = await generateUniqueMemberCode();
      const upd = await pool.query(
        "UPDATE users SET member_code = $1 WHERE id = $2 RETURNING id, name, email, phone, member_code, role, created_at",
        [code, user.id]
      );
      user = upd.rows[0];
    }
    const token = await createSession(user.id);
    setSessionCookie(res, token);
    res.json({
      user: {
        id: user.id, name: user.name, email: user.email, phone: user.phone,
        member_code: user.member_code, role: user.role, created_at: user.created_at,
      },
      token,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Auth: Logout
app.post("/api/auth/logout", async (req, res) => {
  try {
    const cookies = parseCookies(req);
    const token = cookies.bc_session || (req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
    if (token) await pool.query("DELETE FROM sessions WHERE token = $1", [token]);
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Privacy-safe lookup by 6-digit code
app.get("/api/users/lookup", requireAuth, async (req, res) => {
  try {
    const code = String(req.query.code || "").trim();
    const { rows } = await pool.query(
      "SELECT name, member_code, email, phone FROM users WHERE member_code = $1",
      [code]
    );
    const u = rows[0];
    if (!u) return res.status(404).json({ error: "Code not found." });
    res.json({
      name: u.name,
      member_code: u.member_code,
      masked_email: maskEmail(u.email),
      masked_phone: maskPhone(u.phone),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Loans: List
app.get("/api/loans", requireAuth, async (req, res) => {
  try {
    const email = req.user.email.toLowerCase();
    const { rows } = await pool.query(
      `SELECT * FROM loans
       WHERE owner_email = $1 OR borrower_email = $1 OR pool_mode = TRUE
       ORDER BY (status = 'returned') ASC, due_date ASC, created_at DESC`,
      [email]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Loans: Create (verifies code + email + phone)
app.post("/api/loans", requireAuth, async (req, res) => {
  try {
    const borrowerCode = String(req.body?.borrowerCode || "").trim();
    const borrowerEmail = String(req.body?.borrowerEmail || "").trim().toLowerCase();
    const borrowerContact = String(req.body?.borrowerContact || "").trim();
    const itemName = String(req.body?.itemName || "").trim();
    const category = String(req.body?.category || "Electronics").trim();
    const hostelBlock = String(req.body?.hostelBlock || "Hostel A").trim();
    const poolMode = Boolean(req.body?.poolMode);
    const dueDate = req.body?.dueDate;
    const note = String(req.body?.note || "").trim();

    if (!itemName || !borrowerCode || !borrowerEmail || !borrowerContact || !dueDate) {
      return res.status(400).json({ error: "Item, 6-digit code, email, phone, and due date are required." });
    }

    const userRes = await pool.query("SELECT name, email, phone, member_code FROM users WHERE member_code = $1", [borrowerCode]);
    const borrower = userRes.rows[0];
    if (!borrower) return res.status(404).json({ error: "Invalid 6-digit code." });
    if (borrower.email.toLowerCase() !== borrowerEmail) return res.status(400).json({ error: "Email does not match code owner." });
    const inPhone = borrowerContact.replace(/\D/g, "");
    const dbPhone = String(borrower.phone || "").replace(/\D/g, "");
    if (dbPhone && inPhone !== dbPhone) return res.status(400).json({ error: "Phone does not match registered profile." });

    const { rows } = await pool.query(
      `INSERT INTO loans (owner_email, borrower_email, borrower_code, item_name, borrower_name, borrower_contact, category, hostel_block, pool_mode, due_date, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [req.user.email.toLowerCase(), borrower.email, borrower.member_code, itemName, borrower.name, borrower.phone || borrowerContact, category, hostelBlock, poolMode, dueDate, note]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2-Step Handover Confirmation by Borrower
app.patch("/api/loans/:id/confirm-handover", requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `UPDATE loans SET handover_confirmed = TRUE
       WHERE id = $1 AND (borrower_email = $2 OR owner_email = $2)
       RETURNING *`,
      [req.params.id, req.user.email.toLowerCase()]
    );
    if (!rows[0]) return res.status(403).json({ error: "Not authorized for this handover." });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Extension Request (+2 days) by Borrower
app.patch("/api/loans/:id/request-extension", requireAuth, async (req, res) => {
  try {
    const reason = String(req.body?.reason || "Need +2 days").trim();
    const { rows } = await pool.query(
      `UPDATE loans SET extension_status = 'pending', extension_note = $3
       WHERE id = $1 AND borrower_email = $2
       RETURNING *`,
      [req.params.id, req.user.email.toLowerCase(), reason]
    );
    if (!rows[0]) return res.status(403).json({ error: "Only the borrower can request an extension." });
    await pool.query(
      `INSERT INTO reminders (loan_id, sender_email, receiver_email, receiver_code, tone, kind, message)
       VALUES ($1, $2, $3, '', 'polite', 'extension', $4)`,
      [rows[0].id, req.user.email.toLowerCase(), rows[0].owner_email, `Extension requested (+2 days): ${reason}`]
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Extension Approve/Decline by Owner
app.patch("/api/loans/:id/extension-decision", requireAuth, async (req, res) => {
  try {
    const approve = Boolean(req.body?.approve);
    const { rows } = await pool.query(
      `UPDATE loans
       SET extension_status = $3,
           due_date = CASE WHEN $4 THEN (due_date + INTERVAL '2 days')::date ELSE due_date END
       WHERE id = $1 AND owner_email = $2
       RETURNING *`,
      [req.params.id, req.user.email.toLowerCase(), approve ? "approved" : "declined", approve]
    );
    if (!rows[0]) return res.status(403).json({ error: "Only owner can decide extension." });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Mark Returned with Condition Tag
app.patch("/api/loans/:id/return", requireAuth, async (req, res) => {
  try {
    const condition = String(req.body?.condition || "Same Condition").trim();
    const { rows } = await pool.query(
      `UPDATE loans
       SET status = 'returned', returned_at = NOW(), return_condition = $3
       WHERE id = $1 AND (owner_email = $2 OR borrower_email = $2)
       RETURNING *`,
      [req.params.id, req.user.email.toLowerCase(), condition]
    );
    if (!rows[0]) return res.status(403).json({ error: "Not authorized." });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete (owner only)
app.delete("/api/loans/:id", requireAuth, async (req, res) => {
  try {
    await pool.query("DELETE FROM loans WHERE id = $1 AND owner_email = $2", [req.params.id, req.user.email.toLowerCase()]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Reminders: Inbox + Sent Log
app.get("/api/reminders", requireAuth, async (req, res) => {
  try {
    const email = req.user.email.toLowerCase();
    const box = req.query.box === "sent" ? "sent" : "inbox";
    const whereClause = box === "sent" ? "r.sender_email = $1" : "r.receiver_email = $1";
    const { rows } = await pool.query(
      `SELECT r.*, l.item_name, l.due_date, l.status AS loan_status, l.handover_confirmed, l.extension_status
       FROM reminders r
       JOIN loans l ON l.id = r.loan_id
       WHERE ${whereClause}
       ORDER BY r.is_read ASC, r.created_at DESC`,
      [email]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Reminders: Send
app.post("/api/reminders", requireAuth, async (req, res) => {
  try {
    const loanId = Number(req.body?.loanId);
    const tone = String(req.body?.tone || "polite");
    const message = String(req.body?.message || "").trim();
    if (!loanId || !message) return res.status(400).json({ error: "Loan ID and message required." });
    const loanRes = await pool.query("SELECT * FROM loans WHERE id = $1", [loanId]);
    const loan = loanRes.rows[0];
    if (!loan) return res.status(404).json({ error: "Loan not found." });
    const { rows } = await pool.query(
      `INSERT INTO reminders (loan_id, sender_email, receiver_email, receiver_code, tone, kind, message)
       VALUES ($1, $2, $3, $4, $5, 'reminder', $6)
       RETURNING *`,
      [loanId, req.user.email.toLowerCase(), loan.borrower_email, loan.borrower_code || "", tone, message]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch("/api/reminders/:id/read", requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      "UPDATE reminders SET is_read = TRUE WHERE id = $1 AND receiver_email = $2 RETURNING *",
      [req.params.id, req.user.email.toLowerCase()]
    );
    if (!rows[0]) return res.status(404).json({ error: "Reminder not found." });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const port = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(port, () => console.log(`BorrowCircle running on http://localhost:${port}`));
}

module.exports = app;
