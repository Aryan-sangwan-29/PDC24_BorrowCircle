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

async function generateUniqueMemberCode() {
  for (let i = 0; i < 12; i++) {
    const code = String(crypto.randomInt(100000, 999999));
    const existing = await pool.query("SELECT id FROM users WHERE member_code = $1", [code]);
    if (!existing.rows.length) return code;
  }
  return String(Date.now()).slice(-6);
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

// Auth: Signup (assigns permanent 6-digit member_code)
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
    res.status(201).json({ user: rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Auth: Login (backfills member_code if missing on older row)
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
    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        member_code: user.member_code,
        role: user.role,
        created_at: user.created_at,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Loans: List (owned or borrowed by user)
app.get("/api/loans", async (req, res) => {
  try {
    const owner = String(req.query.owner || "").trim().toLowerCase();
    const { rows } = owner
      ? await pool.query(
          `SELECT * FROM loans
           WHERE owner_email = $1 OR borrower_email = $1 OR owner_email = ''
           ORDER BY (status = 'returned') ASC, due_date ASC, created_at DESC`,
          [owner]
        )
      : await pool.query(
          `SELECT * FROM loans
           ORDER BY (status = 'returned') ASC, due_date ASC, created_at DESC`
        );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Loans: Create (verifies borrower_code + email + phone against users table)
app.post("/api/loans", async (req, res) => {
  try {
    const ownerEmail = String(req.body?.ownerEmail || "").trim().toLowerCase();
    const borrowerCode = String(req.body?.borrowerCode || "").trim();
    const borrowerEmail = String(req.body?.borrowerEmail || "").trim().toLowerCase();
    const borrowerContact = String(req.body?.borrowerContact || "").trim();
    const itemName = String(req.body?.itemName || "").trim();
    const dueDate = req.body?.dueDate;
    const note = String(req.body?.note || "").trim();

    if (!itemName || !borrowerCode || !borrowerEmail || !borrowerContact || !dueDate) {
      return res.status(400).json({
        error: "Item, borrower unique code, email, phone, and due date are required.",
      });
    }

    const userRes = await pool.query(
      "SELECT name, email, phone, member_code FROM users WHERE member_code = $1",
      [borrowerCode]
    );
    const borrower = userRes.rows[0];
    if (!borrower) {
      return res.status(404).json({ error: "Invalid unique code: no registered user matches this code." });
    }
    if (borrower.email.toLowerCase() !== borrowerEmail) {
      return res.status(400).json({ error: "Email does not match the owner of this unique code." });
    }
    const cleanInputPhone = borrowerContact.replace(/\D/g, "");
    const cleanStoredPhone = String(borrower.phone || "").replace(/\D/g, "");
    if (cleanStoredPhone && cleanInputPhone !== cleanStoredPhone) {
      return res.status(400).json({ error: "Phone number does not match this user's registered profile." });
    }

    const { rows } = await pool.query(
      `INSERT INTO loans (owner_email, borrower_email, borrower_code, item_name, borrower_name, borrower_contact, due_date, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [ownerEmail, borrower.email, borrower.member_code, itemName, borrower.name, borrower.phone || borrowerContact, dueDate, note]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Loans: Mark Returned
app.patch("/api/loans/:id/return", async (req, res) => {
  try {
    const { rows } = await pool.query(
      `UPDATE loans
       SET status = 'returned', returned_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Entry not found." });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Loans: Delete
app.delete("/api/loans/:id", async (req, res) => {
  try {
    await pool.query("DELETE FROM loans WHERE id = $1", [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Reminders: Inbox for borrower
app.get("/api/reminders", async (req, res) => {
  try {
    const email = String(req.query.email || "").trim().toLowerCase();
    const code = String(req.query.code || "").trim();
    if (!email && !code) return res.json([]);
    const { rows } = await pool.query(
      `SELECT r.*, l.item_name, l.due_date, l.status AS loan_status
       FROM reminders r
       JOIN loans l ON l.id = r.loan_id
       WHERE ($1 <> '' AND r.receiver_email = $1) OR ($2 <> '' AND r.receiver_code = $2)
       ORDER BY r.is_read ASC, r.created_at DESC`,
      [email, code]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Reminders: Send in-app reminder
app.post("/api/reminders", async (req, res) => {
  try {
    const loanId = Number(req.body?.loanId);
    const senderEmail = String(req.body?.senderEmail || "").trim().toLowerCase();
    const tone = String(req.body?.tone || "polite");
    const message = String(req.body?.message || "").trim();
    if (!loanId || !message) {
      return res.status(400).json({ error: "Loan ID and message are required." });
    }
    const loanRes = await pool.query("SELECT * FROM loans WHERE id = $1", [loanId]);
    const loan = loanRes.rows[0];
    if (!loan) return res.status(404).json({ error: "Loan not found." });
    if (!loan.borrower_email) {
      return res.status(400).json({ error: "This entry has no verified borrower email." });
    }
    const { rows } = await pool.query(
      `INSERT INTO reminders (loan_id, sender_email, receiver_email, receiver_code, tone, message)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [loanId, senderEmail, loan.borrower_email, loan.borrower_code || "", tone, message]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Reminders: Mark as Read
app.patch("/api/reminders/:id/read", async (req, res) => {
  try {
    const { rows } = await pool.query(
      "UPDATE reminders SET is_read = TRUE WHERE id = $1 RETURNING *",
      [req.params.id]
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
