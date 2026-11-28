ALTER TABLE "question_attempts" ADD COLUMN "xp_earned" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "question_attempts" ADD COLUMN "is_practice" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "question_attempts" ADD COLUMN "is_current" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "user_question_state" ADD COLUMN "is_reset" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "attempts_current_idx" ON "question_attempts" USING btree ("user_id","question_id","is_current");--> statement-breakpoint
-- Backfill: tentativas anteriores já creditaram XP sob a regra antiga. Marcá-las
-- evita que um "refazer como treino" conceda XP pela mesma questão duas vezes.
UPDATE "question_attempts" AS "a"
SET "xp_earned" = CASE WHEN "a"."is_correct" THEN 25 ELSE 10 END
FROM "questions" AS "q"
WHERE "a"."question_id" = "q"."id"
  AND "q"."status" = 'approved'
  AND (
    "q"."answer_origin" IS NULL
    OR "q"."answer_origin" = 'answer_key'
    OR ("q"."answer_origin" = 'ai_inferred' AND "q"."answer_approved_by" IS NOT NULL)
  );--> statement-breakpoint
-- Normaliza o histórico legado: no máximo uma tentativa corrente por par.
UPDATE "question_attempts" AS "a"
SET "is_current" = false
FROM "question_attempts" AS "newer"
WHERE "a"."user_id" = "newer"."user_id"
  AND "a"."question_id" = "newer"."question_id"
  AND "a"."is_current" = true
  AND "newer"."is_current" = true
  AND (
    "newer"."created_at" > "a"."created_at"
    OR ("newer"."created_at" = "a"."created_at" AND "newer"."id" > "a"."id")
  );