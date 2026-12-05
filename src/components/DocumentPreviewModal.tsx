/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  computeSha256Hex,
  DocumentExportPayload,
  exportCorporateCsv,
  exportCorporateExcel,
  exportCorporatePdf,
  generateQrDataUrl,
} from '../lib/exportDocs';
import { BraveLogo } from './BrandUI';
import { APP_NAME, ORGANIZATION_NAME } from '../lib/brand';

export const DocumentPreviewModal: React.FC<{
  open: boolean;
  onClose: () => void;
  payload: DocumentExportPayload | null;
  onNotify: (type: 'success' | 'error', title: string, desc?: string) => void;
}> = ({ open, onClose, payload, onNotify }) => {
  const [selectedCols, setSelectedCols] = useState<number[]>([]);
  const [shaPreview, setShaPreview] = useState<string>('');
  const [qrPreview, setQrPreview] = useState<string>('');
  const [exporting, setExporting] = useState(false);

  React.useEffect(() => {
    if (open && payload) {
      setSelectedCols(payload.columns.map((_, idx) => idx));
      const canonical = JSON.stringify({
        ref: payload.reference,
        title: payload.title,
        rows: payload.rows.slice(0, 20),
      });
      computeSha256Hex(canonical).then((hash) => {
        setShaPreview(hash);
        generateQrDataUrl(`BRAVE-ITSM|REF:${payload.reference}|SHA256:${hash.slice(0, 24)}`).then(
          setQrPreview
        );
      });
    }
  }, [open, payload]);

  if (!open || !payload) return null;

  const activeCols = selectedCols.length > 0 ? selectedCols : payload.columns.map((_, i) => i);
  const filteredPayload: DocumentExportPayload = {
    ...payload,
    columns: activeCols.map((i) => payload.columns[i]),
    rows: payload.rows.map((r) => activeCols.map((i) => r[i])),
  };

  const toggleCol = (idx: number) => {
    setSelectedCols((prev) =>
      prev.includes(idx)
        ? prev.length > 1
          ? prev.filter((i) => i !== idx)
          : prev
        : [...prev, idx].sort((a, b) => a - b)
    );
  };

  const handlePdf = async () => {
    setExporting(true);
    try {
      const { sha256 } = await exportCorporatePdf(filteredPayload);
      onNotify('success', 'PDF Corporativo exportado', `Integridade SHA-256: ${sha256.slice(0, 16)}...`);
    } catch (err: any) {
      onNotify('error', 'Erro na exportação PDF', err?.message || 'Não foi possível gerar o ficheiro PDF.');
    } finally {
      setExporting(false);
    }
  };

  const handleExcel = () => {
    try {
      exportCorporateExcel(filteredPayload);
      onNotify('success', 'Ficheiro Excel (.xlsx) exportado');
    } catch (err: any) {
      onNotify('error', 'Erro na exportação Excel', err?.message);
    }
  };

  const handleCsv = () => {
    try {
      exportCorporateCsv(filteredPayload);
      onNotify('success', 'Ficheiro CSV exportado');
    } catch (err: any) {
      onNotify('error', 'Erro na exportação CSV', err?.message);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40">
      <div role="dialog" aria-modal="true" className="bg-white shadow-2xl max-w-4xl w-full h-dvh max-h-dvh flex flex-col overflow-hidden">
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <BraveLogo size={32} inverted />
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">Pré-Visualização Documental & Exportação</h3>
              <p className="text-xs text-slate-300 font-mono truncate">{payload.reference}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800"
            aria-label="Fechar pré-visualização"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Field Selection Bar */}
        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-600 mr-1">Campos incluídos:</span>
            {payload.columns.map((col, idx) => (
              <button
                key={col}
                type="button"
                onClick={() => toggleCol(idx)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                  activeCols.includes(idx)
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {col}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePdf}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={handleExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={handleCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir</span>
            </button>
          </div>
        </div>

        {/* Printable Document Sheet */}
        <div className="p-6 sm:p-8 overflow-y-auto flex-1 bg-white">
          <div className="border border-slate-200 rounded-xl p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b-2 border-amber-500">
              <div className="flex items-center gap-3">
                <BraveLogo size={40} />
                <div>
                  <p className="text-xs font-bold text-amber-600 tracking-wide uppercase">{APP_NAME}</p>
                  <p className="text-[10px] text-slate-500">{ORGANIZATION_NAME}</p>
                  <h4 className="text-lg font-bold text-slate-900">{payload.title}</h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Referência: <span className="font-mono font-semibold">{payload.reference}</span> ·
                    Emitido por: {payload.issuedBy} · {new Date().toLocaleDateString('pt-PT')}
                  </p>
                </div>
              </div>
              {qrPreview && (
                <div className="flex flex-col items-center">
                  <img
                    src={qrPreview}
                    alt="Código QR de verificação documental"
                    className="w-16 h-16 border border-slate-200 rounded-md p-0.5"
                    referrerPolicy="no-referrer"
                  />
                  <span className="text-[10px] font-mono text-slate-500 mt-1">Verificação QR</span>
                </div>
              )}
            </div>

            {payload.summaryPairs && payload.summaryPairs.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 my-5">
                {payload.summaryPairs.map((pair) => (
                  <div key={pair.label} className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="text-[11px] text-slate-500">{pair.label}</p>
                    <p className="text-sm font-bold text-slate-900 mt-0.5 font-mono tabular-nums">
                      {pair.value}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <div className="overflow-x-auto mt-4">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    {filteredPayload.columns.map((c) => (
                      <th key={c} className="py-2.5 px-3 font-semibold whitespace-nowrap">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredPayload.rows.slice(0, 50).map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="py-2 px-3 text-slate-700">
                          {String(cell ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-500">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>
                  Hash SHA-256:{' '}
                  <code className="font-mono text-slate-700">
                    {shaPreview ? `${shaPreview.slice(0, 36)}...` : 'A calcular...'}
                  </code>
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-slate-600">
                <CheckCircle2 className="w-3.5 h-3.5 text-slate-400" />
                <span>Documento gerado directamente da base PostgreSQL</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
