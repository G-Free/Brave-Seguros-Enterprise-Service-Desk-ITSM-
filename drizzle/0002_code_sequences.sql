-- Concurrency-safe record numbering (replaces count()+1)
CREATE SEQUENCE IF NOT EXISTS code_seq_workflows START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_assets START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_configuration_items START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_incidents START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_problems START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_changes START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_it_operations START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_vendors START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_contracts START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_financial_records START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_risks START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_projects START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_service_requests START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_tickets START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_knowledge_articles START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS code_seq_service_catalog START 1;
--> statement-breakpoint
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['workflows', 'assets', 'configuration_items', 'incidents', 'problems', 'changes', 'it_operations', 'vendors', 'contracts', 'financial_records', 'risks', 'projects', 'service_requests', 'tickets', 'knowledge_articles', 'service_catalog'] LOOP
    EXECUTE format('SELECT setval(%L, GREATEST((SELECT count(*) FROM %I), 1), (SELECT count(*) FROM %I) > 0)', 'code_seq_' || t, t, t);
  END LOOP;
END $$;
