/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { jsPDF } from 'jspdf';
import { APP_NAME, ORGANIZATION_NAME } from './brand';

export type PolicyPdfData = {
  code: string;
  docType: string;
  title: string;
  version: number;
  status?: string;
  content: string;
  summary?: string;
  framework?: string;
  effectiveDate?: string;
  reviewDate?: string;
  approvedByName?: string | null;
  publishedAt?: string | null;
};

/** jsPDF's standard fonts cannot draw some typographic characters. */
const clean = (s: string) =>
  s
    .replace(/[→➔]/g, '->')
    .replace(/[·•]/g, '-')
    .replace(/[–—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");

/** Official A4 copy of a policy / memo, with header, approval block and page numbers. */
export function buildPolicyPdf(d: PolicyPdfData, issuedBy: string) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 18;
  let y = 0;

  const header = () => {
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, W, 22, 'F');
    doc.setTextColor(245, 158, 11);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(ORGANIZATION_NAME, M, 10);
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.text(clean(APP_NAME), M, 16);
    doc.text(clean(`${d.docType} ${d.code} | Versão ${d.version}`), W - M, 10, { align: 'right' });
    if (d.status && d.status !== 'Publicado') {
      doc.setTextColor(252, 165, 165);
      doc.text(clean(`CÓPIA NÃO OFICIAL (${d.status})`), W - M, 16, { align: 'right' });
    }
    doc.setTextColor(15, 23, 42);
    y = 32;
  };

  const ensure = (h: number) => {
    if (y + h > H - 18) {
      doc.addPage();
      header();
    }
  };

  header();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  for (const line of doc.splitTextToSize(clean(d.title), W - 2 * M)) {
    doc.text(line, M, y);
    y += 7;
  }
  y += 2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const meta: Array<[string, string]> = [
    ['Tipo', d.docType],
    ['Código / versão', `${d.code} v${d.version}`],
    ['Em vigor desde', d.effectiveDate || '-'],
    ['Próxima revisão', d.reviewDate || '-'],
    ['Aprovado por', d.approvedByName || '-'],
    ['Publicado em', d.publishedAt ? new Date(d.publishedAt).toLocaleDateString('pt-PT') : '-'],
  ];
  if (d.framework) meta.push(['Enquadramento', d.framework]);
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  const boxH = Math.ceil(meta.length / 2) * 6 + 4;
  doc.roundedRect(M, y, W - 2 * M, boxH, 2, 2, 'FD');
  meta.forEach(([k, v], i) => {
    const x = M + 4 + (i % 2) * ((W - 2 * M) / 2);
    const yy = y + 6 + Math.floor(i / 2) * 6;
    doc.setTextColor(100, 116, 139);
    doc.text(clean(`${k}:`), x, yy);
    doc.setTextColor(15, 23, 42);
    doc.text(clean(String(v)).slice(0, 60), x + 30, yy);
  });
  y += boxH + 8;

  if (d.summary) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(10);
    for (const line of doc.splitTextToSize(clean(d.summary), W - 2 * M)) {
      ensure(6);
      doc.text(line, M, y);
      y += 5.2;
    }
    y += 3;
  }

  // Body: lines starting with "#" are headings, "-" bullets; blank lines separate paragraphs.
  for (const raw of clean(d.content || '').split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      y += 2.5;
      continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      ensure(10);
      y += 2;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(h[1].length === 1 ? 12.5 : 11);
      for (const l of doc.splitTextToSize(h[2], W - 2 * M)) {
        doc.text(l, M, y);
        y += 6;
      }
      continue;
    }
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const text = bullet ? bullet[1] : line;
    const indent = bullet ? 5 : 0;
    const parts = doc.splitTextToSize(text, W - 2 * M - indent);
    parts.forEach((l: string, i: number) => {
      ensure(5.5);
      if (bullet && i === 0) doc.text('-', M + 1, y);
      doc.text(l, M + indent, y);
      y += 5.2;
    });
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(clean(`${ORGANIZATION_NAME} | ${d.code} v${d.version} | Emitido por ${issuedBy} em ${new Date().toLocaleString('pt-PT')}`), M, H - 8);
    doc.text(`Página ${p} de ${pages}`, W - M, H - 8, { align: 'right' });
  }
  return doc;
}

export function downloadPolicyPdf(d: PolicyPdfData, issuedBy: string) {
  buildPolicyPdf(d, issuedBy).save(`${d.code}-v${d.version}.pdf`);
}
