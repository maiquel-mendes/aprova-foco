CREATE TABLE "memory_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"seed" text NOT NULL,
	"subject" text,
	"card_ids" text[] NOT NULL,
	"question_ids" uuid[] DEFAULT '{}' NOT NULL,
	"answers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"flips" integer DEFAULT 0 NOT NULL,
	"matched_pairs" integer DEFAULT 0 NOT NULL,
	"wrong_count" integer DEFAULT 0 NOT NULL,
	"max_combo" integer DEFAULT 0 NOT NULL,
	"score" integer DEFAULT 0 NOT NULL,
	"xp_awarded" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "memory_runs" ADD CONSTRAINT "memory_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "memory_runs_finished_user_idx" ON "memory_runs" USING btree ("finished_at","user_id");