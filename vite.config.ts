/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copyright notice kept at the top of every generated JavaScript file.
      {
        name: 'copyright-banner',
        apply: 'build',
        generateBundle(_options: unknown, bundle: Record<string, {type: string; code?: string}>): void {
          const banner = '/*! BRAVE Enterprise Service Desk (ITSM) | Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados. */\n';
          for (const file of Object.values(bundle)) {
            if (file.type === 'chunk' && typeof file.code === 'string' && !file.code.startsWith('/*! BRAVE')) {
              file.code = banner + file.code;
            }
          }
        },
      },
      // PDF viewer: pdf.js standard fonts (for PDFs that do not embed Helvetica/Times/Courier).
      {
        name: 'pdfjs-standard-fonts',
        configureServer(server: {middlewares: {use: (path: string, fn: (req: any, res: any, next: () => void) => void) => void}}): void {
          const dir = path.resolve(__dirname, 'node_modules/pdfjs-dist/standard_fonts');
          server.middlewares.use('/pdfjs/standard_fonts/', (req, res, next) => {
            const file = path.join(dir, path.basename(String(req.url || '').split('?')[0]));
            if (!file.startsWith(dir) || !fs.existsSync(file)) return next();
            res.setHeader('Content-Type', 'application/octet-stream');
            fs.createReadStream(file).pipe(res);
          });
        },
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(__dirname, 'dist');
          const src = path.resolve(__dirname, 'node_modules/pdfjs-dist/standard_fonts');
          if (fs.existsSync(distDir) && fs.existsSync(src)) fs.cpSync(src, path.resolve(distDir, 'pdfjs/standard_fonts'), {recursive: true, force: true});
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
