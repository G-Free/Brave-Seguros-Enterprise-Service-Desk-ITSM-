// Serves the bundled Vercel function locally (CI / smoke tests): node scripts/serve-function.mjs [port]
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const fn = await import(pathToFileURL(path.resolve('.vercel/output/functions/api.func/index.mjs')).href);
const port = Number(process.argv[2] || 3100);
http.createServer(fn.default).listen(port, () => console.log(`function listening on ${port}`));
