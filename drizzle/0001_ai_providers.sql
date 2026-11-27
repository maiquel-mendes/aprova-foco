CREATE TABLE "ai_providers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"kind" text DEFAULT 'gemini' NOT NULL,
	"model" text NOT NULL,
	"base_url" text,
	"secret_ref" text NOT NULL,
	"tier" text DEFAULT 'free' NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"is_router" boolean DEFAULT false NOT NULL,
	"timeout_ms" integer DEFAULT 20000 NOT NULL,
	"max_output_tokens" integer DEFAULT 16384 NOT NULL,
	"last_test_status" text DEFAULT 'untested' NOT NULL,
	"last_tested_at" timestamp with time zone,
	"last_test_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "ai_providers_slug_idx" ON "ai_providers" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "ai_providers_order_idx" ON "ai_providers" USING btree ("tier","priority");