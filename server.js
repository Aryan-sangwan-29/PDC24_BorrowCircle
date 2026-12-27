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

app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Auth: Signup
app.post("/api/auth/signup", async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (!name || !email || password.length < 6) {
      return res.status(400).json({ error: "Name, valid email, and 6+ char password required." });
    }
    const existing = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
    if (existing.rows.length) {
      return res.status(409).json({ error: "Account already exists. Please login." });
    }
    const passwordHash = hashPassword(password);
    const { rows } = await pool.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email, role, created_at`,
      [name, email, passwordHash]
    );
    res.status(201).json({ user: rows[0] });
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
      "SELECT id, name, email, password_hash, role, created_at FROM users WHERE email = $1",
      [email]
    );
    const user = rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: "Invalid email or password." });
    }
    res.json({
      user: { id: user.id, name: user.name, email: user.email, role: user.role, created_at: user.created_at },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Auth: User directory (no password_hash)
app.get("/api/auth/users", async (_req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT id, name, email, role, created_at FROM users ORDER BY created_at DESC"
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Loans: List
app.get("/api/loans", async (req, res) => {
  try {
    const owner = String(req.query.owner || "").trim().toLowerCase();
    const { rows } = owner
      ? await pool.query(
          `SELECT * FROM loans
           WHERE owner_email = $1 OR owner_email = ''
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

// Loans: Create
app.post("/api/loans", async (req, res) => {
  try {
    const { ownerEmail, itemName, borrowerName, borrowerContact, dueDate, note } = req.body || {};
    if (!itemName || !borrowerName || !dueDate) {
      return res.status(400).json({ error: "Item, borrower name, and due date are required." });
    }
    const { rows } = await pool.query(
      `INSERT INTO loans (owner_email, item_name, borrower_name, borrower_contact, due_date, note)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        String(ownerEmail || "").trim().toLowerCase(),
        String(itemName).trim(),
        String(borrowerName).trim(),
        String(borrowerContact || "").trim(),
        dueDate,
        String(note || "").trim(),
      ]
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

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const port = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(port, () => console.log(`BorrowCircle running on http://localhost:${port}`));
}

module.exports = app;
