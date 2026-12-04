CREATE TABLE "assets" (
	"id" serial PRIMARY KEY NOT NULL,
	"asset_tag" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"brand" text NOT NULL,
	"model" text NOT NULL,
	"serial_number" text NOT NULL,
	"ip_address" text DEFAULT '',
	"mac_address" text DEFAULT '',
	"location" text NOT NULL,
	"department_id" integer,
	"owner_user_id" integer,
	"status" text DEFAULT 'Activo' NOT NULL,
	"acquisition_date" text NOT NULL,
	"acquisition_value" numeric(14, 2) NOT NULL,
	"currency" text DEFAULT 'AOA' NOT NULL,
	"warranty_end" text NOT NULL,
	"vendor_id" integer,
	"lifecycle_stage" text DEFAULT 'Em Produção' NOT NULL,
	"maintenance_history_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"notes" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "assets_asset_tag_unique" UNIQUE("asset_tag")
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor_id" integer,
	"actor_email" text NOT NULL,
	"actor_role" text NOT NULL,
	"operation" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"old_value_json" jsonb,
	"new_value_json" jsonb,
	"origin" text DEFAULT 'Web Console' NOT NULL,
	"result" text DEFAULT 'Sucesso' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "changes" (
	"id" serial PRIMARY KEY NOT NULL,
	"rfc_code" text NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"change_type" text DEFAULT 'Normal' NOT NULL,
	"risk_level" text DEFAULT 'Médio' NOT NULL,
	"impact_analysis" text DEFAULT '' NOT NULL,
	"implementation_plan" text NOT NULL,
	"rollback_plan" text NOT NULL,
	"technical_approval" text DEFAULT 'Pendente' NOT NULL,
	"business_approval" text DEFAULT 'Pendente' NOT NULL,
	"cab_status" text DEFAULT 'Aguarda CAB' NOT NULL,
	"cab_members" text DEFAULT '' NOT NULL,
	"scheduled_start" text NOT NULL,
	"scheduled_end" text NOT NULL,
	"maintenance_window" text NOT NULL,
	"conflict_detected" boolean DEFAULT false NOT NULL,
	"execution_notes" text DEFAULT '',
	"post_validation" text DEFAULT '',
	"status" text DEFAULT 'Submetida' NOT NULL,
	"requester_name" text NOT NULL,
	"service_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "changes_rfc_code_unique" UNIQUE("rfc_code")
);
--> statement-breakpoint
CREATE TABLE "ci_relationships" (
	"id" serial PRIMARY KEY NOT NULL,
	"source_ci_id" integer NOT NULL,
	"target_ci_id" integer NOT NULL,
	"relationship_type" text NOT NULL,
	"impact_weight" text DEFAULT 'Alto' NOT NULL,
	"notes" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "configuration_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"ci_code" text NOT NULL,
	"name" text NOT NULL,
	"ci_type" text NOT NULL,
	"criticality" text DEFAULT 'Crítica' NOT NULL,
	"operational_status" text DEFAULT 'Operacional' NOT NULL,
	"owner_name" text NOT NULL,
	"service_id" integer,
	"asset_id" integer,
	"version" text DEFAULT '1.0',
	"environment" text DEFAULT 'Produção' NOT NULL,
	"attributes_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "configuration_items_ci_code_unique" UNIQUE("ci_code")
);
--> statement-breakpoint
CREATE TABLE "contracts" (
	"id" serial PRIMARY KEY NOT NULL,
	"contract_code" text NOT NULL,
	"vendor_id" integer NOT NULL,
	"title" text NOT NULL,
	"services_covered" text NOT NULL,
	"contract_value" numeric(14, 2) NOT NULL,
	"currency" text DEFAULT 'AOA' NOT NULL,
	"start_date" text NOT NULL,
	"end_date" text NOT NULL,
	"renewal_type" text DEFAULT 'Renovação Anual' NOT NULL,
	"warranty_terms" text DEFAULT '' NOT NULL,
	"contractual_sla" text DEFAULT '99.9%' NOT NULL,
	"status" text DEFAULT 'Vigente' NOT NULL,
	"alert_days_before" integer DEFAULT 45 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "contracts_contract_code_unique" UNIQUE("contract_code")
);
--> statement-breakpoint
CREATE TABLE "departments" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"branch" text DEFAULT 'Sede Luanda' NOT NULL,
	"unit" text DEFAULT 'Corporativo' NOT NULL,
	"cost_center" text NOT NULL,
	"manager_name" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "departments_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "financial_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"ref_code" text NOT NULL,
	"record_type" text NOT NULL,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"department_id" integer,
	"service_id" integer,
	"asset_id" integer,
	"vendor_id" integer,
	"budget_amount" numeric(15, 2) NOT NULL,
	"actual_amount" numeric(15, 2) NOT NULL,
	"currency" text DEFAULT 'AOA' NOT NULL,
	"fiscal_period" text DEFAULT '2026-Q4' NOT NULL,
	"roi_percent" numeric(6, 2) DEFAULT '0',
	"variance_notes" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "financial_records_ref_code_unique" UNIQUE("ref_code")
);
--> statement-breakpoint
CREATE TABLE "incidents" (
	"id" serial PRIMARY KEY NOT NULL,
	"incident_code" text NOT NULL,
	"ticket_id" integer,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"service_id" integer,
	"severity" text DEFAULT 'Alta' NOT NULL,
	"impact_analysis" text DEFAULT '' NOT NULL,
	"is_major" boolean DEFAULT false NOT NULL,
	"war_room_code" text DEFAULT '',
	"commander_name" text NOT NULL,
	"teams_involved" text DEFAULT '' NOT NULL,
	"timeline_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"comm_plan" text DEFAULT '',
	"status" text DEFAULT 'Em Curso' NOT NULL,
	"recovery_plan" text DEFAULT '',
	"known_error" text DEFAULT '',
	"post_incident_report" text DEFAULT '',
	"resolved_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "incidents_incident_code_unique" UNIQUE("incident_code")
);
--> statement-breakpoint
CREATE TABLE "integrations" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"integration_type" text NOT NULL,
	"endpoint_url" text NOT NULL,
	"auth_mode" text DEFAULT 'Bearer Token' NOT NULL,
	"status" text DEFAULT 'Configurado' NOT NULL,
	"config_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_sync_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "integrations_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "it_operations" (
	"id" serial PRIMARY KEY NOT NULL,
	"check_code" text NOT NULL,
	"target_name" text NOT NULL,
	"target_type" text NOT NULL,
	"status" text DEFAULT 'Operacional' NOT NULL,
	"availability_pct" numeric(5, 2) DEFAULT '99.95' NOT NULL,
	"cpu_load" integer DEFAULT 35 NOT NULL,
	"memory_load" integer DEFAULT 52 NOT NULL,
	"latency_ms" integer DEFAULT 18 NOT NULL,
	"capacity_note" text DEFAULT '',
	"maintenance_type" text DEFAULT 'Preventiva',
	"maintenance_window" text DEFAULT 'Domingos 02:00–04:00',
	"last_intervention" text DEFAULT '',
	"alert_message" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "it_operations_check_code_unique" UNIQUE("check_code")
);
--> statement-breakpoint
CREATE TABLE "knowledge_articles" (
	"id" serial PRIMARY KEY NOT NULL,
	"article_code" text NOT NULL,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"tags" text DEFAULT '' NOT NULL,
	"summary" text NOT NULL,
	"content" text NOT NULL,
	"author_name" text NOT NULL,
	"version" text DEFAULT '1.0' NOT NULL,
	"editorial_status" text DEFAULT 'Publicado' NOT NULL,
	"approved_by" text DEFAULT '',
	"review_date" text NOT NULL,
	"access_level" text DEFAULT 'Interno TI & Colaboradores' NOT NULL,
	"helpful_count" integer DEFAULT 0 NOT NULL,
	"not_helpful_count" integer DEFAULT 0 NOT NULL,
	"views_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_articles_article_code_unique" UNIQUE("article_code")
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"channel" text DEFAULT 'In-App' NOT NULL,
	"event_type" text NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"link_module" text DEFAULT 'service-desk',
	"link_entity_id" text DEFAULT '',
	"is_read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "problems" (
	"id" serial PRIMARY KEY NOT NULL,
	"problem_code" text NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"status" text DEFAULT 'Em Análise' NOT NULL,
	"priority" text DEFAULT 'Alta' NOT NULL,
	"category" text NOT NULL,
	"service_id" integer,
	"owner_name" text NOT NULL,
	"linked_incident_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"five_whys_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"ishikawa_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"root_cause" text DEFAULT '',
	"known_error_code" text DEFAULT '',
	"workaround" text DEFAULT '',
	"remediation_plan" text DEFAULT '',
	"effectiveness_rating" text DEFAULT 'Pendente',
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "problems_problem_code_unique" UNIQUE("problem_code")
);
--> statement-breakpoint
CREATE TABLE "project_tasks" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer NOT NULL,
	"parent_task_id" integer,
	"title" text NOT NULL,
	"assignee_name" text NOT NULL,
	"status" text DEFAULT 'Por Fazer' NOT NULL,
	"priority" text DEFAULT 'Média' NOT NULL,
	"start_date" text NOT NULL,
	"due_date" text NOT NULL,
	"progress_pct" integer DEFAULT 0 NOT NULL,
	"is_milestone" boolean DEFAULT false NOT NULL,
	"depends_on_task_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_code" text NOT NULL,
	"name" text NOT NULL,
	"objective" text NOT NULL,
	"manager_name" text NOT NULL,
	"team_name" text NOT NULL,
	"status" text DEFAULT 'Em Curso' NOT NULL,
	"start_date" text NOT NULL,
	"end_date" text NOT NULL,
	"progress_pct" integer DEFAULT 0 NOT NULL,
	"budget" numeric(15, 2) DEFAULT '0' NOT NULL,
	"currency" text DEFAULT 'AOA' NOT NULL,
	"linked_refs" text DEFAULT '',
	"risks_summary" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "projects_project_code_unique" UNIQUE("project_code")
);
--> statement-breakpoint
CREATE TABLE "risks" (
	"id" serial PRIMARY KEY NOT NULL,
	"risk_code" text NOT NULL,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"framework" text DEFAULT 'ISO 27001 / COBIT 2019' NOT NULL,
	"likelihood" integer DEFAULT 3 NOT NULL,
	"impact" integer DEFAULT 4 NOT NULL,
	"exposure_score" integer DEFAULT 12 NOT NULL,
	"exposure_level" text DEFAULT 'Alto' NOT NULL,
	"owner_name" text NOT NULL,
	"status" text DEFAULT 'Em Mitigação' NOT NULL,
	"control_description" text NOT NULL,
	"evidence_ref" text DEFAULT '',
	"mitigation_plan" text NOT NULL,
	"effectiveness" text DEFAULT 'Parcial' NOT NULL,
	"audit_finding" text DEFAULT '',
	"action_plan" text DEFAULT '',
	"due_date" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "risks_risk_code_unique" UNIQUE("risk_code")
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"is_system" boolean DEFAULT true NOT NULL,
	"data_scope" text DEFAULT 'all' NOT NULL,
	"permissions_json" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "roles_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "service_catalog" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"owner_name" text NOT NULL,
	"department_id" integer,
	"criticality" text DEFAULT 'Alta' NOT NULL,
	"availability_hours" text DEFAULT '24x7' NOT NULL,
	"sla_policy_id" integer,
	"requirements" text DEFAULT '' NOT NULL,
	"approval_required" boolean DEFAULT false NOT NULL,
	"dependencies_text" text DEFAULT '' NOT NULL,
	"publication_status" text DEFAULT 'Publicado' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "service_catalog_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "service_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_code" text NOT NULL,
	"catalog_item_id" integer,
	"ticket_id" integer,
	"requester_id" integer,
	"requester_name" text NOT NULL,
	"department_id" integer,
	"request_type" text NOT NULL,
	"form_data_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"approval_status" text DEFAULT 'Pendente' NOT NULL,
	"approver_name" text DEFAULT '',
	"fulfillment_status" text DEFAULT 'Em Fila' NOT NULL,
	"workflow_stage" text DEFAULT 'Aprovação do Responsável' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "service_requests_request_code_unique" UNIQUE("request_code")
);
--> statement-breakpoint
CREATE TABLE "sla_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"ticket_id" integer NOT NULL,
	"policy_id" integer,
	"event_type" text NOT NULL,
	"target_at" timestamp,
	"triggered_at" timestamp DEFAULT now() NOT NULL,
	"paused_minutes" integer DEFAULT 0 NOT NULL,
	"breached" boolean DEFAULT false NOT NULL,
	"notes" text DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE "sla_policies" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"priority" text NOT NULL,
	"category" text DEFAULT 'Geral' NOT NULL,
	"department_id" integer,
	"request_type" text DEFAULT 'Todos' NOT NULL,
	"first_response_minutes" integer NOT NULL,
	"resolution_minutes" integer NOT NULL,
	"business_hours_only" boolean DEFAULT true NOT NULL,
	"calendar_name" text DEFAULT 'Horário Corporativo (08:00–17:30 WAT)' NOT NULL,
	"holidays_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"escalation_percent" integer DEFAULT 75 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "system_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"setting_key" text NOT NULL,
	"category" text NOT NULL,
	"setting_value_json" jsonb NOT NULL,
	"updated_by" text DEFAULT 'Sistema' NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "system_settings_setting_key_unique" UNIQUE("setting_key")
);
--> statement-breakpoint
CREATE TABLE "teams" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"department_id" integer,
	"support_level" text DEFAULT 'N1' NOT NULL,
	"lead_name" text NOT NULL,
	"queue_name" text DEFAULT 'Geral' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "teams_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "ticket_comments" (
	"id" serial PRIMARY KEY NOT NULL,
	"ticket_id" integer NOT NULL,
	"author_id" integer,
	"author_name" text NOT NULL,
	"body" text NOT NULL,
	"is_internal" boolean DEFAULT false NOT NULL,
	"attachment_name" text,
	"attachment_size" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ticket_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"ticket_id" integer NOT NULL,
	"actor_id" integer,
	"actor_name" text NOT NULL,
	"field" text NOT NULL,
	"old_value" text DEFAULT '',
	"new_value" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tickets" (
	"id" serial PRIMARY KEY NOT NULL,
	"ticket_number" text NOT NULL,
	"type" text DEFAULT 'Incidente' NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"requester_id" integer,
	"requester_name" text NOT NULL,
	"department_id" integer,
	"category" text NOT NULL,
	"subcategory" text DEFAULT 'Geral' NOT NULL,
	"service_id" integer,
	"asset_id" integer,
	"impact" text DEFAULT 'Médio' NOT NULL,
	"urgency" text DEFAULT 'Média' NOT NULL,
	"priority" text DEFAULT 'Média' NOT NULL,
	"status" text DEFAULT 'Novo' NOT NULL,
	"assignee_id" integer,
	"assignee_name" text DEFAULT '',
	"team_id" integer,
	"support_group" text DEFAULT 'Service Desk N1' NOT NULL,
	"sla_policy_id" integer,
	"response_due_at" timestamp,
	"resolution_due_at" timestamp,
	"first_responded_at" timestamp,
	"resolved_at" timestamp,
	"closed_at" timestamp,
	"sla_paused" boolean DEFAULT false NOT NULL,
	"root_cause" text DEFAULT '',
	"resolution_summary" text DEFAULT '',
	"satisfaction_score" integer,
	"approval_status" text DEFAULT 'Não Requerida',
	"related_ticket_id" integer,
	"duplicate_of_id" integer,
	"is_archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "tickets_ticket_number_unique" UNIQUE("ticket_number")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"full_name" text NOT NULL,
	"role_id" integer NOT NULL,
	"department_id" integer,
	"team_id" integer,
	"job_title" text DEFAULT 'Colaborador' NOT NULL,
	"phone" text DEFAULT '',
	"avatar_url" text DEFAULT '',
	"password_hash" text,
	"mfa_enabled" boolean DEFAULT false NOT NULL,
	"mfa_secret" text,
	"status" text DEFAULT 'Activo' NOT NULL,
	"failed_login_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp,
	"last_login_at" timestamp,
	"token_version" integer DEFAULT 0 NOT NULL,
	"notification_prefs_json" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid"),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "vendors" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"tax_id" text NOT NULL,
	"category" text NOT NULL,
	"contact_name" text NOT NULL,
	"contact_email" text NOT NULL,
	"contact_phone" text NOT NULL,
	"performance_score" integer DEFAULT 90 NOT NULL,
	"status" text DEFAULT 'Activo' NOT NULL,
	"notes" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "vendors_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "workflow_executions" (
	"id" serial PRIMARY KEY NOT NULL,
	"workflow_id" integer NOT NULL,
	"entity_type" text NOT NULL,
	"entity_ref" text NOT NULL,
	"condition_matched" boolean DEFAULT true NOT NULL,
	"action_taken" text NOT NULL,
	"result_status" text DEFAULT 'Executado' NOT NULL,
	"details" text DEFAULT '',
	"executed_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workflows" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"trigger_entity" text NOT NULL,
	"condition_expr" text NOT NULL,
	"action_expr" text NOT NULL,
	"description" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"execution_count" integer DEFAULT 0 NOT NULL,
	"last_executed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "workflows_code_unique" UNIQUE("code")
);
--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "changes" ADD CONSTRAINT "changes_service_id_service_catalog_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service_catalog"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ci_relationships" ADD CONSTRAINT "ci_relationships_source_ci_id_configuration_items_id_fk" FOREIGN KEY ("source_ci_id") REFERENCES "public"."configuration_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ci_relationships" ADD CONSTRAINT "ci_relationships_target_ci_id_configuration_items_id_fk" FOREIGN KEY ("target_ci_id") REFERENCES "public"."configuration_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "configuration_items" ADD CONSTRAINT "configuration_items_service_id_service_catalog_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service_catalog"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "configuration_items" ADD CONSTRAINT "configuration_items_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_records" ADD CONSTRAINT "financial_records_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_records" ADD CONSTRAINT "financial_records_service_id_service_catalog_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service_catalog"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_records" ADD CONSTRAINT "financial_records_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_records" ADD CONSTRAINT "financial_records_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_service_id_service_catalog_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service_catalog"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "problems" ADD CONSTRAINT "problems_service_id_service_catalog_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service_catalog"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_tasks" ADD CONSTRAINT "project_tasks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_catalog" ADD CONSTRAINT "service_catalog_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_catalog" ADD CONSTRAINT "service_catalog_sla_policy_id_sla_policies_id_fk" FOREIGN KEY ("sla_policy_id") REFERENCES "public"."sla_policies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_catalog_item_id_service_catalog_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."service_catalog"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_requester_id_users_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sla_events" ADD CONSTRAINT "sla_events_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sla_events" ADD CONSTRAINT "sla_events_policy_id_sla_policies_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."sla_policies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sla_policies" ADD CONSTRAINT "sla_policies_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_comments" ADD CONSTRAINT "ticket_comments_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_comments" ADD CONSTRAINT "ticket_comments_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_history" ADD CONSTRAINT "ticket_history_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_history" ADD CONSTRAINT "ticket_history_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_requester_id_users_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_service_id_service_catalog_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service_catalog"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_sla_policy_id_sla_policies_id_fk" FOREIGN KEY ("sla_policy_id") REFERENCES "public"."sla_policies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_executions" ADD CONSTRAINT "workflow_executions_workflow_id_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflows"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_entity_idx" ON "audit_logs" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "tickets_status_idx" ON "tickets" USING btree ("status");--> statement-breakpoint
CREATE INDEX "tickets_priority_idx" ON "tickets" USING btree ("priority");--> statement-breakpoint
CREATE INDEX "users_email_idx" ON "users" USING btree ("email");