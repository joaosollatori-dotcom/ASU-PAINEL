SET search_path TO asu, public;

CREATE TABLE IF NOT EXISTS notification_views (
  app_user BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  notification_key TEXT NOT NULL,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (app_user, unit, notification_key)
);
