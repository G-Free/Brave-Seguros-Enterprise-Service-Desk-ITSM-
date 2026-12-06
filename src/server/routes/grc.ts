/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
// GRC monitoring & continuous improvement (Política de Monitoria, Manual Metodológico):
// findings, 5W2H action plans with independent validation, risk reclassification
// approved by authority level (alçadas), risk-based annual plan, KRIs,
// third-party risk and disaster-recovery plans.
import { Router } from 'express';
import { and, asc, gte, inArray, isNull, lt, ne, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { validateBody } from '../validation.ts';
import {
  complianceObligations,
  controlTests,
  controls,
  drPlans,
  grcActionPlans,
  grcAuthorityMatrix,
  grcFindings,
  grcMonitoringPlan,
  installedSoftware,
  kriMeasurements,
  kris,
  riskControls,
  riskReclassifications,
  softwareCatalog,
  vendorRiskAssessments,
} from '../../db/schema.ts';
import {
  configurationItems,
  db,
  desc,
  eq,
  hasPermission,
  isPrivilegedRole,
  nextSeq,
  notifyModuleTeam,
  notifyUsers,
  parseId,
  recordAuditLog,
  requireAuth,
  requirePermission,
  risks,
  roles,
  systemSettings,
  tickets,
  users,
  vendors,
} from './shared.ts';
import type { AuthRequest, AuthenticatedUser } from './shared.ts';

export const router = Router();

// ---------------------------------------------------------------------------
// Helpers
const id = z.union([z.number().int().positive(), z.string().regex(/^\d{1,12}$/).transform(Number)]);
const optId = z.union([id, z.null(), z.literal('').transform(() => null)]).optional();
const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
const num = z.union([z.number().finite(), z.string().regex(/^-?\d{1,13}(\.\d{1,2})?$/).transform(Number)]);
const str = (max = 300) => z.string().trim().max(max);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const today = () => new Date().toISOString().slice(0, 10);
const addMonths = (d: string, m: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCMonth(x.getUTCMonth() + m);
  return x.toISOString().slice(0, 10);
};
const isAdmin = (u: AuthenticatedUser) => u.roleCode === 'super_admin';
const canApprove = (u: AuthenticatedUser) => isAdmin(u) || hasPermission(u.permissions, 'risk-compliance', 'approve');
const canEdit = (u: AuthenticatedUser) => isAdmin(u) || hasPermission(u.permissions, 'risk-compliance', 'edit');
const canAdminGrc = (u: AuthenticatedUser) => isAdmin(u) || hasPermission(u.permissions, 'risk-compliance', 'admin');

async function audit(req: AuthRequest, operation: string, entityType: string, entityId: string, newValue?: unknown) {
  const u = req.authUser!;
  await recordAuditLog({ actorId: u.id, actorEmail: u.email, actorRole: u.roleName, operation, entityType, entityId, newValue: newValue as any });
}
const notifyGrc = (title: string, message: string, entity: string) =>
  notifyModuleTeam('risk-compliance', { eventType: 'Conformidade', title, message, linkModule: 'risk-compliance', linkEntityId: entity });

export const level = (score: number) => (score >= 20 ? 'Crítico' : score >= 12 ? 'Alto' : score >= 6 ? 'Médio' : 'Baixo');

// ---------------------------------------------------------------------------
// Methodology (Manual Metodológico): sampling, thresholds, P×I criteria, maturity
export const DEFAULT_METHODOLOGY = {
  sampling: { Alta: 10, Média: 5, Baixa: 2, minimum: 1 },
  thresholds: { compliant: 90, review: 80 },
  likelihoodCriteria: [
    'Muito baixa — rara; pode ocorrer só em circunstâncias excepcionais (mais de 5 anos)',
    'Baixa — improvável; pode ocorrer uma vez em 2 a 5 anos',
    'Média — possível; pode ocorrer uma vez por ano',
    'Alta — provável; ocorre várias vezes por ano',
    'Muito alta — quase certa; ocorre todos os meses ou já está a ocorrer',
  ],
  impactCriteria: [
    'Muito baixo — sem efeito relevante no serviço, clientes ou regulador',
    'Baixo — perturbação curta, perda financeira reduzida, sem exposição externa',
    'Médio — interrupção parcial de serviço, reclamações, perda moderada',
    'Alto — interrupção de serviço crítico, coima ou exposição pública',
    'Muito alto — paragem prolongada, sanção regulatória grave ou dano reputacional sério',
  ],
  maturityLevels: ['Inicial — informal, depende de pessoas', 'Repetível — praticado mas não documentado', 'Definido — documentado e comunicado', 'Gerido — medido e monitorizado', 'Optimizado — automatizado e em melhoria contínua'],
};
export type Methodology = typeof DEFAULT_METHODOLOGY;

export async function getMethodology(): Promise<Methodology> {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.settingKey, 'grc_methodology'));
  const v = (row?.settingValueJson || {}) as Partial<Methodology>;
  return {
    sampling: { ...DEFAULT_METHODOLOGY.sampling, ...(v.sampling || {}) },
    thresholds: { ...DEFAULT_METHODOLOGY.thresholds, ...(v.thresholds || {}) },
    likelihoodCriteria: v.likelihoodCriteria?.length === 5 ? v.likelihoodCriteria : DEFAULT_METHODOLOGY.likelihoodCriteria,
    impactCriteria: v.impactCriteria?.length === 5 ? v.impactCriteria : DEFAULT_METHODOLOGY.impactCriteria,
    maturityLevels: v.maturityLevels?.length === 5 ? v.maturityLevels : DEFAULT_METHODOLOGY.maturityLevels,
  };
}

/** Sample size (n) for a population (N) by control criticality: Alta 10 %, Média 5 %, Baixa 2 % (configurable). */
export function sampleSizeFor(population: number, criticality: string, m: Methodology['sampling'] = DEFAULT_METHODOLOGY.sampling): number {
  const N = Math.max(0, Math.floor(population || 0));
  if (!N) return 0;
  const pct = criticality === 'Alta' ? m.Alta : criticality === 'Baixa' ? m.Baixa : m.Média;
  return Math.min(N, Math.max(m.minimum || 1, Math.ceil((N * pct) / 100)));
}

/** Effectiveness % = conforming items in the sample / sample. */
export function effectivenessPct(sample: number, exceptions: number): number | null {
  if (!sample || sample <= 0) return null;
  return Math.max(0, Math.round(((sample - Math.min(exceptions, sample)) / sample) * 100));
}

/** ≥90 % Conforme · 80–89 % Em avaliação · <80 % Não conforme · no sample → Informação insuficiente. */
export function complianceStatusFor(pct: number | null, t: Methodology['thresholds'] = DEFAULT_METHODOLOGY.thresholds): string {
  if (pct === null) return 'Informação insuficiente';
  if (pct >= t.compliant) return 'Conforme';
  if (pct >= t.review) return 'Em avaliação';
  return 'Não conforme';
}

export function findingClassificationFor(status: string): string | null {
  if (status === 'Não conforme') return 'Não conformidade';
  if (status === 'Em avaliação') return 'Conformidade parcial';
  if (status === 'Informação insuficiente') return 'Informação insuficiente';
  return null;
}

router.get('/grc/methodology', requireAuth, requirePermission('risk-compliance', 'view'), async (_req, res) => {
  res.json(await getMethodology());
});

router.patch(
  '/grc/methodology',
  validateBody(
    z
      .object({
        sampling: z.object({ Alta: int(1, 100), Média: int(1, 100), Baixa: int(1, 100), minimum: int(1, 1000) }).optional(),
        thresholds: z.object({ compliant: int(1, 100), review: int(1, 100) }).refine((t) => t.review < t.compliant, 'O limiar de avaliação tem de ser inferior ao de conformidade.').optional(),
        likelihoodCriteria: z.array(str(400).min(3)).length(5).optional(),
        impactCriteria: z.array(str(400).min(3)).length(5).optional(),
        maturityLevels: z.array(str(200).min(3)).length(5).optional(),
      })
      .strip()
  ),
  requireAuth,
  async (req: AuthRequest, res) => {
    if (!canAdminGrc(req.authUser!)) return res.status(403).json({ error: 'Só a administração do GRC altera a metodologia.' });
    const merged = { ...(await getMethodology()), ...req.body };
    await db
      .insert(systemSettings)
      .values({ settingKey: 'grc_methodology', category: 'GRC', settingValueJson: merged, updatedBy: req.authUser!.fullName, updatedAt: new Date() })
      .onConflictDoUpdate({ target: systemSettings.settingKey, set: { settingValueJson: merged, updatedBy: req.authUser!.fullName, updatedAt: new Date() } });
    await audit(req, 'UPDATE', 'GrcMethodology', 'grc_methodology', req.body);
    res.json(merged);
  }
);

// ---------------------------------------------------------------------------
// Approval authority matrix (alçadas)
const DECISIONS = ['Reclassificação de risco', 'Aceitação de risco', 'Encerramento de constatação'] as const;

export async function requiredAuthority(decisionType: string, score: number) {
  const rows = await db.select().from(grcAuthorityMatrix).where(eq(grcAuthorityMatrix.decisionType, decisionType)).orderBy(asc(grcAuthorityMatrix.sortOrder));
  return rows.find((r) => score >= r.minScore && score <= r.maxScore) || null;
}

/** Super admin always; listed roles; an empty list means anyone with approval permission on risk-compliance. */
export function userHasAuthority(u: AuthenticatedUser, row: { roleCodesJson: string[] } | null) {
  if (isAdmin(u)) return true;
  if (!row) return canApprove(u);
  return row.roleCodesJson.length ? row.roleCodesJson.includes(u.roleCode) : canApprove(u);
}

router.get('/grc/authority-matrix', requireAuth, requirePermission('risk-compliance', 'view'), async (_req, res) => {
  res.json(await db.select().from(grcAuthorityMatrix).orderBy(asc(grcAuthorityMatrix.decisionType), asc(grcAuthorityMatrix.sortOrder)));
});

router.put(
  '/grc/authority-matrix',
  validateBody(
    z
      .object({
        rows: z
          .array(
            z
              .object({
                decisionType: z.enum(DECISIONS),
                minScore: int(1, 25),
                maxScore: int(1, 25),
                authority: str(120).min(3),
                roleCodes: z.array(z.string().regex(/^[a-z0-9_]{2,40}$/)).max(20),
              })
              .refine((r) => r.minScore <= r.maxScore, 'Intervalo de pontuação inválido.')
          )
          .min(1)
          .max(30),
      })
      .strip()
  ),
  requireAuth,
  async (req: AuthRequest, res) => {
    if (!canAdminGrc(req.authUser!)) return res.status(403).json({ error: 'Só a administração do GRC altera as alçadas.' });
    const rows = req.body.rows as Array<{ decisionType: string; minScore: number; maxScore: number; authority: string; roleCodes: string[] }>;
    const known = new Set((await db.select({ code: roles.code }).from(roles)).map((r) => r.code));
    const unknown = rows.flatMap((r) => r.roleCodes).filter((c) => !known.has(c));
    if (unknown.length) return res.status(400).json({ error: `Perfis inexistentes: ${[...new Set(unknown)].join(', ')}` });
    for (const d of DECISIONS) {
      const set = rows.filter((r) => r.decisionType === d).sort((a, b) => a.minScore - b.minScore);
      if (!set.length) continue;
      let next = 1;
      for (const r of set) {
        if (r.minScore !== next) return res.status(400).json({ error: `${d}: os intervalos têm de cobrir 1 a 25 sem falhas nem sobreposições.` });
        next = r.maxScore + 1;
      }
      if (next !== 26) return res.status(400).json({ error: `${d}: os intervalos têm de cobrir 1 a 25.` });
    }
    await db.delete(grcAuthorityMatrix);
    await db.insert(grcAuthorityMatrix).values(rows.map((r, i) => ({ decisionType: r.decisionType, minScore: r.minScore, maxScore: r.maxScore, authority: r.authority, roleCodesJson: r.roleCodes, sortOrder: (i + 1) * 10 })));
    await audit(req, 'UPDATE', 'GrcAuthorityMatrix', 'alçadas', rows);
    res.json(await db.select().from(grcAuthorityMatrix).orderBy(asc(grcAuthorityMatrix.decisionType), asc(grcAuthorityMatrix.sortOrder)));
  }
);

// ---------------------------------------------------------------------------
// Findings
const CLASSIFICATIONS = ['Não conformidade', 'Conformidade parcial', 'Conformidade', 'Oportunidade de melhoria', 'Informação insuficiente', 'Não avaliado'] as const;
const SOURCES = ['Teste de controlo', 'Auditoria interna', 'Auditoria externa', 'Regulador', 'Auto-avaliação', 'Teste de DR', 'Incidente'] as const;
const OPEN_FINDING = ['Aberta', 'Em tratamento', 'Em validação'];
const OPEN_ACTION = ['Pendente', 'Em execução', 'Em validação'];

/** Opens a reclassification "por analisar" for a risk unless one is already in progress. */
async function triggerReclassification(riskId: number, trigger: string, detail: string, findingId: number | null) {
  const [open] = await db
    .select({ id: riskReclassifications.id })
    .from(riskReclassifications)
    .where(and(eq(riskReclassifications.riskId, riskId), inArray(riskReclassifications.status, ['Por analisar', 'Proposta', 'Validada tecnicamente'])));
  if (open) return null;
  const [r] = await db.select().from(risks).where(eq(risks.id, riskId));
  if (!r) return null;
  const code = `RCL-${String(await nextSeq('risk_reclassifications')).padStart(4, '0')}`;
  const [row] = await db
    .insert(riskReclassifications)
    .values({ code, riskId, trigger, triggerDetail: detail.slice(0, 2000), automatic: true, currentLikelihood: r.residualLikelihood ?? r.likelihood, currentImpact: r.residualImpact ?? r.impact, findingId })
    .returning();
  await notifyGrc(`Reavaliar ${r.riskCode}`, `${trigger}: ${detail.slice(0, 180)}`, code);
  return row;
}

/** Creates a finding, detects recurrence on the same control and triggers risk reclassification. */
export async function createFinding(input: {
  title: string;
  description?: string;
  classification: string;
  severity?: string;
  process?: string;
  controlId?: number | null;
  riskId?: number | null;
  testId?: number | null;
  source?: string;
  recommendation?: string;
  rootCause?: string;
  ownerName?: string;
  identifiedAt?: string;
  createdById?: number | null;
}) {
  let recurrenceOfId: number | null = null;
  let recurrenceCount = 0;
  if (input.controlId) {
    const since = addMonths(today(), -24);
    const [prev] = await db
      .select()
      .from(grcFindings)
      .where(and(eq(grcFindings.controlId, input.controlId), gte(grcFindings.identifiedAt, since), inArray(grcFindings.classification, ['Não conformidade', 'Conformidade parcial'])))
      .orderBy(desc(grcFindings.identifiedAt), desc(grcFindings.id))
      .limit(1);
    if (prev && ['Não conformidade', 'Conformidade parcial'].includes(input.classification)) {
      recurrenceOfId = prev.id;
      recurrenceCount = prev.recurrenceCount + 1;
    }
  }
  const code = `CNS-${new Date().getFullYear()}-${String(await nextSeq('grc_findings')).padStart(4, '0')}`;
  const severity = input.severity || (recurrenceOfId || input.classification === 'Não conformidade' ? 'Alta' : input.classification === 'Conformidade parcial' ? 'Média' : 'Baixa');
  const [row] = await db
    .insert(grcFindings)
    .values({
      code,
      title: input.title,
      description: input.description || '',
      classification: input.classification,
      severity,
      process: input.process || '',
      controlId: input.controlId ?? null,
      riskId: input.riskId ?? null,
      testId: input.testId ?? null,
      source: input.source || 'Teste de controlo',
      recommendation: input.recommendation || '',
      rootCause: input.rootCause || '',
      ownerName: input.ownerName || '',
      identifiedAt: input.identifiedAt || today(),
      recurrenceOfId,
      recurrenceCount,
      createdById: input.createdById ?? null,
    })
    .returning();

  const relevant = recurrenceOfId || row.classification === 'Não conformidade';
  if (relevant) {
    const riskIds = new Set<number>();
    if (row.riskId) riskIds.add(row.riskId);
    if (row.controlId) (await db.select({ riskId: riskControls.riskId }).from(riskControls).where(eq(riskControls.controlId, row.controlId))).forEach((l) => riskIds.add(l.riskId));
    for (const rid of riskIds) await triggerReclassification(rid, recurrenceOfId ? 'Reincidência' : 'Nova constatação', `${row.code} — ${row.title}`, row.id);
  }
  await notifyGrc(recurrenceOfId ? `Reincidência ${row.code}` : `Nova constatação ${row.code}`, `${row.classification}: ${row.title}`, row.code);
  return row;
}

function actionState(a: typeof grcActionPlans.$inferSelect) {
  return { ...a, overdue: OPEN_ACTION.includes(a.status) && a.dueDate < today() };
}

router.get('/grc/findings', requireAuth, requirePermission('risk-compliance', 'view'), async (_req, res) => {
  const [fs, acts, cs, rs] = await Promise.all([
    db.select().from(grcFindings).orderBy(desc(grcFindings.identifiedAt), desc(grcFindings.id)),
    db.select().from(grcActionPlans),
    db.select({ id: controls.id, code: controls.code, name: controls.name }).from(controls),
    db.select({ id: risks.id, code: risks.riskCode, title: risks.title }).from(risks),
  ]);
  const cMap = new Map(cs.map((c) => [c.id, c]));
  const rMap = new Map(rs.map((r) => [r.id, r]));
  res.json(
    fs.map((f) => {
      const a = acts.filter((x) => x.findingId === f.id).map(actionState);
      return {
        ...f,
        control: f.controlId ? cMap.get(f.controlId) || null : null,
        risk: f.riskId ? rMap.get(f.riskId) || null : null,
        actions: { total: a.length, done: a.filter((x) => x.status === 'Concluído').length, overdue: a.filter((x) => x.overdue).length },
        ageDays: Math.floor((Date.now() - new Date(`${f.identifiedAt}T00:00:00Z`).getTime()) / 86_400_000),
      };
    })
  );
});

router.get('/grc/findings/:id', requireAuth, requirePermission('risk-compliance', 'view'), async (req, res) => {
  const fid = parseId(req.params.id);
  if (!fid) return res.status(400).json({ error: 'ID inválido.' });
  const [f] = await db.select().from(grcFindings).where(eq(grcFindings.id, fid));
  if (!f) return res.status(404).json({ error: 'Constatação não encontrada.' });
  const [acts, control, risk, history, followUps, reclass] = await Promise.all([
    db.select().from(grcActionPlans).where(eq(grcActionPlans.findingId, fid)).orderBy(asc(grcActionPlans.dueDate)),
    f.controlId ? db.select().from(controls).where(eq(controls.id, f.controlId)).then((r) => r[0] || null) : null,
    f.riskId ? db.select().from(risks).where(eq(risks.id, f.riskId)).then((r) => r[0] || null) : null,
    f.controlId
      ? db.select({ id: grcFindings.id, code: grcFindings.code, title: grcFindings.title, classification: grcFindings.classification, identifiedAt: grcFindings.identifiedAt, status: grcFindings.status }).from(grcFindings).where(and(eq(grcFindings.controlId, f.controlId), ne(grcFindings.id, fid))).orderBy(desc(grcFindings.identifiedAt))
      : [],
    f.controlId ? db.select().from(controlTests).where(and(eq(controlTests.controlId, f.controlId), gte(controlTests.testDate, f.identifiedAt))).orderBy(desc(controlTests.testDate)) : [],
    db.select().from(riskReclassifications).where(eq(riskReclassifications.findingId, fid)),
  ]);
  res.json({ finding: f, actions: acts.map(actionState), control, risk, history, followUps: followUps.filter((t) => t.id !== f.testId), reclassifications: reclass });
});

const findingSchema = z
  .object({
    title: str(300).min(3),
    description: str(8000).optional(),
    classification: z.enum(CLASSIFICATIONS),
    severity: z.enum(['Alta', 'Média', 'Baixa']).optional(),
    process: str(120).optional(),
    controlId: optId,
    riskId: optId,
    source: z.enum(SOURCES).optional(),
    rootCause: str(4000).optional(),
    recommendation: str(4000).optional(),
    ownerName: str(120).optional(),
    identifiedAt: date.optional(),
  })
  .strip();

router.post('/grc/findings', validateBody(findingSchema), requireAuth, requirePermission('risk-compliance', 'create'), async (req: AuthRequest, res) => {
  const b = req.body;
  if (b.controlId && !(await db.select({ id: controls.id }).from(controls).where(eq(controls.id, b.controlId)))[0]) return res.status(400).json({ error: 'Controlo inexistente.' });
  if (b.riskId && !(await db.select({ id: risks.id }).from(risks).where(eq(risks.id, b.riskId)))[0]) return res.status(400).json({ error: 'Risco inexistente.' });
  const row = await createFinding({ ...b, createdById: req.authUser!.id });
  await audit(req, 'CREATE', 'GrcFinding', row.code);
  res.status(201).json(row);
});

router.patch(
  '/grc/findings/:id',
  validateBody(findingSchema.partial().extend({ status: z.enum(['Aberta', 'Em tratamento']).optional() }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'edit'),
  async (req: AuthRequest, res) => {
    const fid = parseId(req.params.id);
    if (!fid) return res.status(400).json({ error: 'ID inválido.' });
    const [f] = await db.select().from(grcFindings).where(eq(grcFindings.id, fid));
    if (!f) return res.status(404).json({ error: 'Constatação não encontrada.' });
    if (f.status === 'Encerrada') return res.status(409).json({ error: 'Constatação encerrada: não pode ser alterada.' });
    const [row] = await db.update(grcFindings).set(req.body).where(eq(grcFindings.id, fid)).returning();
    await audit(req, 'UPDATE', 'GrcFinding', f.code, req.body);
    res.json(row);
  }
);

/** Closing requires every action plan validated and, for control findings, a later conforming follow-up test. */
router.post(
  '/grc/findings/:id/close',
  validateBody(z.object({ notes: str(4000).min(5) }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'edit'),
  async (req: AuthRequest, res) => {
    const fid = parseId(req.params.id);
    if (!fid) return res.status(400).json({ error: 'ID inválido.' });
    const [f] = await db.select().from(grcFindings).where(eq(grcFindings.id, fid));
    if (!f) return res.status(404).json({ error: 'Constatação não encontrada.' });
    if (f.status === 'Encerrada') return res.status(409).json({ error: 'Já está encerrada.' });
    const acts = await db.select().from(grcActionPlans).where(eq(grcActionPlans.findingId, fid));
    const needsPlan = ['Não conformidade', 'Conformidade parcial'].includes(f.classification);
    if (needsPlan && !acts.some((a) => a.status === 'Concluído')) return res.status(409).json({ error: 'Registe e conclua pelo menos um plano de acção antes de encerrar.' });
    const pending = acts.filter((a) => OPEN_ACTION.includes(a.status));
    if (pending.length) return res.status(409).json({ error: `Há ${pending.length} plano(s) de acção por concluir ou validar.` });
    if (needsPlan && f.controlId) {
      const [follow] = await db
        .select()
        .from(controlTests)
        .where(and(eq(controlTests.controlId, f.controlId), gte(controlTests.testDate, f.identifiedAt), eq(controlTests.complianceStatus, 'Conforme')))
        .orderBy(desc(controlTests.testDate))
        .limit(1);
      if (!follow || follow.id === f.testId) return res.status(409).json({ error: 'Falta o teste de follow-up: o controlo tem de ser retestado e ficar Conforme (≥ limiar) depois da constatação.' });
    }
    const u = req.authUser!;
    if (f.createdById === u.id && !isAdmin(u) && f.classification === 'Não conformidade') return res.status(403).json({ error: 'Independência: quem registou a não conformidade não a encerra.' });
    const [row] = await db.update(grcFindings).set({ status: 'Encerrada', closedAt: today(), closureNotes: req.body.notes, closedById: u.id }).where(eq(grcFindings.id, fid)).returning();
    await audit(req, 'CLOSE', 'GrcFinding', f.code, req.body);
    res.json(row);
  }
);

// ---------------------------------------------------------------------------
// 5W2H action plans
const actionSchema = z
  .object({
    what: str(1000).min(3),
    why: str(2000).optional(),
    where: str(300).optional(),
    ownerName: str(120).min(2),
    ownerId: optId,
    dueDate: date,
    how: str(4000).optional(),
    cost: z.union([num, z.null(), z.literal('').transform(() => null)]).optional(),
  })
  .strip();

router.post('/grc/findings/:id/actions', validateBody(actionSchema), requireAuth, requirePermission('risk-compliance', 'edit'), async (req: AuthRequest, res) => {
  const fid = parseId(req.params.id);
  if (!fid) return res.status(400).json({ error: 'ID inválido.' });
  const [f] = await db.select().from(grcFindings).where(eq(grcFindings.id, fid));
  if (!f) return res.status(404).json({ error: 'Constatação não encontrada.' });
  if (f.status === 'Encerrada') return res.status(409).json({ error: 'Constatação encerrada.' });
  const b = req.body;
  if (b.ownerId && !(await db.select({ id: users.id }).from(users).where(eq(users.id, b.ownerId)))[0]) return res.status(400).json({ error: 'Responsável inexistente.' });
  const code = `PA-${String(await nextSeq('grc_action_plans')).padStart(4, '0')}`;
  const [row] = await db.insert(grcActionPlans).values({ ...b, cost: b.cost == null ? null : String(b.cost), code, findingId: fid }).returning();
  if (f.status === 'Aberta') await db.update(grcFindings).set({ status: 'Em tratamento' }).where(eq(grcFindings.id, fid));
  if (b.ownerId) await notifyUsers([b.ownerId], { eventType: 'Conformidade', title: `Plano de acção ${code}`, message: `${b.what} — até ${b.dueDate}`, linkModule: 'risk-compliance', linkEntityId: code });
  await audit(req, 'CREATE', 'GrcActionPlan', code, { finding: f.code });
  res.status(201).json(actionState(row));
});

async function loadAction(req: AuthRequest, res: any) {
  const aid = parseId(req.params.id);
  if (!aid) return void res.status(400).json({ error: 'ID inválido.' });
  const [a] = await db.select().from(grcActionPlans).where(eq(grcActionPlans.id, aid));
  if (!a) return void res.status(404).json({ error: 'Plano de acção não encontrado.' });
  return a;
}
const isOwner = (u: AuthenticatedUser, a: typeof grcActionPlans.$inferSelect) => (a.ownerId ? a.ownerId === u.id : a.ownerName === u.fullName);

router.patch(
  '/grc/actions/:id',
  validateBody(actionSchema.partial().extend({ progress: int(0, 100).optional(), status: z.enum(['Pendente', 'Em execução', 'Cancelado']).optional(), evidenceRef: str(500).optional() }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'view'),
  async (req: AuthRequest, res) => {
    const a = await loadAction(req, res);
    if (!a) return;
    const u = req.authUser!;
    if (!canEdit(u) && !isOwner(u, a)) return res.status(403).json({ error: 'Só o responsável ou a equipa de GRC actualiza o plano.' });
    if (['Concluído', 'Cancelado'].includes(a.status)) return res.status(409).json({ error: 'Plano fechado.' });
    if (a.status === 'Em validação' && req.body.status) return res.status(409).json({ error: 'Plano em validação: aguarde a decisão.' });
    const b = { ...req.body } as Record<string, unknown>;
    if (!canEdit(u)) for (const k of ['what', 'why', 'where', 'ownerName', 'ownerId', 'dueDate', 'how', 'cost', 'status']) if (k !== 'status' || b.status === 'Cancelado') delete b[k];
    if ('cost' in b) b.cost = b.cost == null ? null : String(b.cost);
    if (typeof b.progress === 'number' && b.progress > 0 && a.status === 'Pendente' && !b.status) b.status = 'Em execução';
    const [row] = await db.update(grcActionPlans).set(b).where(eq(grcActionPlans.id, a.id)).returning();
    await audit(req, 'UPDATE', 'GrcActionPlan', a.code, b);
    res.json(actionState(row));
  }
);

router.post(
  '/grc/actions/:id/submit',
  validateBody(z.object({ evidenceRef: str(500).min(3), completedAt: date.optional() }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'view'),
  async (req: AuthRequest, res) => {
    const a = await loadAction(req, res);
    if (!a) return;
    const u = req.authUser!;
    if (!canEdit(u) && !isOwner(u, a)) return res.status(403).json({ error: 'Só o responsável ou a equipa de GRC submete o plano.' });
    if (!['Pendente', 'Em execução'].includes(a.status)) return res.status(409).json({ error: `Não é possível submeter um plano ${a.status.toLowerCase()}.` });
    const [row] = await db
      .update(grcActionPlans)
      .set({ status: 'Em validação', progress: 100, evidenceRef: req.body.evidenceRef, completedAt: req.body.completedAt || today(), submittedById: u.id })
      .where(eq(grcActionPlans.id, a.id))
      .returning();
    await notifyGrc(`Validar ${a.code}`, `Plano concluído pelo responsável; evidência: ${req.body.evidenceRef}`, a.code);
    await audit(req, 'SUBMIT', 'GrcActionPlan', a.code, req.body);
    res.json(actionState(row));
  }
);

/** Effectiveness validation by someone independent of the owner and of who submitted. */
router.post(
  '/grc/actions/:id/validate',
  validateBody(z.object({ effective: z.boolean(), notes: str(4000).min(5) }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'edit'),
  async (req: AuthRequest, res) => {
    const a = await loadAction(req, res);
    if (!a) return;
    const u = req.authUser!;
    if (a.status !== 'Em validação') return res.status(409).json({ error: 'O plano não está em validação.' });
    if ((a.submittedById === u.id || isOwner(u, a)) && !isAdmin(u)) return res.status(403).json({ error: 'Independência: quem executou ou submeteu o plano não o valida.' });
    const set = req.body.effective
      ? { status: 'Concluído', validatedById: u.id, validatedAt: today(), validationNotes: req.body.notes }
      : { status: 'Em execução', progress: 50, validatedById: u.id, validatedAt: today(), validationNotes: `Ineficaz: ${req.body.notes}` };
    const [row] = await db.update(grcActionPlans).set(set).where(eq(grcActionPlans.id, a.id)).returning();
    const rest = await db.select().from(grcActionPlans).where(and(eq(grcActionPlans.findingId, a.findingId), inArray(grcActionPlans.status, OPEN_ACTION)));
    if (!rest.length) await db.update(grcFindings).set({ status: 'Em validação' }).where(and(eq(grcFindings.id, a.findingId), ne(grcFindings.status, 'Encerrada')));
    if (!req.body.effective && a.ownerId) await notifyUsers([a.ownerId], { eventType: 'Conformidade', title: `${a.code} devolvido`, message: req.body.notes, linkModule: 'risk-compliance', linkEntityId: a.code });
    await audit(req, 'VALIDATE', 'GrcActionPlan', a.code, req.body);
    res.json(actionState(row));
  }
);

router.get('/grc/actions', requireAuth, requirePermission('risk-compliance', 'view'), async (_req, res) => {
  const rows = await db
    .select({ a: grcActionPlans, findingCode: grcFindings.code, findingTitle: grcFindings.title, classification: grcFindings.classification })
    .from(grcActionPlans)
    .innerJoin(grcFindings, eq(grcActionPlans.findingId, grcFindings.id))
    .orderBy(asc(grcActionPlans.dueDate));
  res.json(rows.map((r) => ({ ...actionState(r.a), findingCode: r.findingCode, findingTitle: r.findingTitle, classification: r.classification })));
});

// ---------------------------------------------------------------------------
// Control testing hook (called by POST /controls/:id/tests)
export async function afterControlTest(params: {
  control: typeof controls.$inferSelect;
  test: typeof controlTests.$inferSelect;
  userId: number;
}) {
  const { control: c, test } = params;
  const pct = test.effectivenessPct;
  const status = test.complianceStatus;
  // Annual plan: mark the earliest open plan item of the control for that year as done.
  const year = Number(test.testDate.slice(0, 4));
  const [item] = await db
    .select()
    .from(grcMonitoringPlan)
    .where(and(eq(grcMonitoringPlan.controlId, c.id), eq(grcMonitoringPlan.year, year), inArray(grcMonitoringPlan.status, ['Planeada', 'Em curso', 'Adiada'])))
    .orderBy(asc(grcMonitoringPlan.plannedDate))
    .limit(1);
  if (item) await db.update(grcMonitoringPlan).set({ status: 'Concluída', testId: test.id }).where(eq(grcMonitoringPlan.id, item.id));

  // Effectiveness change on a control linked to risks → reclassification trigger.
  const wasOk = ['Conforme', 'Não avaliado', ''].includes(c.complianceStatus);
  const classification = findingClassificationFor(status) || (test.result === 'Ineficaz' ? 'Não conformidade' : test.result === 'Eficaz com reservas' ? 'Conformidade parcial' : null);
  let finding = null;
  if (classification && !test.followUpOfFindingId) {
    finding = await createFinding({
      title: `${c.code} — ${c.name}: ${classification.toLowerCase()} no teste de ${test.testType.toLowerCase()}`,
      description: [test.findings, pct !== null ? `Efectividade ${pct}% (${test.exceptions} excepção(ões) em ${test.sampleSize}, população ${test.population || '—'}).` : ''].filter(Boolean).join('\n'),
      classification,
      process: c.process,
      controlId: c.id,
      testId: test.id,
      source: 'Teste de controlo',
      recommendation: test.actionPlan,
      ownerName: c.ownerName,
      identifiedAt: test.testDate,
      createdById: params.userId,
    });
  } else if (test.followUpOfFindingId && classification) {
    // Follow-up still failing: findings stays open; the action plan was not effective.
    await notifyGrc(`Follow-up falhou em ${c.code}`, `O reteste continua ${status || test.result}.`, c.code);
  }
  if (!finding && wasOk && status === 'Não conforme') {
    const links = await db.select({ riskId: riskControls.riskId }).from(riskControls).where(eq(riskControls.controlId, c.id));
    for (const l of links) await triggerReclassification(l.riskId, 'Alteração da eficácia dos controlos', `${c.code} passou a Não conforme (${pct ?? '—'}%)`, null);
  }
  return finding;
}

// ---------------------------------------------------------------------------
// Risk reclassification workflow
const TRIGGERS = ['Nova constatação', 'Reincidência', 'Alteração da eficácia dos controlos', 'Alteração de processo', 'Alteração regulatória', 'Alteração da exposição', 'Revisão periódica'] as const;

function reclassView(r: typeof riskReclassifications.$inferSelect, risk?: { riskCode: string; title: string; likelihood: number; impact: number; process: string; ownerName: string } | null) {
  const currentScore = r.currentLikelihood * r.currentImpact;
  const proposedScore = r.proposedLikelihood && r.proposedImpact ? r.proposedLikelihood * r.proposedImpact : null;
  return {
    ...r,
    currentScore,
    currentLevel: level(currentScore),
    proposedScore,
    proposedLevel: proposedScore ? level(proposedScore) : null,
    risk: risk ? { code: risk.riskCode, title: risk.title, process: risk.process, ownerName: risk.ownerName, inherentScore: risk.likelihood * risk.impact } : null,
  };
}

router.get('/grc/reclassifications', requireAuth, requirePermission('risk-compliance', 'view'), async (req, res) => {
  const rid = parseId(String(req.query.riskId || ''));
  const rows = await db
    .select({ r: riskReclassifications, risk: risks })
    .from(riskReclassifications)
    .innerJoin(risks, eq(riskReclassifications.riskId, risks.id))
    .where(rid ? eq(riskReclassifications.riskId, rid) : undefined)
    .orderBy(desc(riskReclassifications.createdAt), desc(riskReclassifications.id));
  res.json(rows.map((x) => reclassView(x.r, x.risk)));
});

router.post(
  '/grc/reclassifications',
  validateBody(
    z
      .object({
        riskId: id,
        trigger: z.enum(TRIGGERS),
        triggerDetail: str(2000).min(3),
        proposedLikelihood: int(1, 5).optional(),
        proposedImpact: int(1, 5).optional(),
        justification: str(4000).optional(),
      })
      .strip()
  ),
  requireAuth,
  requirePermission('risk-compliance', 'create'),
  async (req: AuthRequest, res) => {
    const b = req.body;
    const [r] = await db.select().from(risks).where(eq(risks.id, b.riskId));
    if (!r) return res.status(400).json({ error: 'Risco inexistente.' });
    const [open] = await db.select({ code: riskReclassifications.code }).from(riskReclassifications).where(and(eq(riskReclassifications.riskId, r.id), inArray(riskReclassifications.status, ['Por analisar', 'Proposta', 'Validada tecnicamente'])));
    if (open) return res.status(409).json({ error: `Já existe a reclassificação ${open.code} em curso para este risco.` });
    const u = req.authUser!;
    const cl = r.residualLikelihood ?? r.likelihood;
    const ci = r.residualImpact ?? r.impact;
    const proposing = Boolean(b.proposedLikelihood && b.proposedImpact);
    if (proposing && String(b.justification || '').trim().length < 10) return res.status(400).json({ error: 'Fundamente a proposta (mínimo 10 caracteres).' });
    const code = `RCL-${String(await nextSeq('risk_reclassifications')).padStart(4, '0')}`;
    const ps = proposing ? b.proposedLikelihood * b.proposedImpact : 0;
    const auth = proposing ? await requiredAuthority('Reclassificação de risco', Math.max(ps, cl * ci)) : null;
    const [row] = await db
      .insert(riskReclassifications)
      .values({
        code,
        riskId: r.id,
        trigger: b.trigger,
        triggerDetail: b.triggerDetail,
        currentLikelihood: cl,
        currentImpact: ci,
        ...(proposing
          ? {
              proposedLikelihood: b.proposedLikelihood,
              proposedImpact: b.proposedImpact,
              direction: ps > cl * ci ? 'Elevar' : ps < cl * ci ? 'Reduzir' : 'Manter',
              justification: b.justification,
              status: 'Proposta',
              requiredAuthority: auth?.authority || 'Gerência',
              proposedById: u.id,
              proposedByName: u.fullName,
              proposedAt: new Date(),
            }
          : {}),
      })
      .returning();
    await audit(req, 'CREATE', 'RiskReclassification', code, b);
    res.status(201).json(reclassView(row, r));
  }
);

async function loadReclass(req: AuthRequest, res: any) {
  const rid = parseId(req.params.id);
  if (!rid) return void res.status(400).json({ error: 'ID inválido.' });
  const [row] = await db.select({ r: riskReclassifications, risk: risks }).from(riskReclassifications).innerJoin(risks, eq(riskReclassifications.riskId, risks.id)).where(eq(riskReclassifications.id, rid));
  if (!row) return void res.status(404).json({ error: 'Reclassificação não encontrada.' });
  return row;
}

router.post(
  '/grc/reclassifications/:id/propose',
  validateBody(z.object({ proposedLikelihood: int(1, 5), proposedImpact: int(1, 5), justification: str(4000).min(10) }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'edit'),
  async (req: AuthRequest, res) => {
    const x = await loadReclass(req, res);
    if (!x) return;
    if (!['Por analisar', 'Proposta'].includes(x.r.status)) return res.status(409).json({ error: `Reclassificação ${x.r.status.toLowerCase()}: já não aceita proposta.` });
    const u = req.authUser!;
    const b = req.body;
    const cur = x.r.currentLikelihood * x.r.currentImpact;
    const ps = b.proposedLikelihood * b.proposedImpact;
    const auth = await requiredAuthority('Reclassificação de risco', Math.max(cur, ps));
    const [row] = await db
      .update(riskReclassifications)
      .set({ ...b, direction: ps > cur ? 'Elevar' : ps < cur ? 'Reduzir' : 'Manter', status: 'Proposta', requiredAuthority: auth?.authority || 'Gerência', proposedById: u.id, proposedByName: u.fullName, proposedAt: new Date() })
      .where(eq(riskReclassifications.id, x.r.id))
      .returning();
    await notifyGrc(`Validação técnica ${x.r.code}`, `${x.risk.riskCode}: proposta ${row.direction.toLowerCase()} de ${cur} para ${ps}.`, x.r.code);
    await audit(req, 'PROPOSE', 'RiskReclassification', x.r.code, b);
    res.json(reclassView(row, x.risk));
  }
);

router.post(
  '/grc/reclassifications/:id/review',
  validateBody(z.object({ approve: z.boolean(), notes: str(4000).min(5) }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'edit'),
  async (req: AuthRequest, res) => {
    const x = await loadReclass(req, res);
    if (!x) return;
    if (x.r.status !== 'Proposta') return res.status(409).json({ error: 'Só uma proposta pode ser validada tecnicamente.' });
    const u = req.authUser!;
    if (x.r.proposedById === u.id) return res.status(403).json({ error: 'Segregação: quem propôs não faz a validação técnica.' });
    const [row] = await db
      .update(riskReclassifications)
      .set({ status: req.body.approve ? 'Validada tecnicamente' : 'Por analisar', reviewerId: u.id, reviewerName: u.fullName, reviewedAt: new Date(), reviewNotes: req.body.notes })
      .where(eq(riskReclassifications.id, x.r.id))
      .returning();
    if (req.body.approve) await notifyGrc(`Decisão ${x.r.requiredAuthority}: ${x.r.code}`, `${x.risk.riskCode} aguarda aprovação da alçada ${x.r.requiredAuthority}.`, x.r.code);
    else if (x.r.proposedById) await notifyUsers([x.r.proposedById], { eventType: 'Conformidade', title: `${x.r.code} devolvida`, message: req.body.notes, linkModule: 'risk-compliance', linkEntityId: x.r.code });
    await audit(req, 'REVIEW', 'RiskReclassification', x.r.code, req.body);
    res.json(reclassView(row, x.risk));
  }
);

/** Decision by the authority level; approval applies the new residual classification to the risk. */
router.post(
  '/grc/reclassifications/:id/decide',
  validateBody(z.object({ approve: z.boolean(), notes: str(4000).min(5) }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'view'),
  async (req: AuthRequest, res) => {
    const x = await loadReclass(req, res);
    if (!x) return;
    const { r, risk } = x;
    if (r.status !== 'Validada tecnicamente') return res.status(409).json({ error: 'A proposta tem de estar validada tecnicamente.' });
    const u = req.authUser!;
    if (r.proposedById === u.id) return res.status(403).json({ error: 'Segregação: quem propôs não aprova.' });
    const ps = (r.proposedLikelihood || 0) * (r.proposedImpact || 0);
    const auth = await requiredAuthority('Reclassificação de risco', Math.max(ps, r.currentLikelihood * r.currentImpact));
    if (!userHasAuthority(u, auth)) return res.status(403).json({ error: `Alçada insuficiente: esta decisão cabe a ${auth?.authority || 'quem tem poder de aprovação'}.` });
    if (r.reviewerId === u.id && !isAdmin(u)) return res.status(403).json({ error: 'Segregação: quem fez a validação técnica não aprova.' });
    const [row] = await db
      .update(riskReclassifications)
      .set({ status: req.body.approve ? 'Aprovada' : 'Rejeitada', approverId: u.id, approverName: u.fullName, decidedAt: new Date(), decisionNotes: req.body.notes })
      .where(eq(riskReclassifications.id, r.id))
      .returning();
    if (req.body.approve && r.proposedLikelihood && r.proposedImpact) {
      const set: Record<string, unknown> = { residualLikelihood: r.proposedLikelihood, residualImpact: r.proposedImpact, lastReviewedAt: new Date() };
      // Raising above the inherent score means the inherent exposure itself changed.
      if (ps > risk.likelihood * risk.impact) Object.assign(set, { likelihood: r.proposedLikelihood, impact: r.proposedImpact, exposureScore: ps, exposureLevel: ps >= 15 ? 'Crítico' : ps >= 10 ? 'Alto' : ps >= 5 ? 'Médio' : 'Baixo' });
      await db.update(risks).set(set).where(eq(risks.id, risk.id));
    } else {
      await db.update(risks).set({ lastReviewedAt: new Date() }).where(eq(risks.id, risk.id));
    }
    await notifyGrc(`${r.code} ${req.body.approve ? 'aprovada' : 'rejeitada'}`, `${risk.riskCode}: ${req.body.notes}`, r.code);
    await audit(req, req.body.approve ? 'APPROVE' : 'REJECT', 'RiskReclassification', r.code, { ...req.body, authority: auth?.authority });
    res.json(reclassView(row, risk));
  }
);

// ---------------------------------------------------------------------------
// Risk-based annual monitoring plan
const PLAN_DATES: Record<string, string[]> = { Alta: ['03-15', '06-15', '09-15', '12-01'], Média: ['05-15', '11-15'], Baixa: ['10-15'] };

router.get('/grc/plan', requireAuth, requirePermission('risk-compliance', 'view'), async (req, res) => {
  const year = Number(req.query.year) || new Date().getFullYear();
  const rows = await db
    .select({ p: grcMonitoringPlan, controlCode: controls.code, controlName: controls.name, criticality: controls.criticality, complianceStatus: controls.complianceStatus })
    .from(grcMonitoringPlan)
    .leftJoin(controls, eq(grcMonitoringPlan.controlId, controls.id))
    .where(eq(grcMonitoringPlan.year, year))
    .orderBy(asc(grcMonitoringPlan.plannedDate), asc(grcMonitoringPlan.id));
  const t = today();
  res.json(rows.map((r) => ({ ...r.p, controlCode: r.controlCode, controlName: r.controlName, criticality: r.criticality, controlStatus: r.complianceStatus, overdue: ['Planeada', 'Em curso'].includes(r.p.status) && r.p.plannedDate < t })));
});

/** Builds the year's plan from active controls: priority from control criticality and linked risk exposure. */
router.post(
  '/grc/plan/generate',
  validateBody(z.object({ year: int(2020, 2100) }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'create'),
  async (req: AuthRequest, res) => {
    const year = req.body.year as number;
    const [cs, links, rs, existing] = await Promise.all([
      db.select().from(controls).where(eq(controls.status, 'Activo')).orderBy(asc(controls.code)),
      db.select().from(riskControls),
      db.select().from(risks),
      db.select({ controlId: grcMonitoringPlan.controlId }).from(grcMonitoringPlan).where(eq(grcMonitoringPlan.year, year)),
    ]);
    const has = new Set(existing.map((e) => e.controlId));
    const rMap = new Map(rs.map((r) => [r.id, r]));
    let created = 0;
    for (const c of cs) {
      if (has.has(c.id)) continue;
      const linked = links.filter((l) => l.controlId === c.id).map((l) => rMap.get(l.riskId)!).filter(Boolean);
      const exposure = Math.max(0, ...linked.map((r) => (r.residualLikelihood && r.residualImpact ? r.residualLikelihood * r.residualImpact : r.likelihood * r.impact)));
      const priority = c.criticality === 'Alta' || exposure >= 12 || c.complianceStatus === 'Não conforme' ? 'Alta' : c.criticality === 'Baixa' && exposure < 6 ? 'Baixa' : 'Média';
      const top = linked.sort((a, b) => b.likelihood * b.impact - a.likelihood * a.impact)[0];
      for (const md of PLAN_DATES[priority]) {
        const code = `PLM-${year}-${String(await nextSeq('grc_monitoring_plan')).padStart(4, '0')}`;
        await db.insert(grcMonitoringPlan).values({
          code,
          year,
          controlId: c.id,
          riskId: top?.id ?? null,
          title: `Testar ${c.code} — ${c.name}`,
          process: c.process,
          priority,
          testType: c.designEffectiveness === 'Não avaliado' ? 'Desenho' : 'Efectividade',
          plannedDate: `${year}-${md}`,
          ownerName: c.ownerName,
        });
        created++;
      }
    }
    await audit(req, 'GENERATE', 'GrcMonitoringPlan', String(year), { created });
    res.status(201).json({ year, created });
  }
);

router.post(
  '/grc/plan',
  validateBody(z.object({ year: int(2020, 2100), title: str(300).min(3), controlId: optId, riskId: optId, process: str(120).optional(), priority: z.enum(['Alta', 'Média', 'Baixa']).optional(), testType: z.enum(['Desenho', 'Implementação', 'Efectividade']).optional(), plannedDate: date, ownerName: str(120).optional(), notes: str(2000).optional() }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'create'),
  async (req: AuthRequest, res) => {
    const b = req.body;
    if (Number(b.plannedDate.slice(0, 4)) !== b.year) return res.status(400).json({ error: 'A data planeada tem de pertencer ao ano do plano.' });
    const code = `PLM-${b.year}-${String(await nextSeq('grc_monitoring_plan')).padStart(4, '0')}`;
    const [row] = await db.insert(grcMonitoringPlan).values({ ...b, code }).returning();
    await audit(req, 'CREATE', 'GrcMonitoringPlan', code);
    res.status(201).json(row);
  }
);

router.patch(
  '/grc/plan/:id',
  validateBody(z.object({ plannedDate: date.optional(), ownerName: str(120).optional(), status: z.enum(['Planeada', 'Em curso', 'Adiada', 'Cancelada']).optional(), notes: str(2000).optional(), priority: z.enum(['Alta', 'Média', 'Baixa']).optional() }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'edit'),
  async (req: AuthRequest, res) => {
    const pid = parseId(req.params.id);
    if (!pid) return res.status(400).json({ error: 'ID inválido.' });
    const [p] = await db.select().from(grcMonitoringPlan).where(eq(grcMonitoringPlan.id, pid));
    if (!p) return res.status(404).json({ error: 'Item do plano não encontrado.' });
    if (p.status === 'Concluída') return res.status(409).json({ error: 'Item concluído pelo teste registado.' });
    if ((req.body.status === 'Adiada' || req.body.status === 'Cancelada') && String(req.body.notes || '').trim().length < 5) return res.status(400).json({ error: 'Justifique o adiamento ou cancelamento.' });
    const [row] = await db.update(grcMonitoringPlan).set(req.body).where(eq(grcMonitoringPlan.id, pid)).returning();
    await audit(req, 'UPDATE', 'GrcMonitoringPlan', p.code, req.body);
    res.json(row);
  }
);

// ---------------------------------------------------------------------------
// KRIs
export const KRI_SOURCES: Record<string, { label: string; unit: string }> = {
  controls_non_compliant_pct: { label: 'Controlos não conformes (%)', unit: '%' },
  controls_tests_overdue: { label: 'Testes de controlo em atraso', unit: 'nº' },
  findings_open: { label: 'Constatações em aberto', unit: 'nº' },
  findings_recurrent_open: { label: 'Reincidências em aberto', unit: 'nº' },
  actions_overdue: { label: 'Planos de acção em atraso', unit: 'nº' },
  obligations_overdue: { label: 'Obrigações regulatórias em atraso', unit: 'nº' },
  prohibited_software_machines: { label: 'Máquinas com software proibido', unit: 'nº' },
  privileged_without_mfa: { label: 'Contas privilegiadas sem MFA', unit: 'nº' },
  tickets_sla_breached_open: { label: 'Tickets abertos com SLA de resolução excedido', unit: 'nº' },
  dr_tests_overdue: { label: 'Planos de DR com teste em atraso', unit: 'nº' },
};

async function computeKriSource(key: string): Promise<number | null> {
  const t = today();
  const count = (r: Array<{ n: number }>) => Number(r[0]?.n || 0);
  switch (key) {
    case 'controls_non_compliant_pct': {
      const cs = await db.select({ s: controls.complianceStatus }).from(controls).where(eq(controls.status, 'Activo'));
      const tested = cs.filter((c) => c.s !== 'Não avaliado');
      return tested.length ? Math.round((tested.filter((c) => c.s === 'Não conforme').length / tested.length) * 1000) / 10 : 0;
    }
    case 'controls_tests_overdue':
      return count(await db.select({ n: sql<number>`count(*)::int` }).from(controls).where(and(eq(controls.status, 'Activo'), ne(controls.nextTestDue, ''), lt(controls.nextTestDue, t))));
    case 'findings_open':
      return count(await db.select({ n: sql<number>`count(*)::int` }).from(grcFindings).where(inArray(grcFindings.status, OPEN_FINDING)));
    case 'findings_recurrent_open':
      return count(await db.select({ n: sql<number>`count(*)::int` }).from(grcFindings).where(and(inArray(grcFindings.status, OPEN_FINDING), sql`${grcFindings.recurrenceOfId} is not null`)));
    case 'actions_overdue':
      return count(await db.select({ n: sql<number>`count(*)::int` }).from(grcActionPlans).where(and(inArray(grcActionPlans.status, OPEN_ACTION), lt(grcActionPlans.dueDate, t))));
    case 'obligations_overdue':
      return count(await db.select({ n: sql<number>`count(*)::int` }).from(complianceObligations).where(and(notInArray(complianceObligations.status, ['Não aplicável']), ne(complianceObligations.nextDueDate, ''), lt(complianceObligations.nextDueDate, t))));
    case 'prohibited_software_machines':
      return count(
        await db
          .select({ n: sql<number>`count(distinct ${installedSoftware.assetId})::int` })
          .from(installedSoftware)
          .innerJoin(softwareCatalog, eq(installedSoftware.catalogId, softwareCatalog.id))
          .where(and(eq(softwareCatalog.status, 'Proibido'), isNull(installedSoftware.removedAt)))
      );
    case 'privileged_without_mfa': {
      const rows = await db.select({ code: roles.code, permissionsJson: roles.permissionsJson, mfa: users.mfaEnabled, status: users.status }).from(users).innerJoin(roles, eq(users.roleId, roles.id));
      return rows.filter((r) => r.status === 'Activo' && !r.mfa && isPrivilegedRole(r)).length;
    }
    case 'tickets_sla_breached_open':
      return count(await db.select({ n: sql<number>`count(*)::int` }).from(tickets).where(and(isNull(tickets.resolvedAt), isNull(tickets.closedAt), lt(tickets.resolutionDueAt, new Date()), notInArray(tickets.status, ['Resolvido', 'Fechado', 'Cancelado']))));
    case 'dr_tests_overdue':
      return count(await db.select({ n: sql<number>`count(*)::int` }).from(drPlans).where(and(eq(drPlans.status, 'Activo'), ne(drPlans.nextTestDue, ''), lt(drPlans.nextTestDue, t))));
    default:
      return null;
  }
}

export function kriLevel(k: { direction: string; warningThreshold: unknown; criticalThreshold: unknown }, value: number | null): string {
  if (value === null || value === undefined || Number.isNaN(value)) return 'Sem medição';
  const w = Number(k.warningThreshold);
  const c = Number(k.criticalThreshold);
  if (k.direction === 'Menor é pior') return value <= c ? 'Crítico' : value <= w ? 'Alerta' : 'Normal';
  return value >= c ? 'Crítico' : value >= w ? 'Alerta' : 'Normal';
}

async function recordKri(k: typeof kris.$inferSelect, value: number, recordedBy: string, note = '') {
  const lv = kriLevel(k, value);
  await db.insert(kriMeasurements).values({ kriId: k.id, value: String(value), level: lv, note, recordedBy });
  const escalate = lv !== 'Normal' && lv !== k.alertedLevel && (lv === 'Crítico' || k.alertedLevel !== 'Crítico');
  await db.update(kris).set({ currentValue: String(value), lastMeasuredAt: new Date(), alertedLevel: lv === 'Normal' ? '' : escalate ? lv : k.alertedLevel }).where(eq(kris.id, k.id));
  if (escalate) await notifyGrc(`KRI ${k.code} em ${lv.toLowerCase()}`, `${k.name}: ${value}${k.unit === '%' ? '%' : ''} (alerta ${k.warningThreshold}, crítico ${k.criticalThreshold})`, k.code);
  return lv;
}

/** Refreshes automatic KRIs (housekeeping: at most once every 20 hours each, unless forced). */
export async function refreshAutomaticKris(force = false) {
  const rows = await db.select().from(kris).where(and(eq(kris.active, true), ne(kris.source, 'manual')));
  let updated = 0;
  for (const k of rows) {
    if (!force && k.lastMeasuredAt && Date.now() - k.lastMeasuredAt.getTime() < 20 * 3600_000) continue;
    const v = await computeKriSource(k.source);
    if (v === null) continue;
    await recordKri(k, v, 'Sistema');
    updated++;
  }
  return { updated };
}

/** Overdue action plans: notify owner and GRC team once. */
export async function alertOverdueActions() {
  const rows = await db.select().from(grcActionPlans).where(and(inArray(grcActionPlans.status, ['Pendente', 'Em execução']), lt(grcActionPlans.dueDate, today()), isNull(grcActionPlans.alertedAt)));
  for (const a of rows) {
    await notifyModuleTeam('risk-compliance', { eventType: 'Conformidade', title: `${a.code} em atraso`, message: `${a.what} — prazo ${a.dueDate} (${a.ownerName})`, linkModule: 'risk-compliance', linkEntityId: a.code }, a.ownerId);
    await db.update(grcActionPlans).set({ alertedAt: new Date() }).where(eq(grcActionPlans.id, a.id));
  }
  return rows.length;
}

router.get('/grc/kri-sources', requireAuth, requirePermission('risk-compliance', 'view'), (_req, res) => {
  res.json(Object.entries(KRI_SOURCES).map(([key, v]) => ({ key, ...v })));
});

router.get('/grc/kris', requireAuth, requirePermission('risk-compliance', 'view'), async (_req, res) => {
  const [ks, ms, rs] = await Promise.all([
    db.select().from(kris).orderBy(asc(kris.code)),
    db.select().from(kriMeasurements).orderBy(desc(kriMeasurements.measuredAt)).limit(3000),
    db.select({ id: risks.id, code: risks.riskCode, title: risks.title }).from(risks),
  ]);
  const rMap = new Map(rs.map((r) => [r.id, r]));
  res.json(
    ks.map((k) => ({
      ...k,
      level: kriLevel(k, k.currentValue === null ? null : Number(k.currentValue)),
      risk: k.riskId ? rMap.get(k.riskId) || null : null,
      sourceLabel: k.source === 'manual' ? 'Manual' : KRI_SOURCES[k.source]?.label || k.source,
      history: ms.filter((m) => m.kriId === k.id).slice(0, 12).reverse().map((m) => ({ value: Number(m.value), level: m.level, at: m.measuredAt, by: m.recordedBy, note: m.note })),
    }))
  );
});

const kriSchema = z
  .object({
    name: str(200).min(3),
    description: str(2000).optional(),
    riskId: optId,
    unit: str(20).optional(),
    direction: z.enum(['Maior é pior', 'Menor é pior']).optional(),
    warningThreshold: num,
    criticalThreshold: num,
    frequency: z.enum(['Diário', 'Semanal', 'Mensal', 'Trimestral']).optional(),
    source: z.enum(['manual', ...Object.keys(KRI_SOURCES)] as [string, ...string[]]).optional(),
    ownerName: str(120).optional(),
    active: z.boolean().optional(),
  })
  .strip();
const thresholdsOk = (d: string, w: number, c: number) => (d === 'Menor é pior' ? c <= w : c >= w);

router.post('/grc/kris', validateBody(kriSchema), requireAuth, requirePermission('risk-compliance', 'create'), async (req: AuthRequest, res) => {
  const b = req.body;
  if (!thresholdsOk(b.direction || 'Maior é pior', b.warningThreshold, b.criticalThreshold)) return res.status(400).json({ error: 'O limiar crítico tem de ser mais severo do que o de alerta.' });
  const code = `KRI-${String(await nextSeq('kris')).padStart(3, '0')}`;
  const [row] = await db
    .insert(kris)
    .values({ ...b, code, warningThreshold: String(b.warningThreshold), criticalThreshold: String(b.criticalThreshold), unit: b.unit || (b.source && b.source !== 'manual' ? KRI_SOURCES[b.source].unit : '%') })
    .returning();
  if (row.source !== 'manual') {
    const v = await computeKriSource(row.source);
    if (v !== null) await recordKri(row, v, 'Sistema');
  }
  await audit(req, 'CREATE', 'Kri', code);
  res.status(201).json((await db.select().from(kris).where(eq(kris.id, row.id)))[0]);
});

router.patch('/grc/kris/:id', validateBody(kriSchema.partial()), requireAuth, requirePermission('risk-compliance', 'edit'), async (req: AuthRequest, res) => {
  const kid = parseId(req.params.id);
  if (!kid) return res.status(400).json({ error: 'ID inválido.' });
  const [k] = await db.select().from(kris).where(eq(kris.id, kid));
  if (!k) return res.status(404).json({ error: 'KRI não encontrado.' });
  const b = { ...req.body } as Record<string, any>;
  const w = b.warningThreshold ?? Number(k.warningThreshold);
  const c = b.criticalThreshold ?? Number(k.criticalThreshold);
  if (!thresholdsOk(b.direction || k.direction, w, c)) return res.status(400).json({ error: 'O limiar crítico tem de ser mais severo do que o de alerta.' });
  if (b.warningThreshold !== undefined) b.warningThreshold = String(b.warningThreshold);
  if (b.criticalThreshold !== undefined) b.criticalThreshold = String(b.criticalThreshold);
  const [row] = await db.update(kris).set(b).where(eq(kris.id, kid)).returning();
  await audit(req, 'UPDATE', 'Kri', k.code, req.body);
  res.json(row);
});

router.post(
  '/grc/kris/:id/measurements',
  validateBody(z.object({ value: num, note: str(1000).optional() }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'edit'),
  async (req: AuthRequest, res) => {
    const kid = parseId(req.params.id);
    if (!kid) return res.status(400).json({ error: 'ID inválido.' });
    const [k] = await db.select().from(kris).where(eq(kris.id, kid));
    if (!k) return res.status(404).json({ error: 'KRI não encontrado.' });
    if (k.source !== 'manual') return res.status(409).json({ error: 'Este KRI é calculado automaticamente pela plataforma.' });
    const lv = await recordKri(k, req.body.value, req.authUser!.fullName, req.body.note || '');
    await audit(req, 'MEASURE', 'Kri', k.code, req.body);
    res.status(201).json({ level: lv });
  }
);

router.post('/grc/kris/refresh', requireAuth, requirePermission('risk-compliance', 'edit'), async (req: AuthRequest, res) => {
  const r = await refreshAutomaticKris(true);
  await audit(req, 'REFRESH', 'Kri', 'automáticos', r);
  res.json(r);
});

// ---------------------------------------------------------------------------
// Third-party (vendor) risk
export const VENDOR_CRITERIA = ['Criticidade do serviço', 'Acesso a dados e sistemas', 'Segurança da informação', 'Continuidade de negócio', 'Solidez financeira', 'Conformidade regulatória'] as const;

export function vendorRiskScore(scores: Record<string, number>) {
  const vals = VENDOR_CRITERIA.map((c) => Math.min(5, Math.max(1, Math.round(Number(scores[c]) || 1))));
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  // Any criterion at 5 on data access or service criticality keeps the vendor at least "Alto".
  let lv = avg >= 4.2 ? 'Crítico' : avg >= 3.4 ? 'Alto' : avg >= 2.6 ? 'Médio' : 'Baixo';
  if ((vals[0] === 5 || vals[1] === 5) && (lv === 'Baixo' || lv === 'Médio')) lv = 'Alto';
  return { score: Math.round(avg * 20), level: lv };
}

router.get('/grc/vendor-risk', requireAuth, requirePermission('risk-compliance', 'view'), async (_req, res) => {
  const [vs, assess] = await Promise.all([
    db.select({ id: vendors.id, code: vendors.code, name: vendors.name, category: vendors.category, status: vendors.status, performanceScore: vendors.performanceScore }).from(vendors).orderBy(asc(vendors.name)),
    db.select().from(vendorRiskAssessments).orderBy(desc(vendorRiskAssessments.assessedAt), desc(vendorRiskAssessments.id)),
  ]);
  const t = today();
  res.json({
    criteria: VENDOR_CRITERIA,
    vendors: vs.map((v) => {
      const hist = assess.filter((a) => a.vendorId === v.id);
      const last = hist[0] || null;
      return { ...v, assessment: last, assessments: hist.length, reviewOverdue: last ? last.nextReviewAt < t : v.status === 'Activo' };
    }),
  });
});

router.post(
  '/grc/vendors/:id/assessments',
  validateBody(z.object({ scores: z.record(z.string(), int(1, 5)), dataAccess: z.enum(['Nenhum', 'Interno', 'Confidencial', 'Dados pessoais']).optional(), notes: str(4000).optional(), assessedAt: date.optional() }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'edit'),
  async (req: AuthRequest, res) => {
    const vid = parseId(req.params.id);
    if (!vid) return res.status(400).json({ error: 'ID inválido.' });
    const [v] = await db.select().from(vendors).where(eq(vendors.id, vid));
    if (!v) return res.status(404).json({ error: 'Fornecedor não encontrado.' });
    const missing = VENDOR_CRITERIA.filter((c) => !req.body.scores[c]);
    if (missing.length) return res.status(400).json({ error: `Avalie todos os critérios: ${missing.join(', ')}.` });
    const scores = Object.fromEntries(VENDOR_CRITERIA.map((c) => [c, req.body.scores[c]]));
    const { score, level: lv } = vendorRiskScore(scores);
    const assessedAt = req.body.assessedAt || today();
    const [row] = await db
      .insert(vendorRiskAssessments)
      .values({ vendorId: vid, assessedAt, scoresJson: scores, score, level: lv, dataAccess: req.body.dataAccess || 'Nenhum', notes: req.body.notes || '', nextReviewAt: addMonths(assessedAt, lv === 'Crítico' || lv === 'Alto' ? 6 : 12), assessorName: req.authUser!.fullName })
      .returning();
    if (lv === 'Crítico') await notifyGrc(`Fornecedor ${v.name} com risco crítico`, `Pontuação ${score}/100. Reveja contrato, cláusulas de segurança e plano de saída.`, v.code);
    await audit(req, 'ASSESS', 'VendorRisk', v.code, { score, level: lv });
    res.status(201).json(row);
  }
);

// ---------------------------------------------------------------------------
// Disaster recovery plans
const DR_FREQ: Record<string, number> = { Trimestral: 3, Semestral: 6, Anual: 12 };
const drSchema = z
  .object({
    name: str(200).min(3),
    serviceName: str(200).min(2),
    ciId: optId,
    criticality: z.enum(['Crítica', 'Alta', 'Média', 'Baixa']).optional(),
    rtoHours: int(0, 8760),
    rpoHours: int(0, 8760),
    strategy: str(4000).optional(),
    ownerName: str(120).optional(),
    documentRef: str(500).optional(),
    testFrequency: z.enum(['Trimestral', 'Semestral', 'Anual']).optional(),
    nextTestDue: z.union([date, z.literal('')]).optional(),
    status: z.enum(['Activo', 'Em revisão', 'Desactivado']).optional(),
  })
  .strip();

router.get('/grc/dr-plans', requireAuth, requirePermission('risk-compliance', 'view'), async (_req, res) => {
  const rows = await db.select({ d: drPlans, ciName: configurationItems.name }).from(drPlans).leftJoin(configurationItems, eq(drPlans.ciId, configurationItems.id)).orderBy(asc(drPlans.code));
  const t = today();
  res.json(rows.map((r) => ({ ...r.d, ciName: r.ciName, testOverdue: r.d.status === 'Activo' && (!r.d.nextTestDue || r.d.nextTestDue < t), meetsTargets: r.d.achievedRtoHours == null ? null : r.d.achievedRtoHours <= r.d.rtoHours && (r.d.achievedRpoHours ?? 0) <= r.d.rpoHours })));
});

router.post('/grc/dr-plans', validateBody(drSchema), requireAuth, requirePermission('risk-compliance', 'create'), async (req: AuthRequest, res) => {
  const b = req.body;
  const code = `DRP-${String(await nextSeq('dr_plans')).padStart(3, '0')}`;
  const [row] = await db.insert(drPlans).values({ ...b, code, nextTestDue: b.nextTestDue || addMonths(today(), DR_FREQ[b.testFrequency || 'Anual']) }).returning();
  await audit(req, 'CREATE', 'DrPlan', code);
  res.status(201).json(row);
});

router.patch('/grc/dr-plans/:id', validateBody(drSchema.partial()), requireAuth, requirePermission('risk-compliance', 'edit'), async (req: AuthRequest, res) => {
  const did = parseId(req.params.id);
  if (!did) return res.status(400).json({ error: 'ID inválido.' });
  const [row] = await db.update(drPlans).set(req.body).where(eq(drPlans.id, did)).returning();
  if (!row) return res.status(404).json({ error: 'Plano não encontrado.' });
  await audit(req, 'UPDATE', 'DrPlan', row.code, req.body);
  res.json(row);
});

router.post(
  '/grc/dr-plans/:id/tests',
  validateBody(z.object({ testDate: date, result: z.enum(['Sucesso', 'Sucesso parcial', 'Falhou']), achievedRtoHours: int(0, 8760).optional(), achievedRpoHours: int(0, 8760).optional(), notes: str(4000).min(5) }).strip()),
  requireAuth,
  requirePermission('risk-compliance', 'edit'),
  async (req: AuthRequest, res) => {
    const did = parseId(req.params.id);
    if (!did) return res.status(400).json({ error: 'ID inválido.' });
    const [d] = await db.select().from(drPlans).where(eq(drPlans.id, did));
    if (!d) return res.status(404).json({ error: 'Plano não encontrado.' });
    const b = req.body;
    const [row] = await db
      .update(drPlans)
      .set({ lastTestAt: b.testDate, lastTestResult: b.result, achievedRtoHours: b.achievedRtoHours ?? null, achievedRpoHours: b.achievedRpoHours ?? null, lastTestNotes: b.notes, nextTestDue: addMonths(b.testDate, DR_FREQ[d.testFrequency] || 12) })
      .where(eq(drPlans.id, did))
      .returning();
    const missed = (b.achievedRtoHours ?? 0) > d.rtoHours || (b.achievedRpoHours ?? 0) > d.rpoHours;
    let finding = null;
    if (b.result !== 'Sucesso' || missed) {
      finding = await createFinding({
        title: `${d.code} — teste de recuperação de ${d.serviceName}: ${b.result === 'Falhou' ? 'falhou' : missed ? 'objectivos RTO/RPO não cumpridos' : 'sucesso parcial'}`,
        description: `${b.notes}\nRTO alvo ${d.rtoHours} h, obtido ${b.achievedRtoHours ?? '—'} h · RPO alvo ${d.rpoHours} h, obtido ${b.achievedRpoHours ?? '—'} h.`,
        classification: b.result === 'Falhou' || missed ? 'Não conformidade' : 'Conformidade parcial',
        process: 'Continuidade de negócio',
        source: 'Teste de DR',
        ownerName: d.ownerName,
        identifiedAt: b.testDate,
        createdById: req.authUser!.id,
      });
    }
    await audit(req, 'TEST', 'DrPlan', d.code, b);
    res.status(201).json({ plan: row, finding });
  }
);

// ---------------------------------------------------------------------------
// Monitoring & continuous improvement dashboard
router.get('/grc/monitoring-dashboard', requireAuth, requirePermission('risk-compliance', 'view'), async (req, res) => {
  const year = Number(req.query.year) || new Date().getFullYear();
  const [cs, fs, acts, plan, ks, rcl, m] = await Promise.all([
    db.select().from(controls).where(eq(controls.status, 'Activo')),
    db.select().from(grcFindings),
    db.select().from(grcActionPlans),
    db.select().from(grcMonitoringPlan).where(eq(grcMonitoringPlan.year, year)),
    db.select().from(kris).where(eq(kris.active, true)),
    db.select({ status: riskReclassifications.status }).from(riskReclassifications),
    getMethodology(),
  ]);
  const t = today();
  const tested = cs.filter((c) => c.effectivenessPct !== null);
  const avgEff = tested.length ? Math.round(tested.reduce((a, c) => a + (c.effectivenessPct || 0), 0) / tested.length) : null;
  const matured = cs.filter((c) => c.maturity);
  const open = fs.filter((f) => OPEN_FINDING.includes(f.status));
  const countBy = <T,>(rows: T[], key: (r: T) => string) => Object.entries(rows.reduce<Record<string, number>>((a, r) => ((a[key(r) || '—'] = (a[key(r) || '—'] || 0) + 1), a), {})).map(([name, value]) => ({ name, value }));
  const processes = [...new Set([...cs.map((c) => c.process), ...fs.map((f) => f.process)].filter(Boolean))].sort();
  const planDone = plan.filter((p) => p.status === 'Concluída').length;
  const planDue = plan.filter((p) => p.plannedDate <= t && p.status !== 'Cancelada').length;
  const closedWithAge = fs.filter((f) => f.status === 'Encerrada' && f.closedAt);
  res.json({
    year,
    thresholds: m.thresholds,
    controls: {
      active: cs.length,
      byStatus: countBy(cs, (c) => c.complianceStatus),
      avgEffectiveness: avgEff,
      avgMaturity: matured.length ? Math.round((matured.reduce((a, c) => a + (c.maturity || 0), 0) / matured.length) * 10) / 10 : null,
      byMaturity: [1, 2, 3, 4, 5].map((lv) => ({ name: m.maturityLevels[lv - 1].split(' —')[0], value: cs.filter((c) => c.maturity === lv).length })),
      compliantPct: tested.length ? Math.round((cs.filter((c) => c.complianceStatus === 'Conforme').length / tested.length) * 100) : null,
    },
    findings: {
      total: fs.length,
      open: open.length,
      byClassification: countBy(fs, (f) => f.classification),
      byStatus: countBy(fs, (f) => f.status),
      recurrentOpen: open.filter((f) => f.recurrenceOfId).length,
      recurrenceRate: fs.length ? Math.round((fs.filter((f) => f.recurrenceOfId).length / fs.length) * 100) : 0,
      avgDaysToClose: closedWithAge.length ? Math.round(closedWithAge.reduce((a, f) => a + (new Date(`${f.closedAt}T00:00:00Z`).getTime() - new Date(`${f.identifiedAt}T00:00:00Z`).getTime()) / 86_400_000, 0) / closedWithAge.length) : null,
    },
    actions: {
      total: acts.length,
      byStatus: countBy(acts, (a) => a.status),
      overdue: acts.filter((a) => OPEN_ACTION.includes(a.status) && a.dueDate < t).length,
      onTimePct: (() => {
        const done = acts.filter((a) => a.status === 'Concluído' && a.completedAt);
        return done.length ? Math.round((done.filter((a) => a.completedAt <= a.dueDate).length / done.length) * 100) : null;
      })(),
    },
    plan: { total: plan.length, done: planDone, due: planDue, overdue: plan.filter((p) => ['Planeada', 'Em curso'].includes(p.status) && p.plannedDate < t).length, executionPct: planDue ? Math.round((plan.filter((p) => p.plannedDate <= t && p.status === 'Concluída').length / planDue) * 100) : null },
    kris: { total: ks.length, byLevel: countBy(ks, (k) => kriLevel(k, k.currentValue === null ? null : Number(k.currentValue))) },
    reclassifications: { pending: rcl.filter((r) => ['Por analisar', 'Proposta', 'Validada tecnicamente'].includes(r.status)).length, approved: rcl.filter((r) => r.status === 'Aprovada').length },
    byProcess: processes.map((p) => {
      const pc = cs.filter((c) => c.process === p);
      const pt = pc.filter((c) => c.effectivenessPct !== null);
      return {
        process: p,
        controls: pc.length,
        compliant: pc.filter((c) => c.complianceStatus === 'Conforme').length,
        nonCompliant: pc.filter((c) => c.complianceStatus === 'Não conforme').length,
        avgEffectiveness: pt.length ? Math.round(pt.reduce((a, c) => a + (c.effectivenessPct || 0), 0) / pt.length) : null,
        openFindings: open.filter((f) => f.process === p).length,
      };
    }),
  });
});
