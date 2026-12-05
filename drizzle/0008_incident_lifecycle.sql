CREATE TABLE "routing_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"match_category" text DEFAULT '' NOT NULL,
	"match_priority" text DEFAULT '' NOT NULL,
	"match_type" text DEFAULT '' NOT NULL,
	"match_service_id" integer,
	"team_id" integer NOT NULL,
	"auto_assign" boolean DEFAULT true NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "channel" text DEFAULT 'Service Desk' NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "classified_at" timestamp;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "classified_by_id" integer;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "assigned_at" timestamp;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "routing_rule_id" integer;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "investigation_started_at" timestamp;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "investigation_json" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "resolution_code" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "resolved_by_id" integer;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "requester_confirmed_at" timestamp;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "reopen_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "kb_article_id" integer;--> statement-breakpoint
ALTER TABLE "routing_rules" ADD CONSTRAINT "routing_rules_match_service_id_service_catalog_id_fk" FOREIGN KEY ("match_service_id") REFERENCES "public"."service_catalog"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routing_rules" ADD CONSTRAINT "routing_rules_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_classified_by_id_users_id_fk" FOREIGN KEY ("classified_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_resolved_by_id_users_id_fk" FOREIGN KEY ("resolved_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tickets_assignee_idx" ON "tickets" USING btree ("assignee_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tickets_team_idx" ON "tickets" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tickets_created_idx" ON "tickets" USING btree ("created_at");