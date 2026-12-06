/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import './asyncErrors.ts';
import express from 'express';
import crypto from 'crypto';
import { apiRouter } from './apiRouter.ts';
import { aiRouter } from './ai.ts';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import securityHeaders from './security-headers.json' with { type: 'json' };

/**
 * Express application shared by the long-running Node server (server.ts)
 * and the Vercel serverless function (src/server/vercel-entry.ts).
 */
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  // Structured JSON access log + request correlation id (works with Vercel Observability / log drains)
  app.use((req, res, next) => {
    const reqId = String(req.headers['x-vercel-id'] || req.headers['x-request-id'] || crypto.randomUUID()).slice(0, 120);
    res.setHeader('X-Request-Id', reqId);
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      if (req.path === '/api/health') return;
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      const entry = {
        level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
        msg: 'http_request',
        reqId,
        method: req.method,
        path: req.path, // no query string: may contain search terms / PII
        status: res.statusCode,
        durationMs: Math.round(ms),
        userId: (req as any).authUser?.id ?? null,
      };
      (entry.level === 'error' ? console.error : console.log)(JSON.stringify(entry));
    });
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  app.use((_req, res, next) => {
    for (const [name, value] of Object.entries(securityHeaders)) {
      if (name === 'Strict-Transport-Security' && process.env.NODE_ENV !== 'production') continue;
      if (name === 'Content-Security-Policy' && process.env.NODE_ENV !== 'production') continue; // Vite dev uses inline scripts
      res.setHeader(name, value);
    }
    next();
  });

  // API responses carry personal/operational data: never cache them in shared caches.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', async (_req, res) => {
    const configured = Boolean(process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.SQL_HOST);
    let database = configured ? 'ok' : 'not_configured';
    if (configured) {
      try {
        await db.execute(sql`select 1`);
      } catch {
        database = 'unreachable';
      }
    }
    res.status(database === 'ok' ? 200 : 503).json({ status: database === 'ok' ? 'ok' : 'degraded', service: 'brave-seguros-itsm', database });
  });

  // aiRouter must be mounted before the generic /api router
  app.use('/api/ai', aiRouter);
  app.use('/api', apiRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint inexistente.' });
  });

  // Last-resort error handler (e.g. malformed JSON body) — no stack traces to clients
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = err?.type === 'entity.parse.failed' ? 400 : err?.status || 500;
    if (status >= 500) console.error('Unhandled error:', err);
    res.status(status).json({ error: status === 400 ? 'Pedido inválido.' : 'Erro interno do servidor.' });
  });

  return app;
}
