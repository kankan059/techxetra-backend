-- Safe to replay when an installation has applied only the schedule migrations.
DO $link$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
    AND table_name = 'schedule_entries' AND column_name = 'event_id') THEN
    ALTER TABLE "schedule_entries" ADD COLUMN "event_id" uuid;
    ALTER TABLE "schedule_entries" ADD CONSTRAINT "schedule_entries_event_id_events_id_fk"
      FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE SET NULL;
  END IF;
END $link$;
