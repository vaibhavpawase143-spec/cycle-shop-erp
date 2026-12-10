-- Migration 024: Role-Based User Profile Photos & Last Login Tracking

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS profile_photo_url TEXT,
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;

ALTER TABLE super_admins
  ADD COLUMN IF NOT EXISTS profile_photo_url TEXT,
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
