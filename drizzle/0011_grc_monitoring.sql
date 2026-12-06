CREATE TABLE "dr_plans" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"service_name" text NOT NULL,
	"ci_id" integer,
	"criticality" text DEFAULT 'Alta' NOT NULL,
	"rto_hours" integer NOT NULL,
	"rpo_hours" integer NOT NULL,
	"strategy" text DEFAULT '' NOT NULL,
	"owner_name" text DEFAULT '' NOT NULL,
	"document_ref" text DEFAULT '' NOT NULL,
	"test_frequency" text DEFAULT 'Anual' NOT NULL,
	"last_test_at" text DEFAULT '' NOT NULL,
	"last_test_result" text DEFAULT '' NOT NULL,
	"achieved_rto_hours" integer,
	"achieved_rpo_hours" integer,
	"last_test_notes" text DEFAULT '' NOT NULL,
	"next_test_due" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'Activo' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "dr_plans_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "grc_action_plans" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"finding_id" integer NOT NULL,
	"what" text NOT NULL,
	"why" text DEFAULT '' NOT NULL,
	"where_text" text DEFAULT '' NOT NULL,
	"owner_name" text NOT NULL,
	"owner_id" integer,
	"due_date" text NOT NULL,
	"how" text DEFAULT '' NOT NULL,
	"cost" numeric(15, 2),
	"status" text DEFAULT 'Pendente' NOT NULL,
	"progress" integer DEFAULT 0 NOT NULL,
	"evidence_ref" text DEFAULT '' NOT NULL,
	"completed_at" text DEFAULT '' NOT NULL,
	"submitted_by_id" integer,
	"validated_by_id" integer,
	"validated_at" text DEFAULT '' NOT NULL,
	"validation_notes" text DEFAULT '' NOT NULL,
	"alerted_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "grc_action_plans_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "grc_authority_matrix" (
	"id" serial PRIMARY KEY NOT NULL,
	"decision_type" text NOT NULL,
	"min_score" integer DEFAULT 1 NOT NULL,
	"max_score" integer DEFAULT 25 NOT NULL,
	"authority" text NOT NULL,
	"role_codes_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sort_order" integer DEFAULT 10 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "grc_findings" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"classification" text NOT NULL,
	"severity" text DEFAULT 'Média' NOT NULL,
	"process" text DEFAULT '' NOT NULL,
	"control_id" integer,
	"risk_id" integer,
	"test_id" integer,
	"source" text DEFAULT 'Teste de controlo' NOT NULL,
	"root_cause" text DEFAULT '' NOT NULL,
	"recommendation" text DEFAULT '' NOT NULL,
	"owner_name" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'Aberta' NOT NULL,
	"recurrence_of_id" integer,
	"recurrence_count" integer DEFAULT 0 NOT NULL,
	"identified_at" text NOT NULL,
	"closed_at" text DEFAULT '' NOT NULL,
	"closure_notes" text DEFAULT '' NOT NULL,
	"closed_by_id" integer,
	"created_by_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "grc_findings_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "grc_monitoring_plan" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"year" integer NOT NULL,
	"control_id" integer,
	"risk_id" integer,
	"title" text NOT NULL,
	"process" text DEFAULT '' NOT NULL,
	"priority" text DEFAULT 'Média' NOT NULL,
	"test_type" text DEFAULT 'Efectividade' NOT NULL,
	"planned_date" text NOT NULL,
	"owner_name" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'Planeada' NOT NULL,
	"test_id" integer,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "grc_monitoring_plan_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "kri_measurements" (
	"id" serial PRIMARY KEY NOT NULL,
	"kri_id" integer NOT NULL,
	"value" numeric(15, 2) NOT NULL,
	"level" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"recorded_by" text DEFAULT 'Sistema' NOT NULL,
	"measured_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kris" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"risk_id" integer,
	"unit" text DEFAULT '%' NOT NULL,
	"direction" text DEFAULT 'Maior é pior' NOT NULL,
	"warning_threshold" numeric(15, 2) NOT NULL,
	"critical_threshold" numeric(15, 2) NOT NULL,
	"frequency" text DEFAULT 'Mensal' NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"owner_name" text DEFAULT '' NOT NULL,
	"current_value" numeric(15, 2),
	"last_measured_at" timestamp,
	"alerted_level" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "kris_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "risk_reclassifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"risk_id" integer NOT NULL,
	"trigger" text NOT NULL,
	"trigger_detail" text DEFAULT '' NOT NULL,
	"automatic" boolean DEFAULT false NOT NULL,
	"current_likelihood" integer NOT NULL,
	"current_impact" integer NOT NULL,
	"proposed_likelihood" integer,
	"proposed_impact" integer,
	"direction" text DEFAULT '' NOT NULL,
	"justification" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'Por analisar' NOT NULL,
	"required_authority" text DEFAULT '' NOT NULL,
	"proposed_by_id" integer,
	"proposed_by_name" text DEFAULT '' NOT NULL,
	"proposed_at" timestamp,
	"reviewer_id" integer,
	"reviewer_name" text DEFAULT '' NOT NULL,
	"reviewed_at" timestamp,
	"review_notes" text DEFAULT '' NOT NULL,
	"approver_id" integer,
	"approver_name" text DEFAULT '' NOT NULL,
	"decided_at" timestamp,
	"decision_notes" text DEFAULT '' NOT NULL,
	"finding_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "risk_reclassifications_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "vendor_risk_assessments" (
	"id" serial PRIMARY KEY NOT NULL,
	"vendor_id" integer NOT NULL,
	"assessed_at" text NOT NULL,
	"scores_json" jsonb NOT NULL,
	"score" integer NOT NULL,
	"level" text NOT NULL,
	"data_access" text DEFAULT 'Nenhum' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"next_review_at" text NOT NULL,
	"assessor_name" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "control_tests" ADD COLUMN "test_type" text DEFAULT 'Efectividade' NOT NULL;--> statement-breakpoint
ALTER TABLE "control_tests" ADD COLUMN "population" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "control_tests" ADD COLUMN "effectiveness_pct" integer;--> statement-breakpoint
ALTER TABLE "control_tests" ADD COLUMN "compliance_status" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "control_tests" ADD COLUMN "maturity" integer;--> statement-breakpoint
ALTER TABLE "control_tests" ADD COLUMN "follow_up_of_finding_id" integer;--> statement-breakpoint
ALTER TABLE "controls" ADD COLUMN "process" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "controls" ADD COLUMN "criticality" text DEFAULT 'Média' NOT NULL;--> statement-breakpoint
ALTER TABLE "controls" ADD COLUMN "maturity" integer;--> statement-breakpoint
ALTER TABLE "controls" ADD COLUMN "effectiveness_pct" integer;--> statement-breakpoint
ALTER TABLE "controls" ADD COLUMN "compliance_status" text DEFAULT 'Não avaliado' NOT NULL;--> statement-breakpoint
ALTER TABLE "risks" ADD COLUMN "process" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "risks" ADD COLUMN "last_reviewed_at" timestamp;--> statement-breakpoint
ALTER TABLE "dr_plans" ADD CONSTRAINT "dr_plans_ci_id_configuration_items_id_fk" FOREIGN KEY ("ci_id") REFERENCES "public"."configuration_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grc_action_plans" ADD CONSTRAINT "grc_action_plans_finding_id_grc_findings_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."grc_findings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grc_action_plans" ADD CONSTRAINT "grc_action_plans_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grc_action_plans" ADD CONSTRAINT "grc_action_plans_submitted_by_id_users_id_fk" FOREIGN KEY ("submitted_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grc_action_plans" ADD CONSTRAINT "grc_action_plans_validated_by_id_users_id_fk" FOREIGN KEY ("validated_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grc_findings" ADD CONSTRAINT "grc_findings_control_id_controls_id_fk" FOREIGN KEY ("control_id") REFERENCES "public"."controls"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grc_findings" ADD CONSTRAINT "grc_findings_risk_id_risks_id_fk" FOREIGN KEY ("risk_id") REFERENCES "public"."risks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grc_findings" ADD CONSTRAINT "grc_findings_test_id_control_tests_id_fk" FOREIGN KEY ("test_id") REFERENCES "public"."control_tests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grc_findings" ADD CONSTRAINT "grc_findings_closed_by_id_users_id_fk" FOREIGN KEY ("closed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grc_findings" ADD CONSTRAINT "grc_findings_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grc_monitoring_plan" ADD CONSTRAINT "grc_monitoring_plan_control_id_controls_id_fk" FOREIGN KEY ("control_id") REFERENCES "public"."controls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grc_monitoring_plan" ADD CONSTRAINT "grc_monitoring_plan_risk_id_risks_id_fk" FOREIGN KEY ("risk_id") REFERENCES "public"."risks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grc_monitoring_plan" ADD CONSTRAINT "grc_monitoring_plan_test_id_control_tests_id_fk" FOREIGN KEY ("test_id") REFERENCES "public"."control_tests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kri_measurements" ADD CONSTRAINT "kri_measurements_kri_id_kris_id_fk" FOREIGN KEY ("kri_id") REFERENCES "public"."kris"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kris" ADD CONSTRAINT "kris_risk_id_risks_id_fk" FOREIGN KEY ("risk_id") REFERENCES "public"."risks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_reclassifications" ADD CONSTRAINT "risk_reclassifications_risk_id_risks_id_fk" FOREIGN KEY ("risk_id") REFERENCES "public"."risks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_reclassifications" ADD CONSTRAINT "risk_reclassifications_proposed_by_id_users_id_fk" FOREIGN KEY ("proposed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_reclassifications" ADD CONSTRAINT "risk_reclassifications_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_reclassifications" ADD CONSTRAINT "risk_reclassifications_approver_id_users_id_fk" FOREIGN KEY ("approver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_reclassifications" ADD CONSTRAINT "risk_reclassifications_finding_id_grc_findings_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."grc_findings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_risk_assessments" ADD CONSTRAINT "vendor_risk_assessments_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "grc_action_plans_finding_idx" ON "grc_action_plans" USING btree ("finding_id");--> statement-breakpoint
CREATE INDEX "grc_findings_control_idx" ON "grc_findings" USING btree ("control_id");--> statement-breakpoint
CREATE INDEX "grc_findings_risk_idx" ON "grc_findings" USING btree ("risk_id");--> statement-breakpoint
CREATE INDEX "grc_monitoring_plan_year_idx" ON "grc_monitoring_plan" USING btree ("year");--> statement-breakpoint
CREATE INDEX "kri_measurements_kri_idx" ON "kri_measurements" USING btree ("kri_id");--> statement-breakpoint
CREATE INDEX "risk_reclassifications_risk_idx" ON "risk_reclassifications" USING btree ("risk_id");--> statement-breakpoint
CREATE INDEX "vendor_risk_vendor_idx" ON "vendor_risk_assessments" USING btree ("vendor_id");--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_grc_findings START 1;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_grc_action_plans START 1;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_risk_reclassifications START 1;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_grc_monitoring_plan START 1;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_kris START 1;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_dr_plans START 1;
