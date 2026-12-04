-- Indexes for row-scope filters, ticket dossier, notifications and audit timeline
CREATE INDEX IF NOT EXISTS tickets_requester_idx ON tickets (requester_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS tickets_assignee_idx ON tickets (assignee_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS tickets_department_idx ON tickets (department_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS tickets_created_idx ON tickets (created_at DESC) WHERE is_archived = false;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ticket_comments_ticket_idx ON ticket_comments (ticket_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ticket_history_ticket_idx ON ticket_history (ticket_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sla_events_ticket_idx ON sla_events (ticket_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, is_read);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS service_requests_requester_idx ON service_requests (requester_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS service_requests_department_idx ON service_requests (department_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS project_tasks_project_idx ON project_tasks (project_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ci_relationships_source_idx ON ci_relationships (source_ci_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ci_relationships_target_idx ON ci_relationships (target_ci_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS rate_limits_reset_idx ON rate_limits (reset_at);
