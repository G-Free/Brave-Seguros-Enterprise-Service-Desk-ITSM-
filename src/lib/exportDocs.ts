/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { APP_NAME, ORGANIZATION_NAME } from './brand';
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import QRCode from 'qrcode';
import { buildXlsx } from './xlsxWriter';

export interface DocumentExportPayload {
  title: string;
  reference: string;
  issuedBy: string;
  subtitle?: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  summaryPairs?: Array<{ label: string; value: string }>;
}

export async function computeSha256Hex(content: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(content);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function generateQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    width: 140,
    margin: 1,
    color: { dark: '#0f172a', light: '#ffffff' },
  });
}

export async function exportCorporatePdf(payload: DocumentExportPayload): Promise<{ sha256: string }> {
  const issuedAt = new Date().toLocaleString('pt-PT');
  const rawCanonical = JSON.stringify({
    org: ORGANIZATION_NAME,
    application: APP_NAME,
    ref: payload.reference,
    title: payload.title,
    issuedAt,
    rows: payload.rows,
  });
  const sha256 = await computeSha256Hex(rawCanonical);
  const qrDataUrl = await generateQrDataUrl(
    `BRAVE-ITSM|REF:${payload.reference}|SHA256:${sha256.slice(0, 24)}`
  );

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header band
  doc.setFillColor(15, 23, 42); // Slate 900
  doc.rect(0, 0, pageWidth, 84, 'F');

  doc.setFillColor(245, 158, 11); // Amber 500
  doc.rect(0, 84, pageWidth, 3, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(APP_NAME.toUpperCase(), 40, 34);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(payload.title.slice(0, 82), 40, 54);
  doc.text(`Ref: ${payload.reference}   |   Emitido em: ${issuedAt}`, 40, 70);

  // QR Code top-right
  doc.addImage(qrDataUrl, 'PNG', pageWidth - 96, 12, 58, 58);

  let yPos = 112;
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text(`Responsável pela emissão: ${payload.issuedBy}`, 40, yPos);
  if (payload.subtitle) {
    yPos += 14;
    doc.setTextColor(71, 85, 105);
    doc.text(payload.subtitle, 40, yPos);
  }
  yPos += 18;

  if (payload.summaryPairs && payload.summaryPairs.length > 0) {
    autoTable(doc, {
      startY: yPos,
      head: [['Indicador / Campo', 'Valor']],
      body: payload.summaryPairs.map((p) => [String(p.label ?? ''), String(p.value ?? '—')]),
      theme: 'grid',
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 9 },
      styles: { fontSize: 8.5, cellPadding: 5, overflow: 'linebreak' },
      margin: { left: 40, right: 40 },
    });
    const lastTbl = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
    yPos = (lastTbl?.finalY ?? yPos + 40) + 18;
  }

  const safeCols = payload.columns.length > 0 ? payload.columns : ['Informação'];
  const tableBody =
    payload.rows.length > 0
      ? payload.rows.map((r) => safeCols.map((_, i) => String(r[i] ?? '—')))
      : [safeCols.map((_, i) => (i === 0 ? 'Sem registos para exportar' : '—'))];

  autoTable(doc, {
    startY: yPos,
    head: [safeCols],
    body: tableBody,
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 8, cellPadding: 4.5, overflow: 'linebreak' },
    margin: { left: 40, right: 40, bottom: 72 },
    didDrawPage: (data) => {
      const pageHeight = doc.internal.pageSize.getHeight();
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `${APP_NAME} · ${ORGANIZATION_NAME} · Integridade SHA-256: ${sha256.slice(0, 32)}...`,
        40,
        pageHeight - 32
      );
      doc.text(`Página ${data.pageNumber}`, pageWidth - 80, pageHeight - 32);
    },
  });

  const fileName = `${payload.reference.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  const pdfBlob = doc.output('blob');
  const blobUrl = URL.createObjectURL(pdfBlob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);

  return { sha256 };
}

export function exportCorporateExcel(payload: DocumentExportPayload) {
  const bytes = buildXlsx([payload.columns, ...payload.rows]);
  const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${payload.reference.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

export function exportCorporateCsv(payload: DocumentExportPayload) {
  const escape = (val: string | number) => {
    let s = String(val ?? '');
    // CSV/formula injection: text starting with = + - @ (or tab/CR) would run as a formula in Excel.
    if (typeof val !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    if (s.includes(';') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [
    payload.columns.map(escape).join(';'),
    ...payload.rows.map((r) => r.map(escape).join(';')),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${payload.reference.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
