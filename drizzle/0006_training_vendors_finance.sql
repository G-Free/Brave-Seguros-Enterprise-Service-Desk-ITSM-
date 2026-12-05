CREATE TABLE "training_participants" (
	"id" serial PRIMARY KEY NOT NULL,
	"training_id" integer NOT NULL,
	"user_id" integer,
	"participant_name" text NOT NULL,
	"attendance" text DEFAULT 'Inscrito' NOT NULL,
	"score" numeric(5, 1),
	"certificate_code" text DEFAULT '' NOT NULL,
	"certificate_expiry" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trainings" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"area" text DEFAULT 'Infra-estrutura' NOT NULL,
	"objective" text DEFAULT '' NOT NULL,
	"provider" text DEFAULT '' NOT NULL,
	"vendor_id" integer,
	"department_id" integer,
	"modality" text DEFAULT 'Presencial' NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"start_date" text DEFAULT '' NOT NULL,
	"end_date" text DEFAULT '' NOT NULL,
	"hours" numeric(7, 1) DEFAULT '0' NOT NULL,
	"cost" numeric(15, 2) DEFAULT '0' NOT NULL,
	"currency" text DEFAULT 'AOA' NOT NULL,
	"capacity" integer DEFAULT 0 NOT NULL,
	"certification" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'Planeada' NOT NULL,
	"created_by_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "trainings_code_unique" UNIQUE("code")
);
--> statement-breakpoint
ALTER TABLE "financial_records" ADD COLUMN "contract_id" integer;--> statement-breakpoint
ALTER TABLE "financial_records" ADD COLUMN "status" text DEFAULT 'Aprovado' NOT NULL;--> statement-breakpoint
ALTER TABLE "financial_records" ADD COLUMN "invoice_ref" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "financial_records" ADD COLUMN "created_by_id" integer;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "website" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "address" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "proposal_subject" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "proposal_date" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "proposal_value" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "proposal_currency" text DEFAULT 'AOA' NOT NULL;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "training_participants" ADD CONSTRAINT "training_participants_training_id_trainings_id_fk" FOREIGN KEY ("training_id") REFERENCES "public"."trainings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_participants" ADD CONSTRAINT "training_participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainings" ADD CONSTRAINT "trainings_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainings" ADD CONSTRAINT "trainings_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainings" ADD CONSTRAINT "trainings_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "training_participants_training_idx" ON "training_participants" USING btree ("training_id");--> statement-breakpoint
CREATE INDEX "training_participants_user_idx" ON "training_participants" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "financial_records" ADD CONSTRAINT "financial_records_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contracts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_records" ADD CONSTRAINT "financial_records_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_trainings START 1;
