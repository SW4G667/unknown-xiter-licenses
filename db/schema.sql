CREATE TABLE IF NOT EXISTS licenses (
  id uuid PRIMARY KEY,
  key_hash char(64) NOT NULL UNIQUE,
  key_prefix varchar(16) NOT NULL,
  label varchar(80) NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  device_id varchar(128),
  activated_at timestamptz,
  activation_ip inet,
  last_seen_ip inet,
  last_seen_at timestamptz
);
CREATE INDEX IF NOT EXISTS licenses_status_idx ON licenses (expires_at, revoked_at);
CREATE TABLE IF NOT EXISTS admin_login_attempts (
  ip_hash char(64) PRIMARY KEY,
  failures integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  blocked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_login_attempts_updated_at_idx ON admin_login_attempts (updated_at);
CREATE TABLE IF NOT EXISTS api_rate_limits (
  bucket_hash char(64) PRIMARY KEY,
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS api_rate_limits_updated_at_idx ON api_rate_limits (updated_at);
CREATE TABLE IF NOT EXISTS admin_sessions (
  session_id uuid PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_sessions_expires_at_idx ON admin_sessions (expires_at);
