-- Add three fields to each exact-event lesson draft. Independent CAS for plan and notes.
ALTER TABLE lesson_pending_plans ADD COLUMN event_fields_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE lesson_pending_plans ADD COLUMN event_fields_revision INTEGER NOT NULL DEFAULT 0 CHECK(event_fields_revision >= 0);
CREATE UNIQUE INDEX IF NOT EXISTS lesson_pending_event_fields_identity
 ON lesson_pending_plans(calendar_id,event_id,event_identity_json,json_extract(target_json,'$.title'))
 WHERE event_fields_revision > 0;
