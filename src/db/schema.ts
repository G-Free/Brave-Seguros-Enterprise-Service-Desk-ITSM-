/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { relations } from 'drizzle-orm';
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Organizational Units & Departments
export const departments = pgTable('departments', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  branch: text('branch').notNull().default('Sede Luanda'),
  unit: text('unit').notNull().default('Corporativo'),
  costCenter: text('cost_center').notNull(),
  managerName: text('manager_name').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 2. Support Teams
export const teams = pgTable('teams', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  departmentId: integer('department_id').references(() => departments.id),
  supportLevel: text('support_level').notNull().default('N1'),
  leadName: text('lead_name').notNull(),
  queueName: text('queue_name').notNull().default('Geral'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 3. RBAC Roles & Granular Permissions
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  isSystem: boolean('is_system').notNull().default(true),
  dataScope: text('data_scope').notNull().default('all'), // all | department | team | own
  permissionsJson: jsonb('permissions_json').$type<Record<string, string[]>>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 4. Users (linked to Firebase UID and corporate credentials/MFA)
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    roleId: integer('role_id').references(() => roles.id).notNull(),
    departmentId: integer('department_id').references(() => departments.id),
    teamId: integer('team_id').references(() => teams.id),
    jobTitle: text('job_title').notNull().default('Colaborador'),
    phone: text('phone').default(''),
    avatarUrl: text('avatar_url').default(''),
    passwordHash: text('password_hash'),
    mfaEnabled: boolean('mfa_enabled').notNull().default(false),
    mfaSecret: text('mfa_secret'),
    status: text('status').notNull().default('Activo'), // Activo | Bloqueado | Desactivado
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until'),
    lastLoginAt: timestamp('last_login_at'),
    tokenVersion: integer('token_version').notNull().default(0),
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    notificationPrefsJson: jsonb('notification_prefs_json').$type<{
      inApp: boolean;
      email: boolean;
      teams: boolean;
      slaAlerts: boolean;
      approvals: boolean;
    }>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('users_email_idx').on(t.email)]
);

// 5. SLA Policies (Module 06)
export const slaPolicies = pgTable('sla_policies', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  priority: text('priority').notNull(), // Crítica | Alta | Média | Baixa
  category: text('category').notNull().default('Geral'),
  departmentId: integer('department_id').references(() => departments.id),
  requestType: text('request_type').notNull().default('Todos'),
  firstResponseMinutes: integer('first_response_minutes').notNull(),
  resolutionMinutes: integer('resolution_minutes').notNull(),
  businessHoursOnly: boolean('business_hours_only').notNull().default(true),
  calendarName: text('calendar_name').notNull().default('Horário Corporativo (08:00–17:30 WAT)'),
  holidaysJson: jsonb('holidays_json').$type<string[]>().notNull().default([]),
  escalationPercent: integer('escalation_percent').notNull().default(75),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 6. Service Catalog (Module 10)
export const serviceCatalog = pgTable('service_catalog', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  description: text('description').notNull(),
  ownerName: text('owner_name').notNull(),
  departmentId: integer('department_id').references(() => departments.id),
  criticality: text('criticality').notNull().default('Alta'),
  availabilityHours: text('availability_hours').notNull().default('24x7'),
  slaPolicyId: integer('sla_policy_id').references(() => slaPolicies.id),
  requirements: text('requirements').notNull().default(''),
  approvalRequired: boolean('approval_required').notNull().default(false),
  dependenciesText: text('dependencies_text').notNull().default(''),
  publicationStatus: text('publication_status').notNull().default('Publicado'), // Publicado | Rascunho | Arquivado
  fulfillmentTasksJson: jsonb('fulfillment_tasks_json').$type<string[]>().notNull().default([]),
  // Request offerings of the service (what employees can ask for), e.g. "Recuperação de acessos / MFA".
  requestOfferingsJson: jsonb('request_offerings_json').$type<string[]>().notNull().default([]),
  estimatedCost: numeric('estimated_cost', { precision: 15, scale: 2 }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 7. Vendors (Module 13)
export const vendors = pgTable('vendors', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  taxId: text('tax_id').notNull(),
  category: text('category').notNull(),
  contactName: text('contact_name').notNull(),
  contactEmail: text('contact_email').notNull(),
  contactPhone: text('contact_phone').notNull(),
  performanceScore: integer('performance_score').notNull().default(90),
  // Activo | Proposta recebida | Em avaliação | Não seleccionado | Inactivo
  status: text('status').notNull().default('Activo'),
  notes: text('notes').default(''),
  website: text('website').notNull().default(''),
  address: text('address').notNull().default(''),
  proposalSubject: text('proposal_subject').notNull().default(''),
  proposalDate: text('proposal_date').notNull().default(''),
  proposalValue: numeric('proposal_value', { precision: 15, scale: 2 }),
  proposalCurrency: text('proposal_currency').notNull().default('AOA'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 8. Contracts (Module 13)
export const contracts = pgTable('contracts', {
  id: serial('id').primaryKey(),
  contractCode: text('contract_code').notNull().unique(),
  vendorId: integer('vendor_id').references(() => vendors.id).notNull(),
  title: text('title').notNull(),
  servicesCovered: text('services_covered').notNull(),
  contractValue: numeric('contract_value', { precision: 14, scale: 2 }).notNull(),
  currency: text('currency').notNull().default('AOA'),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  renewalType: text('renewal_type').notNull().default('Renovação Anual'),
  warrantyTerms: text('warranty_terms').notNull().default(''),
  contractualSla: text('contractual_sla').notNull().default('99.9%'),
  status: text('status').notNull().default('Vigente'), // Vigente | A Vencer | Em Renovação | Expirado
  alertDaysBefore: integer('alert_days_before').notNull().default(45),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 9. Assets (Module 07)
export const assets = pgTable('assets', {
  id: serial('id').primaryKey(),
  assetTag: text('asset_tag').notNull().unique(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  brand: text('brand').notNull(),
  model: text('model').notNull(),
  serialNumber: text('serial_number').notNull(),
  ipAddress: text('ip_address').default(''),
  macAddress: text('mac_address').default(''),
  location: text('location').notNull(),
  departmentId: integer('department_id').references(() => departments.id),
  ownerUserId: integer('owner_user_id').references(() => users.id),
  status: text('status').notNull().default('Activo'), // Activo | Em Manutenção | Em Stock | Abatido
  acquisitionDate: text('acquisition_date').notNull(),
  acquisitionValue: numeric('acquisition_value', { precision: 14, scale: 2 }).notNull(),
  currency: text('currency').notNull().default('AOA'),
  warrantyEnd: text('warranty_end').notNull(),
  vendorId: integer('vendor_id').references(() => vendors.id),
  lifecycleStage: text('lifecycle_stage').notNull().default('Em Produção'),
  maintenanceHistoryJson: jsonb('maintenance_history_json')
    .$type<Array<{ date: string; description: string; technician: string }>>()
    .notNull()
    .default([]),
  notes: text('notes').default(''),
  // Software inventory (PowerShell agent / file import)
  hostname: text('hostname').notNull().default(''),
  osName: text('os_name').notNull().default(''),
  osVersion: text('os_version').notNull().default(''),
  lastLoggedUser: text('last_logged_user').notNull().default(''),
  lastInventoryAt: timestamp('last_inventory_at'),
  inventorySource: text('inventory_source').notNull().default(''), // Agente | Importação
  inventoryAgentVersion: text('inventory_agent_version').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 10. Configuration Items - CMDB (Module 08)
export const configurationItems = pgTable('configuration_items', {
  id: serial('id').primaryKey(),
  ciCode: text('ci_code').notNull().unique(),
  name: text('name').notNull(),
  ciType: text('ci_type').notNull(), // Servidor | Aplicação | Base de Dados | Serviço | Rede | Equipamento | Integração | Sistema Crítico
  criticality: text('criticality').notNull().default('Crítica'),
  operationalStatus: text('operational_status').notNull().default('Operacional'),
  ownerName: text('owner_name').notNull(),
  serviceId: integer('service_id').references(() => serviceCatalog.id),
  assetId: integer('asset_id').references(() => assets.id),
  version: text('version').default('1.0'),
  environment: text('environment').notNull().default('Produção'),
  attributesJson: jsonb('attributes_json').$type<Record<string, string>>().notNull().default({}),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 11. CI Relationships (Module 08)
export const ciRelationships = pgTable('ci_relationships', {
  id: serial('id').primaryKey(),
  sourceCiId: integer('source_ci_id').references(() => configurationItems.id).notNull(),
  targetCiId: integer('target_ci_id').references(() => configurationItems.id).notNull(),
  relationshipType: text('relationship_type').notNull(), // Depende de | Aloja | Alimenta | Liga-se a
  impactWeight: text('impact_weight').notNull().default('Alto'),
  notes: text('notes').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 12. Tickets - Service Desk Core (Module 01)
export const tickets = pgTable(
  'tickets',
  {
    id: serial('id').primaryKey(),
    ticketNumber: text('ticket_number').notNull().unique(),
    type: text('type').notNull().default('Incidente'), // Incidente | Pedido de Serviço | Dúvida
    title: text('title').notNull(),
    description: text('description').notNull(),
    requesterId: integer('requester_id').references(() => users.id),
    requesterName: text('requester_name').notNull(),
    departmentId: integer('department_id').references(() => departments.id),
    category: text('category').notNull(),
    subcategory: text('subcategory').notNull().default('Geral'),
    serviceId: integer('service_id').references(() => serviceCatalog.id),
    assetId: integer('asset_id').references(() => assets.id),
    impact: text('impact').notNull().default('Médio'), // Alto | Médio | Baixo
    urgency: text('urgency').notNull().default('Média'), // Alta | Média | Baixa
    priority: text('priority').notNull().default('Média'), // Crítica | Alta | Média | Baixa
    status: text('status').notNull().default('Novo'),
    assigneeId: integer('assignee_id').references(() => users.id),
    assigneeName: text('assignee_name').default(''),
    teamId: integer('team_id').references(() => teams.id),
    supportGroup: text('support_group').notNull().default('Service Desk N1'),
    slaPolicyId: integer('sla_policy_id').references(() => slaPolicies.id),
    responseDueAt: timestamp('response_due_at'),
    resolutionDueAt: timestamp('resolution_due_at'),
    firstRespondedAt: timestamp('first_responded_at'),
    resolvedAt: timestamp('resolved_at'),
    closedAt: timestamp('closed_at'),
    slaPaused: boolean('sla_paused').notNull().default(false),
    rootCause: text('root_cause').default(''),
    resolutionSummary: text('resolution_summary').default(''),
    satisfactionScore: integer('satisfaction_score'),
    approvalStatus: text('approval_status').default('Não Requerida'),
    relatedTicketId: integer('related_ticket_id'),
    duplicateOfId: integer('duplicate_of_id'),
    isArchived: boolean('is_archived').notNull().default(false),
    // Lifecycle (EasyVista-style): opening -> classification -> assignment -> investigation -> resolution -> closure
    channel: text('channel').notNull().default('Service Desk'), // Portal | Email | Service Desk | Telefone | Integração
    classifiedAt: timestamp('classified_at'),
    classifiedById: integer('classified_by_id').references(() => users.id),
    assignedAt: timestamp('assigned_at'),
    routingRuleId: integer('routing_rule_id'),
    investigationStartedAt: timestamp('investigation_started_at'),
    investigationJson: jsonb('investigation_json')
      .$type<Array<{ key: string; label: string; status: string; notes: string; checkedBy?: string; checkedAt?: string }>>()
      .notNull()
      .default([]),
    resolutionCode: text('resolution_code').notNull().default(''),
    resolvedById: integer('resolved_by_id').references(() => users.id),
    requesterConfirmedAt: timestamp('requester_confirmed_at'),
    reopenCount: integer('reopen_count').notNull().default(0),
    kbArticleId: integer('kb_article_id'),
    problemId: integer('problem_id'),
    slaWarnedAt: timestamp('sla_warned_at'),
    slaBreachedAt: timestamp('sla_breached_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('tickets_status_idx').on(t.status),
    index('tickets_priority_idx').on(t.priority),
    index('tickets_assignee_idx').on(t.assigneeId),
    index('tickets_team_idx').on(t.teamId),
    index('tickets_created_idx').on(t.createdAt),
  ]
);

// Automatic routing of tickets to the responsible team (first matching rule by order).
export const routingRules = pgTable('routing_rules', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(100),
  matchCategory: text('match_category').notNull().default(''), // '' = any
  matchPriority: text('match_priority').notNull().default(''), // '' = any
  matchType: text('match_type').notNull().default(''), // '' = any | Incidente | Pedido
  matchServiceId: integer('match_service_id').references(() => serviceCatalog.id),
  teamId: integer('team_id').references(() => teams.id).notNull(),
  autoAssign: boolean('auto_assign').notNull().default(true),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 13. Ticket Comments & Attachments
export const ticketComments = pgTable('ticket_comments', {
  id: serial('id').primaryKey(),
  ticketId: integer('ticket_id').references(() => tickets.id).notNull(),
  authorId: integer('author_id').references(() => users.id),
  authorName: text('author_name').notNull(),
  body: text('body').notNull(),
  isInternal: boolean('is_internal').notNull().default(false),
  attachmentName: text('attachment_name'),
  attachmentSize: text('attachment_size'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 14. Ticket History
export const ticketHistory = pgTable('ticket_history', {
  id: serial('id').primaryKey(),
  ticketId: integer('ticket_id').references(() => tickets.id).notNull(),
  actorId: integer('actor_id').references(() => users.id),
  actorName: text('actor_name').notNull(),
  field: text('field').notNull(),
  oldValue: text('old_value').default(''),
  newValue: text('new_value').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 15. SLA Events
export const slaEvents = pgTable('sla_events', {
  id: serial('id').primaryKey(),
  ticketId: integer('ticket_id').references(() => tickets.id).notNull(),
  policyId: integer('policy_id').references(() => slaPolicies.id),
  eventType: text('event_type').notNull(), // Alerta 75% | Incumprimento | Pausa | Retoma | Cumprido
  targetAt: timestamp('target_at'),
  triggeredAt: timestamp('triggered_at').defaultNow().notNull(),
  pausedMinutes: integer('paused_minutes').notNull().default(0),
  breached: boolean('breached').notNull().default(false),
  notes: text('notes').default(''),
});

// 16. Incidents & Major Incident War Room (Module 02)
export const incidents = pgTable('incidents', {
  id: serial('id').primaryKey(),
  incidentCode: text('incident_code').notNull().unique(),
  ticketId: integer('ticket_id').references(() => tickets.id),
  title: text('title').notNull(),
  description: text('description').notNull(),
  serviceId: integer('service_id').references(() => serviceCatalog.id),
  severity: text('severity').notNull().default('Alta'), // Crítica | Alta | Média | Baixa
  impactAnalysis: text('impact_analysis').notNull().default(''),
  isMajor: boolean('is_major').notNull().default(false),
  warRoomCode: text('war_room_code').default(''),
  commanderName: text('commander_name').notNull(),
  teamsInvolved: text('teams_involved').notNull().default(''),
  timelineJson: jsonb('timeline_json')
    .$type<Array<{ timestamp: string; author: string; entry: string }>>()
    .notNull()
    .default([]),
  commPlan: text('comm_plan').default(''),
  status: text('status').notNull().default('Em Curso'), // Novo | Em Curso | Mitigado | Resolvido | Encerrado
  recoveryPlan: text('recovery_plan').default(''),
  knownError: text('known_error').default(''),
  postIncidentReport: text('post_incident_report').default(''),
  resolvedAt: timestamp('resolved_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 17. Problems & Known Errors (Module 03)
export const problems = pgTable('problems', {
  id: serial('id').primaryKey(),
  problemCode: text('problem_code').notNull().unique(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  status: text('status').notNull().default('Em Análise'), // Identificado | Em Análise | Erro Conhecido | Em Remediação | Resolvido
  priority: text('priority').notNull().default('Alta'),
  category: text('category').notNull(),
  serviceId: integer('service_id').references(() => serviceCatalog.id),
  ownerName: text('owner_name').notNull(),
  linkedIncidentIds: jsonb('linked_incident_ids').$type<string[]>().notNull().default([]),
  fiveWhysJson: jsonb('five_whys_json').$type<string[]>().notNull().default([]),
  ishikawaJson: jsonb('ishikawa_json')
    .$type<Record<string, string[]>>()
    .notNull()
    .default({}),
  rootCause: text('root_cause').default(''),
  knownErrorCode: text('known_error_code').default(''),
  workaround: text('workaround').default(''),
  remediationPlan: text('remediation_plan').default(''),
  effectivenessRating: text('effectiveness_rating').default('Pendente'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 18. Change Management & CAB (Module 04)
export const changes = pgTable('changes', {
  id: serial('id').primaryKey(),
  rfcCode: text('rfc_code').notNull().unique(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  changeType: text('change_type').notNull().default('Normal'), // Standard | Normal | Emergency
  riskLevel: text('risk_level').notNull().default('Médio'), // Crítico | Alto | Médio | Baixo
  impactAnalysis: text('impact_analysis').notNull().default(''),
  implementationPlan: text('implementation_plan').notNull(),
  rollbackPlan: text('rollback_plan').notNull(),
  technicalApproval: text('technical_approval').notNull().default('Pendente'),
  businessApproval: text('business_approval').notNull().default('Pendente'),
  cabStatus: text('cab_status').notNull().default('Aguarda CAB'),
  cabMembers: text('cab_members').notNull().default(''),
  scheduledStart: text('scheduled_start').notNull(),
  scheduledEnd: text('scheduled_end').notNull(),
  maintenanceWindow: text('maintenance_window').notNull(),
  conflictDetected: boolean('conflict_detected').notNull().default(false),
  executionNotes: text('execution_notes').default(''),
  postValidation: text('post_validation').default(''),
  testPlan: text('test_plan').notNull().default(''),
  testResults: text('test_results').notNull().default(''),
  testStatus: text('test_status').notNull().default('Por testar'), // Por testar | Aprovado em testes | Falhou nos testes
  implementationOutcome: text('implementation_outcome').notNull().default(''), // Sucesso | Sucesso parcial | Falhou | Revertida
  rollbackExecuted: boolean('rollback_executed').notNull().default(false),
  rollbackNotes: text('rollback_notes').notNull().default(''),
  closedAt: timestamp('closed_at'),
  status: text('status').notNull().default('Submetida'), // Submetida | Avaliação | Aprovada | Agendada | Em Execução | Validação | Concluída | Rejeitada
  requesterName: text('requester_name').notNull(),
  serviceId: integer('service_id').references(() => serviceCatalog.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 19. Service Requests (Module 05)
export const serviceRequests = pgTable('service_requests', {
  id: serial('id').primaryKey(),
  requestCode: text('request_code').notNull().unique(),
  catalogItemId: integer('catalog_item_id').references(() => serviceCatalog.id),
  ticketId: integer('ticket_id').references(() => tickets.id),
  requesterId: integer('requester_id').references(() => users.id),
  requesterName: text('requester_name').notNull(),
  departmentId: integer('department_id').references(() => departments.id),
  requestType: text('request_type').notNull(),
  formDataJson: jsonb('form_data_json').$type<Record<string, string>>().notNull().default({}),
  approvalStatus: text('approval_status').notNull().default('Pendente'), // Pendente | Aprovado | Rejeitado
  approverName: text('approver_name').default(''),
  fulfillmentStatus: text('fulfillment_status').notNull().default('Em Fila'), // Em Fila | Em Execução | Concluído | Cancelado
  workflowStage: text('workflow_stage').notNull().default('Aprovação do Responsável'),
  estimatedCost: numeric('estimated_cost', { precision: 15, scale: 2 }),
  costCenter: text('cost_center').notNull().default(''),
  costApprovalStatus: text('cost_approval_status').notNull().default('Não requerida'), // Não requerida | Pendente | Aprovada | Rejeitada
  costApproverId: integer('cost_approver_id').references(() => users.id),
  costApprovedAt: timestamp('cost_approved_at'),
  costApprovalNote: text('cost_approval_note').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 20. Knowledge Base (Module 09)
export const knowledgeArticles = pgTable('knowledge_articles', {
  id: serial('id').primaryKey(),
  articleCode: text('article_code').notNull().unique(),
  title: text('title').notNull(),
  category: text('category').notNull(),
  tags: text('tags').notNull().default(''),
  summary: text('summary').notNull(),
  content: text('content').notNull(),
  authorName: text('author_name').notNull(),
  version: text('version').notNull().default('1.0'),
  editorialStatus: text('editorial_status').notNull().default('Publicado'), // Rascunho | Em Revisão | Publicado | Arquivado
  approvedBy: text('approved_by').default(''),
  reviewDate: text('review_date').notNull(),
  accessLevel: text('access_level').notNull().default('Interno TI & Colaboradores'),
  helpfulCount: integer('helpful_count').notNull().default(0),
  notHelpfulCount: integer('not_helpful_count').notNull().default(0),
  viewsCount: integer('views_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 21. IT Operations & Monitoring (Module 12)
export const itOperations = pgTable('it_operations', {
  id: serial('id').primaryKey(),
  checkCode: text('check_code').notNull().unique(),
  targetName: text('target_name').notNull(),
  targetType: text('target_type').notNull(), // Servidor | Aplicação | Rede | Base de Dados
  status: text('status').notNull().default('Operacional'), // Operacional | Degradado | Crítico | Em Manutenção
  availabilityPct: numeric('availability_pct', { precision: 5, scale: 2 }).notNull().default('99.95'),
  cpuLoad: integer('cpu_load').notNull().default(35),
  memoryLoad: integer('memory_load').notNull().default(52),
  latencyMs: integer('latency_ms').notNull().default(18),
  capacityNote: text('capacity_note').default(''),
  maintenanceType: text('maintenance_type').default('Preventiva'),
  maintenanceWindow: text('maintenance_window').default('Domingos 02:00–04:00'),
  lastIntervention: text('last_intervention').default(''),
  alertMessage: text('alert_message').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 22. IT Financial Management (Module 14)
export const financialRecords = pgTable('financial_records', {
  id: serial('id').primaryKey(),
  refCode: text('ref_code').notNull().unique(),
  recordType: text('record_type').notNull(), // OPEX | CAPEX
  category: text('category').notNull(), // Licenciamento | Infra-estrutura | Manutenção | Fornecedores | Projectos
  description: text('description').notNull(),
  departmentId: integer('department_id').references(() => departments.id),
  serviceId: integer('service_id').references(() => serviceCatalog.id),
  assetId: integer('asset_id').references(() => assets.id),
  vendorId: integer('vendor_id').references(() => vendors.id),
  contractId: integer('contract_id').references(() => contracts.id),
  budgetAmount: numeric('budget_amount', { precision: 15, scale: 2 }).notNull(),
  actualAmount: numeric('actual_amount', { precision: 15, scale: 2 }).notNull(),
  currency: text('currency').notNull().default('AOA'),
  fiscalPeriod: text('fiscal_period').notNull().default('2026-Q4'),
  roiPercent: numeric('roi_percent', { precision: 6, scale: 2 }).default('0'),
  varianceNotes: text('variance_notes').default(''),
  status: text('status').notNull().default('Aprovado'), // Planeado | Aprovado | Em execução | Pago | Cancelado
  invoiceRef: text('invoice_ref').notNull().default(''),
  createdById: integer('created_by_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 23. IT Risk & Compliance (Module 15)
export const risks = pgTable('risks', {
  id: serial('id').primaryKey(),
  riskCode: text('risk_code').notNull().unique(),
  title: text('title').notNull(),
  category: text('category').notNull(),
  framework: text('framework').notNull().default('ISO 27001 / COBIT 2019'),
  likelihood: integer('likelihood').notNull().default(3), // 1..5
  impact: integer('impact').notNull().default(4), // 1..5
  exposureScore: integer('exposure_score').notNull().default(12),
  exposureLevel: text('exposure_level').notNull().default('Alto'), // Crítico | Alto | Médio | Baixo
  ownerName: text('owner_name').notNull(),
  status: text('status').notNull().default('Em Mitigação'), // Identificado | Em Mitigação | Controlado | Não Conformidade
  controlDescription: text('control_description').notNull(),
  evidenceRef: text('evidence_ref').default(''),
  mitigationPlan: text('mitigation_plan').notNull(),
  effectiveness: text('effectiveness').notNull().default('Parcial'),
  auditFinding: text('audit_finding').default(''),
  actionPlan: text('action_plan').default(''),
  dueDate: text('due_date').notNull(),
  residualLikelihood: integer('residual_likelihood'),
  residualImpact: integer('residual_impact'),
  treatment: text('treatment').notNull().default('Mitigar'), // Mitigar | Aceitar | Transferir | Evitar
  process: text('process').notNull().default(''),
  lastReviewedAt: timestamp('last_reviewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 24. Projects (Module 16)
export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  projectCode: text('project_code').notNull().unique(),
  name: text('name').notNull(),
  objective: text('objective').notNull(),
  managerName: text('manager_name').notNull(),
  teamName: text('team_name').notNull(),
  status: text('status').notNull().default('Em Curso'), // Planeado | Em Curso | Em Risco | Concluído
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  progressPct: integer('progress_pct').notNull().default(0),
  budget: numeric('budget', { precision: 15, scale: 2 }).notNull().default('0'),
  currency: text('currency').notNull().default('AOA'),
  linkedRefs: text('linked_refs').default(''),
  risksSummary: text('risks_summary').default(''),
  sponsorName: text('sponsor_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 25. Project Tasks & Subtasks (Module 16)
export const projectTasks = pgTable('project_tasks', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').references(() => projects.id).notNull(),
  parentTaskId: integer('parent_task_id'),
  title: text('title').notNull(),
  assigneeName: text('assignee_name').notNull(),
  status: text('status').notNull().default('Por Fazer'), // Por Fazer | Em Progresso | Revisão | Concluído
  priority: text('priority').notNull().default('Média'),
  startDate: text('start_date').notNull(),
  dueDate: text('due_date').notNull(),
  progressPct: integer('progress_pct').notNull().default(0),
  isMilestone: boolean('is_milestone').notNull().default(false),
  dependsOnTaskId: integer('depends_on_task_id'),
  description: text('description').notNull().default(''),
  completedAt: timestamp('completed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 26. Workflows & Automation Rules
export const workflows = pgTable('workflows', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  triggerEntity: text('trigger_entity').notNull(), // Ticket | Incidente | Pedido | Mudança | Activo | Contrato
  conditionExpr: text('condition_expr').notNull(),
  actionExpr: text('action_expr').notNull(),
  description: text('description').notNull(),
  active: boolean('active').notNull().default(true),
  executionCount: integer('execution_count').notNull().default(0),
  lastExecutedAt: timestamp('last_executed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 27. Workflow Executions
export const workflowExecutions = pgTable('workflow_executions', {
  id: serial('id').primaryKey(),
  workflowId: integer('workflow_id').references(() => workflows.id).notNull(),
  entityType: text('entity_type').notNull(),
  entityRef: text('entity_ref').notNull(),
  conditionMatched: boolean('condition_matched').notNull().default(true),
  actionTaken: text('action_taken').notNull(),
  resultStatus: text('result_status').notNull().default('Executado'),
  details: text('details').default(''),
  executedAt: timestamp('executed_at').defaultNow().notNull(),
});

// 28. Notifications
export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id),
  channel: text('channel').notNull().default('In-App'), // In-App | Email | Teams
  eventType: text('event_type').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  linkModule: text('link_module').default('service-desk'),
  linkEntityId: text('link_entity_id').default(''),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 29. Immutable Audit Logs (Module 18 & Security Governance)
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorId: integer('actor_id').references(() => users.id),
    actorEmail: text('actor_email').notNull(),
    actorRole: text('actor_role').notNull(),
    operation: text('operation').notNull(), // CREATE | UPDATE | ARCHIVE | APPROVE | LOGIN | LOGOUT | MFA_VERIFY | EXPORT | CONFIG
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    oldValueJson: jsonb('old_value_json').$type<Record<string, unknown> | null>(),
    newValueJson: jsonb('new_value_json').$type<Record<string, unknown> | null>(),
    origin: text('origin').notNull().default('Web Console'),
    result: text('result').notNull().default('Sucesso'), // Sucesso | Negado | Erro
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('audit_entity_idx').on(t.entityType, t.entityId)]
);

// 30. System Settings (Module 18)
export const systemSettings = pgTable('system_settings', {
  id: serial('id').primaryKey(),
  settingKey: text('setting_key').notNull().unique(),
  category: text('category').notNull(),
  settingValueJson: jsonb('setting_value_json').$type<Record<string, unknown>>().notNull(),
  updatedBy: text('updated_by').notNull().default('Sistema'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 31. External Integrations (Module 18)
export const integrations = pgTable('integrations', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  integrationType: text('integration_type').notNull(), // Webhook | SMTP | LDAP/AD | Entra ID | Monitorização | Microsoft Teams | API
  endpointUrl: text('endpoint_url').notNull(),
  authMode: text('auth_mode').notNull().default('Bearer Token'),
  status: text('status').notNull().default('Configurado'), // Activo | Configurado | Inactivo
  configJson: jsonb('config_json').$type<Record<string, string>>().notNull().default({}),
  lastSyncAt: timestamp('last_sync_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Relations
export const usersRelations = relations(users, ({ one }) => ({
  role: one(roles, { fields: [users.roleId], references: [roles.id] }),
  department: one(departments, { fields: [users.departmentId], references: [departments.id] }),
  team: one(teams, { fields: [users.teamId], references: [teams.id] }),
}));

export const ticketsRelations = relations(tickets, ({ one, many }) => ({
  department: one(departments, { fields: [tickets.departmentId], references: [departments.id] }),
  service: one(serviceCatalog, { fields: [tickets.serviceId], references: [serviceCatalog.id] }),
  asset: one(assets, { fields: [tickets.assetId], references: [assets.id] }),
  comments: many(ticketComments),
  history: many(ticketHistory),
}));

export const ticketCommentsRelations = relations(ticketComments, ({ one }) => ({
  ticket: one(tickets, { fields: [ticketComments.ticketId], references: [tickets.id] }),
}));

export const ticketHistoryRelations = relations(ticketHistory, ({ one }) => ({
  ticket: one(tickets, { fields: [ticketHistory.ticketId], references: [tickets.id] }),
}));

export const projectTasksRelations = relations(projectTasks, ({ one }) => ({
  project: one(projects, { fields: [projectTasks.projectId], references: [projects.id] }),
}));

// Shared fixed-window rate limiter (keys are SHA-256 hashes)
export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull().default(0),
  resetAt: timestamp('reset_at', { withTimezone: true }).notNull(),
});

// Binary column (attachments are stored in Postgres; max 4 MB each — Vercel request limit)
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

// Documents attached to records: signed forms (fichas), email proofs (.eml/.msg), evidence
export const attachments = pgTable(
  'attachments',
  {
    id: serial('id').primaryKey(),
    entityType: text('entity_type').notNull(), // ticket | incident | service_request | change
    entityId: integer('entity_id').notNull(),
    category: text('category').notNull().default('Evidência'),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: text('sha256').notNull(),
    description: text('description').default(''),
    source: text('source').notNull().default('Upload'), // Upload | Email
    content: bytea('content').notNull(),
    uploadedById: integer('uploaded_by_id').references(() => users.id),
    uploadedByName: text('uploaded_by_name').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('attachments_entity_idx').on(t.entityType, t.entityId)]
);

// Inbound/outbound email log: de-duplication (Message-ID), threading and auto-reply loop protection
export const emailMessages = pgTable(
  'email_messages',
  {
    id: serial('id').primaryKey(),
    direction: text('direction').notNull(), // inbound | outbound
    messageId: text('message_id').notNull(),
    fromEmail: text('from_email').notNull(),
    toEmail: text('to_email').default(''),
    subject: text('subject').notNull(),
    channel: text('channel').notNull().default('webhook'), // webhook | imap | smtp
    action: text('action').notNull(), // created | commented | duplicate | rejected | auto_reply
    ticketId: integer('ticket_id').references(() => tickets.id),
    autoReplied: boolean('auto_replied').notNull().default(false),
    detail: text('detail').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('email_messages_dir_msgid_uq').on(t.direction, t.messageId), index('email_messages_from_idx').on(t.fromEmail, t.createdAt)]
);


// Training control for the IT area: courses/actions and their participants.
export const trainings = pgTable('trainings', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  title: text('title').notNull(),
  area: text('area').notNull().default('Infra-estrutura'),
  objective: text('objective').notNull().default(''),
  provider: text('provider').notNull().default(''),
  vendorId: integer('vendor_id').references(() => vendors.id),
  departmentId: integer('department_id').references(() => departments.id),
  modality: text('modality').notNull().default('Presencial'), // Presencial | Online | Híbrido | E-learning
  location: text('location').notNull().default(''),
  startDate: text('start_date').notNull().default(''),
  endDate: text('end_date').notNull().default(''),
  hours: numeric('hours', { precision: 7, scale: 1 }).notNull().default('0'),
  cost: numeric('cost', { precision: 15, scale: 2 }).notNull().default('0'),
  currency: text('currency').notNull().default('AOA'),
  capacity: integer('capacity').notNull().default(0),
  certification: text('certification').notNull().default(''),
  status: text('status').notNull().default('Planeada'), // Planeada | Inscrições | Em curso | Concluída | Cancelada
  createdById: integer('created_by_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const trainingParticipants = pgTable(
  'training_participants',
  {
    id: serial('id').primaryKey(),
    trainingId: integer('training_id').references(() => trainings.id, { onDelete: 'cascade' }).notNull(),
    userId: integer('user_id').references(() => users.id),
    participantName: text('participant_name').notNull(),
    attendance: text('attendance').notNull().default('Inscrito'), // Inscrito | Presente | Faltou | Concluiu | Desistiu
    score: numeric('score', { precision: 5, scale: 1 }),
    certificateCode: text('certificate_code').notNull().default(''),
    certificateExpiry: text('certificate_expiry').notNull().default(''),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('training_participants_training_idx').on(t.trainingId), index('training_participants_user_idx').on(t.userId)]
);

// Governance documents (Risk & Compliance): policies, memos, standards, procedures, circulars.
export const policyDocuments = pgTable(
  'policy_documents',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    docType: text('doc_type').notNull().default('Política'), // Política | Memorando | Norma | Procedimento | Circular | Regulamento
    title: text('title').notNull(),
    summary: text('summary').notNull().default(''),
    content: text('content').notNull().default(''),
    version: integer('version').notNull().default(1),
    // Rascunho | Em revisão | Aprovado | Publicado | Obsoleto
    status: text('status').notNull().default('Rascunho'),
    framework: text('framework').notNull().default(''),
    audience: text('audience').notNull().default('Todos'), // Todos | Departamento | Área de TI
    departmentId: integer('department_id').references(() => departments.id),
    requiresAck: boolean('requires_ack').notNull().default(true),
    ownerId: integer('owner_id').references(() => users.id),
    approverId: integer('approver_id').references(() => users.id),
    approvedAt: timestamp('approved_at'),
    publishedAt: timestamp('published_at'),
    effectiveDate: text('effective_date').notNull().default(''),
    reviewDate: text('review_date').notNull().default(''),
    linkedRiskIds: jsonb('linked_risk_ids').$type<number[]>().notNull().default([]),
    changeNote: text('change_note').notNull().default(''),
    createdById: integer('created_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('policy_documents_status_idx').on(t.status)]
);

export const policyDocumentVersions = pgTable(
  'policy_document_versions',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id').references(() => policyDocuments.id, { onDelete: 'cascade' }).notNull(),
    version: integer('version').notNull(),
    title: text('title').notNull(),
    content: text('content').notNull().default(''),
    changeNote: text('change_note').notNull().default(''),
    approvedByName: text('approved_by_name').notNull().default(''),
    publishedAt: timestamp('published_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('policy_versions_doc_ver_uq').on(t.documentId, t.version)]
);

export const policyAcknowledgements = pgTable(
  'policy_acknowledgements',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id').references(() => policyDocuments.id, { onDelete: 'cascade' }).notNull(),
    version: integer('version').notNull(),
    userId: integer('user_id').references(() => users.id).notNull(),
    acknowledgedAt: timestamp('acknowledged_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('policy_ack_doc_ver_user_uq').on(t.documentId, t.version, t.userId), index('policy_ack_user_idx').on(t.userId)]
);

// ---------------------------------------------------------------------------
// Software licences and usage rights (Contracts & Licences)
export const softwareLicenses = pgTable('software_licenses', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  publisher: text('publisher').notNull().default(''),
  vendorId: integer('vendor_id').references(() => vendors.id),
  contractId: integer('contract_id').references(() => contracts.id),
  licenseType: text('license_type').notNull().default('Por utilizador'), // Por utilizador | Por dispositivo | Por núcleo | Subscrição | Site
  quantity: integer('quantity').notNull().default(1),
  unitCost: numeric('unit_cost', { precision: 15, scale: 2 }).notNull().default('0'),
  annualCost: numeric('annual_cost', { precision: 15, scale: 2 }).notNull().default('0'),
  currency: text('currency').notNull().default('AOA'),
  startDate: text('start_date').notNull().default(''),
  endDate: text('end_date').notNull().default(''),
  renewalAlertDays: integer('renewal_alert_days').notNull().default(60),
  usageRights: text('usage_rights').notNull().default(''),
  keyReference: text('key_reference').notNull().default(''),
  status: text('status').notNull().default('Activa'), // Activa | A expirar | Expirada | Cancelada
  serviceId: integer('service_id').references(() => serviceCatalog.id),
  departmentId: integer('department_id').references(() => departments.id),
  alertedAt: timestamp('alerted_at'),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const licenseAssignments = pgTable(
  'license_assignments',
  {
    id: serial('id').primaryKey(),
    licenseId: integer('license_id').references(() => softwareLicenses.id, { onDelete: 'cascade' }).notNull(),
    assetId: integer('asset_id').references(() => assets.id),
    userId: integer('user_id').references(() => users.id),
    assignedById: integer('assigned_by_id').references(() => users.id),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('license_assignments_license_idx').on(t.licenseId)]
);

// ---------------------------------------------------------------------------
// IT financial management: budget, purchase orders, investment cases
export const budgets = pgTable('budgets', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  fiscalYear: integer('fiscal_year').notNull(),
  name: text('name').notNull(),
  recordType: text('record_type').notNull().default('OPEX'), // OPEX | CAPEX
  category: text('category').notNull().default('Infra-estrutura'),
  departmentId: integer('department_id').references(() => departments.id),
  serviceId: integer('service_id').references(() => serviceCatalog.id),
  plannedAmount: numeric('planned_amount', { precision: 15, scale: 2 }).notNull().default('0'),
  currency: text('currency').notNull().default('AOA'),
  ownerName: text('owner_name').notNull().default(''),
  status: text('status').notNull().default('Proposto'), // Proposto | Aprovado | Revisto | Fechado
  notes: text('notes').notNull().default(''),
  createdById: integer('created_by_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const purchaseOrders = pgTable('purchase_orders', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  title: text('title').notNull(),
  justification: text('justification').notNull().default(''),
  vendorId: integer('vendor_id').references(() => vendors.id),
  budgetId: integer('budget_id').references(() => budgets.id),
  departmentId: integer('department_id').references(() => departments.id),
  serviceId: integer('service_id').references(() => serviceCatalog.id),
  projectId: integer('project_id').references(() => projects.id),
  linesJson: jsonb('lines_json').$type<Array<{ description: string; quantity: number; unitPrice: number; createAsset?: boolean; assetCategory?: string }>>().notNull().default([]),
  totalAmount: numeric('total_amount', { precision: 15, scale: 2 }).notNull().default('0'),
  currency: text('currency').notNull().default('AOA'),
  recordType: text('record_type').notNull().default('CAPEX'),
  status: text('status').notNull().default('Rascunho'), // Rascunho | Pendente aprovação | Aprovada | Encomendada | Recebida | Rejeitada | Cancelada
  requestedById: integer('requested_by_id').references(() => users.id),
  requestedByName: text('requested_by_name').notNull().default(''),
  approvedById: integer('approved_by_id').references(() => users.id),
  approvedAt: timestamp('approved_at'),
  decisionNote: text('decision_note').notNull().default(''),
  expectedDate: text('expected_date').notNull().default(''),
  orderedAt: timestamp('ordered_at'),
  receivedAt: timestamp('received_at'),
  invoiceRef: text('invoice_ref').notNull().default(''),
  financialRecordId: integer('financial_record_id').references(() => financialRecords.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const investmentCases = pgTable('investment_cases', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  departmentId: integer('department_id').references(() => departments.id),
  serviceId: integer('service_id').references(() => serviceCatalog.id),
  projectId: integer('project_id').references(() => projects.id),
  capex: numeric('capex', { precision: 15, scale: 2 }).notNull().default('0'),
  annualOpex: numeric('annual_opex', { precision: 15, scale: 2 }).notNull().default('0'),
  annualBenefit: numeric('annual_benefit', { precision: 15, scale: 2 }).notNull().default('0'),
  years: integer('years').notNull().default(3),
  discountRate: numeric('discount_rate', { precision: 6, scale: 2 }).notNull().default('15'),
  currency: text('currency').notNull().default('AOA'),
  status: text('status').notNull().default('Em análise'), // Em análise | Aprovado | Rejeitado | Em execução | Concluído
  ownerName: text('owner_name').notNull().default(''),
  createdById: integer('created_by_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// GRC: control library, control tests, compliance obligations
export const controls = pgTable('controls', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  framework: text('framework').notNull().default('ISO 27001'),
  domain: text('domain').notNull().default('Controlo de acessos'),
  controlType: text('control_type').notNull().default('Preventivo'), // Preventivo | Detectivo | Correctivo
  nature: text('nature').notNull().default('Manual'), // Manual | Automático | Semi-automático
  frequency: text('frequency').notNull().default('Trimestral'),
  ownerName: text('owner_name').notNull().default(''),
  designEffectiveness: text('design_effectiveness').notNull().default('Não avaliado'),
  operatingEffectiveness: text('operating_effectiveness').notNull().default('Não avaliado'),
  lastTestedAt: text('last_tested_at').notNull().default(''),
  nextTestDue: text('next_test_due').notNull().default(''),
  status: text('status').notNull().default('Activo'), // Activo | Em implementação | Desactivado
  process: text('process').notNull().default(''),
  criticality: text('criticality').notNull().default('Média'), // Alta | Média | Baixa
  maturity: integer('maturity'), // 1 Inicial .. 5 Optimizado
  effectivenessPct: integer('effectiveness_pct'),
  complianceStatus: text('compliance_status').notNull().default('Não avaliado'), // Conforme | Em avaliação | Não conforme | Informação insuficiente | Não avaliado
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const riskControls = pgTable(
  'risk_controls',
  {
    id: serial('id').primaryKey(),
    riskId: integer('risk_id').references(() => risks.id, { onDelete: 'cascade' }).notNull(),
    controlId: integer('control_id').references(() => controls.id, { onDelete: 'cascade' }).notNull(),
  },
  (t) => [uniqueIndex('risk_controls_pair_idx').on(t.riskId, t.controlId)]
);

export const controlTests = pgTable(
  'control_tests',
  {
    id: serial('id').primaryKey(),
    controlId: integer('control_id').references(() => controls.id, { onDelete: 'cascade' }).notNull(),
    testDate: text('test_date').notNull(),
    testerId: integer('tester_id').references(() => users.id),
    testerName: text('tester_name').notNull(),
    method: text('method').notNull().default('Inspecção'), // Inspecção | Observação | Reexecução | Inquérito
    sampleSize: integer('sample_size').notNull().default(0),
    exceptions: integer('exceptions').notNull().default(0),
    result: text('result').notNull(), // Eficaz | Eficaz com reservas | Ineficaz
    findings: text('findings').notNull().default(''),
    evidenceRef: text('evidence_ref').notNull().default(''),
    actionPlan: text('action_plan').notNull().default(''),
    testType: text('test_type').notNull().default('Efectividade'), // Desenho | Implementação | Efectividade
    population: integer('population').notNull().default(0),
    effectivenessPct: integer('effectiveness_pct'),
    complianceStatus: text('compliance_status').notNull().default(''),
    maturity: integer('maturity'),
    followUpOfFindingId: integer('follow_up_of_finding_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('control_tests_control_idx').on(t.controlId)]
);

export const complianceObligations = pgTable('compliance_obligations', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  title: text('title').notNull(),
  source: text('source').notNull().default('Regulador'), // Lei | Regulador | Contrato | Norma interna
  regulator: text('regulator').notNull().default(''),
  reference: text('reference').notNull().default(''),
  description: text('description').notNull().default(''),
  ownerName: text('owner_name').notNull().default(''),
  frequency: text('frequency').notNull().default('Anual'), // Única | Mensal | Trimestral | Semestral | Anual
  nextDueDate: text('next_due_date').notNull().default(''),
  lastCompletedAt: text('last_completed_at').notNull().default(''),
  evidenceRef: text('evidence_ref').notNull().default(''),
  status: text('status').notNull().default('Em curso'), // Cumprida | Em curso | Em atraso | Não aplicável
  controlIdsJson: jsonb('control_ids_json').$type<number[]>().notNull().default([]),
  alertedAt: timestamp('alerted_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// Projects: costs and project risks
export const projectCosts = pgTable(
  'project_costs',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
    description: text('description').notNull(),
    category: text('category').notNull().default('Serviços'), // Recursos humanos | Serviços | Equipamento | Licenças | Outros
    plannedAmount: numeric('planned_amount', { precision: 15, scale: 2 }).notNull().default('0'),
    actualAmount: numeric('actual_amount', { precision: 15, scale: 2 }).notNull().default('0'),
    costDate: text('cost_date').notNull().default(''),
    vendorId: integer('vendor_id').references(() => vendors.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('project_costs_project_idx').on(t.projectId)]
);

export const projectRisks = pgTable(
  'project_risks',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
    title: text('title').notNull(),
    probability: integer('probability').notNull().default(3),
    impact: integer('impact').notNull().default(3),
    mitigation: text('mitigation').notNull().default(''),
    ownerName: text('owner_name').notNull().default(''),
    status: text('status').notNull().default('Aberto'), // Aberto | Em mitigação | Fechado | Materializado
    // Escalated to the corporate risk register (IT Risk & Compliance)
    escalatedRiskId: integer('escalated_risk_id').references(() => risks.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('project_risks_project_idx').on(t.projectId)]
);

// ---------------------------------------------------------------------------
// Event management (ITOM): monitoring alerts, correlation and automatic incidents
export const eventRules = pgTable('event_rules', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(100),
  matchSource: text('match_source').notNull().default(''),
  matchSeverity: text('match_severity').notNull().default(''),
  matchText: text('match_text').notNull().default(''),
  action: text('action').notNull().default('Criar incidente'), // Criar incidente | Criar ticket | Apenas registar | Ignorar
  category: text('category').notNull().default('Infra-estrutura'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const monitoringEvents = pgTable(
  'monitoring_events',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    source: text('source').notNull().default('Manual'),
    nodeName: text('node_name').notNull(),
    ciId: integer('ci_id').references(() => configurationItems.id),
    itOperationId: integer('it_operation_id').references(() => itOperations.id),
    severity: text('severity').notNull().default('Aviso'), // Crítico | Maior | Menor | Aviso | Informação
    message: text('message').notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    occurrences: integer('occurrences').notNull().default(1),
    firstSeenAt: timestamp('first_seen_at').defaultNow().notNull(),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    status: text('status').notNull().default('Aberto'), // Aberto | Reconhecido | Resolvido | Ignorado
    ruleId: integer('rule_id'),
    ticketId: integer('ticket_id').references(() => tickets.id),
    incidentId: integer('incident_id').references(() => incidents.id),
    acknowledgedById: integer('acknowledged_by_id').references(() => users.id),
    acknowledgedAt: timestamp('acknowledged_at'),
    resolvedAt: timestamp('resolved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('monitoring_events_dedupe_idx').on(t.dedupeKey), index('monitoring_events_status_idx').on(t.status)]
);

// ---------------------------------------------------------------------------
// Service requests: fulfilment tasks (multi-team)
export const requestTasks = pgTable(
  'request_tasks',
  {
    id: serial('id').primaryKey(),
    requestId: integer('request_id').references(() => serviceRequests.id, { onDelete: 'cascade' }).notNull(),
    seq: integer('seq').notNull().default(1),
    title: text('title').notNull(),
    teamId: integer('team_id').references(() => teams.id),
    assigneeId: integer('assignee_id').references(() => users.id),
    assigneeName: text('assignee_name').notNull().default(''),
    status: text('status').notNull().default('Pendente'), // Pendente | Em curso | Concluída | Cancelada
    dependsOnPrevious: boolean('depends_on_previous').notNull().default(true),
    notes: text('notes').notNull().default(''),
    completedAt: timestamp('completed_at'),
    completedById: integer('completed_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('request_tasks_request_idx').on(t.requestId)]
);

// ---------------------------------------------------------------------------
// Installed software inventory: normalised catalogue + what each machine has installed
export const softwareCatalog = pgTable(
  'software_catalog',
  {
    id: serial('id').primaryKey(),
    normalizedKey: text('normalized_key').notNull(),
    name: text('name').notNull(),
    publisher: text('publisher').notNull().default(''),
    category: text('category').notNull().default('Por classificar'),
    status: text('status').notNull().default('Por avaliar'), // Autorizado | Proibido | Por avaliar
    licenseId: integer('license_id').references(() => softwareLicenses.id, { onDelete: 'set null' }),
    notes: text('notes').notNull().default(''),
    reviewedById: integer('reviewed_by_id').references(() => users.id),
    reviewedAt: timestamp('reviewed_at'),
    firstSeenAt: timestamp('first_seen_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('software_catalog_key_idx').on(t.normalizedKey)]
);

export const installedSoftware = pgTable(
  'installed_software',
  {
    id: serial('id').primaryKey(),
    assetId: integer('asset_id').references(() => assets.id, { onDelete: 'cascade' }).notNull(),
    catalogId: integer('catalog_id').references(() => softwareCatalog.id, { onDelete: 'cascade' }).notNull(),
    name: text('name').notNull(),
    version: text('version').notNull().default(''),
    publisher: text('publisher').notNull().default(''),
    installDate: text('install_date').notNull().default(''),
    source: text('source').notNull().default('Agente'), // Agente | Importação
    firstSeenAt: timestamp('first_seen_at').defaultNow().notNull(),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    removedAt: timestamp('removed_at'),
  },
  (t) => [
    index('installed_software_asset_idx').on(t.assetId),
    index('installed_software_catalog_idx').on(t.catalogId),
    uniqueIndex('installed_software_unique_idx').on(t.assetId, t.catalogId, t.version),
  ]
);


// ---------------------------------------------------------------------------
// GRC monitoring & continuous improvement: findings, 5W2H action plans,
// risk reclassification with approval authority, annual plan, KRIs,
// third-party risk and disaster-recovery plans.
export const grcFindings = pgTable(
  'grc_findings',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    // Não conformidade | Conformidade parcial | Conformidade | Oportunidade de melhoria | Informação insuficiente | Não avaliado
    classification: text('classification').notNull(),
    severity: text('severity').notNull().default('Média'), // Alta | Média | Baixa
    process: text('process').notNull().default(''),
    controlId: integer('control_id').references(() => controls.id, { onDelete: 'set null' }),
    riskId: integer('risk_id').references(() => risks.id, { onDelete: 'set null' }),
    testId: integer('test_id').references(() => controlTests.id, { onDelete: 'set null' }),
    source: text('source').notNull().default('Teste de controlo'), // Teste de controlo | Auditoria interna | Auditoria externa | Regulador | Auto-avaliação
    rootCause: text('root_cause').notNull().default(''),
    recommendation: text('recommendation').notNull().default(''),
    ownerName: text('owner_name').notNull().default(''),
    status: text('status').notNull().default('Aberta'), // Aberta | Em tratamento | Em validação | Encerrada
    recurrenceOfId: integer('recurrence_of_id'),
    recurrenceCount: integer('recurrence_count').notNull().default(0),
    identifiedAt: text('identified_at').notNull(),
    closedAt: text('closed_at').notNull().default(''),
    closureNotes: text('closure_notes').notNull().default(''),
    closedById: integer('closed_by_id').references(() => users.id),
    createdById: integer('created_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('grc_findings_control_idx').on(t.controlId), index('grc_findings_risk_idx').on(t.riskId)]
);

export const grcActionPlans = pgTable(
  'grc_action_plans',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    findingId: integer('finding_id').references(() => grcFindings.id, { onDelete: 'cascade' }).notNull(),
    what: text('what').notNull(), // O quê
    why: text('why').notNull().default(''), // Porquê
    where: text('where_text').notNull().default(''), // Onde
    ownerName: text('owner_name').notNull(), // Quem
    ownerId: integer('owner_id').references(() => users.id),
    dueDate: text('due_date').notNull(), // Quando
    how: text('how').notNull().default(''), // Como
    cost: numeric('cost', { precision: 15, scale: 2 }), // Quanto
    status: text('status').notNull().default('Pendente'), // Pendente | Em execução | Em validação | Concluído | Cancelado
    progress: integer('progress').notNull().default(0),
    evidenceRef: text('evidence_ref').notNull().default(''),
    completedAt: text('completed_at').notNull().default(''),
    submittedById: integer('submitted_by_id').references(() => users.id),
    validatedById: integer('validated_by_id').references(() => users.id),
    validatedAt: text('validated_at').notNull().default(''),
    validationNotes: text('validation_notes').notNull().default(''),
    alertedAt: timestamp('alerted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('grc_action_plans_finding_idx').on(t.findingId)]
);

export const riskReclassifications = pgTable(
  'risk_reclassifications',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    riskId: integer('risk_id').references(() => risks.id, { onDelete: 'cascade' }).notNull(),
    // Nova constatação | Reincidência | Alteração da eficácia dos controlos | Alteração de processo | Alteração regulatória | Alteração da exposição | Revisão periódica
    trigger: text('trigger').notNull(),
    triggerDetail: text('trigger_detail').notNull().default(''),
    automatic: boolean('automatic').notNull().default(false),
    currentLikelihood: integer('current_likelihood').notNull(),
    currentImpact: integer('current_impact').notNull(),
    proposedLikelihood: integer('proposed_likelihood'),
    proposedImpact: integer('proposed_impact'),
    direction: text('direction').notNull().default(''), // Manter | Reduzir | Elevar
    justification: text('justification').notNull().default(''),
    status: text('status').notNull().default('Por analisar'), // Por analisar | Proposta | Validada tecnicamente | Aprovada | Rejeitada
    requiredAuthority: text('required_authority').notNull().default(''),
    proposedById: integer('proposed_by_id').references(() => users.id),
    proposedByName: text('proposed_by_name').notNull().default(''),
    proposedAt: timestamp('proposed_at'),
    reviewerId: integer('reviewer_id').references(() => users.id),
    reviewerName: text('reviewer_name').notNull().default(''),
    reviewedAt: timestamp('reviewed_at'),
    reviewNotes: text('review_notes').notNull().default(''),
    approverId: integer('approver_id').references(() => users.id),
    approverName: text('approver_name').notNull().default(''),
    decidedAt: timestamp('decided_at'),
    decisionNotes: text('decision_notes').notNull().default(''),
    findingId: integer('finding_id').references(() => grcFindings.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('risk_reclassifications_risk_idx').on(t.riskId)]
);

export const grcAuthorityMatrix = pgTable('grc_authority_matrix', {
  id: serial('id').primaryKey(),
  decisionType: text('decision_type').notNull(), // Reclassificação de risco | Aceitação de risco | Encerramento de constatação
  minScore: integer('min_score').notNull().default(1),
  maxScore: integer('max_score').notNull().default(25),
  authority: text('authority').notNull(), // Gerência | Direcção | Comité de risco | Conselho de Administração
  roleCodesJson: jsonb('role_codes_json').$type<string[]>().notNull().default([]),
  sortOrder: integer('sort_order').notNull().default(10),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const grcMonitoringPlan = pgTable(
  'grc_monitoring_plan',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    year: integer('year').notNull(),
    controlId: integer('control_id').references(() => controls.id, { onDelete: 'cascade' }),
    riskId: integer('risk_id').references(() => risks.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    process: text('process').notNull().default(''),
    priority: text('priority').notNull().default('Média'), // Alta | Média | Baixa
    testType: text('test_type').notNull().default('Efectividade'),
    plannedDate: text('planned_date').notNull(),
    ownerName: text('owner_name').notNull().default(''),
    status: text('status').notNull().default('Planeada'), // Planeada | Em curso | Concluída | Adiada | Cancelada
    testId: integer('test_id').references(() => controlTests.id, { onDelete: 'set null' }),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('grc_monitoring_plan_year_idx').on(t.year)]
);

export const kris = pgTable('kris', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  riskId: integer('risk_id').references(() => risks.id, { onDelete: 'set null' }),
  unit: text('unit').notNull().default('%'),
  direction: text('direction').notNull().default('Maior é pior'), // Maior é pior | Menor é pior
  warningThreshold: numeric('warning_threshold', { precision: 15, scale: 2 }).notNull(),
  criticalThreshold: numeric('critical_threshold', { precision: 15, scale: 2 }).notNull(),
  frequency: text('frequency').notNull().default('Mensal'),
  source: text('source').notNull().default('manual'), // manual | key of an automatic metric
  ownerName: text('owner_name').notNull().default(''),
  currentValue: numeric('current_value', { precision: 15, scale: 2 }),
  lastMeasuredAt: timestamp('last_measured_at'),
  alertedLevel: text('alerted_level').notNull().default(''),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const kriMeasurements = pgTable(
  'kri_measurements',
  {
    id: serial('id').primaryKey(),
    kriId: integer('kri_id').references(() => kris.id, { onDelete: 'cascade' }).notNull(),
    value: numeric('value', { precision: 15, scale: 2 }).notNull(),
    level: text('level').notNull(),
    note: text('note').notNull().default(''),
    recordedBy: text('recorded_by').notNull().default('Sistema'),
    measuredAt: timestamp('measured_at').defaultNow().notNull(),
  },
  (t) => [index('kri_measurements_kri_idx').on(t.kriId)]
);

export const vendorRiskAssessments = pgTable(
  'vendor_risk_assessments',
  {
    id: serial('id').primaryKey(),
    vendorId: integer('vendor_id').references(() => vendors.id, { onDelete: 'cascade' }).notNull(),
    assessedAt: text('assessed_at').notNull(),
    scoresJson: jsonb('scores_json').$type<Record<string, number>>().notNull(),
    score: integer('score').notNull(),
    level: text('level').notNull(),
    dataAccess: text('data_access').notNull().default('Nenhum'), // Nenhum | Interno | Confidencial | Dados pessoais
    notes: text('notes').notNull().default(''),
    nextReviewAt: text('next_review_at').notNull(),
    assessorName: text('assessor_name').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('vendor_risk_vendor_idx').on(t.vendorId)]
);

export const drPlans = pgTable('dr_plans', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  serviceName: text('service_name').notNull(),
  ciId: integer('ci_id').references(() => configurationItems.id, { onDelete: 'set null' }),
  criticality: text('criticality').notNull().default('Alta'),
  rtoHours: integer('rto_hours').notNull(),
  rpoHours: integer('rpo_hours').notNull(),
  strategy: text('strategy').notNull().default(''),
  ownerName: text('owner_name').notNull().default(''),
  documentRef: text('document_ref').notNull().default(''),
  testFrequency: text('test_frequency').notNull().default('Anual'),
  lastTestAt: text('last_test_at').notNull().default(''),
  lastTestResult: text('last_test_result').notNull().default(''), // Sucesso | Sucesso parcial | Falhou
  achievedRtoHours: integer('achieved_rto_hours'),
  achievedRpoHours: integer('achieved_rpo_hours'),
  lastTestNotes: text('last_test_notes').notNull().default(''),
  nextTestDue: text('next_test_due').notNull().default(''),
  status: text('status').notNull().default('Activo'), // Activo | Em revisão | Desactivado
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
