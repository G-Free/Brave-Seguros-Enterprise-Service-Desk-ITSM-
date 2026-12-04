import express from 'express';
import { apiRouter } from './apiRouter.ts';
import { aiRouter } from './ai.ts';

/**
 * Express application shared by the long-running Node server (server.ts)
 * and the Vercel serverless function (src/server/vercel-entry.ts).
 */
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    }
    next();
  });

  // API responses carry personal/operational data: never cache them in shared caches.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'brave-seguros-itsm' });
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
