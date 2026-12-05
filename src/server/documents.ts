/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import crypto from 'crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { attachments, changes, contracts, financialRecords, incidents, policyDocuments, serviceRequests, tickets, trainings, vendors } from '../db/schema.ts';
import type { AuthenticatedUser } from './authMiddleware.ts';
import { hasPermission } from './security.ts';

export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024; // Vercel request bodies are capped at 4.5 MB
export const MAX_ATTACHMENTS_PER_RECORD = 40;

export const ATTACHMENT_CATEGORIES = [
  'Ficha assinada',
  'Comprovativo de email',
  'Email de origem',
  'Autorização',
  'Evidência',
  'Contrato assinado',
  'Adenda',
  'Proposta',
  'Factura',
  'Nota de encomenda',
  'Comprovativo de pagamento',
  'Certidão / Alvará',
  'Certificado',
  'Lista de presenças',
  'Programa',
  'Documento assinado',
  'Parecer',
  'Outro',
] as const;

export const ENTITY_TYPES = ['ticket', 'incident', 'service_request', 'change', 'financial_record', 'contract', 'vendor', 'training', 'policy'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

const ENTITY_MODULE: Record<EntityType, string> = {
  ticket: 'service-desk',
  incident: 'incident-management',
  service_request: 'service-requests',
  change: 'change-management',
  financial_record: 'it-financial',
  contract: 'contracts-vendors',
  vendor: 'contracts-vendors',
  training: 'training',
  policy: 'risk-compliance',
};

/** Records whose access boundary is the module permission alone (no requester/owner). */
const MODULE_SCOPED: EntityType[] = ['incident', 'change', 'financial_record', 'contract', 'vendor', 'training', 'policy'];

/** Counts per record are only offered where the module permission alone decides access. */
export function moduleForCountableEntity(entityType: string): string | null {
  return MODULE_SCOPED.includes(entityType as EntityType) ? ENTITY_MODULE[entityType as EntityType] : null;
}


type FileKind = { ext: string; mime: string; check: (b: Buffer) => boolean };

const startsWith = (b: Buffer, ...bytes: number[]) => bytes.every((v, i) => b[i] === v);
const isZip = (b: Buffer) => startsWith(b, 0x50, 0x4b, 0x03, 0x04);
const isOle = (b: Buffer) => startsWith(b, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
const looksLikeText = (b: Buffer) => {
  const sample = b.subarray(0, 4096);
  let control = 0;
  for (const c of sample) if (c === 0 || (c < 9 && c !== 0)) control++;
  return control === 0;
};
const looksLikeEmail = (b: Buffer) =>
  looksLikeText(b) && /^(from|received|return-path|subject|date|message-id|mime-version|to|delivered-to|x-[\w-]+):/im.test(b.subarray(0, 8192).toString('latin1'));

/** Allow-list: the declared extension must match the file's actual signature. */
const KINDS: FileKind[] = [
  { ext: 'pdf', mime: 'application/pdf', check: (b) => b.subarray(0, 1024).includes(Buffer.from('%PDF-')) },
  { ext: 'png', mime: 'image/png', check: (b) => startsWith(b, 0x89, 0x50, 0x4e, 0x47) },
  { ext: 'jpg', mime: 'image/jpeg', check: (b) => startsWith(b, 0xff, 0xd8, 0xff) },
  { ext: 'jpeg', mime: 'image/jpeg', check: (b) => startsWith(b, 0xff, 0xd8, 0xff) },
  { ext: 'webp', mime: 'image/webp', check: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
  { ext: 'eml', mime: 'message/rfc822', check: looksLikeEmail },
  { ext: 'msg', mime: 'application/vnd.ms-outlook', check: isOle },
  { ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', check: isZip },
  { ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', check: isZip },
  { ext: 'txt', mime: 'text/plain', check: looksLikeText },
];

export const ALLOWED_EXTENSIONS = KINDS.map((k) => k.ext);

export function sanitizeFileName(name: string): string {
  const base = String(name || 'documento')
    .normalize('NFC')
    .replace(/[\\/]/g, '_')
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 160);
  return base || 'documento';
}

export function validateFile(fileName: string, content: Buffer): { ok: true; mime: string; ext: string } | { ok: false; error: string } {
  if (!content?.length) return { ok: false, error: 'Ficheiro vazio.' };
  if (content.length > MAX_ATTACHMENT_BYTES) return { ok: false, error: 'Ficheiro excede o limite de 4 MB.' };
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const kind = KINDS.find((k) => k.ext === ext);
  if (!kind) return { ok: false, error: `Tipo de ficheiro não permitido. Permitidos: ${ALLOWED_EXTENSIONS.join(', ')}.` };
  if (!kind.check(content)) return { ok: false, error: `O conteúdo não corresponde a um ficheiro .${ext} válido.` };
  return { ok: true, mime: kind.mime, ext };
}

async function loadEntity(entityType: EntityType, entityId: number) {
  switch (entityType) {
    case 'ticket': {
      const [r] = await db.select().from(tickets).where(eq(tickets.id, entityId));
      return r ? { ref: r.ticketNumber, requesterId: r.requesterId, assigneeId: r.assigneeId, departmentId: r.departmentId } : null;
    }
    case 'incident': {
      const [r] = await db.select().from(incidents).where(eq(incidents.id, entityId));
      return r ? { ref: r.incidentCode, requesterId: null, assigneeId: null, departmentId: null } : null;
    }
    case 'service_request': {
      const [r] = await db.select().from(serviceRequests).where(eq(serviceRequests.id, entityId));
      return r ? { ref: r.requestCode, requesterId: r.requesterId, assigneeId: null, departmentId: r.departmentId } : null;
    }
    case 'change': {
      const [r] = await db.select().from(changes).where(eq(changes.id, entityId));
      return r ? { ref: r.rfcCode, requesterId: null, assigneeId: null, departmentId: null } : null;
    }
    case 'financial_record': {
      const [r] = await db.select().from(financialRecords).where(eq(financialRecords.id, entityId));
      return r ? { ref: r.refCode, requesterId: null, assigneeId: null, departmentId: r.departmentId } : null;
    }
    case 'contract': {
      const [r] = await db.select().from(contracts).where(eq(contracts.id, entityId));
      return r ? { ref: r.contractCode, requesterId: null, assigneeId: null, departmentId: null } : null;
    }
    case 'vendor': {
      const [r] = await db.select().from(vendors).where(eq(vendors.id, entityId));
      return r ? { ref: r.code, requesterId: null, assigneeId: null, departmentId: null } : null;
    }
    case 'policy': {
      const [r] = await db.select().from(policyDocuments).where(eq(policyDocuments.id, entityId));
      return r ? { ref: r.code, requesterId: null, assigneeId: null, departmentId: r.departmentId } : null;
    }
    case 'training': {
      const [r] = await db.select().from(trainings).where(eq(trainings.id, entityId));
      return r ? { ref: r.code, requesterId: null, assigneeId: null, departmentId: r.departmentId } : null;
    }
  }
}

/**
 * Attachment access follows the parent record: module permission + the user's data scope.
 * `write` additionally requires edit rights, except requesters on their own ticket/request
 * (so a colaborador can upload the signed form or proof for their own case).
 */
export async function resolveEntityAccess(
  user: AuthenticatedUser,
  entityType: string,
  entityId: number,
  mode: 'read' | 'write' | 'delete'
): Promise<{ ok: true; ref: string } | { ok: false; status: number; error: string }> {
  if (!ENTITY_TYPES.includes(entityType as EntityType)) return { ok: false, status: 400, error: 'Tipo de registo inválido.' };
  const type = entityType as EntityType;
  const module = ENTITY_MODULE[type];
  const isSuper = user.roleCode === 'super_admin';
  if (!isSuper && !hasPermission(user.permissions, module, 'view')) return { ok: false, status: 403, error: 'Sem permissão para este módulo.' };

  const entity = await loadEntity(type, entityId);
  if (!entity) return { ok: false, status: 404, error: 'Registo não encontrado.' };

  const isRequester = entity.requesterId === user.id;
  const inScope =
    user.dataScope === 'all' ||
    isRequester ||
    entity.assigneeId === user.id ||
    (user.dataScope === 'department' && entity.departmentId !== null && entity.departmentId === user.departmentId) ||
    // records without a requester: module permission is the boundary
    MODULE_SCOPED.includes(type);
  if (!isSuper && !inScope) return { ok: false, status: 404, error: 'Registo não encontrado.' };

  if (mode === 'write' && !isSuper && !isRequester && !hasPermission(user.permissions, module, 'edit') && !hasPermission(user.permissions, module, 'approve')) {
    return { ok: false, status: 403, error: 'Sem permissão para anexar documentos a este registo.' };
  }
  if (mode === 'delete' && !isSuper && !hasPermission(user.permissions, module, 'delete') && !hasPermission(user.permissions, module, 'admin')) {
    return { ok: false, status: 403, error: 'Sem permissão para remover documentos.' };
  }
  return { ok: true, ref: entity.ref };
}

export async function countAttachments(entityType: string, entityId: number): Promise<number> {
  const rows = await db
    .select({ id: attachments.id })
    .from(attachments)
    .where(and(eq(attachments.entityType, entityType), eq(attachments.entityId, entityId)));
  return rows.length;
}

export async function storeAttachment(input: {
  entityType: EntityType;
  entityId: number;
  category: string;
  fileName: string;
  content: Buffer;
  description?: string;
  source?: 'Upload' | 'Email';
  uploadedById: number | null;
  uploadedByName: string;
}) {
  const fileName = sanitizeFileName(input.fileName);
  const check = validateFile(fileName, input.content);
  if (!check.ok) return { ok: false as const, error: check.error };
  if ((await countAttachments(input.entityType, input.entityId)) >= MAX_ATTACHMENTS_PER_RECORD) {
    return { ok: false as const, error: `Limite de ${MAX_ATTACHMENTS_PER_RECORD} documentos por registo atingido.` };
  }
  const category = (ATTACHMENT_CATEGORIES as readonly string[]).includes(input.category) ? input.category : 'Outro';
  const [row] = await db
    .insert(attachments)
    .values({
      entityType: input.entityType,
      entityId: input.entityId,
      category,
      fileName,
      mimeType: check.mime,
      sizeBytes: input.content.length,
      sha256: crypto.createHash('sha256').update(input.content).digest('hex'),
      description: (input.description || '').slice(0, 500),
      source: input.source || 'Upload',
      content: input.content,
      uploadedById: input.uploadedById,
      uploadedByName: input.uploadedByName.slice(0, 160),
    })
    .returning({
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
      uploadedByName: attachments.uploadedByName,
      createdAt: attachments.createdAt,
    });
  return { ok: true as const, attachment: row };
}
