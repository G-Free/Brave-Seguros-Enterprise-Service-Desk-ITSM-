/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { Router } from 'express';
import { trainings } from '../../db/schema.ts';
import {
  and,
  assets,
  auditLogs,
  changes,
  configurationItems,
  contracts,
  db,
  departments,
  eq,
  financialRecords,
  hasPermission,
  ilike,
  incidents,
  integrations,
  itOperations,
  knowledgeArticles,
  ownNotificationScope,
  notifications,
  or,
  problems,
  projects,
  requireAuth,
  risks,
  roles,
  serviceCatalog,
  serviceRequests,
  slaPolicies,
  teams,
  tickets,
  users,
  vendors,
  ticketScopeWhere,
  sql,
} from './shared.ts';
import type { AuthRequest, Response } from './shared.ts';

export const router = Router();

// ============================================================================
// 2. HUB SUMMARY & GLOBAL INTELLIGENT SEARCH
// ============================================================================

router.get('/hub/summary', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const OPEN_T = sql`${tickets.status} NOT IN ('Resolvido','Encerrado')`;
    const scope = ticketScopeWhere(user);
    const tWhere = scope ? and(eq(tickets.isArchived, false), scope) : eq(tickets.isArchived, false);
    const n = (expr: ReturnType<typeof sql>) => sql<number>`count(*) filter (where ${expr})::int`;
    const total = sql<number>`count(*)::int`;

    // One aggregate query per table (COUNT ... FILTER) instead of loading whole tables into memory.
    const [
      [t], [inc], [prb], [chg], [srq], [sla], [ast], [ci], [kb], [cat], [usr], [ops], [ctr], [fin], [rsk], [prj], [aud], [integ], [notif], [trn], [mine],
    ] = await Promise.all([
      db.select({ total, open: n(OPEN_T), critical: n(sql`${tickets.priority} = 'Crítica' AND ${OPEN_T}`),
        breached: n(sql`${tickets.resolutionDueAt} < now() AND ${OPEN_T}`) }).from(tickets).where(tWhere),
      db.select({ total, majorOpen: n(sql`${incidents.isMajor} AND ${incidents.status} NOT IN ('Resolvido','Encerrado')`),
        majorLive: n(sql`${incidents.isMajor} AND ${incidents.status} = 'Em Curso'`) }).from(incidents),
      db.select({ total, open: n(sql`${problems.status} <> 'Resolvido'`) }).from(problems),
      db.select({ total, evaluating: n(sql`${changes.status} = 'Avaliação'`),
        pending: n(sql`${changes.businessApproval} = 'Pendente' OR ${changes.technicalApproval} = 'Pendente'`) }).from(changes),
      db.select({ total, pending: n(sql`${serviceRequests.approvalStatus} = 'Pendente'`) }).from(serviceRequests),
      db.select({ total }).from(slaPolicies),
      db.select({ total, maint: n(sql`${assets.status} = 'Em Manutenção'`) }).from(assets),
      db.select({ total, degraded: n(sql`${configurationItems.operationalStatus} <> 'Operacional'`) }).from(configurationItems),
      db.select({ total, review: n(sql`${knowledgeArticles.editorialStatus} = 'Em Revisão'`) }).from(knowledgeArticles),
      db.select({ total }).from(serviceCatalog),
      db.select({ total, inactive: n(sql`${users.status} <> 'Activo'`) }).from(users),
      db.select({ total, degraded: n(sql`${itOperations.status} <> 'Operacional'`) }).from(itOperations),
      db.select({ total, expiring: n(sql`${contracts.status} = 'A Vencer'`) }).from(contracts),
      db.select({ total }).from(financialRecords),
      db.select({ total, critical: n(sql`${risks.exposureLevel} = 'Crítico'`) }).from(risks),
      db.select({ total, atRisk: n(sql`${projects.status} = 'Em Risco'`) }).from(projects),
      db.select({ total }).from(auditLogs),
      db.select({ total }).from(integrations),
      db.select({ total }).from(notifications).where(and(eq(notifications.isRead, false), ownNotificationScope(user))),
      db.select({ total, planned: n(sql`${trainings.status} IN ('Planeada','Inscrições')`) }).from(trainings),
      db
        .select({ open: n(sql`${tickets.status} NOT IN ('Resolvido','Encerrado','Cancelado')`), toConfirm: n(sql`${tickets.status} = 'Resolvido'`) })
        .from(tickets)
        .where(eq(tickets.requesterId, user.id)),
    ]);

    const st = (alerts: number, level: 'Atenção' | 'Crítico' = 'Atenção') => (alerts > 0 ? level : 'Operacional');
    const moduleMetrics: Record<string, { count: number; alertCount: number; status: string }> = {
      'service-desk': { count: t.total, alertCount: t.critical, status: st(t.critical) },
      'incident-management': { count: inc.total, alertCount: inc.majorOpen, status: st(inc.majorLive, 'Crítico') },
      'problem-management': { count: prb.total, alertCount: prb.open, status: 'Operacional' },
      'change-management': { count: chg.total, alertCount: chg.evaluating, status: 'Operacional' },
      'service-requests': { count: srq.total, alertCount: srq.pending, status: 'Operacional' },
      'sla-management': { count: sla.total, alertCount: t.breached, status: 'Operacional' },
      'asset-management': { count: ast.total, alertCount: ast.maint, status: 'Operacional' },
      'cmdb': { count: ci.total, alertCount: ci.degraded, status: st(ci.degraded) },
      'knowledge-base': { count: kb.total, alertCount: kb.review, status: 'Operacional' },
      'service-catalog': { count: cat.total, alertCount: 0, status: 'Operacional' },
      'user-access': { count: usr.total, alertCount: usr.inactive, status: 'Operacional' },
      'it-operations': { count: ops.total, alertCount: ops.degraded, status: st(ops.degraded) },
      'contracts-vendors': { count: ctr.total, alertCount: ctr.expiring, status: st(ctr.expiring) },
      'it-financial': { count: fin.total, alertCount: 0, status: 'Operacional' },
      'risk-compliance': { count: rsk.total, alertCount: rsk.critical, status: st(rsk.critical) },
      'projects-tasks': { count: prj.total, alertCount: prj.atRisk, status: 'Operacional' },
      'support-portal': { count: mine.open, alertCount: mine.toConfirm, status: mine.toConfirm ? 'Atenção' : 'Operacional' },
      'training': { count: trn.total, alertCount: trn.planned, status: 'Operacional' },
      'reports-bi': { count: 16, alertCount: 0, status: 'Operacional' },
      'system-admin': { count: aud.total, alertCount: 0, status: 'Operacional' },
      'integrations-comm': { count: integ.total, alertCount: 0, status: 'Operacional' },
    };

    res.json({
      moduleMetrics,
      summary: {
        openTickets: t.open,
        criticalTickets: t.critical,
        pendingApprovals: chg.pending + srq.pending,
        unreadNotifications: notif.total,
      },
    });
  } catch (err) {
    console.error('Hub summary error:', err);
    res.status(500).json({ error: 'Erro ao carregar resumo do Hub.' });
  }
});

router.get('/search', requireAuth, async (req: AuthRequest, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ groups: [] });

    const pattern = `%${q}%`;
    const user = req.authUser!;

    const [tRows, uRows, dRows, aRows, sRows, vRows] = await Promise.all([
      db
        .select()
        .from(tickets)
        .where(and(eq(tickets.isArchived, false), or(ilike(tickets.ticketNumber, pattern), ilike(tickets.title, pattern))))
        .limit(6),
      hasPermission(user.permissions, 'user-access', 'view')
        ? db
            .select({ id: users.id, fullName: users.fullName, email: users.email, jobTitle: users.jobTitle })
            .from(users)
            .where(or(ilike(users.fullName, pattern), ilike(users.email, pattern)))
            .limit(5)
        : Promise.resolve([]),
      db
        .select()
        .from(departments)
        .where(or(ilike(departments.name, pattern), ilike(departments.code, pattern)))
        .limit(5),
      hasPermission(user.permissions, 'asset-management', 'view')
        ? db
            .select()
            .from(assets)
            .where(or(ilike(assets.assetTag, pattern), ilike(assets.name, pattern), ilike(assets.serialNumber, pattern)))
            .limit(5)
        : Promise.resolve([]),
      db
        .select()
        .from(serviceCatalog)
        .where(or(ilike(serviceCatalog.name, pattern), ilike(serviceCatalog.code, pattern)))
        .limit(5),
      hasPermission(user.permissions, 'contracts-vendors', 'view')
        ? db
            .select()
            .from(vendors)
            .where(or(ilike(vendors.name, pattern), ilike(vendors.code, pattern)))
            .limit(5)
        : Promise.resolve([]),
    ]);

    const scopedTickets =
      user.dataScope === 'own'
        ? tRows.filter((t) => t.requesterId === user.id || t.assigneeId === user.id)
        : user.dataScope === 'department'
        ? tRows.filter((t) => t.departmentId === user.departmentId)
        : tRows;

    const groups = [
      {
        category: 'Tickets',
        module: 'service-desk',
        items: scopedTickets.map((t) => ({ id: t.id, code: t.ticketNumber, label: t.title, meta: `${t.priority} · ${t.status}` })),
      },
      {
        category: 'Activos Tecnológicos',
        module: 'asset-management',
        items: aRows.map((a) => ({ id: a.id, code: a.assetTag, label: a.name, meta: `${a.category} · ${a.status}` })),
      },
      {
        category: 'Serviços',
        module: 'service-catalog',
        items: sRows.map((s) => ({ id: s.id, code: s.code, label: s.name, meta: `${s.category} · ${s.criticality}` })),
      },
      {
        category: 'Utilizadores',
        module: 'user-access',
        items: uRows.map((u) => ({ id: u.id, code: u.email, label: u.fullName, meta: u.jobTitle })),
      },
      {
        category: 'Departamentos',
        module: 'system-admin',
        items: dRows.map((d) => ({ id: d.id, code: d.code, label: d.name, meta: d.branch })),
      },
      {
        category: 'Fornecedores',
        module: 'contracts-vendors',
        items: vRows.map((v) => ({ id: v.id, code: v.code, label: v.name, meta: v.category })),
      },
    ].filter((g) => g.items.length > 0);

    res.json({ groups });
  } catch (err) {
    console.error('Search error:', err);
    res.status(500).json({ error: 'Erro na pesquisa global.' });
  }
});

// ============================================================================
// 3. REFERENCE DATA (Departments, Teams, Users, Catalog, Assets for Selectors)
// ============================================================================

router.get('/lookups', requireAuth, async (req: AuthRequest, res) => {
  try {
    const [depts, teamRows, userRows, serviceRows, assetRows, slaRows, roleRows] = await Promise.all([
      db.select().from(departments),
      db.select().from(teams),
      db.select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
        departmentId: users.departmentId,
        teamId: users.teamId,
        roleId: users.roleId,
        status: users.status,
      }).from(users),
      db.select().from(serviceCatalog),
      db.select({ id: assets.id, assetTag: assets.assetTag, name: assets.name, status: assets.status }).from(assets),
      db.select().from(slaPolicies),
      db.select().from(roles),
    ]);
    // The permission matrix is reconnaissance material: only identity administrators see it.
    const u = req.authUser!;
    const seesMatrix = u.roleCode === 'super_admin' || hasPermission(u.permissions, 'user-access', 'view');
    const safeRoles = seesMatrix ? roleRows : roleRows.map(({ permissionsJson: _p, ...r }) => r);
    res.json({ departments: depts, teams: teamRows, users: userRows, services: serviceRows, assets: assetRows, slaPolicies: slaRows, roles: safeRoles });
  } catch (err) {
    console.error('Lookups error:', err);
    res.status(500).json({ error: 'Erro ao carregar tabelas auxiliares.' });
  }
});
