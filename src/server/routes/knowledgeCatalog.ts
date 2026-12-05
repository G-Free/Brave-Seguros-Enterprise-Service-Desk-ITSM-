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
  db,
  desc,
  eq,
  knowledgeArticles,
  parseId,
  requireAuth,
  requirePermission,
  serviceCatalog,
  sql,
  sendPage,
  nextSeq,
} from './shared.ts';
import type { AuthRequest } from './shared.ts';

export const router = Router();

// ============================================================================
// 12. MODULE 09 — KNOWLEDGE BASE
// ============================================================================

router.get('/knowledge', requireAuth, requirePermission('knowledge-base', 'view'), async (req, res) => {
  await sendPage(req, res, knowledgeArticles, desc(knowledgeArticles.updatedAt));
});

router.post('/knowledge', validate('POST /knowledge'), requireAuth, requirePermission('knowledge-base', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const total = (await nextSeq('knowledge_articles')) - 1; // concurrency-safe numbering
    const articleCode = `KB-${String(total + 1).padStart(3, '0')}`;
    const [created] = await db
      .insert(knowledgeArticles)
      .values({
        articleCode,
        title: body.title,
        category: body.category || 'Sistemas e aplicações',
        tags: body.tags || '',
        summary: body.summary || body.title,
        content: body.content,
        authorName: req.authUser!.fullName,
        version: '1.0',
        editorialStatus: body.editorialStatus || 'Publicado',
        approvedBy: req.authUser!.fullName,
        reviewDate: body.reviewDate || '2027-12-01',
        accessLevel: body.accessLevel || 'Interno TI & Colaboradores',
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST KB error:', err);
    res.status(500).json({ error: 'Erro ao criar artigo.' });
  }
});

router.post('/knowledge/:id/vote', validate('POST /knowledge/:id/vote'), requireAuth, async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const { helpful } = req.body as { helpful: boolean };
  const [updated] = await db
    .update(knowledgeArticles)
    .set(
      helpful
        ? { helpfulCount: sql`${knowledgeArticles.helpfulCount} + 1` }
        : { notHelpfulCount: sql`${knowledgeArticles.notHelpfulCount} + 1` }
    )
    .where(eq(knowledgeArticles.id, id))
    .returning();
  res.json(updated);
});

router.post('/knowledge/:id/view', validate('POST /knowledge/:id/view'), requireAuth, async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [updated] = await db
      .update(knowledgeArticles)
      .set({ viewsCount: sql`${knowledgeArticles.viewsCount} + 1` })
      .where(eq(knowledgeArticles.id, id))
      .returning();
    res.json(updated);
  } catch (err) {
    console.error('POST KB view error:', err);
    res.status(500).json({ error: 'Erro ao contabilizar leitura.' });
  }
});

router.patch('/knowledge/:id', validate('PATCH /knowledge/:id'), requireAuth, requirePermission('knowledge-base', 'edit'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(knowledgeArticles).where(eq(knowledgeArticles.id, id));
    if (!existing) return res.status(404).json({ error: 'Artigo não encontrado.' });
    const [updated] = await db
      .update(knowledgeArticles)
      .set({
        editorialStatus: req.body.editorialStatus ?? existing.editorialStatus,
        updatedAt: new Date(),
      })
      .where(eq(knowledgeArticles.id, id))
      .returning();
    res.json(updated);
  } catch (err) {
    console.error('PATCH KB error:', err);
    res.status(500).json({ error: 'Erro ao actualizar artigo.' });
  }
});

// ============================================================================
// 13. MODULE 10 — SERVICE CATALOG
// ============================================================================

router.get('/service-catalog', requireAuth, requirePermission('service-catalog', 'view'), async (req, res) => {
  await sendPage(req, res, serviceCatalog, serviceCatalog.code);
});

router.post('/service-catalog', validate('POST /service-catalog'), requireAuth, requirePermission('service-catalog', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const total = (await nextSeq('service_catalog')) - 1; // concurrency-safe numbering
    const code = body.code || `SRV-${String(total + 11).padStart(2, '0')}`;
    const [created] = await db
      .insert(serviceCatalog)
      .values({
        code,
        name: body.name,
        category: body.category || 'Sistemas e aplicações',
        description: body.description || '',
        ownerName: body.ownerName || req.authUser!.fullName,
        criticality: body.criticality || 'Alta',
        availabilityHours: body.availabilityHours || '24x7',
        requirements: body.requirements || '',
        approvalRequired: Boolean(body.approvalRequired),
        dependenciesText: body.dependenciesText || '',
        publicationStatus: body.publicationStatus || 'Publicado',
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST service catalog error:', err);
    res.status(500).json({ error: 'Erro ao adicionar serviço ao catálogo.' });
  }
});
