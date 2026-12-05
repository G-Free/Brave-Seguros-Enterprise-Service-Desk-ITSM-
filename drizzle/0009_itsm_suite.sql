CREATE TABLE "budgets" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"fiscal_year" integer NOT NULL,
	"name" text NOT NULL,
	"record_type" text DEFAULT 'OPEX' NOT NULL,
	"category" text DEFAULT 'Infra-estrutura' NOT NULL,
	"department_id" integer,
	"service_id" integer,
	"planned_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"currency" text DEFAULT 'AOA' NOT NULL,
	"owner_name" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'Proposto' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_by_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "budgets_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "compliance_obligations" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"source" text DEFAULT 'Regulador' NOT NULL,
	"regulator" text DEFAULT '' NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"owner_name" text DEFAULT '' NOT NULL,
	"frequency" text DEFAULT 'Anual' NOT NULL,
	"next_due_date" text DEFAULT '' NOT NULL,
	"last_completed_at" text DEFAULT '' NOT NULL,
	"evidence_ref" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'Em curso' NOT NULL,
	"control_ids_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"alerted_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "compliance_obligations_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "control_tests" (
	"id" serial PRIMARY KEY NOT NULL,
	"control_id" integer NOT NULL,
	"test_date" text NOT NULL,
	"tester_id" integer,
	"tester_name" text NOT NULL,
	"method" text DEFAULT 'Inspecção' NOT NULL,
	"sample_size" integer DEFAULT 0 NOT NULL,
	"exceptions" integer DEFAULT 0 NOT NULL,
	"result" text NOT NULL,
	"findings" text DEFAULT '' NOT NULL,
	"evidence_ref" text DEFAULT '' NOT NULL,
	"action_plan" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "controls" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"framework" text DEFAULT 'ISO 27001' NOT NULL,
	"domain" text DEFAULT 'Controlo de acessos' NOT NULL,
	"control_type" text DEFAULT 'Preventivo' NOT NULL,
	"nature" text DEFAULT 'Manual' NOT NULL,
	"frequency" text DEFAULT 'Trimestral' NOT NULL,
	"owner_name" text DEFAULT '' NOT NULL,
	"design_effectiveness" text DEFAULT 'Não avaliado' NOT NULL,
	"operating_effectiveness" text DEFAULT 'Não avaliado' NOT NULL,
	"last_tested_at" text DEFAULT '' NOT NULL,
	"next_test_due" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'Activo' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "controls_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "event_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"match_source" text DEFAULT '' NOT NULL,
	"match_severity" text DEFAULT '' NOT NULL,
	"match_text" text DEFAULT '' NOT NULL,
	"action" text DEFAULT 'Criar incidente' NOT NULL,
	"category" text DEFAULT 'Infra-estrutura' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "investment_cases" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"department_id" integer,
	"service_id" integer,
	"project_id" integer,
	"capex" numeric(15, 2) DEFAULT '0' NOT NULL,
	"annual_opex" numeric(15, 2) DEFAULT '0' NOT NULL,
	"annual_benefit" numeric(15, 2) DEFAULT '0' NOT NULL,
	"years" integer DEFAULT 3 NOT NULL,
	"discount_rate" numeric(6, 2) DEFAULT '15' NOT NULL,
	"currency" text DEFAULT 'AOA' NOT NULL,
	"status" text DEFAULT 'Em análise' NOT NULL,
	"owner_name" text DEFAULT '' NOT NULL,
	"created_by_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "investment_cases_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "license_assignments" (
	"id" serial PRIMARY KEY NOT NULL,
	"license_id" integer NOT NULL,
	"asset_id" integer,
	"user_id" integer,
	"assigned_by_id" integer,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monitoring_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"source" text DEFAULT 'Manual' NOT NULL,
	"node_name" text NOT NULL,
	"ci_id" integer,
	"it_operation_id" integer,
	"severity" text DEFAULT 'Aviso' NOT NULL,
	"message" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"occurrences" integer DEFAULT 1 NOT NULL,
	"first_seen_at" timestamp DEFAULT now() NOT NULL,
	"last_seen_at" timestamp DEFAULT now() NOT NULL,
	"status" text DEFAULT 'Aberto' NOT NULL,
	"rule_id" integer,
	"ticket_id" integer,
	"incident_id" integer,
	"acknowledged_by_id" integer,
	"acknowledged_at" timestamp,
	"resolved_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "monitoring_events_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "project_costs" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer NOT NULL,
	"description" text NOT NULL,
	"category" text DEFAULT 'Serviços' NOT NULL,
	"planned_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"actual_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"cost_date" text DEFAULT '' NOT NULL,
	"vendor_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_risks" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer NOT NULL,
	"title" text NOT NULL,
	"probability" integer DEFAULT 3 NOT NULL,
	"impact" integer DEFAULT 3 NOT NULL,
	"mitigation" text DEFAULT '' NOT NULL,
	"owner_name" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'Aberto' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"justification" text DEFAULT '' NOT NULL,
	"vendor_id" integer,
	"budget_id" integer,
	"department_id" integer,
	"service_id" integer,
	"project_id" integer,
	"lines_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"total_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"currency" text DEFAULT 'AOA' NOT NULL,
	"record_type" text DEFAULT 'CAPEX' NOT NULL,
	"status" text DEFAULT 'Rascunho' NOT NULL,
	"requested_by_id" integer,
	"requested_by_name" text DEFAULT '' NOT NULL,
	"approved_by_id" integer,
	"approved_at" timestamp,
	"decision_note" text DEFAULT '' NOT NULL,
	"expected_date" text DEFAULT '' NOT NULL,
	"ordered_at" timestamp,
	"received_at" timestamp,
	"invoice_ref" text DEFAULT '' NOT NULL,
	"financial_record_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_orders_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "request_tasks" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" integer NOT NULL,
	"seq" integer DEFAULT 1 NOT NULL,
	"title" text NOT NULL,
	"team_id" integer,
	"assignee_id" integer,
	"assignee_name" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'Pendente' NOT NULL,
	"depends_on_previous" boolean DEFAULT true NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"completed_at" timestamp,
	"completed_by_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "risk_controls" (
	"id" serial PRIMARY KEY NOT NULL,
	"risk_id" integer NOT NULL,
	"control_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "software_licenses" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"publisher" text DEFAULT '' NOT NULL,
	"vendor_id" integer,
	"contract_id" integer,
	"license_type" text DEFAULT 'Por utilizador' NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"unit_cost" numeric(15, 2) DEFAULT '0' NOT NULL,
	"annual_cost" numeric(15, 2) DEFAULT '0' NOT NULL,
	"currency" text DEFAULT 'AOA' NOT NULL,
	"start_date" text DEFAULT '' NOT NULL,
	"end_date" text DEFAULT '' NOT NULL,
	"renewal_alert_days" integer DEFAULT 60 NOT NULL,
	"usage_rights" text DEFAULT '' NOT NULL,
	"key_reference" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'Activa' NOT NULL,
	"service_id" integer,
	"department_id" integer,
	"alerted_at" timestamp,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "software_licenses_code_unique" UNIQUE("code")
);
--> statement-breakpoint
ALTER TABLE "changes" ADD COLUMN "test_plan" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "changes" ADD COLUMN "test_results" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "changes" ADD COLUMN "test_status" text DEFAULT 'Por testar' NOT NULL;--> statement-breakpoint
ALTER TABLE "changes" ADD COLUMN "implementation_outcome" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "changes" ADD COLUMN "rollback_executed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "changes" ADD COLUMN "rollback_notes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "changes" ADD COLUMN "closed_at" timestamp;--> statement-breakpoint
ALTER TABLE "project_tasks" ADD COLUMN "description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "project_tasks" ADD COLUMN "completed_at" timestamp;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "sponsor_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "risks" ADD COLUMN "residual_likelihood" integer;--> statement-breakpoint
ALTER TABLE "risks" ADD COLUMN "residual_impact" integer;--> statement-breakpoint
ALTER TABLE "risks" ADD COLUMN "treatment" text DEFAULT 'Mitigar' NOT NULL;--> statement-breakpoint
ALTER TABLE "service_catalog" ADD COLUMN "fulfillment_tasks_json" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "service_catalog" ADD COLUMN "estimated_cost" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "estimated_cost" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "cost_center" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "cost_approval_status" text DEFAULT 'Não requerida' NOT NULL;--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "cost_approver_id" integer;--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "cost_approved_at" timestamp;--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN "cost_approval_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "problem_id" integer;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "sla_warned_at" timestamp;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "sla_breached_at" timestamp;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_service_id_service_catalog_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service_catalog"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "control_tests" ADD CONSTRAINT "control_tests_control_id_controls_id_fk" FOREIGN KEY ("control_id") REFERENCES "public"."controls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "control_tests" ADD CONSTRAINT "control_tests_tester_id_users_id_fk" FOREIGN KEY ("tester_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investment_cases" ADD CONSTRAINT "investment_cases_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investment_cases" ADD CONSTRAINT "investment_cases_service_id_service_catalog_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service_catalog"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investment_cases" ADD CONSTRAINT "investment_cases_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investment_cases" ADD CONSTRAINT "investment_cases_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license_assignments" ADD CONSTRAINT "license_assignments_license_id_software_licenses_id_fk" FOREIGN KEY ("license_id") REFERENCES "public"."software_licenses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license_assignments" ADD CONSTRAINT "license_assignments_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license_assignments" ADD CONSTRAINT "license_assignments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license_assignments" ADD CONSTRAINT "license_assignments_assigned_by_id_users_id_fk" FOREIGN KEY ("assigned_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitoring_events" ADD CONSTRAINT "monitoring_events_ci_id_configuration_items_id_fk" FOREIGN KEY ("ci_id") REFERENCES "public"."configuration_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitoring_events" ADD CONSTRAINT "monitoring_events_it_operation_id_it_operations_id_fk" FOREIGN KEY ("it_operation_id") REFERENCES "public"."it_operations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitoring_events" ADD CONSTRAINT "monitoring_events_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitoring_events" ADD CONSTRAINT "monitoring_events_incident_id_incidents_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."incidents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitoring_events" ADD CONSTRAINT "monitoring_events_acknowledged_by_id_users_id_fk" FOREIGN KEY ("acknowledged_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_costs" ADD CONSTRAINT "project_costs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_costs" ADD CONSTRAINT "project_costs_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_risks" ADD CONSTRAINT "project_risks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_budget_id_budgets_id_fk" FOREIGN KEY ("budget_id") REFERENCES "public"."budgets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_service_id_service_catalog_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service_catalog"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_requested_by_id_users_id_fk" FOREIGN KEY ("requested_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_approved_by_id_users_id_fk" FOREIGN KEY ("approved_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_financial_record_id_financial_records_id_fk" FOREIGN KEY ("financial_record_id") REFERENCES "public"."financial_records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_tasks" ADD CONSTRAINT "request_tasks_request_id_service_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."service_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_tasks" ADD CONSTRAINT "request_tasks_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_tasks" ADD CONSTRAINT "request_tasks_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_tasks" ADD CONSTRAINT "request_tasks_completed_by_id_users_id_fk" FOREIGN KEY ("completed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_controls" ADD CONSTRAINT "risk_controls_risk_id_risks_id_fk" FOREIGN KEY ("risk_id") REFERENCES "public"."risks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_controls" ADD CONSTRAINT "risk_controls_control_id_controls_id_fk" FOREIGN KEY ("control_id") REFERENCES "public"."controls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "software_licenses" ADD CONSTRAINT "software_licenses_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "software_licenses" ADD CONSTRAINT "software_licenses_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contracts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "software_licenses" ADD CONSTRAINT "software_licenses_service_id_service_catalog_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service_catalog"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "software_licenses" ADD CONSTRAINT "software_licenses_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "control_tests_control_idx" ON "control_tests" USING btree ("control_id");--> statement-breakpoint
CREATE INDEX "license_assignments_license_idx" ON "license_assignments" USING btree ("license_id");--> statement-breakpoint
CREATE INDEX "monitoring_events_dedupe_idx" ON "monitoring_events" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX "monitoring_events_status_idx" ON "monitoring_events" USING btree ("status");--> statement-breakpoint
CREATE INDEX "project_costs_project_idx" ON "project_costs" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "project_risks_project_idx" ON "project_risks" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "request_tasks_request_idx" ON "request_tasks" USING btree ("request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "risk_controls_pair_idx" ON "risk_controls" USING btree ("risk_id","control_id");--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_cost_approver_id_users_id_fk" FOREIGN KEY ("cost_approver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_software_licenses;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_budgets;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_purchase_orders;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_investment_cases;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_controls;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_compliance_obligations;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_monitoring_events;
