-- 寻建 · 建材积压物资撮合平台（急售区）
-- 只做信息撮合与风险分级展示：不碰资金、不碰贸易、不替用户做质量背书。

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  city TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  is_operator INTEGER NOT NULL DEFAULT 0,
  project_type TEXT NOT NULL DEFAULT 'relaxed' CHECK (project_type IN ('relaxed','strict')),
  vip_expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT
);

CREATE TABLE IF NOT EXISTS otp_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('register','login','reset')),
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_otp_phone_purpose ON otp_codes(phone, purpose, created_at);

CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL DEFAULT 'image/jpeg',
  size INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS price_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL UNIQUE,
  market_low REAL NOT NULL CHECK (market_low > 0),
  market_high REAL NOT NULL CHECK (market_high > market_low),
  explainable_ratio REAL NOT NULL DEFAULT 0.65 CHECK (explainable_ratio > 0 AND explainable_ratio < 1),
  note TEXT NOT NULL DEFAULT '',
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  zone TEXT NOT NULL CHECK (zone IN ('regular','urgent')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','offline','blocked','appealing','expired')),
  category TEXT NOT NULL,
  spec TEXT NOT NULL,
  diameter TEXT NOT NULL DEFAULT '',
  length TEXT NOT NULL DEFAULT '',
  material_grade TEXT NOT NULL DEFAULT '',
  quantity REAL NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL DEFAULT '吨',
  price REAL NOT NULL CHECK (price > 0),
  city TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  scene_tags TEXT NOT NULL DEFAULT '[]',
  storage_duration TEXT NOT NULL DEFAULT '',
  rust_level TEXT NOT NULL DEFAULT '',
  rust_description TEXT NOT NULL DEFAULT '',
  shape_description TEXT NOT NULL DEFAULT '',
  mixed_specs INTEGER NOT NULL DEFAULT 0,
  is_new INTEGER NOT NULL DEFAULT 0,
  has_warranty INTEGER NOT NULL DEFAULT 0,
  has_id_mark INTEGER NOT NULL DEFAULT 0,
  can_inspect INTEGER NOT NULL DEFAULT 0,
  can_small_trial INTEGER NOT NULL DEFAULT 0,
  price_reason TEXT NOT NULL DEFAULT '',
  negotiable INTEGER NOT NULL DEFAULT 1,
  pickup_required INTEGER NOT NULL DEFAULT 0,
  contact_phone TEXT NOT NULL DEFAULT '',
  contact_wechat TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  images TEXT NOT NULL DEFAULT '[]',
  price_ref_low REAL,
  price_ref_high REAL,
  price_ref_mid REAL,
  price_deviation REAL,
  price_check TEXT CHECK (price_check IN ('normal','low','abnormal')),
  blocked_reason TEXT NOT NULL DEFAULT '',
  appeal_text TEXT NOT NULL DEFAULT '',
  appeal_result TEXT NOT NULL DEFAULT '',
  appeal_at TEXT,
  appeal_reviewed_at TEXT,
  appeal_reviewed_by INTEGER REFERENCES users(id),
  views INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  published_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_listings_public ON listings(zone, status, category, city);
CREATE INDEX IF NOT EXISTS idx_listings_seller ON listings(seller_id, status);
CREATE INDEX IF NOT EXISTS idx_listings_expiry ON listings(status, expires_at);

CREATE TABLE IF NOT EXISTS listing_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  old_price REAL,
  new_price REAL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_listing_events_seller ON listing_events(seller_id, type, created_at);

CREATE TABLE IF NOT EXISTS credit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id INTEGER REFERENCES listings(id) ON DELETE SET NULL,
  type TEXT NOT NULL DEFAULT 'violation',
  points INTEGER NOT NULL CHECK (points > 0),
  detail TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_credit_events_seller ON credit_events(seller_id, created_at);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('report','doubt')),
  reason TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  resolution TEXT NOT NULL DEFAULT '',
  resolved_by INTEGER REFERENCES users(id),
  resolved_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at);

CREATE TABLE IF NOT EXISTS inquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'message' CHECK (kind IN ('message','intent')),
  message TEXT NOT NULL,
  intent_quantity REAL,
  intent_price REAL,
  seller_reply TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','replied')),
  created_at TEXT NOT NULL,
  replied_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_inquiries_seller ON inquiries(seller_id, created_at);
CREATE INDEX IF NOT EXISTS idx_inquiries_buyer ON inquiries(buyer_id, created_at);

CREATE TABLE IF NOT EXISTS favorites (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, listing_id)
);

CREATE TABLE IF NOT EXISTS contact_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vip_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT,
  review_note TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_pending ON vip_requests(seller_id) WHERE status = 'pending';
