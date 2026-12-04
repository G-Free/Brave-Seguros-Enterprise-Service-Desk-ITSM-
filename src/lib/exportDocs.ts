import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';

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
    org: 'Brave Seguros, S.A.',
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
  doc.setFontSize(15);
  doc.text('BRAVE SEGUROS • ENTERPRISE SERVICE DESK', 40, 34);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(203, 213, 225);
  doc.text(payload.title, 40, 54);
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
      body: payload.summaryPairs.map((p) => [p.label, p.value]),
      theme: 'grid',
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 9 },
      styles: { fontSize: 8.5, cellPadding: 5 },
      margin: { left: 40, right: 40 },
    });
    yPos = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  }

  autoTable(doc, {
    startY: yPos,
    head: [payload.columns],
    body: payload.rows.map((r) => r.map((c) => String(c ?? '—'))),
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 8, cellPadding: 4.5 },
    margin: { left: 40, right: 40, bottom: 72 },
    didDrawPage: (data) => {
      const pageHeight = doc.internal.pageSize.getHeight();
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Brave Seguros, S.A. · Documento Corporativo ITSM · Integridade SHA-256: ${sha256.slice(0, 32)}...`,
        40,
        pageHeight - 32
      );
      doc.text(`Página ${data.pageNumber}`, pageWidth - 80, pageHeight - 32);
    },
  });

  doc.save(`${payload.reference.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
  return { sha256 };
}

export function exportCorporateExcel(payload: DocumentExportPayload) {
  const wsData = [payload.columns, ...payload.rows];
  const ws = XLSX.utils.aoa_to_sheet(wsData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Dados');
  XLSX.writeFile(wb, `${payload.reference.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`);
}

export function exportCorporateCsv(payload: DocumentExportPayload) {
  const escape = (val: string | number) => {
    const s = String(val ?? '');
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
