-- ============================================================
-- Migration: 001_create_revoked_tokens.sql
-- Description: Creates the revoked_tokens table for server-side
--              JWT logout invalidation.
-- Compatibility: MySQL 5.5+
-- ============================================================

CREATE TABLE IF NOT EXISTS revoked_tokens (
    token_hash VARCHAR(64) NOT NULL,
    user_id INT NOT NULL,
    expires_at DATETIME NOT NULL,
    revoked_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (token_hash),
    KEY idx_revoked_tokens_expires (expires_at),
    KEY idx_revoked_tokens_user (user_id),

    CONSTRAINT fk_revoked_tokens_user
        FOREIGN KEY (user_id)
        REFERENCES users(user_id)
        ON UPDATE CASCADE
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8;

