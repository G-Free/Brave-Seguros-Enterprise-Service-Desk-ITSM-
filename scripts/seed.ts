// One-off database seeding (replaces seeding on the first HTTP request).
// Usage: DATABASE_URL=... npx tsx scripts/seed.ts
import 'dotenv/config';
import { seedDatabase } from '../src/server/seed.ts';
import { createPool } from '../src/db/index.ts';

seedDatabase()
  .then(() => {
    console.log('Seed concluído (ou já existente) e sequências sincronizadas.');
    return createPool().end();
  })
  .catch((err) => {
    console.error('Seed falhou:', err);
    process.exit(1);
  });
