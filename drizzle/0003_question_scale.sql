CREATE TABLE "question_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid,
	"idempotency_key" text NOT NULL,
	"origin" text NOT NULL,
	"source_kind" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"requested_count" integer DEFAULT 0 NOT NULL,
	"imported_count" integer DEFAULT 0 NOT NULL,
	"rejected_count" integer DEFAULT 0 NOT NULL,
	"error_summary" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_duplicates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"score" real NOT NULL,
	"decision" text DEFAULT 'pending' NOT NULL,
	"decided_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_raw_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid NOT NULL,
	"source_number" integer,
	"fingerprint" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'raw' NOT NULL,
	"question_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question_id" uuid NOT NULL,
	"reviewer_id" uuid,
	"decision" text NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question_id" uuid NOT NULL,
	"editor_id" uuid,
	"version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_type" text NOT NULL,
	"file_hash" text,
	"file_name" text,
	"title" text,
	"board" text,
	"career" text,
	"year" integer,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_question_state" (
	"user_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"is_correct" boolean DEFAULT false NOT NULL,
	"is_bookmarked" boolean DEFAULT false NOT NULL,
	"attempt_count" integer DEFAULT 1 NOT NULL,
	"last_selected_option" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_question_state_user_id_question_id_pk" PRIMARY KEY("user_id","question_id")
);
--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "origin" text DEFAULT 'official_exam' NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "source_kind" text DEFAULT 'concurso' NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "status" text DEFAULT 'approved' NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "answer_origin" text;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "answer_confidence" real;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "answer_approved_by" uuid;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "answer_approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "ai_suggestion" text;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "warnings" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "canonical_key" text;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "batch_id" uuid;--> statement-breakpoint
ALTER TABLE "question_batches" ADD CONSTRAINT "question_batches_source_id_question_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."question_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_batches" ADD CONSTRAINT "question_batches_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_duplicates" ADD CONSTRAINT "question_duplicates_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_duplicates" ADD CONSTRAINT "question_duplicates_candidate_id_questions_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_duplicates" ADD CONSTRAINT "question_duplicates_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_raw_items" ADD CONSTRAINT "question_raw_items_batch_id_question_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."question_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_raw_items" ADD CONSTRAINT "question_raw_items_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_reviews" ADD CONSTRAINT "question_reviews_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_reviews" ADD CONSTRAINT "question_reviews_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_revisions" ADD CONSTRAINT "question_revisions_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_revisions" ADD CONSTRAINT "question_revisions_editor_id_users_id_fk" FOREIGN KEY ("editor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_sources" ADD CONSTRAINT "question_sources_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_question_state" ADD CONSTRAINT "user_question_state_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_question_state" ADD CONSTRAINT "user_question_state_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "question_batches_idempotency_idx" ON "question_batches" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "question_batches_status_idx" ON "question_batches" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "question_duplicates_pair_idx" ON "question_duplicates" USING btree ("question_id","candidate_id");--> statement-breakpoint
CREATE INDEX "question_duplicates_decision_idx" ON "question_duplicates" USING btree ("decision","created_at");--> statement-breakpoint
CREATE INDEX "question_raw_items_batch_idx" ON "question_raw_items" USING btree ("batch_id","source_number");--> statement-breakpoint
CREATE UNIQUE INDEX "question_raw_items_fingerprint_idx" ON "question_raw_items" USING btree ("batch_id","fingerprint");--> statement-breakpoint
CREATE INDEX "question_reviews_question_idx" ON "question_reviews" USING btree ("question_id","created_at");--> statement-breakpoint
CREATE INDEX "question_revisions_question_idx" ON "question_revisions" USING btree ("question_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "question_sources_file_hash_idx" ON "question_sources" USING btree ("source_type","file_hash") WHERE "question_sources"."file_hash" is not null;--> statement-breakpoint
CREATE INDEX "user_question_state_bookmark_idx" ON "user_question_state" USING btree ("user_id","is_bookmarked");--> statement-breakpoint
CREATE INDEX "user_question_state_correct_idx" ON "user_question_state" USING btree ("user_id","is_correct");--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_answer_approved_by_users_id_fk" FOREIGN KEY ("answer_approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_batch_id_question_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."question_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "questions_feed_idx" ON "questions" USING btree ("status","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "questions_filter_idx" ON "questions" USING btree ("status","board","career","subject","year","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "questions_batch_idx" ON "questions" USING btree ("batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "questions_canonical_key_idx" ON "questions" USING btree ("canonical_key") WHERE "questions"."canonical_key" is not null;
--> statement-breakpoint
-- Busca de texto completo nativa do Postgres. `translate` remove acentos sem
-- exigir a extensão unaccent (indisponível em PGlite), mantendo a migração
-- executável também na suíte de testes.
ALTER TABLE "questions" ADD COLUMN "search_vector" tsvector
GENERATED ALWAYS AS (
  to_tsvector(
    'portuguese',
    translate(
      coalesce("code", '') || ' ' || coalesce("subject", '') || ' ' ||
      coalesce("topic", '') || ' ' || coalesce("organ", '') || ' ' ||
      coalesce("statement", '') || ' ' || coalesce("commentary", ''),
      'áàâãéèêíìîóòôõúùûçÁÀÂÃÉÈÊÍÌÎÓÒÔÕÚÙÛÇ',
      'aaaaeeeeiiioooouuucAAAAEEEEIIIOOOOUUUC'
    )
  )
) STORED;
--> statement-breakpoint
CREATE INDEX "questions_search_idx" ON "questions" USING gin ("search_vector");
--> statement-breakpoint
-- Backfill do estado consolidado: o histórico anterior vivia apenas em
-- question_attempts. Sem isso, filtros de acerto/erro/bookmark ignorariam
-- tudo que o aluno respondeu antes desta migração.
INSERT INTO "user_question_state"
  ("user_id", "question_id", "is_correct", "is_bookmarked", "attempt_count", "last_selected_option", "updated_at")
SELECT
  "user_id",
  "question_id",
  (array_agg("is_correct" ORDER BY "created_at" DESC, "id" DESC))[1] AS "is_correct",
  bool_or("is_bookmarked") AS "is_bookmarked",
  count(*)::integer AS "attempt_count",
  (array_agg("selected_option" ORDER BY "created_at" DESC, "id" DESC))[1] AS "last_selected_option",
  max("created_at") AS "updated_at"
FROM "question_attempts"
GROUP BY "user_id", "question_id"
ON CONFLICT ("user_id", "question_id") DO NOTHING;