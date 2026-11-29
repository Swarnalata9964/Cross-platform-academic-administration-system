-- ============================================================
-- Migration: 002_create_password_reset_tokens.sql
-- Description: Adds token_version and password_hash_version to users,
--              creates password_reset_tokens table, and creates
--              rate_limits table for MySQL-backed distributed rate limiting.
-- Compatibility: MySQL 5.5+
-- ============================================================

-- 1. Add token_version and password_hash_version to users table
ALTER TABLE users 
ADD COLUMN token_version INT NOT NULL DEFAULT 0 AFTER status,
ADD COLUMN password_hash_version TINYINT NOT NULL DEFAULT 1 AFTER token_version;

-- 2. Create password_reset_tokens table
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    token_hash VARCHAR(64) NOT NULL,
    user_id INT NOT NULL,
    expires_at DATETIME NOT NULL,
    used_at DATETIME NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (token_hash),
    KEY idx_reset_tokens_expires (expires_at),
    KEY idx_reset_tokens_user (user_id),

    CONSTRAINT fk_reset_tokens_user
        FOREIGN KEY (user_id)
        REFERENCES users(user_id)
        ON UPDATE CASCADE
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8;

-- 3. Create rate_limits table for shared/cluster-safe rate limiting
CREATE TABLE IF NOT EXISTS rate_limits (
    rate_key VARCHAR(128) NOT NULL,
    total_hits INT NOT NULL DEFAULT 1,
    reset_time BIGINT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (rate_key),
    KEY idx_rate_limits_reset (reset_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8;

