/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
// Builds the SPA with Vite and the Express API as one bundled Node.js function,
// emitted in Vercel Build Output API v3 format (.vercel/output).
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const out = path.join(root, '.vercel', 'output');
const fnDir = path.join(out, 'functions', 'api.func');

fs.rmSync(out, { recursive: true, force: true });
execSync('npx vite build', { stdio: 'inherit' });

fs.mkdirSync(path.join(out, 'static'), { recursive: true });
fs.cpSync(path.join(root, 'dist'), path.join(out, 'static'), { recursive: true });

fs.mkdirSync(fnDir, { recursive: true });
await build({
  entryPoints: [path.join(root, 'src/server/vercel-entry.ts')],
  outfile: path.join(fnDir, 'index.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: false,
  minify: true,
  external: ['pg-native', 'vite', 'lightningcss', 'fsevents'],
  banner: {
    js: "import { createRequire as __cr } from 'module'; import { fileURLToPath as __fu } from 'url'; import { dirname as __dn } from 'path'; const require = __cr(import.meta.url); const __filename = __fu(import.meta.url); const __dirname = __dn(__filename);",
  },
  logLevel: 'info',
});

fs.writeFileSync(
  path.join(fnDir, '.vc-config.json'),
  JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 60, regions: [process.env.FUNCTION_REGION || 'fra1'] }, null, 2)
);
fs.writeFileSync(path.join(fnDir, 'package.json'), JSON.stringify({ type: 'module' }));

const securityHeaders = JSON.parse(fs.readFileSync(path.join(root, 'src/server/security-headers.json'), 'utf8'));

fs.writeFileSync(
  path.join(out, 'config.json'),
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: '/assets/(.*)', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
        { src: '/(.*)', headers: securityHeaders, continue: true },
        { src: '/api(?:/.*)?', dest: '/api' },
        { handle: 'filesystem' },
        { src: '/(.*)', dest: '/index.html' },
      ],
    },
    null,
    2
  )
);
console.log('Vercel Build Output ready at .vercel/output');
