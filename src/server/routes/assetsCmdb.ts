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
  assets,
  ciRelationships,
  configurationItems,
  db,
  desc,
  eq,
  parseId,
  recordAuditLog,
  requireAuth,
  requirePermission,
  sql,
  sendPage,
  nextSeq,
} from './shared.ts';
import type { AuthRequest } from './shared.ts';

export const router = Router();

// ============================================================================
// 10. MODULE 07 — ASSET MANAGEMENT (with QR & Lifecycle)
// ============================================================================

router.get('/assets', requireAuth, requirePermission('asset-management', 'view'), async (req, res) => {
  await sendPage(req, res, assets, desc(assets.createdAt));
});

router.post('/assets', validate('POST /assets'), requireAuth, requirePermission('asset-management', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    if (!body.name || !body.brand || !body.model || !body.serialNumber) {
      return res.status(400).json({ error: 'Nome, marca, modelo e número de série são obrigatórios.' });
    }
    const total = (await nextSeq('assets')) - 1; // concurrency-safe numbering
    const assetTag = body.assetTag || `BRV-AST-${String(total + 100).padStart(3, '0')}`;

    const [created] = await db
      .insert(assets)
      .values({
        assetTag,
        name: body.name,
        category: body.category || 'Computadores',
        brand: body.brand,
        model: body.model,
        serialNumber: body.serialNumber,
        ipAddress: body.ipAddress || '',
        macAddress: body.macAddress || '',
        location: body.location || 'Sede Luanda',
        departmentId: body.departmentId ? Number(body.departmentId) : null,
        ownerUserId: body.ownerUserId ? Number(body.ownerUserId) : null,
        status: body.status || 'Activo',
        acquisitionDate: body.acquisitionDate || '2026-12-01',
        acquisitionValue: String(body.acquisitionValue || '0'),
        currency: body.currency || 'AOA',
        warrantyEnd: body.warrantyEnd || '2028-12-01',
        vendorId: body.vendorId ? Number(body.vendorId) : null,
        lifecycleStage: body.lifecycleStage || 'Em Produção',
      })
      .returning();

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'CREATE',
      entityType: 'Asset',
      entityId: created.assetTag,
    });
    res.status(201).json(created);
  } catch (err) {
    console.error('POST asset error:', err);
    res.status(500).json({ error: 'Erro ao registar activo.' });
  }
});

router.patch('/assets/:id', validate('PATCH /assets/:id'), requireAuth, requirePermission('asset-management', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(assets).where(eq(assets.id, id));
    if (!existing) return res.status(404).json({ error: 'Activo não encontrado.' });

    const body = req.body;
    const history = Array.isArray(existing.maintenanceHistoryJson) ? [...existing.maintenanceHistoryJson] : [];
    if (body.maintenanceNote) {
      history.push({
        date: new Date().toISOString().slice(0, 10),
        description: String(body.maintenanceNote),
        technician: req.authUser!.fullName,
      });
    }

    const [updated] = await db
      .update(assets)
      .set({
        status: body.status ?? existing.status,
        location: body.location ?? existing.location,
        lifecycleStage: body.lifecycleStage ?? existing.lifecycleStage,
        ownerUserId: body.ownerUserId !== undefined ? Number(body.ownerUserId) : existing.ownerUserId,
        maintenanceHistoryJson: history,
      })
      .where(eq(assets.id, id))
      .returning();

    res.json(updated);
  } catch (err) {
    console.error('PATCH asset error:', err);
    res.status(500).json({ error: 'Erro ao actualizar activo.' });
  }
});

// ============================================================================
// 11. MODULE 08 — CMDB & DEPENDENCIES
// ============================================================================

router.get('/cmdb', requireAuth, requirePermission('cmdb', 'view'), async (_req, res) => {
  const [items, relationships] = await Promise.all([
    db.select().from(configurationItems).orderBy(configurationItems.id),
    db.select().from(ciRelationships),
  ]);
  res.json({ items, relationships });
});

router.post('/cmdb/items', validate('POST /cmdb/items'), requireAuth, requirePermission('cmdb', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const total = (await nextSeq('configuration_items')) - 1; // concurrency-safe numbering
    const ciCode = body.ciCode || `CI-${String(total + 10).padStart(3, '0')}`;
    const [created] = await db
      .insert(configurationItems)
      .values({
        ciCode,
        name: body.name,
        ciType: body.ciType || 'Aplicação',
        criticality: body.criticality || 'Alta',
        operationalStatus: body.operationalStatus || 'Operacional',
        ownerName: body.ownerName || req.authUser!.fullName,
        version: body.version || '1.0',
        environment: body.environment || 'Produção',
        assetId: body.assetId ? Number(body.assetId) : null,
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST CI error:', err);
    res.status(500).json({ error: 'Erro ao criar item de configuração.' });
  }
});

router.post('/cmdb/relationships', validate('POST /cmdb/relationships'), requireAuth, requirePermission('cmdb', 'edit'), async (req, res) => {
  try {
    const { sourceCiId, targetCiId, relationshipType, impactWeight, notes } = req.body;
    const [created] = await db
      .insert(ciRelationships)
      .values({
        sourceCiId: Number(sourceCiId),
        targetCiId: Number(targetCiId),
        relationshipType: relationshipType || 'Depende de',
        impactWeight: impactWeight || 'Alto',
        notes: notes || '',
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST CI relationship error:', err);
    res.status(500).json({ error: 'Erro ao associar CIs.' });
  }
});

router.patch('/cmdb/items/:id', validate('PATCH /cmdb/items/:id'), requireAuth, requirePermission('cmdb', 'edit'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(configurationItems).where(eq(configurationItems.id, id));
    if (!existing) return res.status(404).json({ error: 'CI não encontrado.' });

    const body = req.body;
    const [updated] = await db
      .update(configurationItems)
      .set({
        operationalStatus: body.operationalStatus ?? existing.operationalStatus,
        criticality: body.criticality ?? existing.criticality,
        environment: body.environment ?? existing.environment,
        version: body.version ?? existing.version,
        assetId: body.assetId !== undefined ? (body.assetId ? Number(body.assetId) : null) : existing.assetId,
        updatedAt: new Date(),
      })
      .where(eq(configurationItems.id, id))
      .returning();

    res.json(updated);
  } catch (err) {
    console.error('PATCH CI item error:', err);
    res.status(500).json({ error: 'Erro ao actualizar CI.' });
  }
});
