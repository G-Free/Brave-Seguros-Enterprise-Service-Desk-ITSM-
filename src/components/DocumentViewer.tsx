/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Download, FileWarning, Loader2, Minus, Plus, X } from 'lucide-react';

/**
 * In-platform document viewer: PDF (pages drawn on canvas by pdf.js), Word (.docx rendered to HTML),
 * Excel (.xlsx as a table), images, text and email. Nothing is handed to the browser's own
 * PDF/Office handlers, so documents open inside BRAVE without being downloaded.
 */
export type ViewerSource =
  | { kind: 'attachment'; id: number; fileName: string; mimeType?: string }
  | { kind: 'bytes'; data: ArrayBuffer; fileName: string; mimeType?: string };

type Kind = 'pdf' | 'docx' | 'xlsx' | 'image' | 'text' | 'email' | 'unsupported';

export function viewerKind(fileName: string, mime = ''): Kind {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  if (ext === 'xlsx') return 'xlsx';
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext) || mime.startsWith('image/')) return 'image';
  if (ext === 'txt' || mime === 'text/plain') return 'text';
  if (ext === 'eml') return 'email';
  return 'unsupported';
}

export const canPreview = (fileName: string, mime?: string) => viewerKind(fileName, mime) !== 'unsupported';

const IMG_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

// ---------------------------------------------------------------------------
// PDF
const PdfView: React.FC<{ data: ArrayBuffer; zoom: number; onPages: (n: number) => void; page: number; onPage: (n: number) => void }> = ({ data, zoom, onPages, page, onPage }) => {
  const host = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let task: any;
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
        pdfjs.GlobalWorkerOptions.workerSrc = worker;
        task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)), standardFontDataUrl: '/pdfjs/standard_fonts/', enableXfa: false });
        const d = await task.promise;
        if (cancelled) return d.destroy();
        setDoc(d);
        onPages(d.numPages);
      } catch (e: any) {
        if (!cancelled) setError(e?.name === 'PasswordException' ? 'O PDF está protegido por palavra-passe.' : 'Não foi possível abrir o PDF.');
      }
    })();
    return () => {
      cancelled = true;
      task?.destroy?.();
    };
  }, [data]);

  useEffect(() => {
    if (!doc || !host.current) return;
    let cancelled = false;
    const el = host.current;
    el.innerHTML = '';
    const width = Math.min(el.clientWidth - 32, 1100);
    const canvases: HTMLCanvasElement[] = [];
    (async () => {
      for (let i = 1; i <= doc.numPages && !cancelled; i++) {
        const p = await doc.getPage(i);
        const base = p.getViewport({ scale: 1 });
        const scale = (width / base.width) * zoom;
        const vp = p.getViewport({ scale });
        const ratio = window.devicePixelRatio || 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(vp.width * ratio);
        canvas.height = Math.floor(vp.height * ratio);
        canvas.style.width = `${Math.floor(vp.width)}px`;
        canvas.style.height = `${Math.floor(vp.height)}px`;
        canvas.className = 'mx-auto mb-4 bg-white shadow-md rounded-sm';
        canvas.dataset.page = String(i);
        canvas.setAttribute('aria-label', `Página ${i}`);
        el.appendChild(canvas);
        canvases.push(canvas);
        await p.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: vp, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined }).promise;
      }
    })();
    const scroller = el.parentElement!;
    const onScroll = () => {
      const top = scroller.scrollTop + scroller.clientHeight / 3;
      const current = canvases.find((c) => c.offsetTop + c.offsetHeight > top);
      if (current) onPage(Number(current.dataset.page));
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelled = true;
      scroller.removeEventListener('scroll', onScroll);
    };
  }, [doc, zoom]);

  useEffect(() => {
    const c = host.current?.querySelector<HTMLCanvasElement>(`canvas[data-page="${page}"]`);
    const scroller = host.current?.parentElement;
    if (c && scroller && Math.abs(scroller.scrollTop - (c.offsetTop - 16)) > c.offsetHeight / 2) scroller.scrollTo({ top: c.offsetTop - 16 });
  }, [page]);

  if (error) return <Unavailable text={error} />;
  return (
    <>
      {!doc && <Loading />}
      <div ref={host} className="py-4" />
    </>
  );
};

// ---------------------------------------------------------------------------
// Word
const DocxView: React.FC<{ data: ArrayBuffer; zoom: number }> = ({ data, zoom }) => {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { renderAsync } = await import('docx-preview');
        if (!host.current) return;
        host.current.innerHTML = '';
        await renderAsync(new Blob([data]), host.current, undefined, { inWrapper: true, ignoreLastRenderedPageBreak: true, experimental: false, useBase64URL: true, renderComments: false, renderChanges: false });
        if (cancelled || !host.current) return;
        // Links: only web and mail links, opened outside the platform.
        host.current.querySelectorAll('a').forEach((a) => {
          const href = a.getAttribute('href') || '';
          if (/^(https?:|mailto:)/i.test(href)) {
            a.setAttribute('target', '_blank');
            a.setAttribute('rel', 'noopener noreferrer');
          } else if (!href.startsWith('#')) a.removeAttribute('href');
        });
        setState('ok');
      } catch {
        if (!cancelled) setState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [data]);
  return (
    <>
      {state === 'loading' && <Loading />}
      {state === 'error' && <Unavailable text="Não foi possível ler o documento Word." />}
      <div className="brave-docx py-4 origin-top" style={{ zoom }} ref={host} />
    </>
  );
};

// ---------------------------------------------------------------------------
// Excel
const XlsxView: React.FC<{ data: ArrayBuffer; zoom: number }> = ({ data, zoom }) => {
  const [rows, setRows] = useState<string[][] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    import('../lib/inventoryImport')
      .then(({ readXlsx }) => setRows(readXlsx(data)))
      .catch(() => setError(true));
  }, [data]);
  if (error) return <Unavailable text="Não foi possível ler a folha de cálculo." />;
  if (!rows) return <Loading />;
  const shown = rows.slice(0, 2000);
  const cols = Math.max(0, ...shown.map((r) => r.length));
  const letter = (i: number) => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26));
  return (
    <div className="p-4" style={{ zoom }}>
      <div className="inline-block max-w-full overflow-auto bg-white rounded-lg shadow-sm border border-slate-200">
        <table className="text-xs border-collapse">
          <thead className="sticky top-0 bg-slate-100">
            <tr>
              <th className="border border-slate-200 px-2 py-1 text-slate-500 w-10" />
              {Array.from({ length: cols }, (_, i) => <th key={i} className="border border-slate-200 px-2 py-1 text-slate-500 font-semibold">{letter(i)}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={i}>
                <td className="border border-slate-200 px-2 py-1 text-slate-400 text-right bg-slate-50">{i + 1}</td>
                {Array.from({ length: cols }, (_, j) => <td key={j} className="border border-slate-200 px-2 py-1 whitespace-nowrap">{r[j] ?? ''}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > shown.length && <p className="text-[11px] text-slate-500 mt-2">A mostrar as primeiras {shown.length} de {rows.length} linhas da primeira folha.</p>}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Email (.eml): headers and the plain-text body
function parseEml(raw: string) {
  const [head, ...rest] = raw.split(/\r?\n\r?\n/);
  const headers: Record<string, string> = {};
  head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/).forEach((l) => {
    const m = l.match(/^([\w-]+):\s*(.*)$/);
    if (m) headers[m[1].toLowerCase()] = m[2];
  });
  let body = rest.join('\n\n');
  const boundary = (headers['content-type'] || '').match(/boundary="?([^";]+)"?/i)?.[1];
  if (boundary) {
    const parts = body.split(`--${boundary}`);
    const plain = parts.find((p) => /content-type:\s*text\/plain/i.test(p)) || parts.find((p) => /content-type:\s*text\/html/i.test(p)) || '';
    const [ph, ...pb] = plain.split(/\r?\n\r?\n/);
    body = pb.join('\n\n');
    if (/quoted-printable/i.test(ph)) body = body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
    if (/base64/i.test(ph)) {
      try {
        body = new TextDecoder().decode(Uint8Array.from(atob(body.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
      } catch {
        /* keep raw */
      }
    }
    if (/text\/html/i.test(ph)) body = new DOMParser().parseFromString(body, 'text/html').body.textContent || '';
  }
  return { headers, body: body.trim() };
}

const TextView: React.FC<{ data: ArrayBuffer; email?: boolean; zoom: number }> = ({ data, email, zoom }) => {
  const text = useMemo(() => new TextDecoder('utf-8', { fatal: false }).decode(data.slice(0, 2_000_000)), [data]);
  const mail = useMemo(() => (email ? parseEml(text) : null), [text, email]);
  return (
    <div className="p-4" style={{ zoom }}>
      <div className="max-w-4xl mx-auto bg-white rounded-lg shadow-sm border border-slate-200 p-6">
        {mail && (
          <dl className="grid grid-cols-[90px_1fr] gap-x-3 gap-y-1 text-xs border-b border-slate-200 pb-3 mb-3">
            {[['De', 'from'], ['Para', 'to'], ['Cc', 'cc'], ['Assunto', 'subject'], ['Data', 'date']].map(([l, k]) =>
              mail.headers[k] ? (
                <React.Fragment key={k}>
                  <dt className="text-slate-500">{l}</dt>
                  <dd className="font-medium break-words">{mail.headers[k]}</dd>
                </React.Fragment>
              ) : null
            )}
          </dl>
        )}
        <pre className="whitespace-pre-wrap break-words text-xs leading-relaxed font-sans text-slate-800">{mail ? mail.body : text}</pre>
      </div>
    </div>
  );
};

const ImageView: React.FC<{ data: ArrayBuffer; mime: string; zoom: number }> = ({ data, mime, zoom }) => {
  const url = useMemo(() => URL.createObjectURL(new Blob([data], { type: mime })), [data, mime]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <div className="p-4 flex justify-center">
      <img src={url} alt="" draggable={false} className="shadow-md bg-white" style={{ maxWidth: `${zoom * 100}%` }} />
    </div>
  );
};

const Loading = () => (
  <div className="flex items-center justify-center gap-2 py-24 text-sm text-slate-500">
    <Loader2 className="w-5 h-5 animate-spin" /> A abrir o documento…
  </div>
);
const Unavailable: React.FC<{ text: string }> = ({ text }) => (
  <div className="flex flex-col items-center justify-center gap-2 py-24 text-sm text-slate-600 text-center px-6">
    <FileWarning className="w-8 h-8 text-amber-500" />
    {text}
  </div>
);

// ---------------------------------------------------------------------------
export const DocumentViewer: React.FC<{
  source: ViewerSource | null;
  onClose: () => void;
  /** Shown faintly across the document (identifies who is viewing). */
  watermark?: string;
  /** Offer a download button (only when the person may keep a copy). */
  onDownload?: () => void;
  subtitle?: string;
}> = ({ source, onClose, watermark, onDownload, subtitle }) => {
  const [data, setData] = useState<ArrayBuffer | null>(null);
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(1);
  const [pages, setPages] = useState(0);
  const [page, setPage] = useState(1);
  const kind = source ? viewerKind(source.fileName, source.mimeType) : 'unsupported';
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!source) return;
    setData(null);
    setError('');
    setZoom(1);
    setPages(0);
    setPage(1);
    if (source.kind === 'bytes') {
      setData(source.data);
      return;
    }
    if (viewerKind(source.fileName, source.mimeType) === 'unsupported') return;
    const ctrl = new AbortController();
    fetch(`/api/attachments/${source.id}/view`, { credentials: 'same-origin', signal: ctrl.signal, headers: { 'X-Requested-With': 'XMLHttpRequest' } })
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Erro ${r.status}`);
        setData(await r.arrayBuffer());
      })
      .catch((e) => e.name !== 'AbortError' && setError(e.message || 'Não foi possível abrir o documento.'));
    return () => ctrl.abort();
  }, [source]);

  useEffect(() => {
    if (!source) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // The viewer sits above drawers: close only the viewer.
        e.stopImmediatePropagation();
        e.preventDefault();
        onClose();
        return;
      }
      if (kind === 'pdf' && (e.key === 'PageDown' || e.key === 'ArrowRight') && e.altKey) setPage((p) => Math.min(pages, p + 1));
      if (kind === 'pdf' && (e.key === 'PageUp' || e.key === 'ArrowLeft') && e.altKey) setPage((p) => Math.max(1, p - 1));
    };
    window.addEventListener('keydown', onKey, true);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prev;
    };
  }, [source, kind, pages]);

  if (!source) return null;
  const ext = (source.fileName.split('.').pop() || '').toLowerCase();
  const tool = 'p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-40';
  const mark = watermark ? `${watermark} · ${new Date().toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })}` : '';

  return createPortal(
    <div className="fixed inset-0 z-[80] flex flex-col bg-slate-900/95" role="dialog" aria-modal="true" aria-label={`Visualizar ${source.fileName}`}>
      <header className="flex items-center gap-3 px-4 py-2.5 bg-slate-950 text-white border-b border-white/10">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold truncate">{source.fileName}</p>
          {subtitle && <p className="text-[11px] text-slate-400 truncate">{subtitle}</p>}
        </div>
        {kind === 'pdf' && pages > 0 && (
          <div className="flex items-center gap-1 text-xs">
            <button type="button" className={tool} onClick={() => setPage(Math.max(1, page - 1))} disabled={page <= 1} aria-label="Página anterior"><ChevronLeft className="w-4 h-4" /></button>
            <span className="tabular-nums">{page} / {pages}</span>
            <button type="button" className={tool} onClick={() => setPage(Math.min(pages, page + 1))} disabled={page >= pages} aria-label="Página seguinte"><ChevronRight className="w-4 h-4" /></button>
          </div>
        )}
        {kind !== 'unsupported' && (
          <div className="flex items-center gap-1 text-xs">
            <button type="button" className={tool} onClick={() => setZoom(Math.max(0.5, +(zoom - 0.25).toFixed(2)))} aria-label="Reduzir"><Minus className="w-4 h-4" /></button>
            <button type="button" className="px-1.5 tabular-nums w-12 text-center hover:bg-white/10 rounded-lg py-1" onClick={() => setZoom(1)} title="Ajustar à largura">{Math.round(zoom * 100)}%</button>
            <button type="button" className={tool} onClick={() => setZoom(Math.min(3, +(zoom + 0.25).toFixed(2)))} aria-label="Ampliar"><Plus className="w-4 h-4" /></button>
          </div>
        )}
        {onDownload && (
          <button type="button" onClick={onDownload} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/20 text-xs font-semibold hover:bg-white/10">
            <Download className="w-3.5 h-3.5" /> Descarregar
          </button>
        )}
        <button ref={closeRef} type="button" onClick={onClose} className={tool} aria-label="Fechar visualizador"><X className="w-5 h-5" /></button>
      </header>
      <div className="relative flex-1 overflow-auto bg-slate-200" onContextMenu={(e) => e.preventDefault()}>
        {error ? (
          <Unavailable text={error} />
        ) : kind === 'unsupported' ? (
          <Unavailable text={`Os ficheiros .${ext} não têm pré-visualização na plataforma.${onDownload ? ' Pode descarregá-lo para o abrir no programa próprio.' : ''}`} />
        ) : !data ? (
          <Loading />
        ) : kind === 'pdf' ? (
          <PdfView data={data} zoom={zoom} onPages={setPages} page={page} onPage={setPage} />
        ) : kind === 'docx' ? (
          <DocxView data={data} zoom={zoom} />
        ) : kind === 'xlsx' ? (
          <XlsxView data={data} zoom={zoom} />
        ) : kind === 'image' ? (
          <ImageView data={data} mime={source.mimeType && source.mimeType.startsWith('image/') ? source.mimeType : IMG_MIME[ext] || 'image/png'} zoom={zoom} />
        ) : (
          <TextView data={data} email={kind === 'email'} zoom={zoom} />
        )}
        {mark && data && (
          <div aria-hidden className="pointer-events-none fixed inset-x-0 bottom-0 top-12 overflow-hidden select-none" style={{ zIndex: 1 }}>
            <div className="absolute -inset-1/2 flex flex-wrap content-start gap-x-24 gap-y-32 rotate-[-28deg] opacity-[0.07]">
              {Array.from({ length: 80 }, (_, i) => <span key={i} className="text-lg font-bold text-slate-900 whitespace-nowrap">{mark}</span>)}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
