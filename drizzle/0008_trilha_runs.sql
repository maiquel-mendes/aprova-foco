CREATE TABLE "trilha_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"seed" text NOT NULL,
	"subject" text,
	"tiles" jsonb NOT NULL,
	"position" integer DEFAULT 1 NOT NULL,
	"question_ids" uuid[] NOT NULL,
	"bonus_question_ids" uuid[] NOT NULL,
	"pending_bonus" boolean DEFAULT false NOT NULL,
	"completed" boolean DEFAULT false NOT NULL,
	"answers" jsonb NOT NULL,
	"correct_count" integer DEFAULT 0 NOT NULL,
	"wrong_count" integer DEFAULT 0 NOT NULL,
	"max_combo" integer DEFAULT 0 NOT NULL,
	"score" integer DEFAULT 0 NOT NULL,
	"xp_awarded" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "trilha_runs" ADD CONSTRAINT "trilha_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trilha_runs_finished_user_idx" ON "trilha_runs" USING btree ("finished_at","user_id");