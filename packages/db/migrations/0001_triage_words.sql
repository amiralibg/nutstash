CREATE TABLE "triage_words" (
	"user_id" integer NOT NULL,
	"word" text NOT NULL,
	"area_id" integer NOT NULL,
	"project_id" integer,
	"count" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "triage_words_key" UNIQUE NULLS NOT DISTINCT("user_id","word","area_id","project_id")
);
--> statement-breakpoint
ALTER TABLE "triage_words" ADD CONSTRAINT "triage_words_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "triage_words" ADD CONSTRAINT "triage_words_area_id_areas_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."areas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "triage_words" ADD CONSTRAINT "triage_words_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;