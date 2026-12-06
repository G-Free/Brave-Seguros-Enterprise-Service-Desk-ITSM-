CREATE TABLE "installed_software" (
	"id" serial PRIMARY KEY NOT NULL,
	"asset_id" integer NOT NULL,
	"catalog_id" integer NOT NULL,
	"name" text NOT NULL,
	"version" text DEFAULT '' NOT NULL,
	"publisher" text DEFAULT '' NOT NULL,
	"install_date" text DEFAULT '' NOT NULL,
	"source" text DEFAULT 'Agente' NOT NULL,
	"first_seen_at" timestamp DEFAULT now() NOT NULL,
	"last_seen_at" timestamp DEFAULT now() NOT NULL,
	"removed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "software_catalog" (
	"id" serial PRIMARY KEY NOT NULL,
	"normalized_key" text NOT NULL,
	"name" text NOT NULL,
	"publisher" text DEFAULT '' NOT NULL,
	"category" text DEFAULT 'Por classificar' NOT NULL,
	"status" text DEFAULT 'Por avaliar' NOT NULL,
	"license_id" integer,
	"notes" text DEFAULT '' NOT NULL,
	"reviewed_by_id" integer,
	"reviewed_at" timestamp,
	"first_seen_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "hostname" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "os_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "os_version" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "last_logged_user" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "last_inventory_at" timestamp;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "inventory_source" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "inventory_agent_version" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "installed_software" ADD CONSTRAINT "installed_software_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installed_software" ADD CONSTRAINT "installed_software_catalog_id_software_catalog_id_fk" FOREIGN KEY ("catalog_id") REFERENCES "public"."software_catalog"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "software_catalog" ADD CONSTRAINT "software_catalog_license_id_software_licenses_id_fk" FOREIGN KEY ("license_id") REFERENCES "public"."software_licenses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "software_catalog" ADD CONSTRAINT "software_catalog_reviewed_by_id_users_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "installed_software_asset_idx" ON "installed_software" USING btree ("asset_id");--> statement-breakpoint
CREATE INDEX "installed_software_catalog_idx" ON "installed_software" USING btree ("catalog_id");--> statement-breakpoint
CREATE UNIQUE INDEX "installed_software_unique_idx" ON "installed_software" USING btree ("asset_id","catalog_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "software_catalog_key_idx" ON "software_catalog" USING btree ("normalized_key");