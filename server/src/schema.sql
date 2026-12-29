-- 寻建 · 数据结构（SQLite / node:sqlite）
-- 约束尽量下沉到数据库；权限与业务规则在服务端校验。

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  city TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  is_super_admin INTEGER NOT NULL DEFAULT 0,
  admin_request_status TEXT NOT NULL DEFAULT 'none'
    CHECK (admin_request_status IN ('none','pending','approved','rejected','revoked')),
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
  kind TEXT NOT NULL CHECK (kind IN ('bid','image')),
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL DEFAULT 'application/octet-stream',
  size INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS enterprises (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  credit_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  city TEXT NOT NULL DEFAULT '',
  contact_name TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review','active','rejected')),
  credit_score INTEGER NOT NULL DEFAULT 60 CHECK (credit_score BETWEEN 0 AND 100),
  primary_user_id INTEGER REFERENCES users(id),
  created_by INTEGER NOT NULL REFERENCES users(id),
  reject_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT
);

CREATE TABLE IF NOT EXISTS enterprise_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  enterprise_id INTEGER NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending_review','active','rejected')),
  created_at TEXT NOT NULL,
  joined_at TEXT,
  UNIQUE (enterprise_id, user_id)
);

CREATE TABLE IF NOT EXISTS invitations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  enterprise_id INTEGER NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
  inviter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','accepted','rejected','cancelled')),
  created_at TEXT NOT NULL,
  responded_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_invitation_pending
  ON invitations(enterprise_id, target_user_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS join_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  enterprise_id INTEGER NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected','cancelled')),
  created_at TEXT NOT NULL,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_join_pending
  ON join_requests(enterprise_id, user_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS exit_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  enterprise_id INTEGER NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected','cancelled')),
  created_at TEXT NOT NULL,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_exit_pending
  ON exit_requests(user_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS admin_applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected')),
  review_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_app_pending
  ON admin_applications(user_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT '',
  risk_level TEXT NOT NULL DEFAULT 'general'
    CHECK (risk_level IN ('small','general','high')),
  budget TEXT NOT NULL DEFAULT '',
  deadline TEXT NOT NULL DEFAULT '',
  qualification_required TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review','active','rejected','closed')),
  reject_reason TEXT NOT NULL DEFAULT '',
  bid_file_id INTEGER REFERENCES files(id) ON DELETE SET NULL,
  parsed_summary TEXT NOT NULL DEFAULT '',
  owner_user_id INTEGER NOT NULL REFERENCES users(id),
  enterprise_id INTEGER REFERENCES enterprises(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status, created_at);
CREATE INDEX IF NOT EXISTS idx_projects_enterprise ON projects(enterprise_id);

CREATE TABLE IF NOT EXISTS project_materials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  spec TEXT NOT NULL DEFAULT '',
  quantity REAL NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL DEFAULT '吨',
  target_price REAL,
  locked_quantity REAL NOT NULL DEFAULT 0 CHECK (locked_quantity >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_materials_project ON project_materials(project_id);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  enterprise_id INTEGER NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  categories TEXT NOT NULL DEFAULT '[]',
  capacity TEXT NOT NULL DEFAULT '',
  certifications TEXT NOT NULL DEFAULT '[]',
  contact_name TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review','active','rejected','offline')),
  reject_reason TEXT NOT NULL DEFAULT '',
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_suppliers_enterprise ON suppliers(enterprise_id, status);

CREATE TABLE IF NOT EXISTS offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  enterprise_id INTEGER NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
  material TEXT NOT NULL,
  spec TEXT NOT NULL,
  monthly_qty REAL NOT NULL CHECK (monthly_qty > 0),
  unit TEXT NOT NULL DEFAULT '吨',
  price REAL NOT NULL CHECK (price > 0),
  cost REAL,
  lead_days INTEGER NOT NULL DEFAULT 0 CHECK (lead_days >= 0),
  source_type TEXT NOT NULL DEFAULT 'normal'
    CHECK (source_type IN ('normal','urgent','economy')),
  quality_grade TEXT NOT NULL DEFAULT 'B' CHECK (quality_grade IN ('A','B','C')),
  note TEXT NOT NULL DEFAULT '',
  urgent_reason TEXT NOT NULL DEFAULT '',
  batch TEXT NOT NULL DEFAULT '',
  warehouse TEXT NOT NULL DEFAULT '',
  production_date TEXT NOT NULL DEFAULT '',
  usage_limit TEXT NOT NULL DEFAULT '',
  inspection_note TEXT NOT NULL DEFAULT '',
  images TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review','active','rejected','offline')),
  reject_reason TEXT NOT NULL DEFAULT '',
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_offers_live
  ON offers(supplier_id, material, spec) WHERE status IN ('pending_review','active');
CREATE INDEX IF NOT EXISTS idx_offers_status ON offers(status, created_at);
CREATE INDEX IF NOT EXISTS idx_offers_material ON offers(material);

CREATE TABLE IF NOT EXISTS quotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  material_id INTEGER NOT NULL REFERENCES project_materials(id) ON DELETE CASCADE,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  enterprise_id INTEGER NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
  price REAL NOT NULL CHECK (price > 0),
  quantity REAL NOT NULL CHECK (quantity > 0),
  delivery_days INTEGER NOT NULL DEFAULT 0 CHECK (delivery_days >= 0),
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT,
  UNIQUE (project_id, material_id, supplier_id)
);
CREATE INDEX IF NOT EXISTS idx_quotes_project ON quotes(project_id);
CREATE INDEX IF NOT EXISTS idx_quotes_enterprise ON quotes(enterprise_id);

CREATE TABLE IF NOT EXISTS locks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  material_id INTEGER NOT NULL REFERENCES project_materials(id) ON DELETE CASCADE,
  quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  enterprise_id INTEGER NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
  quantity REAL NOT NULL CHECK (quantity > 0),
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'locked' CHECK (status IN ('locked','released')),
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  released_by INTEGER REFERENCES users(id),
  released_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_locks_project ON locks(project_id, status);

CREATE TABLE IF NOT EXISTS credit_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  enterprise_id INTEGER NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
  kind TEXT NOT NULL
    CHECK (kind IN ('qualification','performance','honor','violation','blacklist')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  source_name TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  published_at TEXT NOT NULL DEFAULT '',
  valid_until TEXT NOT NULL DEFAULT '',
  clue_id INTEGER,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_credit_enterprise ON credit_records(enterprise_id, kind);

CREATE TABLE IF NOT EXISTS clues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  enterprise_id INTEGER REFERENCES enterprises(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('report','update')),
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  source_url TEXT NOT NULL DEFAULT '',
  submitted_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected')),
  admin_note TEXT NOT NULL DEFAULT '',
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_clues_status ON clues(status, created_at);

CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  source_name TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  published_at TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'archived' CHECK (status IN ('archived','hidden')),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  fetched_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_announcements_status ON announcements(status, published_at);
