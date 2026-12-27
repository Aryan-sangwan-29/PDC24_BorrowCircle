CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS loans (
  id SERIAL PRIMARY KEY,
  owner_email TEXT NOT NULL DEFAULT '',
  item_name TEXT NOT NULL,
  borrower_name TEXT NOT NULL,
  borrower_contact TEXT DEFAULT '',
  due_date DATE NOT NULL,
  note TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'borrowed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  returned_at TIMESTAMPTZ
);

ALTER TABLE loans ADD COLUMN IF NOT EXISTS owner_email TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_loans_status ON loans (status, due_date);
