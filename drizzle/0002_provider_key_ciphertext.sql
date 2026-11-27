ALTER TABLE "ai_providers" ALTER COLUMN "secret_ref" SET DEFAULT 'GEMINI_API_KEY';--> statement-breakpoint
ALTER TABLE "ai_providers" ADD COLUMN "api_key_ciphertext" text;--> statement-breakpoint
ALTER TABLE "ai_providers" ADD COLUMN "key_hint" text;