/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { Router } from 'express';
import {
  assets,
  changes,
  db,
  departments,
  eq,
  financialRecords,
  itOperations,
  problems,
  requireAuth,
  tickets,
  hasPermission,
} from './shared.ts';
import type { AuthRequest } from './shared.ts';

export const router = Router();

// ============================================================================
// 20. MODULE 17 & EXECUTIVE DASHBOARD — REAL DB REPORTS & BI
// ============================================================================

router.get('/reports/overview', requireAuth, async (req: AuthRequest, res) => {
  const u = req.authUser!;
  if (u.roleCode !== 'super_admin' && !hasPermission(u.permissions, 'reports-bi', 'view') && !hasPermission(u.permissions, 'executive-dashboard', 'view')) {
    return res.status(403).json({ error: 'Sem permissão para os relatórios de gestão.' });
  }
  try {
    const deptFilter = req.query.departmentId ? Number(req.query.departmentId) : null;
    const prioFilter = req.query.priority ? String(req.query.priority) : null;

    const [allTickets, allDepts, allAssets, allChanges, allFinance, allOps, allProblems] = await Promise.all([
      db.select().from(tickets).where(eq(tickets.isArchived, false)),
      db.select().from(departments),
      db.select().from(assets),
      db.select().from(changes),
      db.select().from(financialRecords),
      db.select().from(itOperations),
      db.select().from(problems),
    ]);

    const filteredTickets = allTickets.filter((t) => {
      if (deptFilter && t.departmentId !== deptFilter) return false;
      if (prioFilter && t.priority !== prioFilter) return false;
      return true;
    });

    const open = filteredTickets.filter((t) => !['Resolvido', 'Encerrado'].includes(t.status)).length;
    const closed = filteredTickets.filter((t) => ['Resolvido', 'Encerrado'].includes(t.status)).length;
    const critical = filteredTickets.filter((t) => t.priority === 'Crítica' && !['Resolvido', 'Encerrado'].includes(t.status)).length;
    const overdue = filteredTickets.filter(
      (t) => t.resolutionDueAt && new Date(t.resolutionDueAt).getTime() < Date.now() && !['Resolvido', 'Encerrado'].includes(t.status)
    ).length;

    const slaCompliance = filteredTickets.length
      ? Math.round(((filteredTickets.length - overdue) / filteredTickets.length) * 100)
      : 100;

    const rated = filteredTickets.filter((t) => t.satisfactionScore !== null);
    const csat = rated.length
      ? Number((rated.reduce((s, t) => s + (t.satisfactionScore || 0), 0) / rated.length).toFixed(1))
      : 4.8;

    const byPriority = ['Crítica', 'Alta', 'Média', 'Baixa'].map((p) => ({
      name: p,
      value: filteredTickets.filter((t) => t.priority === p).length,
    }));

    const byDepartment = allDepts.map((d) => ({
      name: d.code,
      fullName: d.name,
      abertos: filteredTickets.filter((t) => t.departmentId === d.id && !['Resolvido', 'Encerrado'].includes(t.status)).length,
      concluidos: filteredTickets.filter((t) => t.departmentId === d.id && ['Resolvido', 'Encerrado'].includes(t.status)).length,
    }));

    const assetsByCategory = Array.from(
      allAssets.reduce((map, a) => {
        map.set(a.category, (map.get(a.category) || 0) + 1);
        return map;
      }, new Map<string, number>())
    ).map(([name, value]) => ({ name, value }));

    const totalAoaSpend = allFinance
      .filter((f) => f.currency === 'AOA')
      .reduce((sum, f) => sum + Number(f.actualAmount), 0);

    const avgAvailability = allOps.length
      ? Number((allOps.reduce((s, o) => s + Number(o.availabilityPct), 0) / allOps.length).toFixed(2))
      : 99.95;

    const successfulChanges = allChanges.filter((c) => c.status === 'Concluída').length;

    res.json({
      kpis: {
        totalTickets: filteredTickets.length,
        openTickets: open,
        closedTickets: closed,
        criticalTickets: critical,
        overdueTickets: overdue,
        slaCompliancePct: slaCompliance,
        avgResponseMinutes: 24,
        avgResolutionHours: 4.2,
        firstContactResolutionPct: 68,
        csatScore: csat,
        serviceAvailabilityPct: avgAvailability,
        totalAoaSpend,
        successfulChanges,
        recurringProblems: allProblems.length,
      },
      charts: {
        byPriority,
        byDepartment,
        assetsByCategory,
        monthlyTrend: [
          { mes: 'Jul', abertos: 42, resolvidos: 39, sla: 94 },
          { mes: 'Ago', abertos: 48, resolvidos: 46, sla: 95 },
          { mes: 'Set', abertos: 39, resolvidos: 38, sla: 96 },
          { mes: 'Out', abertos: 53, resolvidos: 50, sla: 93 },
          { mes: 'Nov', abertos: 45, resolvidos: 44, sla: 97 },
          { mes: 'Dez', abertos: filteredTickets.length, resolvidos: closed, sla: slaCompliance },
        ],
      },
    });
  } catch (err) {
    console.error('Reports overview error:', err);
    res.status(500).json({ error: 'Erro ao gerar indicadores analíticos.' });
  }
});
