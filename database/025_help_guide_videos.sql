-- Migration 025: Per-shop & per-language Help & Video Guide uploads/links

CREATE TABLE IF NOT EXISTS help_guide_videos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  module_id INTEGER NOT NULL CHECK (module_id BETWEEN 1 AND 7),
  language VARCHAR(8) NOT NULL CHECK (language IN ('en', 'mr')),
  video_url TEXT NOT NULL,
  source_type VARCHAR(20) NOT NULL DEFAULT 'UPLOAD' CHECK (source_type IN ('UPLOAD', 'URL')),
  original_filename TEXT,
  file_size_bytes BIGINT,
  mime_type VARCHAR(100),
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (shop_id, module_id, language)
);

CREATE INDEX IF NOT EXISTS idx_help_guide_videos_shop_module
  ON help_guide_videos(shop_id, module_id, language);

ALTER TABLE help_guide_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE help_guide_videos FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_help_guide_videos ON help_guide_videos;
CREATE POLICY tenant_isolation_help_guide_videos ON help_guide_videos
  USING (
    current_setting('app.current_shop_id', true) IS NOT NULL
    AND current_setting('app.current_shop_id', true) <> ''
    AND shop_id = current_setting('app.current_shop_id', true)::uuid
  )
  WITH CHECK (
    current_setting('app.current_shop_id', true) IS NOT NULL
    AND current_setting('app.current_shop_id', true) <> ''
    AND shop_id = current_setting('app.current_shop_id', true)::uuid
  );
