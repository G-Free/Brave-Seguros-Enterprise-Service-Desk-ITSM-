/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { Router } from 'express';
import { and, asc, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { requireAnyPermission } from '../authMiddleware.ts';
import { validateBody } from '../validation.ts';
import {
  budgets,
  installedSoftware,
  softwareCatalog,
  complianceObligations,
  controlTests,
  controls,
  grcFindings,
  investmentCases,
  licenseAssignments,
  purchaseOrders,
  riskControls,
  softwareLicenses,
} from '../../db/schema.ts';
import {
  assets,
  configurationItems,
  contracts,
  db,
  departments,
  desc,
  eq,
  financialRecords,
  hasPermission,
  nextSeq,
  nextYearCode,
  notifyModuleTeam,
  notifyUsers,
  parseId,
  recordAuditLog,
  requireAuth,
  requirePermission,
  risks,
  serviceCatalog,
  users,
  vendors,
} from './shared.ts';
import type { AuthRequest, AuthenticatedUser } from './shared.ts';
import { afterControlTest, complianceStatusFor, effectivenessPct, getMethodology, sampleSizeFor } from './grc.ts';

export const router = Router();

/** Software licences live in Activos (Software) and are also managed by Contracts & Vendors. */
const LICENCE_AREAS = ['asset-management', 'contracts-vendors'];

// ---------------------------------------------------------------------------
// Helpers
const id = z.union([z.number().int().positive(), z.string().regex(/^\d{1,12}$/).transform(Number)]);
const optId = z.union([id, z.null(), z.literal('').transform(() => null)]).optional();
const money = z.union([z.number().finite().nonnegative(), z.string().regex(/^\d{1,13}(\.\d{1,2})?$/).transform(Number)]);
const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
const str = (max = 300) => z.string().trim().max(max);
const date = z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')]);

const n = (v: unknown) => Number(v) || 0;
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d: string, days: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);
const daysUntil = (d: string) => (d ? Math.ceil((new Date(`${d}T00:00:00Z`).getTime() - Date.now()) / 86_400_000) : null);

async function audit(req: AuthRequest, operation: string, entityType: string, entityId: string, newValue?: unknown) {
  const u = req.authUser!;
  await recordAuditLog({ actorId: u.id, actorEmail: u.email, actorRole: u.roleName, operation, entityType, entityId, newValue: newValue as any });
}
const isAdmin = (u: AuthenticatedUser) => u.roleCode === 'super_admin';

// ===========================================================================
// SOFTWARE LICENCES & USAGE RIGHTS
// ===========================================================================
const LICENSE_TYPES = ['Por utilizador', 'Por dispositivo', 'Por núcleo', 'Subscrição', 'Site'];
const licenseSchema = z
  .object({
    name: str(200).min(2),
    publisher: str(120).optional(),
    vendorId: optId,
    contractId: optId,
    serviceId: optId,
    departmentId: optId,
    licenseType: z.enum(LICENSE_TYPES as [string, ...string[]]).optional(),
    quantity: int(0, 1_000_000).optional(),
    unitCost: money.optional(),
    annualCost: money.optional(),
    currency: str(5).optional(),
    startDate: date.optional(),
    endDate: date.optional(),
    renewalAlertDays: int(0, 730).optional(),
    usageRights: str(4000).optional(),
    keyReference: str(200).optional(),
    status: z.enum(['Activa', 'A expirar', 'Expirada', 'Cancelada']).optional(),
    notes: str(4000).optional(),
  })
  .strip();

function licenseState(l: typeof softwareLicenses.$inferSelect, assigned: number, detected = 0) {
  // Per-device licences count what the inventory actually finds installed, if that is higher.
  const used = l.licenseType === 'Por dispositivo' ? Math.max(assigned, detected) : assigned;
  const left = daysUntil(l.endDate);
  let status = l.status;
  if (status !== 'Cancelada' && left !== null) status = left < 0 ? 'Expirada' : left <= l.renewalAlertDays ? 'A expirar' : 'Activa';
  const compliance = used > l.quantity ? 'Excesso de utilização' : used === l.quantity ? 'No limite' : 'Conforme';
  return { status, daysToExpiry: left, used, assigned, detectedInstalls: detected, available: Math.max(0, l.quantity - used), compliance, shortfall: Math.max(0, used - l.quantity) };
}

/** Machines where the inventory found software linked to each licence (catalogue → licence). */
async function detectedInstallsByLicense() {
  const rows = await db
    .select({ licenseId: softwareCatalog.licenseId, machines: sql<number>`count(distinct ${installedSoftware.assetId})` })
    .from(installedSoftware)
    .innerJoin(softwareCatalog, eq(installedSoftware.catalogId, softwareCatalog.id))
    .where(and(isNull(installedSoftware.removedAt), isNotNull(softwareCatalog.licenseId)))
    .groupBy(softwareCatalog.licenseId);
  return new Map(rows.map((r) => [r.licenseId!, Number(r.machines)]));
}

router.get('/licenses', requireAuth, requireAnyPermission(LICENCE_AREAS, 'view'), async (_req, res) => {
  const [rows, counts, vend, detected] = await Promise.all([
    db.select().from(softwareLicenses).orderBy(asc(softwareLicenses.name)),
    db.select({ licenseId: licenseAssignments.licenseId }).from(licenseAssignments),
    db.select({ id: vendors.id, name: vendors.name }).from(vendors),
    detectedInstallsByLicense(),
  ]);
  const used = new Map<number, number>();
  for (const c of counts) used.set(c.licenseId, (used.get(c.licenseId) || 0) + 1);
  const vName = new Map(vend.map((v) => [v.id, v.name]));
  res.json(rows.map((l) => ({ ...l, vendorName: l.vendorId ? vName.get(l.vendorId) || '' : '', ...licenseState(l, used.get(l.id) || 0, detected.get(l.id) || 0) })));
});

router.get('/licenses/:id', requireAuth, requireAnyPermission(LICENCE_AREAS, 'view'), async (req, res) => {
  const lid = parseId(req.params.id);
  if (!lid) return res.status(400).json({ error: 'ID inválido.' });
  const [l] = await db.select().from(softwareLicenses).where(eq(softwareLicenses.id, lid));
  if (!l) return res.status(404).json({ error: 'Licença não encontrada.' });
  const assigned = await db
    .select({
      id: licenseAssignments.id,
      assetId: licenseAssignments.assetId,
      userId: licenseAssignments.userId,
      notes: licenseAssignments.notes,
      createdAt: licenseAssignments.createdAt,
      assetTag: assets.assetTag,
      assetName: assets.name,
      userName: users.fullName,
    })
    .from(licenseAssignments)
    .leftJoin(assets, eq(licenseAssignments.assetId, assets.id))
    .leftJoin(users, eq(licenseAssignments.userId, users.id))
    .where(eq(licenseAssignments.licenseId, lid))
    .orderBy(desc(licenseAssignments.createdAt));
  const contract = l.contractId ? (await db.select().from(contracts).where(eq(contracts.id, l.contractId)))[0] || null : null;
  const detected = (await detectedInstallsByLicense()).get(lid) || 0;
  res.json({ license: { ...l, ...licenseState(l, assigned.length, detected) }, assignments: assigned, contract });
});

router.post('/licenses', validateBody(licenseSchema), requireAuth, requireAnyPermission(LICENCE_AREAS, 'create'), async (req: AuthRequest, res) => {
  const b = req.body;
  const code = nextYearCode('LIC', await nextSeq('software_licenses'));
  const qty = b.quantity ?? 1;
  const unit = b.unitCost ?? 0;
  const [row] = await db
    .insert(softwareLicenses)
    .values({ ...b, code, quantity: qty, unitCost: String(unit), annualCost: String(b.annualCost ?? qty * unit) })
    .returning();
  await audit(req, 'CREATE', 'SoftwareLicense', code);
  res.status(201).json(row);
});

router.patch('/licenses/:id', validateBody(licenseSchema.partial()), requireAuth, requireAnyPermission(LICENCE_AREAS, 'edit'), async (req: AuthRequest, res) => {
  const lid = parseId(req.params.id);
  if (!lid) return res.status(400).json({ error: 'ID inválido.' });
  const b = { ...req.body } as Record<string, unknown>;
  for (const k of ['unitCost', 'annualCost']) if (b[k] !== undefined) b[k] = String(b[k]);
  const [row] = await db.update(softwareLicenses).set({ ...b, updatedAt: new Date() }).where(eq(softwareLicenses.id, lid)).returning();
  if (!row) return res.status(404).json({ error: 'Licença não encontrada.' });
  await audit(req, 'UPDATE', 'SoftwareLicense', row.code, b);
  res.json(row);
});

router.post(
  '/licenses/:id/assignments',
  validateBody(z.object({ assetId: optId, userId: optId, notes: str(500).optional(), allowOverAllocation: z.boolean().optional() }).strip()),
  requireAuth,
  requireAnyPermission(LICENCE_AREAS, 'edit'),
  async (req: AuthRequest, res) => {
    const lid = parseId(req.params.id);
    if (!lid) return res.status(400).json({ error: 'ID inválido.' });
    const { assetId, userId, notes, allowOverAllocation } = req.body;
    if (!assetId && !userId) return res.status(400).json({ error: 'Indique o activo ou o utilizador.' });
    const [l] = await db.select().from(softwareLicenses).where(eq(softwareLicenses.id, lid));
    if (!l) return res.status(404).json({ error: 'Licença não encontrada.' });
    if (l.licenseType === 'Por dispositivo' && !assetId) return res.status(400).json({ error: 'Licença por dispositivo: associe a um activo.' });
    if (l.licenseType === 'Por utilizador' && !userId) return res.status(400).json({ error: 'Licença por utilizador: associe a um utilizador.' });
    const current = await db.select().from(licenseAssignments).where(eq(licenseAssignments.licenseId, lid));
    if (current.some((a) => (assetId && a.assetId === assetId) || (userId && a.userId === userId)))
      return res.status(409).json({ error: 'Já está associada a esta licença.' });
    if (l.licenseType !== 'Site' && current.length >= l.quantity && !allowOverAllocation)
      return res.status(409).json({ error: `Sem direitos disponíveis (${current.length}/${l.quantity}). Adquira mais licenças ou confirme a excepção.` });
    if (assetId && !(await db.select({ id: assets.id }).from(assets).where(eq(assets.id, assetId)))[0]) return res.status(400).json({ error: 'Activo inexistente.' });
    if (userId && !(await db.select({ id: users.id }).from(users).where(eq(users.id, userId)))[0]) return res.status(400).json({ error: 'Utilizador inexistente.' });
    const [row] = await db.insert(licenseAssignments).values({ licenseId: lid, assetId: assetId || null, userId: userId || null, notes: notes || '', assignedById: req.authUser!.id }).returning();
    await audit(req, 'ASSIGN', 'SoftwareLicense', l.code, { assetId, userId });
    res.status(201).json(row);
  }
);

router.delete('/license-assignments/:id', requireAuth, requireAnyPermission(LICENCE_AREAS, 'edit'), async (req: AuthRequest, res) => {
  const aid = parseId(req.params.id);
  if (!aid) return res.status(400).json({ error: 'ID inválido.' });
  const [row] = await db.delete(licenseAssignments).where(eq(licenseAssignments.id, aid)).returning();
  if (!row) return res.status(404).json({ error: 'Associação não encontrada.' });
  await audit(req, 'UNASSIGN', 'SoftwareLicense', String(row.licenseId));
  res.json({ ok: true });
});

/** Licences installed on an asset (shown in the asset detail). */
router.get('/assets/:id/licenses', requireAuth, requirePermission('asset-management', 'view'), async (req, res) => {
  const aid = parseId(req.params.id);
  if (!aid) return res.status(400).json({ error: 'ID inválido.' });
  const rows = await db
    .select({ id: licenseAssignments.id, licenseId: softwareLicenses.id, code: softwareLicenses.code, name: softwareLicenses.name, endDate: softwareLicenses.endDate })
    .from(licenseAssignments)
    .innerJoin(softwareLicenses, eq(licenseAssignments.licenseId, softwareLicenses.id))
    .where(eq(licenseAssignments.assetId, aid));
  res.json(rows);
});

// ===========================================================================
// IT FINANCIAL: BUDGET, PURCHASE ORDERS, INVESTMENTS, COST BY SERVICE
// ===========================================================================
const FIN_CATEGORIES = ['Licenciamento', 'Infra-estrutura', 'Manutenção', 'Fornecedores', 'Projectos', 'Formação', 'Comunicações', 'Segurança'];
const budgetSchema = z
  .object({
    fiscalYear: int(2020, 2100),
    name: str(200).min(2),
    recordType: z.enum(['OPEX', 'CAPEX']).optional(),
    category: str(80).optional(),
    departmentId: optId,
    serviceId: optId,
    plannedAmount: money,
    currency: str(5).optional(),
    ownerName: str(120).optional(),
    status: z.enum(['Proposto', 'Aprovado', 'Revisto', 'Fechado']).optional(),
    notes: str(4000).optional(),
  })
  .strip();

/** Actual = paid/approved financial records in the same year, type and category (and department/service when set). */
async function budgetExecution(year: number) {
  const [bs, fin, pos] = await Promise.all([
    db.select().from(budgets).where(eq(budgets.fiscalYear, year)).orderBy(asc(budgets.code)),
    db.select().from(financialRecords),
    db.select().from(purchaseOrders).where(inArray(purchaseOrders.status, ['Aprovada', 'Encomendada'])),
  ]);
  const yearFin = fin.filter((f) => String(f.fiscalPeriod).startsWith(String(year)) && f.status !== 'Cancelado');
  return bs.map((b) => {
    const matches = yearFin.filter(
      (f) =>
        f.recordType === b.recordType &&
        f.category === b.category &&
        (!b.departmentId || f.departmentId === b.departmentId) &&
        (!b.serviceId || f.serviceId === b.serviceId)
    );
    const actual = matches.reduce((s, f) => s + n(f.actualAmount), 0);
    const committed = pos.filter((p) => p.budgetId === b.id).reduce((s, p) => s + n(p.totalAmount), 0);
    const planned = n(b.plannedAmount);
    const available = planned - actual - committed;
    return {
      ...b,
      actual,
      committed,
      available,
      consumedPct: planned ? Math.round(((actual + committed) / planned) * 1000) / 10 : 0,
      health: available < 0 ? 'Excedido' : planned && (actual + committed) / planned >= 0.85 ? 'Em risco' : 'Dentro do orçamento',
    };
  });
}

router.get('/budgets', requireAuth, requirePermission('it-financial', 'view'), async (req, res) => {
  const year = Number(req.query.year) || new Date().getFullYear();
  const rows = await budgetExecution(year);
  const sum = (k: 'actual' | 'committed' | 'available') => rows.reduce((s, r) => s + r[k], 0);
  res.json({
    year,
    categories: FIN_CATEGORIES,
    rows,
    totals: { planned: rows.reduce((s, r) => s + n(r.plannedAmount), 0), actual: sum('actual'), committed: sum('committed'), available: sum('available') },
  });
});

router.post('/budgets', validateBody(budgetSchema), requireAuth, requirePermission('it-financial', 'create'), async (req: AuthRequest, res) => {
  const b = req.body;
  const code = `ORC-${b.fiscalYear}-${String(await nextSeq('budgets')).padStart(3, '0')}`;
  const [row] = await db.insert(budgets).values({ ...b, code, plannedAmount: String(b.plannedAmount), createdById: req.authUser!.id }).returning();
  await audit(req, 'CREATE', 'Budget', code);
  res.status(201).json(row);
});

router.patch('/budgets/:id', validateBody(budgetSchema.partial()), requireAuth, requirePermission('it-financial', 'edit'), async (req: AuthRequest, res) => {
  const bid = parseId(req.params.id);
  if (!bid) return res.status(400).json({ error: 'ID inválido.' });
  const b = { ...req.body } as Record<string, unknown>;
  if (b.status === 'Aprovado' && !hasPermission(req.authUser!.permissions, 'it-financial', 'approve') && !isAdmin(req.authUser!))
    return res.status(403).json({ error: 'Só quem aprova despesas pode aprovar o orçamento.' });
  if (b.plannedAmount !== undefined) b.plannedAmount = String(b.plannedAmount);
  const [row] = await db.update(budgets).set(b).where(eq(budgets.id, bid)).returning();
  if (!row) return res.status(404).json({ error: 'Rubrica não encontrada.' });
  await audit(req, 'UPDATE', 'Budget', row.code, b);
  res.json(row);
});

// Purchase orders ----------------------------------------------------------
const poLine = z.object({
  description: str(300).min(2),
  quantity: z.coerce.number().positive().max(100_000),
  unitPrice: z.coerce.number().nonnegative().max(1e13),
  createAsset: z.boolean().optional(),
  assetCategory: str(80).optional(),
});
const poSchema = z
  .object({
    title: str(200).min(3),
    justification: str(4000).optional(),
    vendorId: optId,
    budgetId: optId,
    departmentId: optId,
    serviceId: optId,
    projectId: optId,
    lines: z.array(poLine).min(1).max(50),
    currency: str(5).optional(),
    recordType: z.enum(['OPEX', 'CAPEX']).optional(),
    expectedDate: date.optional(),
    submit: z.boolean().optional(),
  })
  .strip();

router.get('/purchase-orders', requireAuth, requirePermission('it-financial', 'view'), async (_req, res) => {
  const [rows, vend, bud] = await Promise.all([
    db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.createdAt)),
    db.select({ id: vendors.id, name: vendors.name }).from(vendors),
    db.select({ id: budgets.id, code: budgets.code, name: budgets.name }).from(budgets),
  ]);
  const vName = new Map(vend.map((v) => [v.id, v.name]));
  const bName = new Map(bud.map((b) => [b.id, `${b.code} · ${b.name}`]));
  res.json(rows.map((p) => ({ ...p, vendorName: p.vendorId ? vName.get(p.vendorId) || '' : '', budgetName: p.budgetId ? bName.get(p.budgetId) || '' : '' })));
});

router.post('/purchase-orders', validateBody(poSchema), requireAuth, requirePermission('it-financial', 'create'), async (req: AuthRequest, res) => {
  const b = req.body;
  const u = req.authUser!;
  const total = b.lines.reduce((s: number, l: any) => s + l.quantity * l.unitPrice, 0);
  if (b.budgetId) {
    const [bud] = await db.select().from(budgets).where(eq(budgets.id, b.budgetId));
    if (!bud) return res.status(400).json({ error: 'Rubrica orçamental inexistente.' });
  }
  const code = nextYearCode('OC', await nextSeq('purchase_orders'));
  const [row] = await db
    .insert(purchaseOrders)
    .values({
      code,
      title: b.title,
      justification: b.justification || '',
      vendorId: b.vendorId || null,
      budgetId: b.budgetId || null,
      departmentId: b.departmentId || u.departmentId,
      serviceId: b.serviceId || null,
      projectId: b.projectId || null,
      linesJson: b.lines,
      totalAmount: String(Math.round(total * 100) / 100),
      currency: b.currency || 'AOA',
      recordType: b.recordType || 'CAPEX',
      expectedDate: b.expectedDate || '',
      status: b.submit ? 'Pendente aprovação' : 'Rascunho',
      requestedById: u.id,
      requestedByName: u.fullName,
    })
    .returning();
  if (b.submit) {
    await notifyModuleTeam('it-financial', { eventType: 'Aprovação', title: `${code} a aguardar aprovação`, message: `${b.title} — ${total.toLocaleString('pt-PT')} ${row.currency}`, linkModule: 'it-financial', linkEntityId: code });
  }
  await audit(req, 'CREATE', 'PurchaseOrder', code);
  res.status(201).json(row);
});

const PO_TRANSITIONS: Record<string, string[]> = {
  submit: ['Rascunho', 'Rejeitada'],
  approve: ['Pendente aprovação'],
  reject: ['Pendente aprovação'],
  order: ['Aprovada'],
  receive: ['Encomendada'],
  cancel: ['Rascunho', 'Pendente aprovação', 'Aprovada', 'Encomendada'],
};

router.post(
  '/purchase-orders/:id/:action',
  validateBody(z.object({ note: str(2000).optional(), invoiceRef: str(120).optional(), overrideBudget: z.boolean().optional() }).strip()),
  requireAuth,
  requirePermission('it-financial', 'edit'),
  async (req: AuthRequest, res) => {
    const pid = parseId(req.params.id);
    const action = String(req.params.action);
    if (!pid || !PO_TRANSITIONS[action]) return res.status(400).json({ error: 'Pedido inválido.' });
    const [po] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, pid));
    if (!po) return res.status(404).json({ error: 'Ordem de compra não encontrada.' });
    if (!PO_TRANSITIONS[action].includes(po.status)) return res.status(409).json({ error: `Não é possível "${action}" uma ordem em "${po.status}".` });
    const u = req.authUser!;
    const note = req.body.note || '';
    const set: Partial<typeof purchaseOrders.$inferInsert> = {};

    if (action === 'approve' || action === 'reject') {
      if (!hasPermission(u.permissions, 'it-financial', 'approve') && !isAdmin(u)) return res.status(403).json({ error: 'O seu perfil não aprova despesas.' });
      if (po.requestedById === u.id && !isAdmin(u)) return res.status(403).json({ error: 'Segregação de funções: quem pede não pode aprovar.' });
      if (action === 'reject' && note.trim().length < 5) return res.status(400).json({ error: 'Indique o motivo da rejeição.' });
      if (action === 'approve' && po.budgetId && !req.body.overrideBudget) {
        const [exec] = (await budgetExecution((await db.select().from(budgets).where(eq(budgets.id, po.budgetId)))[0]?.fiscalYear || 0)).filter((b) => b.id === po.budgetId);
        if (exec && exec.available < n(po.totalAmount))
          return res.status(409).json({ error: `Orçamento insuficiente na rubrica ${exec.code}: disponível ${exec.available.toLocaleString('pt-PT')} ${po.currency}.`, budgetShortfall: true });
      }
      Object.assign(set, { status: action === 'approve' ? 'Aprovada' : 'Rejeitada', approvedById: u.id, approvedAt: new Date(), decisionNote: note });
      await notifyUsers([po.requestedById], { eventType: 'Aprovação', title: `${po.code} ${action === 'approve' ? 'aprovada' : 'rejeitada'}`, message: note || po.title, linkModule: 'it-financial', linkEntityId: po.code });
    } else if (action === 'submit') {
      set.status = 'Pendente aprovação';
      await notifyModuleTeam('it-financial', { eventType: 'Aprovação', title: `${po.code} a aguardar aprovação`, message: po.title, linkModule: 'it-financial', linkEntityId: po.code });
    } else if (action === 'order') {
      Object.assign(set, { status: 'Encomendada', orderedAt: new Date() });
    } else if (action === 'cancel') {
      Object.assign(set, { status: 'Cancelada', decisionNote: note });
    } else if (action === 'receive') {
      // Receipt books the actual cost and (optionally) registers the assets bought.
      const bud = po.budgetId ? (await db.select().from(budgets).where(eq(budgets.id, po.budgetId)))[0] : null;
      const year = new Date().getFullYear();
      const quarter = Math.floor(new Date().getMonth() / 3) + 1;
      const finSeq = (await nextSeq('financial_records')) - 1;
      const [fin] = await db
        .insert(financialRecords)
        .values({
          refCode: `FIN-${year}-${String(finSeq + 10).padStart(3, '0')}`,
          recordType: bud?.recordType || po.recordType,
          category: bud?.category || 'Fornecedores',
          description: `${po.code} — ${po.title}`,
          departmentId: bud?.departmentId ?? po.departmentId,
          serviceId: bud?.serviceId ?? po.serviceId,
          vendorId: po.vendorId,
          budgetAmount: po.totalAmount,
          actualAmount: po.totalAmount,
          currency: po.currency,
          fiscalPeriod: `${year}-Q${quarter}`,
          status: 'Aprovado',
          invoiceRef: req.body.invoiceRef || '',
          createdById: u.id,
        })
        .returning();
      const created: string[] = [];
      for (const line of po.linesJson.filter((l) => l.createAsset)) {
        for (let i = 0; i < Math.min(line.quantity, 50); i++) {
          const seq = (await nextSeq('assets')) - 1;
          const [a] = await db
            .insert(assets)
            .values({
              assetTag: `BRV-AST-${String(seq + 100).padStart(3, '0')}`,
              name: line.description,
              category: line.assetCategory || 'Equipamento',
              brand: '',
              model: '',
              serialNumber: 'Por registar',
              location: 'Armazém TI',
              departmentId: po.departmentId,
              status: 'Em Stock',
              acquisitionDate: today(),
              acquisitionValue: String(line.unitPrice),
              currency: po.currency,
              warrantyEnd: addDays(today(), 730),
              vendorId: po.vendorId,
              lifecycleStage: 'Recebido',
              notes: `Recebido pela ${po.code}`,
            })
            .returning();
          created.push(a.assetTag);
        }
      }
      Object.assign(set, { status: 'Recebida', receivedAt: new Date(), financialRecordId: fin.id, invoiceRef: req.body.invoiceRef || '' });
      await audit(req, 'RECEIVE', 'PurchaseOrder', po.code, { financialRecord: fin.refCode, assets: created });
      const [row] = await db.update(purchaseOrders).set(set).where(eq(purchaseOrders.id, pid)).returning();
      return res.json({ ...row, financialRecordRef: fin.refCode, assetsCreated: created });
    }
    const [row] = await db.update(purchaseOrders).set(set).where(eq(purchaseOrders.id, pid)).returning();
    await audit(req, action.toUpperCase(), 'PurchaseOrder', po.code, { status: row.status, ...(action === 'approve' && req.body.overrideBudget ? { budgetOverride: true } : {}) });
    res.json(row);
  }
);

// Investment analysis ------------------------------------------------------
const investSchema = z
  .object({
    title: str(200).min(3),
    description: str(6000).optional(),
    departmentId: optId,
    serviceId: optId,
    projectId: optId,
    capex: money,
    annualOpex: money.optional(),
    annualBenefit: money,
    years: int(1, 15).optional(),
    discountRate: z.coerce.number().min(0).max(100).optional(),
    currency: str(5).optional(),
    status: z.enum(['Em análise', 'Aprovado', 'Rejeitado', 'Em execução', 'Concluído']).optional(),
    ownerName: str(120).optional(),
  })
  .strip();

export function investmentMetrics(c: { capex: unknown; annualOpex: unknown; annualBenefit: unknown; years: number; discountRate: unknown }) {
  const capex = n(c.capex);
  const net = n(c.annualBenefit) - n(c.annualOpex);
  const r = n(c.discountRate) / 100;
  const years = Math.max(1, c.years);
  let npv = -capex;
  const flows = [-capex];
  for (let y = 1; y <= years; y++) {
    npv += net / Math.pow(1 + r, y);
    flows.push(net);
  }
  const totalNet = net * years;
  const roi = capex ? ((totalNet - capex) / capex) * 100 : null;
  const payback = net > 0 ? capex / net : null;
  // IRR by bisection (when it exists in [-99%, 1000%]).
  const npvAt = (rate: number) => flows.reduce((s, f, i) => s + f / Math.pow(1 + rate, i), 0);
  let irr: number | null = null;
  if (npvAt(-0.99) * npvAt(10) < 0) {
    let lo = -0.99;
    let hi = 10;
    for (let i = 0; i < 80; i++) {
      const mid = (lo + hi) / 2;
      if (npvAt(lo) * npvAt(mid) <= 0) hi = mid;
      else lo = mid;
    }
    irr = Math.round(((lo + hi) / 2) * 1000) / 10;
  }
  return {
    netAnnualBenefit: net,
    npv: Math.round(npv),
    roiPct: roi === null ? null : Math.round(roi * 10) / 10,
    paybackYears: payback === null ? null : Math.round(payback * 10) / 10,
    irrPct: irr,
    recommendation: npv > 0 && (payback ?? Infinity) <= years ? 'Viável' : npv > 0 ? 'Viável a longo prazo' : 'Não viável',
  };
}

router.get('/investments', requireAuth, requirePermission('it-financial', 'view'), async (_req, res) => {
  const rows = await db.select().from(investmentCases).orderBy(desc(investmentCases.createdAt));
  res.json(rows.map((c) => ({ ...c, ...investmentMetrics(c) })));
});

router.post('/investments', validateBody(investSchema), requireAuth, requirePermission('it-financial', 'create'), async (req: AuthRequest, res) => {
  const b = req.body;
  const code = nextYearCode('INV', await nextSeq('investment_cases'));
  const [row] = await db
    .insert(investmentCases)
    .values({
      ...b,
      code,
      capex: String(b.capex),
      annualOpex: String(b.annualOpex ?? 0),
      annualBenefit: String(b.annualBenefit),
      discountRate: String(b.discountRate ?? 15),
      ownerName: b.ownerName || req.authUser!.fullName,
      createdById: req.authUser!.id,
    })
    .returning();
  await audit(req, 'CREATE', 'InvestmentCase', code);
  res.status(201).json({ ...row, ...investmentMetrics(row) });
});

router.patch('/investments/:id', validateBody(investSchema.partial()), requireAuth, requirePermission('it-financial', 'edit'), async (req: AuthRequest, res) => {
  const iid = parseId(req.params.id);
  if (!iid) return res.status(400).json({ error: 'ID inválido.' });
  const b = { ...req.body } as Record<string, unknown>;
  if ((b.status === 'Aprovado' || b.status === 'Rejeitado') && !hasPermission(req.authUser!.permissions, 'it-financial', 'approve') && !isAdmin(req.authUser!))
    return res.status(403).json({ error: 'O seu perfil não aprova investimentos.' });
  for (const k of ['capex', 'annualOpex', 'annualBenefit', 'discountRate']) if (b[k] !== undefined) b[k] = String(b[k]);
  const [row] = await db.update(investmentCases).set(b).where(eq(investmentCases.id, iid)).returning();
  if (!row) return res.status(404).json({ error: 'Caso de investimento não encontrado.' });
  await audit(req, 'UPDATE', 'InvestmentCase', row.code, b);
  res.json({ ...row, ...investmentMetrics(row) });
});

// Cost by service and by department ----------------------------------------
const ASSET_LIFE_YEARS = 4;

router.get('/financial/cost-analysis', requireAuth, requirePermission('it-financial', 'view'), async (req, res) => {
  const year = Number(req.query.year) || new Date().getFullYear();
  const [svc, deps, fin, lic, cis, assetRows, cons] = await Promise.all([
    db.select({ id: serviceCatalog.id, name: serviceCatalog.name, code: serviceCatalog.code }).from(serviceCatalog),
    db.select({ id: departments.id, name: departments.name, costCenter: departments.costCenter }).from(departments),
    db.select().from(financialRecords),
    db.select().from(softwareLicenses),
    db.select({ serviceId: configurationItems.serviceId, assetId: configurationItems.assetId }).from(configurationItems),
    db.select().from(assets),
    db.select({ id: contracts.id, title: contracts.title, value: contracts.contractValue, startDate: contracts.startDate, endDate: contracts.endDate }).from(contracts),
  ]);
  const yearFin = fin.filter((f) => String(f.fiscalPeriod).startsWith(String(year)) && f.status !== 'Cancelado');
  const contractById = new Map(cons.map((c) => [c.id, c]));
  const assetById = new Map(assetRows.map((a) => [a.id, a]));
  const depreciation = (a: (typeof assetRows)[number]) => {
    const acq = Number(String(a.acquisitionDate).slice(0, 4));
    return a.status !== 'Abatido' && acq && year >= acq && year < acq + ASSET_LIFE_YEARS ? n(a.acquisitionValue) / ASSET_LIFE_YEARS : 0;
  };
  const activeLic = (l: (typeof lic)[number]) => l.status !== 'Cancelada' && (!l.endDate || Number(l.endDate.slice(0, 4)) >= year);

  const byService = svc
    .map((s) => {
      const records = yearFin.filter((f) => f.serviceId === s.id);
      const opex = records.filter((f) => f.recordType === 'OPEX').reduce((x, f) => x + n(f.actualAmount), 0);
      const capex = records.filter((f) => f.recordType === 'CAPEX').reduce((x, f) => x + n(f.actualAmount), 0);
      const licenses = lic.filter((l) => l.serviceId === s.id && activeLic(l)).reduce((x, l) => x + n(l.annualCost), 0);
      const assetIds = [...new Set(cis.filter((c) => c.serviceId === s.id && c.assetId).map((c) => c.assetId!))];
      const amort = assetIds.reduce((x, aid) => x + (assetById.get(aid) ? depreciation(assetById.get(aid)!) : 0), 0);
      const contractIds = [...new Set(records.map((f) => f.contractId).filter(Boolean))] as number[];
      const total = opex + capex + licenses + amort;
      return {
        serviceId: s.id,
        code: s.code,
        name: s.name,
        opex,
        capex,
        licenses,
        depreciation: Math.round(amort),
        total: Math.round(total),
        contracts: contractIds.map((cid) => contractById.get(cid)?.title).filter(Boolean),
        assets: assetIds.length,
        lines: records.map((f) => ({ ref: f.refCode, description: f.description, type: f.recordType, category: f.category, amount: n(f.actualAmount) })),
      };
    })
    .filter((s) => s.total > 0)
    .sort((a, b) => b.total - a.total);

  const byDepartment = deps
    .map((d) => {
      const records = yearFin.filter((f) => f.departmentId === d.id);
      const actual = records.reduce((x, f) => x + n(f.actualAmount), 0);
      const planned = records.reduce((x, f) => x + n(f.budgetAmount), 0);
      const licenses = lic.filter((l) => l.departmentId === d.id && activeLic(l)).reduce((x, l) => x + n(l.annualCost), 0);
      return { departmentId: d.id, name: d.name, costCenter: d.costCenter, actual, planned, licenses, total: actual + licenses };
    })
    .filter((d) => d.total > 0 || d.planned > 0)
    .sort((a, b) => b.total - a.total);

  const byCategory = FIN_CATEGORIES.map((c) => ({
    name: c,
    opex: yearFin.filter((f) => f.category === c && f.recordType === 'OPEX').reduce((x, f) => x + n(f.actualAmount), 0),
    capex: yearFin.filter((f) => f.category === c && f.recordType === 'CAPEX').reduce((x, f) => x + n(f.actualAmount), 0),
  })).filter((c) => c.opex + c.capex > 0);

  res.json({ year, assetLifeYears: ASSET_LIFE_YEARS, byService, byDepartment, byCategory });
});

// ===========================================================================
// GRC: CONTROLS, CONTROL TESTS, RESIDUAL RISK, OBLIGATIONS
// ===========================================================================
const FREQ_DAYS: Record<string, number> = { Contínuo: 30, Diário: 30, Semanal: 30, Mensal: 30, Trimestral: 91, Semestral: 182, Anual: 365, Única: 0 };
const EFFECTIVENESS = ['Não avaliado', 'Eficaz', 'Parcialmente eficaz', 'Ineficaz'];
const controlSchema = z
  .object({
    name: str(200).min(3),
    description: str(6000).optional(),
    framework: str(120).optional(),
    domain: str(120).optional(),
    controlType: z.enum(['Preventivo', 'Detectivo', 'Correctivo']).optional(),
    nature: z.enum(['Manual', 'Automático', 'Semi-automático']).optional(),
    frequency: z.enum(Object.keys(FREQ_DAYS) as [string, ...string[]]).optional(),
    ownerName: str(120).optional(),
    designEffectiveness: z.enum(EFFECTIVENESS as [string, ...string[]]).optional(),
    status: z.enum(['Activo', 'Em implementação', 'Desactivado']).optional(),
    nextTestDue: date.optional(),
    riskIds: z.array(id).max(100).optional(),
    process: str(120).optional(),
    criticality: z.enum(['Alta', 'Média', 'Baixa']).optional(),
  })
  .strip();

const level = (score: number) => (score >= 20 ? 'Crítico' : score >= 12 ? 'Alto' : score >= 6 ? 'Médio' : 'Baixo');

/** Suggested residual score: each effective control reduces likelihood; ineffective ones don't count. */
function suggestResidual(r: { likelihood: number; impact: number }, linked: Array<{ operatingEffectiveness: string; designEffectiveness: string; controlType: string }>) {
  let l = r.likelihood;
  let i = r.impact;
  for (const c of linked) {
    const eff = c.operatingEffectiveness !== 'Não avaliado' ? c.operatingEffectiveness : c.designEffectiveness;
    const w = eff === 'Eficaz' ? 1 : eff === 'Parcialmente eficaz' ? 0.5 : 0;
    if (c.controlType === 'Correctivo') i -= w * 0.5;
    else l -= w;
  }
  const rl = Math.max(1, Math.round(l));
  const ri = Math.max(1, Math.round(i));
  return { likelihood: rl, impact: ri, score: rl * ri, level: level(rl * ri) };
}

router.get('/controls', requireAuth, requirePermission('risk-compliance', 'view'), async (_req, res) => {
  const [rows, links, tests] = await Promise.all([
    db.select().from(controls).orderBy(asc(controls.code)),
    db.select().from(riskControls),
    db.select({ controlId: controlTests.controlId }).from(controlTests),
  ]);
  const t = today();
  res.json(
    rows.map((c) => ({
      ...c,
      riskIds: links.filter((l) => l.controlId === c.id).map((l) => l.riskId),
      testsCount: tests.filter((x) => x.controlId === c.id).length,
      testOverdue: Boolean(c.nextTestDue && c.nextTestDue < t && c.status === 'Activo'),
    }))
  );
});

router.get('/controls/:id', requireAuth, requirePermission('risk-compliance', 'view'), async (req, res) => {
  const cid = parseId(req.params.id);
  if (!cid) return res.status(400).json({ error: 'ID inválido.' });
  const [c] = await db.select().from(controls).where(eq(controls.id, cid));
  if (!c) return res.status(404).json({ error: 'Controlo não encontrado.' });
  const [tests, links] = await Promise.all([
    db.select().from(controlTests).where(eq(controlTests.controlId, cid)).orderBy(desc(controlTests.testDate), desc(controlTests.id)),
    db.select({ riskId: riskControls.riskId, code: risks.riskCode, title: risks.title }).from(riskControls).innerJoin(risks, eq(riskControls.riskId, risks.id)).where(eq(riskControls.controlId, cid)),
  ]);
  res.json({ control: c, tests, risks: links });
});

async function setControlRisks(controlId: number, riskIds: number[]) {
  await db.delete(riskControls).where(eq(riskControls.controlId, controlId));
  const valid = riskIds.length ? (await db.select({ id: risks.id }).from(risks).where(inArray(risks.id, riskIds))).map((r) => r.id) : [];
  if (valid.length) await db.insert(riskControls).values(valid.map((riskId) => ({ riskId, controlId })));
}

router.post('/controls', validateBody(controlSchema), requireAuth, requirePermission('risk-compliance', 'create'), async (req: AuthRequest, res) => {
  const { riskIds, ...b } = req.body;
  const code = `CTL-${String(await nextSeq('controls')).padStart(3, '0')}`;
  const [row] = await db.insert(controls).values({ ...b, code, ownerName: b.ownerName || req.authUser!.fullName, nextTestDue: b.nextTestDue || addDays(today(), FREQ_DAYS[b.frequency || 'Trimestral'] || 90) }).returning();
  if (riskIds?.length) await setControlRisks(row.id, riskIds);
  await audit(req, 'CREATE', 'Control', code);
  res.status(201).json(row);
});

router.patch('/controls/:id', validateBody(controlSchema.partial()), requireAuth, requirePermission('risk-compliance', 'edit'), async (req: AuthRequest, res) => {
  const cid = parseId(req.params.id);
  if (!cid) return res.status(400).json({ error: 'ID inválido.' });
  const { riskIds, ...b } = req.body;
  const [row] = Object.keys(b).length ? await db.update(controls).set(b).where(eq(controls.id, cid)).returning() : await db.select().from(controls).where(eq(controls.id, cid));
  if (!row) return res.status(404).json({ error: 'Controlo não encontrado.' });
  if (riskIds) await setControlRisks(cid, riskIds);
  await audit(req, 'UPDATE', 'Control', row.code, req.body);
  res.json(row);
});

router.post(
  '/controls/:id/tests',
  validateBody(
    z
      .object({
        testDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        testType: z.enum(['Desenho', 'Implementação', 'Efectividade']).optional(),
        method: z.enum(['Inspecção', 'Observação', 'Reexecução', 'Inquérito']).optional(),
        population: int(0, 10_000_000).optional(),
        sampleSize: int(0, 100_000).optional(),
        exceptions: int(0, 100_000).optional(),
        result: z.enum(['Eficaz', 'Eficaz com reservas', 'Ineficaz']).optional(),
        maturity: int(1, 5).optional(),
        findings: str(6000).optional(),
        evidenceRef: str(500).optional(),
        actionPlan: str(6000).optional(),
        followUpOfFindingId: optId,
      })
      .strip()
  ),
  requireAuth,
  requirePermission('risk-compliance', 'edit'),
  async (req: AuthRequest, res) => {
    const cid = parseId(req.params.id);
    if (!cid) return res.status(400).json({ error: 'ID inválido.' });
    const [c] = await db.select().from(controls).where(eq(controls.id, cid));
    if (!c) return res.status(404).json({ error: 'Controlo não encontrado.' });
    const b = { ...req.body };
    const m = await getMethodology();
    if (b.population && b.sampleSize && b.sampleSize > b.population) return res.status(400).json({ error: 'A amostra não pode exceder a população.' });
    if (b.population && !b.sampleSize) b.sampleSize = sampleSizeFor(b.population, c.criticality, m.sampling);
    if ((b.exceptions || 0) > (b.sampleSize || 0) && b.sampleSize) return res.status(400).json({ error: 'As excepções não podem exceder a amostra.' });
    const minSample = b.population ? sampleSizeFor(b.population, c.criticality, m.sampling) : 0;
    const pct = effectivenessPct(b.sampleSize || 0, b.exceptions || 0);
    const status = complianceStatusFor(pct, m.thresholds);
    // Result follows the measured effectiveness when there is a sample; otherwise the tester's judgement.
    const result = pct !== null ? (status === 'Conforme' ? 'Eficaz' : status === 'Em avaliação' ? 'Eficaz com reservas' : 'Ineficaz') : b.result;
    if (!result) return res.status(400).json({ error: 'Indique a amostra testada ou o resultado do teste.' });
    if (result !== 'Eficaz' && !String(b.actionPlan || '').trim() && !b.followUpOfFindingId) return res.status(400).json({ error: 'Indique o plano de acção (recomendação) para o controlo não totalmente eficaz.' });
    const u = req.authUser!;
    if (c.ownerName && c.ownerName === u.fullName && !isAdmin(u)) return res.status(403).json({ error: 'Independência: o responsável do controlo não o pode testar.' });
    if (b.followUpOfFindingId) {
      const [f] = await db.select().from(grcFindings).where(eq(grcFindings.id, b.followUpOfFindingId));
      if (!f || f.controlId !== cid) return res.status(400).json({ error: 'A constatação indicada não pertence a este controlo.' });
    }
    const [test] = await db
      .insert(controlTests)
      .values({ ...b, result, testType: b.testType || 'Efectividade', effectivenessPct: pct, complianceStatus: pct === null ? (result === 'Eficaz' ? 'Conforme' : result === 'Ineficaz' ? 'Não conforme' : 'Em avaliação') : status, controlId: cid, testerId: u.id, testerName: u.fullName })
      .returning();
    const operating = result === 'Eficaz' ? 'Eficaz' : result === 'Eficaz com reservas' ? 'Parcialmente eficaz' : 'Ineficaz';
    const set: Record<string, unknown> = { lastTestedAt: b.testDate, nextTestDue: addDays(b.testDate, FREQ_DAYS[c.frequency] || 90), effectivenessPct: pct ?? c.effectivenessPct, complianceStatus: test.complianceStatus };
    if (test.testType === 'Desenho') set.designEffectiveness = operating;
    else set.operatingEffectiveness = operating;
    if (b.maturity) set.maturity = b.maturity;
    await db.update(controls).set(set).where(eq(controls.id, cid));
    if (operating === 'Ineficaz') {
      await notifyModuleTeam('risk-compliance', { eventType: 'Conformidade', title: `${c.code} ineficaz`, message: `${c.name}: ${b.findings || 'teste falhou'}`, linkModule: 'risk-compliance', linkEntityId: c.code });
    }
    const finding = await afterControlTest({ control: c, test, userId: u.id });
    await audit(req, 'TEST', 'Control', c.code, { result, effectivenessPct: pct, status: test.complianceStatus });
    res.status(201).json({ ...test, minSample, finding: finding ? { id: finding.id, code: finding.code, classification: finding.classification, recurrence: Boolean(finding.recurrenceOfId) } : null });
  }
);

router.get('/risks/residual', requireAuth, requirePermission('risk-compliance', 'view'), async (_req, res) => {
  const [rs, links, cs] = await Promise.all([db.select().from(risks).orderBy(asc(risks.riskCode)), db.select().from(riskControls), db.select().from(controls)]);
  const byId = new Map(cs.map((c) => [c.id, c]));
  res.json(
    rs.map((r) => {
      const linked = links.filter((l) => l.riskId === r.id).map((l) => byId.get(l.controlId)!).filter(Boolean);
      const suggested = suggestResidual(r, linked);
      const rl = r.residualLikelihood ?? null;
      const ri = r.residualImpact ?? null;
      const residualScore = rl && ri ? rl * ri : null;
      return {
        id: r.id,
        riskCode: r.riskCode,
        title: r.title,
        category: r.category,
        ownerName: r.ownerName,
        status: r.status,
        treatment: r.treatment,
        process: r.process,
        lastReviewedAt: r.lastReviewedAt,
        inherent: { likelihood: r.likelihood, impact: r.impact, score: r.likelihood * r.impact, level: level(r.likelihood * r.impact) },
        residual: residualScore ? { likelihood: rl, impact: ri, score: residualScore, level: level(residualScore) } : null,
        suggested,
        controls: linked.map((c) => ({ id: c.id, code: c.code, name: c.name, effectiveness: c.operatingEffectiveness !== 'Não avaliado' ? c.operatingEffectiveness : c.designEffectiveness })),
      };
    })
  );
});

router.patch(
  '/risks/:id/residual',
  validateBody(z.object({ residualLikelihood: int(1, 5), residualImpact: int(1, 5), treatment: z.enum(['Mitigar', 'Aceitar', 'Transferir', 'Evitar']).optional() }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'edit'),
  async (req: AuthRequest, res) => {
    const rid = parseId(req.params.id);
    if (!rid) return res.status(400).json({ error: 'ID inválido.' });
    const [r] = await db.select().from(risks).where(eq(risks.id, rid));
    if (!r) return res.status(404).json({ error: 'Risco não encontrado.' });
    const b = req.body;
    if (b.residualLikelihood * b.residualImpact > r.likelihood * r.impact) return res.status(400).json({ error: 'O risco residual não pode ser superior ao inerente.' });
    if (b.treatment === 'Aceitar' && b.residualLikelihood * b.residualImpact >= 12 && !hasPermission(req.authUser!.permissions, 'risk-compliance', 'approve') && !isAdmin(req.authUser!))
      return res.status(403).json({ error: 'Aceitar um risco residual alto exige aprovação de quem tem poder de aprovação.' });
    const [row] = await db.update(risks).set(b).where(eq(risks.id, rid)).returning();
    await audit(req, 'RESIDUAL', 'Risk', r.riskCode, b);
    res.json(row);
  }
);

// Obligations ----------------------------------------------------------------
const obligationSchema = z
  .object({
    title: str(250).min(3),
    source: z.enum(['Lei', 'Regulador', 'Contrato', 'Norma interna']).optional(),
    regulator: str(120).optional(),
    reference: str(200).optional(),
    description: str(6000).optional(),
    ownerName: str(120).optional(),
    frequency: z.enum(['Única', 'Mensal', 'Trimestral', 'Semestral', 'Anual']).optional(),
    nextDueDate: date.optional(),
    status: z.enum(['Cumprida', 'Em curso', 'Em atraso', 'Não aplicável']).optional(),
    controlIds: z.array(id).max(100).optional(),
  })
  .strip();
const FREQ_MONTHS: Record<string, number> = { Única: 0, Mensal: 1, Trimestral: 3, Semestral: 6, Anual: 12 };
const addMonths = (d: string, m: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCMonth(x.getUTCMonth() + m);
  return x.toISOString().slice(0, 10);
};

function obligationState(o: typeof complianceObligations.$inferSelect) {
  const left = daysUntil(o.nextDueDate);
  const status = o.status === 'Não aplicável' || o.status === 'Cumprida' ? o.status : left !== null && left < 0 ? 'Em atraso' : o.status;
  return { status, daysToDue: left };
}

router.get('/obligations', requireAuth, requirePermission('risk-compliance', 'view'), async (_req, res) => {
  const rows = await db.select().from(complianceObligations).orderBy(asc(complianceObligations.nextDueDate));
  res.json(rows.map((o) => ({ ...o, ...obligationState(o) })));
});

router.post('/obligations', validateBody(obligationSchema), requireAuth, requirePermission('risk-compliance', 'create'), async (req: AuthRequest, res) => {
  const { controlIds, ...b } = req.body;
  const code = `OBR-${String(await nextSeq('compliance_obligations')).padStart(3, '0')}`;
  const [row] = await db.insert(complianceObligations).values({ ...b, code, controlIdsJson: controlIds || [], ownerName: b.ownerName || req.authUser!.fullName }).returning();
  await audit(req, 'CREATE', 'Obligation', code);
  res.status(201).json(row);
});

router.patch('/obligations/:id', validateBody(obligationSchema.partial()), requireAuth, requirePermission('risk-compliance', 'edit'), async (req: AuthRequest, res) => {
  const oid = parseId(req.params.id);
  if (!oid) return res.status(400).json({ error: 'ID inválido.' });
  const { controlIds, ...b } = req.body;
  const set: Record<string, unknown> = { ...b };
  if (controlIds) set.controlIdsJson = controlIds;
  const [row] = await db.update(complianceObligations).set(set).where(eq(complianceObligations.id, oid)).returning();
  if (!row) return res.status(404).json({ error: 'Obrigação não encontrada.' });
  await audit(req, 'UPDATE', 'Obligation', row.code, set);
  res.json(row);
});

/** Records fulfilment with evidence and rolls the next due date by the frequency. */
router.post(
  '/obligations/:id/complete',
  validateBody(z.object({ completedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), evidenceRef: str(500).min(3) }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'edit'),
  async (req: AuthRequest, res) => {
    const oid = parseId(req.params.id);
    if (!oid) return res.status(400).json({ error: 'ID inválido.' });
    const [o] = await db.select().from(complianceObligations).where(eq(complianceObligations.id, oid));
    if (!o) return res.status(404).json({ error: 'Obrigação não encontrada.' });
    const months = FREQ_MONTHS[o.frequency] || 0;
    const base = o.nextDueDate || req.body.completedAt;
    const [row] = await db
      .update(complianceObligations)
      .set({
        lastCompletedAt: req.body.completedAt,
        evidenceRef: req.body.evidenceRef,
        status: months ? 'Em curso' : 'Cumprida',
        nextDueDate: months ? addMonths(base, months) : o.nextDueDate,
        alertedAt: null,
      })
      .where(eq(complianceObligations.id, oid))
      .returning();
    await audit(req, 'COMPLETE', 'Obligation', o.code, req.body);
    res.json({ ...row, ...obligationState(row) });
  }
);

/** One-page compliance posture for the Risk & Compliance overview. */
router.get('/grc/summary', requireAuth, requirePermission('risk-compliance', 'view'), async (_req, res) => {
  const [cs, obs, rs] = await Promise.all([db.select().from(controls), db.select().from(complianceObligations), db.select().from(risks)]);
  const t = today();
  const active = cs.filter((c) => c.status === 'Activo');
  const states = obs.map((o) => obligationState(o).status);
  res.json({
    controls: {
      total: cs.length,
      effective: active.filter((c) => c.operatingEffectiveness === 'Eficaz').length,
      partial: active.filter((c) => c.operatingEffectiveness === 'Parcialmente eficaz').length,
      ineffective: active.filter((c) => c.operatingEffectiveness === 'Ineficaz').length,
      untested: active.filter((c) => c.operatingEffectiveness === 'Não avaliado').length,
      testsOverdue: active.filter((c) => c.nextTestDue && c.nextTestDue < t).length,
    },
    obligations: {
      total: obs.length,
      overdue: states.filter((s) => s === 'Em atraso').length,
      dueSoon: obs.filter((o) => {
        const d = daysUntil(o.nextDueDate);
        return d !== null && d >= 0 && d <= 30 && o.status !== 'Não aplicável';
      }).length,
      done: states.filter((s) => s === 'Cumprida').length,
    },
    risks: {
      total: rs.length,
      inherentHigh: rs.filter((r) => r.likelihood * r.impact >= 12).length,
      residualHigh: rs.filter((r) => r.residualLikelihood && r.residualImpact && r.residualLikelihood * r.residualImpact >= 12).length,
      withoutResidual: rs.filter((r) => !r.residualLikelihood).length,
    },
  });
});
