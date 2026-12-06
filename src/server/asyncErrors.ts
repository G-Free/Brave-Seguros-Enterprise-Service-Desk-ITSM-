/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
// Static import: the bundler then shares this exact module with express (same prototype).
// @ts-expect-error express ships no types for its internal Layer
import Layer from 'express/lib/router/layer.js';

/**
 * Express 4 does not catch rejected promises from async handlers: an unexpected database error
 * becomes an unhandled rejection, which ends the whole process (and every request it is serving).
 * This routes those rejections to the normal error handler (generic 500, no details to the client),
 * as Express 5 does natively. Must be imported before any router is used.
 */
export function installAsyncErrorHandling(layerCtor: any = Layer) {
  if (!layerCtor || layerCtor.prototype.__braveAsyncPatched) return;
  const original = layerCtor.prototype.handle_request;
  layerCtor.prototype.handle_request = function handle(req: any, res: any, next: (err?: unknown) => void) {
    const fn = this.handle;
    if (fn.length > 3) return next();
    try {
      const out = fn(req, res, next);
      if (out && typeof out.then === 'function') out.then(undefined, (err: unknown) => next(err ?? new Error('Rejected without reason')));
    } catch (err) {
      next(err);
    }
  };
  layerCtor.prototype.__braveAsyncPatched = original;
}

installAsyncErrorHandling();
