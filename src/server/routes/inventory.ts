/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { Router } from 'express';
import { and, asc, inArray, isNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { validateBody } from '../validation.ts';
import { installedSoftware, softwareCatalog, softwareLicenses } from '../../db/schema.ts';
import {
  assets,
  clientIp,
  crypto,
  db,
  desc,
  eq,
  getSettingValue,
  hasPermission,
  nextSeq,
  notifyModuleTeam,
  parseId,
  rateLimitHit,
  recordAuditLog,
  requireAuth,
  requirePermission,
  timingSafeSecretEqual,
} from './shared.ts';
import type { AuthRequest } from './shared.ts';
import { createLinkedTicket } from '../ticketLinks.ts';
import { routeTicket } from '../incidentFlow.ts';
import { writeSetting } from '../housekeeping.ts';
import { INVENTORY_AGENT_SCRIPT } from '../inventoryAgent.ts';

export const router = Router();

const AGENT = { id: null as unknown as number, fullName: 'Inventário automático' };
const STALE_DAYS = 7;
const MAX_SOFTWARE = 3000;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

// ---------------------------------------------------------------------------
// Normalisation: one catalogue entry per product, whatever the version or architecture.
// "7-Zip 23.01 (x64)" and "7-Zip 24.08 (x64 edition)" → "7-zip"
export function normalizeSoftware(name: string, publisher: string) {
  const n = name
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(v|version|versão)?\s?\d+(\.\d+){1,}[a-z0-9.-]*\b/g, ' ')
    .replace(/\b(x64|x86|amd64|arm64|64-bit|32-bit|64 bits|32 bits)\b/g, ' ')
    .replace(/\s+-\s*$/, '')
    .replace(/[^a-z0-9à-ú+#.&-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const p = publisher
    .toLowerCase()
    .replace(/\b(corporation|corp|inc|ltd|llc|gmbh|s\.?a\.?|co)\b\.?/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')[0] || '';
  return `${n}|${p}`;
}

// Serial numbers that motherboard vendors leave as placeholders cannot identify a machine.
const GENERIC_SERIALS = new Set(['', '0', 'none', 'n/a', 'default string', 'to be filled by o.e.m.', 'system serial number', '0123456789', 'chassis serial number', 'por registar']);
const usableSerial = (s: string) => (GENERIC_SERIALS.has(s.trim().toLowerCase()) ? '' : s.trim());

const softwareItem = z.object({
  name: z.string().trim().min(1).max(300),
  version: z.string().max(100).optional(),
  publisher: z.string().max(200).optional(),
  installDate: z.string().max(40).optional(),
});
const machineSchema = z
  .object({
    hostname: z.string().trim().min(1).max(100),
    serialNumber: z.string().max(100).optional(),
    manufacturer: z.string().max(100).optional(),
    model: z.string().max(150).optional(),
    osName: z.string().max(150).optional(),
    osVersion: z.string().max(60).optional(),
    lastUser: z.string().max(150).optional(),
    ipAddress: z.string().max(60).optional(),
    macAddress: z.string().max(60).optional(),
    agentVersion: z.string().max(20).optional(),
    software: z.array(softwareItem).max(MAX_SOFTWARE),
  })
  .strip();
type MachineInput = z.infer<typeof machineSchema>;

const normDate = (d?: string) => {
  const v = String(d || '').trim();
  if (/^\d{8}$/.test(v)) return `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`; // registry format yyyymmdd
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  return '';
};

/** Records one machine's software list. `replace` = the list is complete (agent): what is missing was uninstalled. */
export async function ingestMachine(m: MachineInput, source: 'Agente' | 'Importação', replace: boolean) {
  const serial = usableSerial(m.serialNumber || '');
  const host = clip(m.hostname, 100).toUpperCase();

  // 1. Identify the machine: serial number first, then hostname; otherwise register it as discovered.
  let [asset] = serial ? await db.select().from(assets).where(sql`lower(${assets.serialNumber}) = ${serial.toLowerCase()}`).limit(1) : [];
  if (!asset) [asset] = await db.select().from(assets).where(sql`upper(${assets.hostname}) = ${host}`).limit(1);
  let created = false;
  if (!asset) {
    const seq = (await nextSeq('assets')) - 1;
    [asset] = await db
      .insert(assets)
      .values({
        assetTag: `BRV-AST-${String(seq + 100).padStart(3, '0')}`,
        name: host,
        category: /server/i.test(m.osName || '') ? 'Servidor' : 'Computador',
        brand: clip(m.manufacturer, 100) || 'Por registar',
        model: clip(m.model, 150) || 'Por registar',
        serialNumber: serial || 'Por registar',
        location: 'Por confirmar',
        status: 'Activo',
        acquisitionDate: new Date().toISOString().slice(0, 10),
        acquisitionValue: '0',
        warrantyEnd: '',
        lifecycleStage: 'Descoberto pelo inventário',
        notes: `Registado automaticamente pelo inventário (${source}). Confirme os dados patrimoniais.`,
        hostname: host,
      })
      .returning();
    created = true;
  }

  const now = new Date();
  await db
    .update(assets)
    .set({
      hostname: host,
      osName: clip(m.osName, 150) || asset.osName,
      osVersion: clip(m.osVersion, 60) || asset.osVersion,
      lastLoggedUser: clip(m.lastUser, 150) || asset.lastLoggedUser,
      lastInventoryAt: now,
      inventorySource: source,
      inventoryAgentVersion: clip(m.agentVersion, 20) || asset.inventoryAgentVersion,
      ...(m.ipAddress ? { ipAddress: clip(m.ipAddress, 60) } : {}),
      ...(m.macAddress ? { macAddress: clip(m.macAddress, 60) } : {}),
      ...(asset.brand === 'Por registar' && m.manufacturer ? { brand: clip(m.manufacturer, 100) } : {}),
      ...(asset.model === 'Por registar' && m.model ? { model: clip(m.model, 150) } : {}),
      ...(asset.serialNumber === 'Por registar' && serial ? { serialNumber: serial } : {}),
    })
    .where(eq(assets.id, asset.id));

  // 2. Deduplicate the list (same product + version reported twice: 32/64-bit registry views).
  const items = new Map<string, { key: string; name: string; version: string; publisher: string; installDate: string }>();
  for (const s of m.software) {
    const name = clip(s.name, 300);
    const publisher = clip(s.publisher, 200);
    const version = clip(s.version, 100);
    const key = normalizeSoftware(name, publisher);
    if (key.startsWith('|')) continue;
    items.set(`${key}#${version}`, { key, name, version, publisher, installDate: normDate(s.installDate) });
  }
  const list = [...items.values()];

  // 3. Catalogue: create unseen products as "Por avaliar".
  const keys = [...new Set(list.map((i) => i.key))];
  for (let i = 0; i < keys.length; i += 500) {
    const chunk = keys.slice(i, i + 500);
    await db
      .insert(softwareCatalog)
      .values(chunk.map((k) => {
        const it = list.find((x) => x.key === k)!;
        return { normalizedKey: k, name: it.name.replace(/\s*\(?\b\d+(\.\d+){1,}.*$/, '').trim() || it.name, publisher: it.publisher };
      }))
      .onConflictDoNothing();
  }
  const catalog = keys.length ? await db.select().from(softwareCatalog).where(inArray(softwareCatalog.normalizedKey, keys)) : [];
  const catByKey = new Map(catalog.map((c) => [c.normalizedKey, c]));

  // 4. What was installed before this scan (to spot new prohibited software).
  const before = new Set(
    (await db.select({ catalogId: installedSoftware.catalogId }).from(installedSoftware).where(and(eq(installedSoftware.assetId, asset.id), isNull(installedSoftware.removedAt)))).map((r) => r.catalogId)
  );

  // 5. Upsert the installs seen now.
  const rows = list.map((i) => ({
    assetId: asset.id,
    catalogId: catByKey.get(i.key)!.id,
    name: i.name,
    version: i.version,
    publisher: i.publisher,
    installDate: i.installDate,
    source,
    firstSeenAt: now,
    lastSeenAt: now,
    removedAt: null,
  }));
  for (let i = 0; i < rows.length; i += 500) {
    await db
      .insert(installedSoftware)
      .values(rows.slice(i, i + 500))
      .onConflictDoUpdate({
        target: [installedSoftware.assetId, installedSoftware.catalogId, installedSoftware.version],
        set: { lastSeenAt: now, removedAt: null, name: sql`excluded.name`, publisher: sql`excluded.publisher`, installDate: sql`excluded.install_date`, source },
      });
  }
  // 6. A complete list (agent) means anything not seen now was uninstalled — kept as history.
  let removed = 0;
  if (replace) {
    const gone = await db
      .update(installedSoftware)
      .set({ removedAt: now })
      .where(and(eq(installedSoftware.assetId, asset.id), isNull(installedSoftware.removedAt), lt(installedSoftware.lastSeenAt, now)))
      .returning({ id: installedSoftware.id });
    removed = gone.length;
  }

  // 7. Prohibited software that just appeared on this machine → security ticket + alert.
  const newlyProhibited = [...new Set(rows.map((r) => r.catalogId))].map((id) => catalog.find((c) => c.id === id)!).filter((c) => c.status === 'Proibido' && !before.has(c.id));
  let ticketNumber: string | null = null;
  if (newlyProhibited.length) {
    const names = newlyProhibited.map((c) => c.name).join(', ');
    const t = await createLinkedTicket(
      {
        type: 'Incidente',
        title: `Software proibido em ${host}: ${names}`.slice(0, 280),
        description: `O inventário de ${now.toISOString().slice(0, 16).replace('T', ' ')} detectou software classificado como proibido.\nMáquina: ${host} (${asset.assetTag})\nÚltimo utilizador: ${m.lastUser || 'n/d'}\nSoftware: ${names}\n\nRemover o software e verificar com o utilizador como foi instalado.`,
        category: 'Segurança informática',
        impact: 'Médio',
        urgency: 'Alta',
        requesterId: null,
        requesterName: AGENT.fullName,
        departmentId: asset.departmentId,
        origin: 'Inventário de software',
      },
      AGENT
    );
    ticketNumber = t.ticketNumber;
    await routeTicket(t.id, AGENT).catch((e) => console.error('inventory route:', e));
    await notifyModuleTeam('asset-management', { eventType: 'Software proibido', title: `${host}: software proibido`, message: names, linkModule: 'service-desk', linkEntityId: t.ticketNumber });
  }

  return { assetId: asset.id, assetTag: asset.assetTag, created, software: rows.length, removed, prohibited: newlyProhibited.map((c) => c.name), ticketNumber };
}

// ---------------------------------------------------------------------------
// Machine-to-machine ingestion (PowerShell agent) with its own key: it can only send inventory.
router.post('/inventory/ingest', validateBody(machineSchema), async (req, res) => {
  const key = String(req.headers['x-inventory-key'] || '');
  const stored = await getSettingValue('inventory_ingest_key', { sha256: '' });
  const ok = Boolean(key && stored.sha256) && timingSafeSecretEqual(crypto.createHash('sha256').update(key).digest('hex'), String(stored.sha256));
  if (!ok) {
    // Slow down anyone guessing keys from the same address.
    if (await rateLimitHit(`inv-bad:${clientIp(req)}`, 20, 3_600_000)) return res.status(429).json({ error: 'Demasiadas tentativas.' });
    return res.status(401).json({ error: 'Chave de inventário inválida.' });
  }
  if ((await rateLimitHit(`inv-host:${String(req.body.hostname).toUpperCase()}`, 24, 3_600_000)) || (await rateLimitHit(`inv-ip:${clientIp(req)}`, 3000, 3_600_000))) {
    return res.status(429).json({ error: 'Demasiados envios. Tente mais tarde.' });
  }
  const result = await ingestMachine(req.body, 'Agente', true);
  res.status(202).json(result);
});

const canAdmin = (req: AuthRequest) => req.authUser!.roleCode === 'super_admin' || hasPermission(req.authUser!.permissions, 'asset-management', 'admin');

router.post('/inventory/ingest-key', requireAuth, requirePermission('asset-management', 'edit'), async (req: AuthRequest, res) => {
  if (!canAdmin(req)) return res.status(403).json({ error: 'Só administradores de activos geram a chave.' });
  const key = `ivk_${crypto.randomBytes(24).toString('base64url')}`;
  await writeSetting('inventory_ingest_key', { sha256: crypto.createHash('sha256').update(key).digest('hex'), rotatedAt: new Date().toISOString(), rotatedBy: req.authUser!.email }, 'Integrações');
  await recordAuditLog({ actorId: req.authUser!.id, actorEmail: req.authUser!.email, actorRole: req.authUser!.roleName, operation: 'ROTATE', entityType: 'InventoryKey', entityId: 'inventory_ingest_key' });
  res.json({ key });
});

router.get('/inventory/key-status', requireAuth, requirePermission('asset-management', 'view'), async (_req, res) => {
  const s = await getSettingValue('inventory_ingest_key', { sha256: '', rotatedAt: '', rotatedBy: '' });
  res.json({ configured: Boolean(s.sha256), rotatedAt: s.rotatedAt || null, rotatedBy: s.rotatedBy || null });
});

/** Downloads the agent with this platform's address already filled in (the key is supplied at install time). */
router.get('/inventory/agent-script', requireAuth, requirePermission('asset-management', 'view'), async (req, res) => {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0];
  const base = process.env.PUBLIC_APP_URL || `${proto}://${req.get('host')}`;
  const script = INVENTORY_AGENT_SCRIPT.replace('__BRAVE_API_URL__', `${base.replace(/\/$/, '')}/api/inventory/ingest`);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="brave-inventory.ps1"');
  res.send(script.replace(/\r?\n/g, '\r\n'));
});

/** File import (CSV/Excel converted in the browser): one row per software per machine; adds, never removes. */
router.post(
  '/inventory/import',
  validateBody(
    z
      .object({
        rows: z
          .array(
            z.object({
              hostname: z.string().trim().min(1).max(100),
              serialNumber: z.string().max(100).optional(),
              name: z.string().trim().min(1).max(300),
              version: z.string().max(100).optional(),
              publisher: z.string().max(200).optional(),
              installDate: z.string().max(40).optional(),
              osName: z.string().max(150).optional(),
            })
          )
          .min(1)
          .max(4000),
      })
      .strip()
  ),
  requireAuth,
  requirePermission('asset-management', 'edit'),
  async (req: AuthRequest, res) => {
    const byHost = new Map<string, MachineInput>();
    for (const r of req.body.rows) {
      const k = r.hostname.toUpperCase();
      const m: MachineInput = byHost.get(k) || { hostname: r.hostname, serialNumber: r.serialNumber, osName: r.osName, software: [] };
      m.software.push({ name: r.name, version: r.version, publisher: r.publisher, installDate: r.installDate });
      byHost.set(k, m);
    }
    const results = [];
    for (const m of byHost.values()) results.push(await ingestMachine({ ...m, software: m.software.slice(0, MAX_SOFTWARE) }, 'Importação', false));
    await recordAuditLog({ actorId: req.authUser!.id, actorEmail: req.authUser!.email, actorRole: req.authUser!.roleName, operation: 'IMPORT', entityType: 'SoftwareInventory', entityId: `${byHost.size} máquinas`, newValue: { rows: req.body.rows.length } as any });
    res.json({ machines: results.length, created: results.filter((r) => r.created).length, software: results.reduce((s, r) => s + r.software, 0), prohibited: results.filter((r) => r.prohibited.length).map((r) => ({ assetTag: r.assetTag, items: r.prohibited, ticketNumber: r.ticketNumber })) });
  }
);

// ---------------------------------------------------------------------------
// Queries for the interface
router.get('/inventory/summary', requireAuth, requirePermission('asset-management', 'view'), async (_req, res) => {
  const since = new Date(Date.now() - STALE_DAYS * 86_400_000);
  const [machines] = await db
    .select({
      reporting: sql<number>`count(*) filter (where ${assets.lastInventoryAt} is not null)`,
      stale: sql<number>`count(*) filter (where ${assets.lastInventoryAt} < ${since})`,
      never: sql<number>`count(*) filter (where ${assets.lastInventoryAt} is null and ${assets.category} in ('Computador','Portátil','Servidor','Desktop','Laptop') and ${assets.status} = 'Activo')`,
    })
    .from(assets);
  const [cat] = await db
    .select({
      total: sql<number>`count(*)`,
      pending: sql<number>`count(*) filter (where ${softwareCatalog.status} = 'Por avaliar')`,
      prohibited: sql<number>`count(*) filter (where ${softwareCatalog.status} = 'Proibido')`,
    })
    .from(softwareCatalog);
  const [inst] = await db
    .select({
      active: sql<number>`count(*)`,
      prohibited: sql<number>`count(*) filter (where ${softwareCatalog.status} = 'Proibido')`,
    })
    .from(installedSoftware)
    .innerJoin(softwareCatalog, eq(installedSoftware.catalogId, softwareCatalog.id))
    .where(isNull(installedSoftware.removedAt));
  const top = await db
    .select({ name: softwareCatalog.name, machines: sql<number>`count(distinct ${installedSoftware.assetId})` })
    .from(installedSoftware)
    .innerJoin(softwareCatalog, eq(installedSoftware.catalogId, softwareCatalog.id))
    .where(isNull(installedSoftware.removedAt))
    .groupBy(softwareCatalog.name)
    .orderBy(desc(sql`count(distinct ${installedSoftware.assetId})`))
    .limit(10);
  const os = await db
    .select({ name: assets.osName, value: sql<number>`count(*)` })
    .from(assets)
    .where(sql`${assets.osName} <> ''`)
    .groupBy(assets.osName);
  const num = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Number(v)]));
  res.json({
    staleDays: STALE_DAYS,
    machines: num(machines),
    catalog: num(cat),
    installs: num(inst),
    top: top.map((t) => ({ name: t.name, value: Number(t.machines) })),
    os: os.map((o) => ({ name: o.name, value: Number(o.value) })),
  });
});

router.get('/inventory/catalog', requireAuth, requirePermission('asset-management', 'view'), async (_req, res) => {
  const [rows, counts, lic] = await Promise.all([
    db.select().from(softwareCatalog).orderBy(asc(softwareCatalog.name)),
    db
      .select({ catalogId: installedSoftware.catalogId, machines: sql<number>`count(distinct ${installedSoftware.assetId})`, versions: sql<string>`string_agg(distinct nullif(${installedSoftware.version}, ''), ', ')` })
      .from(installedSoftware)
      .where(isNull(installedSoftware.removedAt))
      .groupBy(installedSoftware.catalogId),
    db.select({ id: softwareLicenses.id, code: softwareLicenses.code, name: softwareLicenses.name, quantity: softwareLicenses.quantity, licenseType: softwareLicenses.licenseType }).from(softwareLicenses),
  ]);
  const c = new Map(counts.map((x) => [x.catalogId, x]));
  const l = new Map(lic.map((x) => [x.id, x]));
  res.json(
    rows.map((r) => {
      const machines = Number(c.get(r.id)?.machines || 0);
      const license = r.licenseId ? l.get(r.licenseId) || null : null;
      return {
        ...r,
        machines,
        versions: c.get(r.id)?.versions || '',
        license,
        licenseGap: license && license.licenseType !== 'Site' && license.licenseType !== 'Por utilizador' ? Math.max(0, machines - license.quantity) : 0,
      };
    })
  );
});

router.patch(
  '/inventory/catalog/:id',
  validateBody(
    z
      .object({
        status: z.enum(['Autorizado', 'Proibido', 'Por avaliar']).optional(),
        category: z.string().trim().max(80).optional(),
        licenseId: z.union([z.coerce.number().int().positive(), z.null()]).optional(),
        notes: z.string().max(2000).optional(),
      })
      .strip()
  ),
  requireAuth,
  requirePermission('asset-management', 'edit'),
  async (req: AuthRequest, res) => {
    const cid = parseId(req.params.id);
    if (!cid) return res.status(400).json({ error: 'ID inválido.' });
    const b = req.body;
    if (b.licenseId && !(await db.select({ id: softwareLicenses.id }).from(softwareLicenses).where(eq(softwareLicenses.id, b.licenseId)))[0]) return res.status(400).json({ error: 'Licença inexistente.' });
    const [row] = await db
      .update(softwareCatalog)
      .set({ ...b, ...(b.status ? { reviewedById: req.authUser!.id, reviewedAt: new Date() } : {}) })
      .where(eq(softwareCatalog.id, cid))
      .returning();
    if (!row) return res.status(404).json({ error: 'Software não encontrado.' });
    await recordAuditLog({ actorId: req.authUser!.id, actorEmail: req.authUser!.email, actorRole: req.authUser!.roleName, operation: 'UPDATE', entityType: 'SoftwareCatalog', entityId: row.name, newValue: b as any });
    // Classifying as prohibited flags the machines that already have it.
    if (b.status === 'Proibido') {
      const hosts = await db
        .select({ hostname: assets.hostname, assetTag: assets.assetTag })
        .from(installedSoftware)
        .innerJoin(assets, eq(installedSoftware.assetId, assets.id))
        .where(and(eq(installedSoftware.catalogId, cid), isNull(installedSoftware.removedAt)));
      if (hosts.length)
        await notifyModuleTeam('asset-management', { eventType: 'Software proibido', title: `${row.name} classificado como proibido`, message: `Instalado em ${hosts.length} máquina(s): ${hosts.slice(0, 10).map((h) => h.hostname || h.assetTag).join(', ')}`, linkModule: 'asset-management', linkEntityId: row.name });
    }
    res.json(row);
  }
);

router.get('/inventory/catalog/:id/installs', requireAuth, requirePermission('asset-management', 'view'), async (req, res) => {
  const cid = parseId(req.params.id);
  if (!cid) return res.status(400).json({ error: 'ID inválido.' });
  const rows = await db
    .select({
      id: installedSoftware.id,
      assetId: assets.id,
      assetTag: assets.assetTag,
      hostname: assets.hostname,
      lastLoggedUser: assets.lastLoggedUser,
      version: installedSoftware.version,
      installDate: installedSoftware.installDate,
      firstSeenAt: installedSoftware.firstSeenAt,
      lastSeenAt: installedSoftware.lastSeenAt,
      removedAt: installedSoftware.removedAt,
    })
    .from(installedSoftware)
    .innerJoin(assets, eq(installedSoftware.assetId, assets.id))
    .where(eq(installedSoftware.catalogId, cid))
    .orderBy(asc(assets.hostname));
  res.json(rows);
});

router.get('/inventory/machines', requireAuth, requirePermission('asset-management', 'view'), async (_req, res) => {
  const since = Date.now() - STALE_DAYS * 86_400_000;
  const rows = await db
    .select({
      id: assets.id,
      assetTag: assets.assetTag,
      name: assets.name,
      hostname: assets.hostname,
      category: assets.category,
      status: assets.status,
      osName: assets.osName,
      osVersion: assets.osVersion,
      lastLoggedUser: assets.lastLoggedUser,
      lastInventoryAt: assets.lastInventoryAt,
      inventorySource: assets.inventorySource,
      agentVersion: assets.inventoryAgentVersion,
      lifecycleStage: assets.lifecycleStage,
      software: sql<number>`(select count(*) from installed_software i where i.asset_id = "assets"."id" and i.removed_at is null)`,
      prohibited: sql<number>`(select count(*) from installed_software i join software_catalog c on c.id = i.catalog_id where i.asset_id = "assets"."id" and i.removed_at is null and c.status = 'Proibido')`,
    })
    .from(assets)
    .where(sql`${assets.lastInventoryAt} is not null or ${assets.category} in ('Computador','Portátil','Servidor','Desktop','Laptop')`)
    .orderBy(asc(assets.hostname), asc(assets.assetTag));
  res.json(rows.map((r) => ({ ...r, software: Number(r.software), prohibited: Number(r.prohibited), stale: !r.lastInventoryAt || r.lastInventoryAt.getTime() < since })));
});

router.get('/assets/:id/software', requireAuth, requirePermission('asset-management', 'view'), async (req, res) => {
  const aid = parseId(req.params.id);
  if (!aid) return res.status(400).json({ error: 'ID inválido.' });
  const [a] = await db
    .select({ id: assets.id, hostname: assets.hostname, osName: assets.osName, osVersion: assets.osVersion, lastLoggedUser: assets.lastLoggedUser, lastInventoryAt: assets.lastInventoryAt, inventorySource: assets.inventorySource, agentVersion: assets.inventoryAgentVersion })
    .from(assets)
    .where(eq(assets.id, aid));
  if (!a) return res.status(404).json({ error: 'Activo não encontrado.' });
  const rows = await db
    .select({
      id: installedSoftware.id,
      catalogId: softwareCatalog.id,
      name: installedSoftware.name,
      version: installedSoftware.version,
      publisher: installedSoftware.publisher,
      installDate: installedSoftware.installDate,
      source: installedSoftware.source,
      firstSeenAt: installedSoftware.firstSeenAt,
      lastSeenAt: installedSoftware.lastSeenAt,
      removedAt: installedSoftware.removedAt,
      status: softwareCatalog.status,
      category: softwareCatalog.category,
      licenseCode: softwareLicenses.code,
    })
    .from(installedSoftware)
    .innerJoin(softwareCatalog, eq(installedSoftware.catalogId, softwareCatalog.id))
    .leftJoin(softwareLicenses, eq(softwareCatalog.licenseId, softwareLicenses.id))
    .where(eq(installedSoftware.assetId, aid))
    .orderBy(asc(installedSoftware.name));
  res.json({ machine: a, installed: rows.filter((r) => !r.removedAt), removed: rows.filter((r) => r.removedAt).sort((x, y) => y.removedAt!.getTime() - x.removedAt!.getTime()).slice(0, 100) });
});
