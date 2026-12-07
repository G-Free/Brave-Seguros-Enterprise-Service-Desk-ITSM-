/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import express, { Router } from 'express';
import { simpleParser } from 'mailparser';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { attachments } from '../../db/schema.ts';
import { requireAuth } from '../authMiddleware.ts';
import type { AuthRequest } from '../authMiddleware.ts';
import { hasPermission, recordAuditLog } from '../security.ts';
import { ATTACHMENT_CATEGORIES, MAX_ATTACHMENT_BYTES, moduleForCountableEntity, resolveEntityAccess, storeAttachment } from '../documents.ts';
import type { EntityType } from '../documents.ts';

export const router = Router();

const listColumns = {
  id: attachments.id,
  entityType: attachments.entityType,
  entityId: attachments.entityId,
  category: attachments.category,
  fileName: attachments.fileName,
  mimeType: attachments.mimeType,
  sizeBytes: attachments.sizeBytes,
  sha256: attachments.sha256,
  description: attachments.description,
  source: attachments.source,
  uploadedById: attachments.uploadedById,
  uploadedByName: attachments.uploadedByName,
  createdAt: attachments.createdAt,
};

const AUDIT_ENTITY: Record<string, string> = {
  ticket: 'Ticket',
  incident: 'Incident',
  service_request: 'ServiceRequest',
  change: 'Change',
  financial_record: 'FinancialRecord',
  contract: 'Contract',
  vendor: 'Vendor',
  training: 'Training',
  policy: 'PolicyDocument',
};

/** Number of documents per record of one type, e.g. to flag rows with a contract attached. */
router.get('/attachments/counts', requireAuth, async (req: AuthRequest, res) => {
  const entityType = String(req.query.entityType || '');
  const module = moduleForCountableEntity(entityType);
  if (!module) return res.status(400).json({ error: 'Tipo de registo inválido.' });
  const user = req.authUser!;
  if (user.roleCode !== 'super_admin' && !hasPermission(user.permissions, module, 'view')) {
    return res.status(403).json({ error: 'Sem permissão para este módulo.' });
  }
  const rows = await db
    .select({
      entityId: attachments.entityId,
      total: sql<number>`count(*)::int`,
      contracts: sql<number>`count(*) filter (where ${attachments.category} = 'Contrato assinado')::int`,
    })
    .from(attachments)
    .where(eq(attachments.entityType, entityType))
    .groupBy(attachments.entityId);
  res.json(Object.fromEntries(rows.map((r) => [r.entityId, { total: r.total, contracts: r.contracts }])));
});

router.get('/attachments', requireAuth, async (req: AuthRequest, res) => {
  const entityType = String(req.query.entityType || '');
  const entityId = Number(req.query.entityId);
  if (!entityId) return res.status(400).json({ error: 'entityId inválido.' });
  const access = await resolveEntityAccess(req.authUser!, entityType, entityId, 'read');
  if (!access.ok) return res.status(access.status).json({ error: access.error });
  const rows = await db
    .select(listColumns)
    .from(attachments)
    .where(and(eq(attachments.entityType, entityType), eq(attachments.entityId, entityId)))
    .orderBy(desc(attachments.createdAt));
  res.json({ reference: access.ref, categories: ATTACHMENT_CATEGORIES, attachments: rows });
});

// Binary upload (application/octet-stream). Metadata travels in the query string and X-File-Name.
router.post(
  '/attachments',
  requireAuth, // authenticate before buffering up to 4 MB from the client
  express.raw({ type: () => true, limit: MAX_ATTACHMENT_BYTES + 1024 }),
  async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const entityType = String(req.query.entityType || '');
      const entityId = Number(req.query.entityId);
      if (!entityId) return res.status(400).json({ error: 'entityId inválido.' });
      const access = await resolveEntityAccess(user, entityType, entityId, 'write');
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const content = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      let fileName = 'documento';
      try {
        fileName = decodeURIComponent(String(req.headers['x-file-name'] || 'documento'));
      } catch {
        return res.status(400).json({ error: 'Nome de ficheiro inválido.' });
      }
      let description = String(req.query.description || '').slice(0, 500);

      // Email proof: extract sender/subject/date so the evidence is readable without opening it
      if (/\.eml$/i.test(fileName) && content.length) {
        try {
          const mail = await simpleParser(content);
          const meta = [
            mail.from?.text && `De: ${mail.from.text}`,
            mail.subject && `Assunto: ${mail.subject}`,
            mail.date && `Data: ${mail.date.toISOString().slice(0, 16).replace('T', ' ')}`,
          ].filter(Boolean);
          if (meta.length) description = [description, meta.join(' · ')].filter(Boolean).join(' — ').slice(0, 500);
        } catch {
          /* validation below still applies */
        }
      }

      const stored = await storeAttachment({
        entityType: entityType as EntityType,
        entityId,
        category: String(req.query.category || 'Evidência'),
        fileName,
        content,
        description,
        uploadedById: user.id,
        uploadedByName: user.fullName,
      });
      if (!stored.ok) return res.status(400).json({ error: stored.error });

      await recordAuditLog({
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.roleName,
        operation: 'ATTACHMENT_UPLOAD',
        entityType: AUDIT_ENTITY[entityType],
        entityId: access.ref,
        newValue: { file: stored.attachment.fileName, category: stored.attachment.category, sha256: stored.attachment.sha256, size: stored.attachment.sizeBytes },
      });
      res.status(201).json(stored.attachment);
    } catch (err) {
      console.error('Attachment upload error:', err);
      res.status(500).json({ error: 'Erro ao carregar documento.' });
    }
  }
);

router.get('/attachments/:id/download', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const [row] = await db.select().from(attachments).where(eq(attachments.id, id));
  if (!row) return res.status(404).json({ error: 'Documento não encontrado.' });
  const access = await resolveEntityAccess(req.authUser!, row.entityType, row.entityId, 'read');
  if (!access.ok) return res.status(access.status === 403 ? 403 : 404).json({ error: access.error });

  // Always a download, never rendered inline in the app origin (no stored-XSS via uploads)
  const safeInline = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(row.mimeType);
  res.setHeader('Content-Type', safeInline ? row.mimeType : 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${row.fileName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(row.fileName)}`);
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Checksum-SHA256', row.sha256);
  res.setHeader('Cache-Control', 'no-store');
  await recordAuditLog({
    actorId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorRole: req.authUser!.roleName,
    operation: 'ATTACHMENT_DOWNLOAD',
    entityType: AUDIT_ENTITY[row.entityType],
    entityId: access.ref,
    newValue: { file: row.fileName },
  });
  res.end(row.content);
});

/**
 * In-app viewing: the bytes are rendered by the platform's own viewer (PDF pages on canvas,
 * Word/Excel converted on the client), never executed by the browser. Audited as a view.
 */
router.get('/attachments/:id/view', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const [row] = await db.select().from(attachments).where(eq(attachments.id, id));
  if (!row) return res.status(404).json({ error: 'Documento não encontrado.' });
  const access = await resolveEntityAccess(req.authUser!, row.entityType, row.entityId, 'read');
  if (!access.ok) return res.status(access.status === 403 ? 403 : 404).json({ error: access.error });
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-File-Type', row.mimeType);
  res.setHeader('Cache-Control', 'no-store');
  await recordAuditLog({
    actorId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorRole: req.authUser!.roleName,
    operation: 'ATTACHMENT_VIEW',
    entityType: AUDIT_ENTITY[row.entityType],
    entityId: access.ref,
    newValue: { file: row.fileName },
  });
  res.end(row.content);
});

router.delete('/attachments/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const user = req.authUser!;
  const [row] = await db.select(listColumns).from(attachments).where(eq(attachments.id, id));
  if (!row) return res.status(404).json({ error: 'Documento não encontrado.' });
  // The uploader may withdraw their own document within 24h; otherwise module delete/admin rights.
  const ownRecent = row.uploadedById === user.id && Date.now() - new Date(row.createdAt).getTime() < 24 * 3600 * 1000;
  const access = await resolveEntityAccess(user, row.entityType, row.entityId, ownRecent ? 'read' : 'delete');
  if (!access.ok) return res.status(access.status).json({ error: access.error });
  await db.delete(attachments).where(eq(attachments.id, id));
  await recordAuditLog({
    actorId: user.id,
    actorEmail: user.email,
    actorRole: user.roleName,
    operation: 'ATTACHMENT_DELETE',
    entityType: AUDIT_ENTITY[row.entityType],
    entityId: access.ref,
    oldValue: { file: row.fileName, category: row.category, sha256: row.sha256 },
  });
  res.json({ ok: true });
});
