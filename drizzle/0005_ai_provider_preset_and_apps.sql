ALTER TABLE "ai_providers" ADD COLUMN "preset" text;--> statement-breakpoint
ALTER TABLE "ai_providers" ADD COLUMN "applications" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
CREATE INDEX "ai_providers_preset_idx" ON "ai_providers" USING btree ("preset");--> statement-breakpoint
CREATE INDEX "ai_providers_applications_idx" ON "ai_providers" USING gin ("applications");
