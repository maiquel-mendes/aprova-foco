CREATE TABLE "scrape_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"source_name" text NOT NULL,
	"source_url" text NOT NULL,
	"board" text NOT NULL,
	"career" text NOT NULL,
	"description" text,
	"is_custom" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_providers" ADD COLUMN "preset" text;--> statement-breakpoint
ALTER TABLE "ai_providers" ADD COLUMN "applications" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "scrape_sources" ADD CONSTRAINT "scrape_sources_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scrape_sources_user_idx" ON "scrape_sources" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "scrape_sources_url_idx" ON "scrape_sources" USING btree ("source_url");