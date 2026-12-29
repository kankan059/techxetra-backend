-- Can also be applied independently of pending, unrelated migrations.
DO $schedule$
BEGIN
IF to_regclass('public.schedule_entries') IS NULL THEN
CREATE TABLE "schedule_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"day_number" integer NOT NULL,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"venue" text DEFAULT 'TBA' NOT NULL,
	"start_time" time(0) NOT NULL,
	"end_time" time(0) NOT NULL,
	"confirmed" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 1000 NOT NULL,
	CONSTRAINT "schedule_time_order" CHECK ("schedule_entries"."start_time" < "schedule_entries"."end_time")
);

ALTER TABLE "schedule_entries" ADD CONSTRAINT "schedule_entries_day_number_fest_days_day_number_fk" FOREIGN KEY ("day_number") REFERENCES "public"."fest_days"("day_number") ON DELETE no action ON UPDATE no action;
CREATE UNIQUE INDEX "schedule_slot_unique" ON "schedule_entries" USING btree ("day_number","start_time","title");
END IF;
END $schedule$;
