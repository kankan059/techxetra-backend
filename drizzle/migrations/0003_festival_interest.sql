CREATE TABLE "festival_interest" (
	"id" uuid PRIMARY KEY NOT NULL,
	"college" text NOT NULL,
	"name" text,
	"district" text,
	"want_updates" boolean NOT NULL,
	"contact" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "festival_interest_contact_unique" UNIQUE("contact")
);
