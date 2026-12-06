/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { z, ZodTypeAny } from 'zod';
import type { NextFunction, Request, Response } from 'express';

/**
 * Request-body validation (Zod).
 * - Unknown keys are STRIPPED (blocks mass-assignment of columns such as passwordHash, tokenVersion, roleId…)
 * - Every field is type- and size-checked; strict schemas for security-sensitive endpoints.
 */
const MAX_TEXT = 20_000;
const text = (max = MAX_TEXT) => z.string().max(max);
const short = text(300);
const email = z.string().trim().toLowerCase().email().max(254);
const idLike = z.union([z.number().int().nonnegative(), z.string().regex(/^\d{0,12}$/), z.null()]);
const numLike = z.union([z.number().finite(), z.string().regex(/^-?\d{1,15}(\.\d{1,6})?$/), z.literal('')]);
const boolLike = z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]);
const jsonLike = z.union([z.array(z.unknown()).max(500), z.record(z.string(), z.unknown())]);
const scalar = z.union([text(), z.number().finite(), z.boolean(), z.null()]);

const BOOL_FIELDS = new Set([
  'remember', 'isMajor', 'isInternal', 'approvalRequired', 'isMilestone', 'helpful', 'mfaEnabled', 'active',
  'businessHoursOnly', 'slaPaused', 'enabled', 'autoForwardNewRequests', 'includeAllDetails', 'rotateInboundSecret',
  'smtpEnabled', 'notifyOnCreate', 'notifyOnForward', 'notifyOnApprove', 'inboundEnabled', 'autoReplyEnabled',
  'rotateInboundMailSecret', 'testSmtpConnection', 'notifyByEmail', 'imapEnabled', 'inboundTls',
]);
const NUM_FIELDS = new Set([
  'acquisitionValue', 'availabilityPct', 'cpuLoad', 'memoryLoad', 'latencyMs', 'performanceScore', 'contractValue',
  'actualAmount', 'budgetAmount', 'roiPercent', 'likelihood', 'budget', 'progressPct', 'firstResponseMinutes',
  'resolutionMinutes', 'escalationPercent', 'satisfactionScore', 'smtpPort', 'inboundPort', 'proposalValue', 'renewYears',
  'hours', 'cost', 'capacity', 'score', 'estimatedCost',
]);
const JSON_FIELDS = new Set(['fiveWhysJson', 'ishikawaJson', 'linkedIncidentIds', 'formDataJson', 'notificationPrefs', 'permissionsJson', 'value', 'timelineEntry', 'history', 'attachments', 'context']);
const LONG_FIELDS = new Set(['autoReplyTemplate', 'description', 'content', 'body', 'bodyText', 'message', 'implementationPlan', 'rollbackPlan', 'impactAnalysis', 'postIncidentReport', 'recoveryPlan', 'commPlan', 'remediationPlan', 'executionNotes', 'controlDescription', 'mitigationPlan', 'summary', 'note', 'resolutionSummary', 'rootCause']);

function fieldSchema(name: string): ZodTypeAny {
  if (BOOL_FIELDS.has(name)) return boolLike;
  if (NUM_FIELDS.has(name)) return numLike;
  if (name === 'impact') return z.union([short, z.number().int().min(1).max(5)]); // ticket text OR risk 1-5
  if (JSON_FIELDS.has(name)) return z.union([jsonLike, text(), z.null()]);
  if (/Id$/.test(name)) return idLike;
  if (LONG_FIELDS.has(name)) return z.union([text(50_000), z.null()]);
  return scalar;
}

function generic(fields: string[]) {
  return z.object(Object.fromEntries(fields.map((f) => [f, fieldSchema(f).optional()]))).strip();
}

const pwd = z.string().min(1).max(128);
const totp = z.string().regex(/^\d{6}$/, 'Código de 6 dígitos.');
const prefs = z.object({ inApp: z.boolean(), email: z.boolean(), teams: z.boolean(), slaAlerts: z.boolean(), approvals: z.boolean() }).partial();
const permissions = z.record(z.string().max(64), z.array(z.string().max(32)).max(20)).refine((p) => Object.keys(p).length <= 64);

/** Strict schemas for security-sensitive endpoints. */
const STRICT: Record<string, ZodTypeAny> = {
  'POST /auth/bootstrap-admin': z.object({ email, password: pwd, setupToken: z.string().max(200).optional() }).strip(),
  'POST /auth/login': z.object({ email: z.string().max(254), password: pwd, mfaCode: z.string().max(10).optional(), remember: z.boolean().optional() }).strip(),
  'POST /auth/demo-login': z.object({ userId: z.coerce.number().int().positive() }).strip(),
  'POST /auth/recover-password': z.object({ email: z.string().max(254) }).strip(),
  'PATCH /auth/preferences': z.object({ notificationPrefs: prefs.optional(), newPassword: z.string().max(128).optional(), currentPassword: z.string().max(128).optional() }).strip(),
  'POST /auth/mfa/confirm': z.object({ code: totp }).strip(),
  'POST /auth/mfa/disable': z.object({ code: z.string().max(10).optional() }).strip(),
  'POST /users': z.object({
    email, fullName: z.string().trim().min(2).max(120), roleId: idLike, departmentId: idLike.optional(), teamId: idLike.optional(),
    jobTitle: short.optional(), phone: z.string().max(40).optional(), mfaEnabled: boolLike.optional(), initialPassword: z.string().max(128).optional(),
  }).strip(),
  'PATCH /users/:id': z.object({
    fullName: z.string().trim().min(2).max(120).optional(), email: email.optional(), jobTitle: short.optional(),
    phone: z.string().max(40).optional(), roleId: idLike.optional(), departmentId: idLike.optional(), teamId: idLike.optional(),
    status: z.enum(['Activo', 'Bloqueado', 'Desactivado', 'Suspenso']).optional(),
  }).strip(),
  'POST /users/:id/reset-password': z.object({ newPassword: z.string().max(128).optional() }).strip(),
  'POST /users/:id/unlock': z.object({}).strip(),
  'POST /users/:id/reset-mfa': z.object({}).strip(),
  'POST /users/:id/revoke-sessions': z.object({}).strip(),
  'PATCH /roles/:id': z.object({
    name: z.string().trim().min(2).max(80).optional(), description: short.optional(),
    dataScope: z.enum(['own', 'team', 'department', 'all']).optional(), permissionsJson: permissions.optional(),
  }).strip(),
  'POST /roles': z.object({
    name: z.string().trim().min(2).max(80), code: z.string().regex(/^[a-z0-9_]{2,40}$/).optional(), description: short.optional(),
    dataScope: z.enum(['own', 'team', 'department', 'all']).optional(), permissionsJson: permissions.optional(),
  }).strip(),
  'POST /tickets': generic(['assetId', 'assigneeId', 'assigneeName', 'departmentId', 'relatedTicketId', 'requesterName', 'serviceId', 'subcategory', 'supportGroup', 'teamId', 'type', 'urgency', 'impact']).extend({
    title: z.string().trim().min(3).max(300), description: z.string().trim().min(1).max(50_000), category: z.string().trim().min(1).max(120),
  }),
  'POST /tickets/:id/comments': z.object({
    body: z.string().trim().min(1).max(10_000), isInternal: boolLike.optional(), attachmentName: z.string().max(255).nullable().optional(), attachmentSize: z.string().max(40).nullable().optional(),
  }).strip(),
  'POST /integrations-hub/send-email': z.object({ to: email, subject: z.string().max(300).optional(), body: z.string().max(50_000).optional(), testSmtpConnection: z.boolean().optional() }).strip(),
  'POST /integrations-hub/outbound-dispatch': z.object({ serviceRequestId: idLike.optional(), customUrl: z.string().url().max(2048).optional().or(z.literal('')) }).strip(),
  'POST /integrations/inbound-request': z.record(z.string(), z.unknown()).refine((o) => Object.keys(o).length <= 100, 'Payload demasiado grande.'),
  'POST /integrations/inbound-email': z
    .object({
      rawMime: z.string().max(6_000_000).optional(),
      fromEmail: email.optional(),
      fromName: z.string().max(200).optional(),
      to: z.string().max(500).optional(),
      subject: z.string().trim().min(1).max(500).optional(),
      bodyText: z.string().max(200_000).optional(),
      bodyHtml: z.string().max(400_000).optional(),
      messageId: z.string().max(300).optional(),
      inReplyTo: z.string().max(300).optional(),
      headers: z.record(z.string(), z.string().max(2000)).optional(),
      attachments: z
        .array(z.union([z.string().max(300), z.object({ fileName: z.string().max(200), contentType: z.string().max(120).optional(), contentBase64: z.string().max(6_000_000) })]))
        .max(20)
        .optional(),
    })
    .strip()
    .refine((o) => Boolean(o.rawMime) || (Boolean(o.fromEmail) && Boolean(o.subject)), 'Envie rawMime ou fromEmail + subject.'),
  'POST /policies': z.object({
    title: z.string().trim().min(3).max(300), docType: z.string().max(40).optional(), summary: z.string().max(2000).optional(), content: z.string().max(200_000).optional(),
    framework: short.optional(), audience: z.string().max(40).optional(), departmentId: idLike.optional().nullable(), ownerId: idLike.optional().nullable(),
    requiresAck: boolLike.optional(), effectiveDate: z.string().max(10).optional(), reviewDate: z.string().max(10).optional(),
    linkedRiskIds: z.array(idLike).max(50).optional(), changeNote: z.string().max(1000).optional(),
  }).strip(),
  'PATCH /policies/:id': z.object({
    title: z.string().trim().min(3).max(300).optional(), docType: z.string().max(40).optional(), summary: z.string().max(2000).optional(), content: z.string().max(200_000).optional(),
    framework: short.optional(), audience: z.string().max(40).optional(), departmentId: idLike.optional().nullable(), ownerId: idLike.optional().nullable(),
    requiresAck: boolLike.optional(), effectiveDate: z.string().max(10).optional(), reviewDate: z.string().max(10).optional(),
    linkedRiskIds: z.array(idLike).max(50).optional(), changeNote: z.string().max(1000).optional(),
  }).strip(),
  'POST /policies/:id/action': z.object({ note: z.string().max(1000).optional() }).strip(),
  'POST /tickets/:id/escalate-incident': z.object({ isMajor: boolLike.optional(), severity: z.enum(['Crítica', 'Alta', 'Média', 'Baixa']).optional(), impactAnalysis: z.string().max(5000).optional() }).strip(),
  'POST /tickets/:id/convert-request': z.object({ catalogItemId: idLike.optional(), requestType: z.string().trim().max(200).optional() }).strip(),
  'POST /tickets/:id/classify': z.object({
    type: z.enum(['Incidente', 'Pedido', 'Pedido de Serviço', 'Dúvida']).optional(), category: z.string().trim().min(2).max(120), subcategory: z.string().trim().max(120).optional(),
    impact: z.string().max(20), urgency: z.string().max(20), serviceId: idLike.optional().nullable(), assetId: idLike.optional().nullable(),
    critical: boolLike.optional(), route: boolLike.optional(),
  }).strip(),
  'POST /tickets/:id/route': z.object({ teamId: idLike.optional().nullable(), assigneeId: idLike.optional().nullable() }).strip(),
  'PATCH /tickets/:id/investigation': z.object({
    checks: z.array(z.object({ key: z.string().trim().min(1).max(40), label: z.string().max(120).optional(), status: z.string().max(40), notes: z.string().max(4000).optional() }).strip()).min(1).max(20),
  }).strip(),
  'POST /tickets/:id/resolve': z.object({
    resolutionCode: z.string().max(120), resolutionSummary: z.string().max(10000), rootCause: z.string().max(5000).optional(),
    createKb: boolLike.optional(), skipPendingChecks: boolLike.optional(),
  }).strip(),
  'POST /portal/tickets': z.object({
    title: z.string().trim().min(5).max(200), description: z.string().trim().min(10).max(10000), type: z.enum(['Incidente', 'Pedido']).optional(),
    serviceId: idLike.optional().nullable(), impact: z.string().max(60).optional(), urgency: z.string().max(60).optional(),
  }).strip(),
  'POST /portal/tickets/:id/comments': z.object({ body: z.string().trim().min(1).max(5000) }).strip(),
  'POST /portal/tickets/:id/confirm': z.object({ satisfactionScore: z.coerce.number().int().min(1).max(5).optional() }).strip(),
  'POST /portal/tickets/:id/reopen': z.object({ reason: z.string().trim().min(5).max(2000) }).strip(),
  'POST /routing-rules': z.object({
    name: z.string().trim().min(2).max(120), teamId: idLike, matchCategory: z.string().max(120).optional(), matchPriority: z.string().max(20).optional(),
    matchType: z.string().max(30).optional(), matchServiceId: idLike.optional().nullable(), sortOrder: z.coerce.number().int().optional(), autoAssign: boolLike.optional(), active: boolLike.optional(),
  }).strip(),
  'PATCH /routing-rules/:id': z.object({
    name: z.string().trim().min(2).max(120).optional(), teamId: idLike.optional(), matchCategory: z.string().max(120).optional(), matchPriority: z.string().max(20).optional(),
    matchType: z.string().max(30).optional(), matchServiceId: idLike.optional().nullable(), sortOrder: z.coerce.number().int().optional(), autoAssign: boolLike.optional(), active: boolLike.optional(),
  }).strip(),
  'POST /chat': z.object({
    message: z.string().trim().min(1).max(4000),
    history: z.array(z.object({ role: z.enum(['user', 'model']), text: z.string().max(4000) })).max(20).optional(),
  }).strip(),
  'PATCH /admin/settings/:key': z.object({ value: z.unknown(), category: short.optional() }).strip(),
};

/** Fields read by each write endpoint (generated from the handlers, kept in sync by tests). */
const FIELDS: Record<string, string[]> = {
  'POST /admin/workflows': ['actionExpr', 'conditionExpr', 'description', 'name', 'triggerEntity'],
  'POST /admin/departments': ['branch', 'code', 'costCenter', 'managerName', 'name', 'unit'],
  'POST /assets': ['acquisitionDate', 'acquisitionValue', 'assetTag', 'brand', 'category', 'currency', 'departmentId', 'ipAddress', 'lifecycleStage', 'location', 'macAddress', 'model', 'name', 'ownerUserId', 'serialNumber', 'status', 'vendorId', 'warrantyEnd'],
  'PATCH /assets/:id': ['lifecycleStage', 'location', 'maintenanceNote', 'ownerUserId', 'status'],
  'POST /cmdb/items': ['assetId', 'ciCode', 'ciType', 'criticality', 'environment', 'name', 'operationalStatus', 'ownerName', 'version'],
  'POST /cmdb/relationships': ['impactWeight', 'notes', 'relationshipType', 'sourceCiId', 'targetCiId'],
  'PATCH /cmdb/items/:id': ['assetId', 'criticality', 'environment', 'operationalStatus', 'version'],
  'PATCH /integrations-hub/external-sd': ['authHeaderName', 'authMode', 'autoForwardNewRequests', 'defaultDepartmentId', 'enabled', 'includeAllDetails', 'outboundApiKey', 'outboundMethod', 'outboundUrl', 'partnerName', 'rotateInboundSecret'],
  'PATCH /integrations-hub/email': ['allowedSenderDomains', 'autoReplyEnabled', 'defaultDepartmentId', 'defaultRequestType', 'inboundEnabled', 'inboundHost', 'inboundMailbox', 'inboundPort', 'inboundProtocol', 'notifyOnApprove', 'notifyOnCreate', 'notifyOnForward', 'rotateInboundMailSecret', 'senderEmail', 'senderName', 'smtpEnabled', 'smtpEncryption', 'smtpHost', 'smtpPassword', 'smtpPort', 'smtpUser', 'emailTicketType', 'emailDefaultImpact', 'emailDefaultUrgency', 'imapEnabled', 'inboundUser', 'inboundPassword', 'inboundTls', 'autoReplySubject', 'autoReplyTemplate'],
  'POST /incidents': ['commPlan', 'commanderName', 'description', 'impactAnalysis', 'isMajor', 'recoveryPlan', 'serviceId', 'severity', 'teamsInvolved', 'ticketId', 'title'],
  'PATCH /incidents/:id': ['commPlan', 'isMajor', 'knownError', 'postIncidentReport', 'recoveryPlan', 'severity', 'status', 'timelineEntry'],
  'POST /problems': ['category', 'description', 'fiveWhysJson', 'ishikawaJson', 'knownErrorCode', 'linkedIncidentIds', 'ownerName', 'priority', 'remediationPlan', 'rootCause', 'serviceId', 'status', 'title', 'workaround'],
  'PATCH /problems/:id': ['effectivenessRating', 'fiveWhysJson', 'ishikawaJson', 'knownErrorCode', 'remediationPlan', 'rootCause', 'status', 'workaround'],
  'POST /changes': ['cabMembers', 'changeType', 'description', 'impactAnalysis', 'implementationPlan', 'maintenanceWindow', 'riskLevel', 'rollbackPlan', 'scheduledEnd', 'scheduledStart', 'serviceId', 'title'],
  'PATCH /changes/:id': ['businessApproval', 'cabStatus', 'executionNotes', 'postValidation', 'status', 'technicalApproval'],
  'POST /knowledge': ['accessLevel', 'category', 'content', 'editorialStatus', 'reviewDate', 'summary', 'tags', 'title'],
  'POST /knowledge/:id/vote': ['helpful'],
  'PATCH /knowledge/:id': ['editorialStatus'],
  'POST /service-catalog': ['approvalRequired', 'availabilityHours', 'category', 'code', 'criticality', 'dependenciesText', 'description', 'name', 'ownerName', 'publicationStatus', 'requirements'],
  'POST /it-operations': ['availabilityPct', 'capacityNote', 'cpuLoad', 'latencyMs', 'maintenanceWindow', 'memoryLoad', 'status', 'targetName', 'targetType'],
  'PATCH /it-operations/:id': ['alertMessage', 'lastIntervention', 'status'],
  'POST /vendors': ['address', 'category', 'contactEmail', 'contactName', 'contactPhone', 'name', 'notes', 'performanceScore', 'proposalCurrency', 'proposalDate', 'proposalSubject', 'proposalValue', 'status', 'taxId', 'website'],
  'PATCH /vendors/:id': ['address', 'category', 'contactEmail', 'contactName', 'contactPhone', 'name', 'notes', 'performanceScore', 'proposalCurrency', 'proposalDate', 'proposalSubject', 'proposalValue', 'status', 'taxId', 'website'],
  'POST /contracts': ['contractValue', 'contractualSla', 'currency', 'endDate', 'servicesCovered', 'startDate', 'status', 'title', 'vendorId'],
  'PATCH /contracts/:id': ['contractValue', 'contractualSla', 'currency', 'endDate', 'renewalType', 'renewYears', 'servicesCovered', 'startDate', 'status', 'title', 'warrantyTerms'],
  'POST /financial': ['actualAmount', 'budgetAmount', 'category', 'contractId', 'currency', 'departmentId', 'description', 'fiscalPeriod', 'invoiceRef', 'recordType', 'roiPercent', 'status', 'varianceNotes', 'vendorId'],
  'PATCH /financial/:id': ['actualAmount', 'budgetAmount', 'category', 'contractId', 'currency', 'departmentId', 'description', 'fiscalPeriod', 'invoiceRef', 'recordType', 'roiPercent', 'status', 'varianceNotes', 'vendorId'],
  'POST /trainings': ['area', 'capacity', 'certification', 'cost', 'currency', 'departmentId', 'endDate', 'hours', 'location', 'modality', 'objective', 'provider', 'startDate', 'status', 'title', 'vendorId'],
  'PATCH /trainings/:id': ['area', 'capacity', 'certification', 'cost', 'currency', 'departmentId', 'endDate', 'hours', 'location', 'modality', 'objective', 'provider', 'startDate', 'status', 'title', 'vendorId'],
  'POST /trainings/:id/participants': ['userId', 'participantName', 'attendance', 'notes'],
  'PATCH /training-participants/:id': ['attendance', 'score', 'certificateCode', 'certificateExpiry', 'notes'],
  'POST /risks': ['category', 'process', 'controlDescription', 'dueDate', 'evidenceRef', 'framework', 'impact', 'likelihood', 'mitigationPlan', 'ownerName', 'status', 'title'],
  'PATCH /risks/:id': ['evidenceRef', 'impact', 'likelihood', 'mitigationPlan', 'process', 'status'],
  'POST /projects': ['budget', 'currency', 'endDate', 'linkedRefs', 'managerName', 'name', 'objective', 'startDate', 'status', 'teamName'],
  'POST /projects/:id/tasks': ['assigneeName', 'dueDate', 'isMilestone', 'priority', 'startDate', 'status', 'title'],
  'PATCH /tasks/:id': ['progressPct', 'status'],
  'PATCH /tickets/:id': ['assigneeId', 'assigneeName', 'description', 'duplicateOfId', 'impact', 'priority', 'resolutionSummary', 'rootCause', 'satisfactionScore', 'slaPaused', 'status', 'supportGroup', 'title', 'urgency'],
  'POST /service-requests': ['catalogItemId', 'estimatedCost', 'formDataJson', 'priority', 'requestType', 'targetDepartmentId', 'targetUserId'],
  'POST /service-requests/:id/forward': ['note', 'notifyByEmail', 'targetDepartmentId', 'targetUserId'],
  'PATCH /service-requests/:id': ['approvalStatus', 'fulfillmentStatus', 'workflowStage'],
  'POST /sla-policies': ['businessHoursOnly', 'calendarName', 'category', 'escalationPercent', 'firstResponseMinutes', 'name', 'priority', 'requestType', 'resolutionMinutes'],
  'PATCH /sla-policies/:id': ['active', 'firstResponseMinutes', 'resolutionMinutes'],
  'POST /triage': ['description', 'title'],
  'POST /rca': ['context', 'description', 'title'],
};

export const SCHEMAS: Record<string, ZodTypeAny> = {
  ...Object.fromEntries(Object.entries(FIELDS).map(([k, f]) => [k, generic(f)])),
  ...STRICT,
};

/** Express middleware: validates and replaces req.body with the parsed (stripped) value. */
export function validate(routeKey: string) {
  const schema = SCHEMAS[routeKey] ?? z.object({}).strip();
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return res.status(400).json({
        error: `Dados inválidos${issue?.path?.length ? ` em "${issue.path.join('.')}"` : ''}: ${issue?.message || 'formato incorrecto'}.`,
      });
    }
    req.body = parsed.data;
    next();
  };
}

/** Validates the body against an inline schema (for routers that declare their own schemas). */
export function validateBody(schema: ZodTypeAny) {
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return res.status(400).json({
        error: `Dados inválidos${issue?.path?.length ? ` em "${issue.path.join('.')}"` : ''}: ${issue?.message || 'formato incorrecto'}.`,
      });
    }
    req.body = parsed.data;
    next();
  };
}
