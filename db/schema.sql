CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  member_code TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS loans (
  id SERIAL PRIMARY KEY,
  owner_email TEXT NOT NULL DEFAULT '',
  borrower_email TEXT NOT NULL DEFAULT '',
  borrower_code TEXT NOT NULL DEFAULT '',
  item_name TEXT NOT NULL,
  borrower_name TEXT NOT NULL,
  borrower_contact TEXT DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Electronics',
  hostel_block TEXT NOT NULL DEFAULT 'Hostel A',
  pool_mode BOOLEAN NOT NULL DEFAULT FALSE,
  handover_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  return_condition TEXT NOT NULL DEFAULT '',
  extension_status TEXT NOT NULL DEFAULT 'none',
  extension_note TEXT NOT NULL DEFAULT '',
  due_date DATE NOT NULL,
  note TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'borrowed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  returned_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS reminders (
  id SERIAL PRIMARY KEY,
  loan_id INT NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
  sender_email TEXT NOT NULL,
  receiver_email TEXT NOT NULL,
  receiver_code TEXT NOT NULL DEFAULT '',
  tone TEXT NOT NULL DEFAULT 'polite',
  kind TEXT NOT NULL DEFAULT 'reminder',
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_loans_status ON loans (status, due_date);
CREATE INDEX IF NOT EXISTS idx_reminders_receiver ON reminders (receiver_email, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id, expires_at);
