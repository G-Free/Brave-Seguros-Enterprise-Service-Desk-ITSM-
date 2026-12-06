/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { Router } from 'express';
import { validate } from '../validation.ts';
import {
  contracts,
  db,
  desc,
  eq,
  financialRecords,
  itOperations,
  parseId,
  projectTasks,
  projects,
  recordAuditLog,
  requireAuth,
  requirePermission,
  risks,
  sql,
  vendors,
  sendPage,
  nextSeq,
  departments,
  and,
} from './shared.ts';
import { attachments } from '../../db/schema.ts';
import { dependencyBlocker, recomputeProjectProgress } from './delivery.ts';
import type { AuthRequest } from './shared.ts';

export const router = Router();

// ============================================================================
// 15. MODULE 12 — IT OPERATIONS
// ============================================================================

router.get('/it-operations', requireAuth, requirePermission('it-operations', 'view'), async (req, res) => {
  await sendPage(req, res, itOperations, itOperations.id);
});

router.post('/it-operations', validate('POST /it-operations'), requireAuth, requirePermission('it-operations', 'create'), async (req, res) => {
  try {
    const body = req.body;
    const total = (await nextSeq('it_operations')) - 1; // concurrency-safe numbering
    const [created] = await db
      .insert(itOperations)
      .values({
        checkCode: `MON-${String(total + 10).padStart(3, '0')}`,
        targetName: body.targetName,
        targetType: body.targetType || 'Servidor',
        status: body.status || 'Operacional',
        availabilityPct: String(body.availabilityPct || '99.95'),
        cpuLoad: Number(body.cpuLoad || 30),
        memoryLoad: Number(body.memoryLoad || 45),
        latencyMs: Number(body.latencyMs || 15),
        capacityNote: body.capacityNote || '',
        maintenanceWindow: body.maintenanceWindow || 'Domingos 02:00–04:00 WAT',
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST IT Ops error:', err);
    res.status(500).json({ error: 'Erro ao adicionar monitorização.' });
  }
});

router.patch('/it-operations/:id', validate('PATCH /it-operations/:id'), requireAuth, requirePermission('it-operations', 'edit'), async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const body = req.body;
  const [updated] = await db
    .update(itOperations)
    .set({
      status: body.status,
      lastIntervention: body.lastIntervention,
      alertMessage: body.alertMessage ?? '',
    })
    .where(eq(itOperations.id, id))
    .returning();
  res.json(updated);
});

// ============================================================================
// 16. MODULE 13 — CONTRACT & VENDOR MANAGEMENT
// ============================================================================

router.get('/contracts-vendors', requireAuth, requirePermission('contracts-vendors', 'view'), async (_req, res) => {
  const [vendorRows, contractRows] = await Promise.all([
    db.select().from(vendors).orderBy(vendors.id),
    db.select().from(contracts).orderBy(contracts.endDate),
  ]);
  res.json({ vendors: vendorRows, contracts: contractRows });
});

const VENDOR_STATUSES = ['Activo', 'Proposta recebida', 'Em avaliação', 'Não seleccionado', 'Inactivo'];

function vendorValues(body: any) {
  const v: Record<string, unknown> = {};
  const str = (k: string) => {
    if (body[k] !== undefined && body[k] !== null) v[k] = String(body[k]).trim();
  };
  ['name', 'taxId', 'category', 'contactName', 'contactEmail', 'contactPhone', 'notes', 'website', 'address', 'proposalSubject', 'proposalDate', 'proposalCurrency'].forEach(str);
  if (body.status !== undefined) {
    if (!VENDOR_STATUSES.includes(String(body.status))) throw Object.assign(new Error('Estado de fornecedor inválido.'), { status: 400 });
    v.status = String(body.status);
  }
  if (body.performanceScore !== undefined && body.performanceScore !== '') {
    v.performanceScore = Math.max(0, Math.min(100, Math.round(Number(body.performanceScore) || 0)));
  }
  if (body.proposalValue !== undefined) v.proposalValue = body.proposalValue === '' || body.proposalValue === null ? null : String(body.proposalValue);
  return v;
}

router.post('/vendors', validate('POST /vendors'), requireAuth, requirePermission('contracts-vendors', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    if (!String(body.name || '').trim()) return res.status(400).json({ error: 'Indique o nome do fornecedor.' });
    const values = vendorValues(body);
    const total = (await nextSeq('vendors')) - 1; // concurrency-safe numbering
    const [created] = await db
      .insert(vendors)
      .values({
        code: `FOR-${String(total + 10).padStart(3, '0')}`,
        name: String(values.name),
        taxId: String(values.taxId || ''),
        category: String(values.category || 'Serviços TI'),
        contactName: String(values.contactName || ''),
        contactEmail: String(values.contactEmail || ''),
        contactPhone: String(values.contactPhone || ''),
        performanceScore: (values.performanceScore as number) ?? (values.status && values.status !== 'Activo' ? 0 : 90),
        status: String(values.status || 'Activo'),
        notes: String(values.notes || ''),
        website: String(values.website || ''),
        address: String(values.address || ''),
        proposalSubject: String(values.proposalSubject || ''),
        proposalDate: String(values.proposalDate || ''),
        proposalValue: (values.proposalValue as string | null) ?? null,
        proposalCurrency: String(values.proposalCurrency || 'AOA'),
      })
      .returning();
    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'CREATE',
      entityType: 'Vendor',
      entityId: created.code,
    });
    res.status(201).json(created);
  } catch (err: any) {
    if (err?.status === 400) return res.status(400).json({ error: err.message });
    console.error('POST vendor error:', err);
    res.status(500).json({ error: 'Erro ao criar fornecedor.' });
  }
});

router.patch('/vendors/:id', validate('PATCH /vendors/:id'), requireAuth, requirePermission('contracts-vendors', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const values = vendorValues(req.body);
    if (values.name !== undefined && !values.name) return res.status(400).json({ error: 'O nome não pode ficar vazio.' });
    const [updated] = await db
      .update(vendors)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(vendors.id, id))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Fornecedor não encontrado.' });
    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'UPDATE',
      entityType: 'Vendor',
      entityId: updated.code,
      newValue: { fields: Object.keys(values) },
    });
    res.json(updated);
  } catch (err: any) {
    if (err?.status === 400) return res.status(400).json({ error: err.message });
    console.error('PATCH vendor error:', err);
    res.status(500).json({ error: 'Erro ao actualizar fornecedor.' });
  }
});

router.post('/contracts', validate('POST /contracts'), requireAuth, requirePermission('contracts-vendors', 'create'), async (req, res) => {
  try {
    const body = req.body;
    const total = (await nextSeq('contracts')) - 1; // concurrency-safe numbering
    const [created] = await db
      .insert(contracts)
      .values({
        contractCode: `CTR-${new Date().getFullYear()}-${String(total + 10).padStart(3, '0')}`,
        vendorId: Number(body.vendorId),
        title: body.title,
        servicesCovered: body.servicesCovered || '',
        contractValue: String(body.contractValue || '0'),
        currency: body.currency || 'AOA',
        startDate: body.startDate || '2026-01-01',
        endDate: body.endDate || '2027-01-01',
        contractualSla: body.contractualSla || '99.9%',
        status: body.status || 'Vigente',
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST contract error:', err);
    res.status(500).json({ error: 'Erro ao registar contrato.' });
  }
});

function addYears(date: string, years: number) {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : new Date();
  const n = Math.max(1, Math.min(10, Math.round(years) || 1));
  base.setUTCFullYear(base.getUTCFullYear() + n);
  return base.toISOString().slice(0, 10);
}

router.get('/contracts/:id', requireAuth, requirePermission('contracts-vendors', 'view'), async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const [contract] = await db.select().from(contracts).where(eq(contracts.id, id));
  if (!contract) return res.status(404).json({ error: 'Contrato não encontrado.' });
  const [vendor] = await db.select().from(vendors).where(eq(vendors.id, contract.vendorId));
  const linkedFinance = await db
    .select({ id: financialRecords.id, refCode: financialRecords.refCode, description: financialRecords.description, actualAmount: financialRecords.actualAmount, currency: financialRecords.currency })
    .from(financialRecords)
    .where(eq(financialRecords.contractId, id));
  res.json({ contract, vendor: vendor || null, linkedFinance });
});

router.patch('/contracts/:id', validate('PATCH /contracts/:id'), requireAuth, requirePermission('contracts-vendors', 'edit'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(contracts).where(eq(contracts.id, id));
    if (!existing) return res.status(404).json({ error: 'Contrato não encontrado.' });
    const body = req.body;
    const [updated] = await db
      .update(contracts)
      .set({
        status: body.status ?? existing.status,
        endDate: body.renewYears ? addYears(existing.endDate, Number(body.renewYears)) : body.endDate ?? existing.endDate,
        contractualSla: body.contractualSla ?? existing.contractualSla,
        title: body.title ?? existing.title,
        servicesCovered: body.servicesCovered ?? existing.servicesCovered,
        contractValue: body.contractValue !== undefined && body.contractValue !== '' ? String(body.contractValue) : existing.contractValue,
        currency: body.currency ?? existing.currency,
        startDate: body.startDate ?? existing.startDate,
        renewalType: body.renewalType ?? existing.renewalType,
        warrantyTerms: body.warrantyTerms ?? existing.warrantyTerms,
      })
      .where(eq(contracts.id, id))
      .returning();
    res.json(updated);
  } catch (err) {
    console.error('PATCH contract error:', err);
    res.status(500).json({ error: 'Erro ao actualizar contrato.' });
  }
});

// ============================================================================
// 17. MODULE 14 — IT FINANCIAL MANAGEMENT (AOA / USD / EUR)
// ============================================================================

router.get('/financial', requireAuth, requirePermission('it-financial', 'view'), async (req, res) => {
  await sendPage(req, res, financialRecords, desc(financialRecords.createdAt));
});

const FIN_STATUSES = ['Planeado', 'Aprovado', 'Em execução', 'Pago', 'Cancelado'];

router.get('/financial/:id', requireAuth, requirePermission('it-financial', 'view'), async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const [record] = await db.select().from(financialRecords).where(eq(financialRecords.id, id));
  if (!record) return res.status(404).json({ error: 'Lançamento não encontrado.' });
  const [dept] = record.departmentId ? await db.select().from(departments).where(eq(departments.id, record.departmentId)) : [];
  const [vendor] = record.vendorId ? await db.select().from(vendors).where(eq(vendors.id, record.vendorId)) : [];
  const [contract] = record.contractId ? await db.select().from(contracts).where(eq(contracts.id, record.contractId)) : [];
  const docs = async (type: string, entityId?: number | null) =>
    entityId
      ? db
          .select({ id: attachments.id, category: attachments.category, fileName: attachments.fileName, createdAt: attachments.createdAt })
          .from(attachments)
          .where(and(eq(attachments.entityType, type), eq(attachments.entityId, entityId)))
      : [];
  const [recordDocs, contractDocs] = await Promise.all([docs('financial_record', record.id), docs('contract', record.contractId)]);
  res.json({
    record,
    department: dept ? { id: dept.id, name: dept.name, costCenter: dept.costCenter } : null,
    vendor: vendor ? { id: vendor.id, code: vendor.code, name: vendor.name, status: vendor.status } : null,
    contract: contract || null,
    documents: { record: recordDocs, contract: contractDocs },
  });
});

router.patch('/financial/:id', validate('PATCH /financial/:id'), requireAuth, requirePermission('it-financial', 'edit'), async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const b = req.body;
  if (b.status !== undefined && !FIN_STATUSES.includes(b.status)) return res.status(400).json({ error: 'Estado inválido.' });
  const set: Record<string, unknown> = {};
  for (const k of ['recordType', 'category', 'description', 'currency', 'fiscalPeriod', 'varianceNotes', 'status', 'invoiceRef']) if (b[k] !== undefined) set[k] = b[k];
  for (const k of ['budgetAmount', 'actualAmount', 'roiPercent']) if (b[k] !== undefined && b[k] !== '') set[k] = String(b[k]);
  for (const k of ['departmentId', 'vendorId', 'contractId']) if (b[k] !== undefined) set[k] = b[k] ? Number(b[k]) : null;
  if (!Object.keys(set).length) return res.status(400).json({ error: 'Nada para actualizar.' });
  const [updated] = await db.update(financialRecords).set(set).where(eq(financialRecords.id, id)).returning();
  if (!updated) return res.status(404).json({ error: 'Lançamento não encontrado.' });
  await recordAuditLog({
    actorId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorRole: req.authUser!.roleName,
    operation: 'UPDATE',
    entityType: 'FinancialRecord',
    entityId: updated.refCode,
    newValue: { fields: Object.keys(set) },
  });
  res.json(updated);
});

router.post('/financial', validate('POST /financial'), requireAuth, requirePermission('it-financial', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const total = (await nextSeq('financial_records')) - 1; // concurrency-safe numbering
    const [created] = await db
      .insert(financialRecords)
      .values({
        refCode: `FIN-${new Date().getFullYear()}-${String(total + 10).padStart(3, '0')}`,
        recordType: body.recordType || 'OPEX',
        category: body.category || 'Licenciamento',
        description: body.description,
        departmentId: body.departmentId ? Number(body.departmentId) : null,
        vendorId: body.vendorId ? Number(body.vendorId) : null,
        contractId: body.contractId ? Number(body.contractId) : null,
        status: FIN_STATUSES.includes(body.status) ? body.status : 'Aprovado',
        invoiceRef: body.invoiceRef || '',
        createdById: req.authUser!.id,
        budgetAmount: String(body.budgetAmount || '0'),
        actualAmount: String(body.actualAmount || '0'),
        currency: body.currency || 'AOA',
        fiscalPeriod: body.fiscalPeriod || '2026-Q4',
        roiPercent: String(body.roiPercent || '0'),
        varianceNotes: body.varianceNotes || '',
      })
      .returning();

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'CREATE',
      entityType: 'FinancialRecord',
      entityId: created.refCode,
    });
    res.status(201).json(created);
  } catch (err) {
    console.error('POST finance error:', err);
    res.status(500).json({ error: 'Erro ao registar movimento financeiro.' });
  }
});

// ============================================================================
// 18. MODULE 15 — IT RISK & COMPLIANCE (5x5 Matrix)
// ============================================================================

router.get('/risks', requireAuth, requirePermission('risk-compliance', 'view'), async (req, res) => {
  await sendPage(req, res, risks, desc(risks.exposureScore));
});

router.post('/risks', validate('POST /risks'), requireAuth, requirePermission('risk-compliance', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const likelihood = Math.min(5, Math.max(1, Number(body.likelihood || 3)));
    const impact = Math.min(5, Math.max(1, Number(body.impact || 3)));
    const score = likelihood * impact;
    const exposureLevel = score >= 15 ? 'Crítico' : score >= 10 ? 'Alto' : score >= 5 ? 'Médio' : 'Baixo';

    const total = (await nextSeq('risks')) - 1; // concurrency-safe numbering
    const [created] = await db
      .insert(risks)
      .values({
        riskCode: `RSK-TI-${String(total + 10).padStart(3, '0')}`,
        title: body.title,
        category: body.category || 'Segurança & Acessos',
        framework: body.framework || 'ISO 27001 / COBIT 2019 / ISO 20000',
        likelihood,
        impact,
        exposureScore: score,
        exposureLevel,
        ownerName: body.ownerName || req.authUser!.fullName,
        process: String(body.process || '').slice(0, 120),
        status: body.status || 'Em Mitigação',
        controlDescription: body.controlDescription || '',
        evidenceRef: body.evidenceRef || '',
        mitigationPlan: body.mitigationPlan || '',
        dueDate: body.dueDate || '2027-01-31',
      })
      .returning();

    res.status(201).json(created);
  } catch (err) {
    console.error('POST risk error:', err);
    res.status(500).json({ error: 'Erro ao registar risco.' });
  }
});

router.patch('/risks/:id', validate('PATCH /risks/:id'), requireAuth, requirePermission('risk-compliance', 'edit'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(risks).where(eq(risks.id, id));
    if (!existing) return res.status(404).json({ error: 'Risco não encontrado.' });
    const body = req.body;
    const likelihood = body.likelihood !== undefined ? Math.min(5, Math.max(1, Number(body.likelihood))) : existing.likelihood;
    const impact = body.impact !== undefined ? Math.min(5, Math.max(1, Number(body.impact))) : existing.impact;
    const score = likelihood * impact;
    const exposureLevel = score >= 15 ? 'Crítico' : score >= 10 ? 'Alto' : score >= 5 ? 'Médio' : 'Baixo';

    const [updated] = await db
      .update(risks)
      .set({
        likelihood,
        impact,
        exposureScore: score,
        exposureLevel,
        status: body.status ?? existing.status,
        process: body.process !== undefined ? String(body.process).slice(0, 120) : existing.process,
        evidenceRef: body.evidenceRef ?? existing.evidenceRef,
        mitigationPlan: body.mitigationPlan ?? existing.mitigationPlan,
      })
      .where(eq(risks.id, id))
      .returning();
    res.json(updated);
  } catch (err) {
    console.error('PATCH risk error:', err);
    res.status(500).json({ error: 'Erro ao actualizar risco.' });
  }
});

// ============================================================================
// 19. MODULE 16 — PROJECTS & TASKS (Kanban & Gantt)
// ============================================================================

router.get('/projects', requireAuth, requirePermission('projects-tasks', 'view'), async (_req, res) => {
  const [projRows, taskRows] = await Promise.all([
    db.select().from(projects).orderBy(projects.id),
    db.select().from(projectTasks).orderBy(projectTasks.id),
  ]);
  res.json({ projects: projRows, tasks: taskRows });
});

router.post('/projects', validate('POST /projects'), requireAuth, requirePermission('projects-tasks', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const total = (await nextSeq('projects')) - 1; // concurrency-safe numbering
    const [created] = await db
      .insert(projects)
      .values({
        projectCode: `PRJ-${new Date().getFullYear()}-${String(total + 10).padStart(2, '0')}`,
        name: body.name,
        objective: body.objective || '',
        managerName: body.managerName || req.authUser!.fullName,
        teamName: body.teamName || 'Engenharia & Sistemas N3',
        status: body.status || 'Em Curso',
        startDate: body.startDate || '2026-12-01',
        endDate: body.endDate || '2027-03-31',
        progressPct: 0,
        budget: String(body.budget || '0'),
        currency: body.currency || 'AOA',
        linkedRefs: body.linkedRefs || '',
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST project error:', err);
    res.status(500).json({ error: 'Erro ao criar projecto.' });
  }
});

router.post('/projects/:id/tasks', validate('POST /projects/:id/tasks'), requireAuth, requirePermission('projects-tasks', 'edit'), async (req: AuthRequest, res) => {
  try {
    const projectId = parseId(req.params.id);
    if (!projectId) return res.status(400).json({ error: 'ID inválido.' });
    const body = req.body;
    const [created] = await db
      .insert(projectTasks)
      .values({
        projectId,
        title: body.title,
        assigneeName: body.assigneeName || req.authUser!.fullName,
        status: body.status || 'Por Fazer',
        priority: body.priority || 'Média',
        startDate: body.startDate || '2026-12-04',
        dueDate: body.dueDate || '2026-12-20',
        progressPct: body.status === 'Concluído' ? 100 : 0,
        isMilestone: Boolean(body.isMilestone),
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST task error:', err);
    res.status(500).json({ error: 'Erro ao criar tarefa.' });
  }
});

router.patch('/tasks/:id', validate('PATCH /tasks/:id'), requireAuth, requirePermission('projects-tasks', 'edit'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const body = req.body;
    const [current] = await db.select().from(projectTasks).where(eq(projectTasks.id, id));
    if (!current) return res.status(404).json({ error: 'Tarefa não encontrada.' });
    if (body.status && body.status !== 'Por Fazer') {
      const siblings = await db.select().from(projectTasks).where(eq(projectTasks.projectId, current.projectId));
      const blocker = dependencyBlocker(current, siblings);
      if (blocker) return res.status(409).json({ error: `Bloqueada: depende de "${blocker.title}", ainda por concluir.` });
    }
    const nextProgress = body.status === 'Concluído' ? 100 : body.status === 'Por Fazer' ? 0 : body.progressPct ?? 50;
    const [updated] = await db
      .update(projectTasks)
      .set({ status: body.status, progressPct: nextProgress })
      .where(eq(projectTasks.id, id))
      .returning();

    if (updated) await recomputeProjectProgress(updated.projectId);
    res.json(updated);
  } catch (err) {
    console.error('PATCH task error:', err);
    res.status(500).json({ error: 'Erro ao actualizar tarefa.' });
  }
});
