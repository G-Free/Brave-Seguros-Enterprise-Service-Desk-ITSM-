/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
// One-off database seeding (replaces seeding on the first HTTP request).
// Usage: DATABASE_URL=... npx tsx scripts/seed.ts
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { seedDatabase } from '../src/server/seed.ts';
import { createPool, db } from '../src/db/index.ts';

seedDatabase()
  // Suite defaults (event rules, controls, obligations, licences, budget) — idempotent.
  .then(() => db.execute(sql.raw(fs.readFileSync(path.join(process.cwd(), 'src/db/suite-defaults.sql'), 'utf8'))))
  .then(() => {
    console.log('Seed concluído (ou já existente) e sequências sincronizadas.');
    return createPool().end();
  })
  .catch((err) => {
    console.error('Seed falhou:', err);
    process.exit(1);
  });
