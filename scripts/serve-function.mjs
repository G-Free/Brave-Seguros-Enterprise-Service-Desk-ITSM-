/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
// Serves the bundled Vercel function locally (CI / smoke tests): node scripts/serve-function.mjs [port]
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const fn = await import(pathToFileURL(path.resolve('.vercel/output/functions/api.func/index.mjs')).href);
const port = Number(process.argv[2] || 3100);
http.createServer(fn.default).listen(port, () => console.log(`function listening on ${port}`));
