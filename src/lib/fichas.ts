/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { APP_NAME, ORGANIZATION_NAME } from './brand';
import { computeSha256Hex, generateQrDataUrl } from './exportDocs';

/**
 * Printable, pre-filled forms ("fichas") to sign by hand or digitally and upload back
 * to the same record with "Carregar documento → Ficha assinada".
 */
export type FichaKind = 'ticket' | 'incident' | 'service_request' | 'change';

const TITLES: Record<FichaKind, string> = {
  ticket: 'Ficha de Registo de Incidente / Ocorrência',
  incident: 'Ficha de Incidente',
  service_request: 'Ficha de Pedido de Acesso / Serviço',
  change: 'Ficha de Autorização de Mudança (RFC)',
};

const SIGNATURES: Record<FichaKind, string[]> = {
  ticket: ['Requerente', 'Técnico responsável', 'Responsável da área'],
  incident: ['Comandante do incidente', 'Responsável do serviço', 'Gestor de TI'],
  service_request: ['Requerente', 'Responsável hierárquico (aprovação)', 'Segurança da Informação / IAM'],
  change: ['Requerente da mudança', 'Aprovação técnica', 'Aprovação de negócio / CAB'],
};

const DECLARATIONS: Record<FichaKind, string> = {
  ticket: 'Declaro que a informação acima é verdadeira e autorizo a equipa de TI a intervir nos equipamentos e sistemas indicados.',
  incident: 'Os signatários confirmam a análise, as acções de recuperação executadas e o encerramento controlado do incidente.',
  service_request:
    'O requerente declara que o acesso é necessário para as suas funções e compromete-se a cumprir a Política de Segurança da Informação. ' +
    'A aprovação hierárquica e a validação de Segurança autorizam a concessão do acesso solicitado, nos termos do princípio do menor privilégio.',
  change: 'Os signatários autorizam a execução da mudança na janela indicada, incluindo o plano de reversão, nos termos do processo de Change Enablement.',
};

function fieldRows(kind: FichaKind, r: Record<string, any>): Array<[string, string]> {
  const v = (x: unknown) => (x === null || x === undefined || x === '' ? '—' : String(x));
  const d = (x: unknown) => (x ? new Date(String(x)).toLocaleString('pt-PT') : '—');
  switch (kind) {
    case 'ticket':
      return [
        ['Número', v(r.ticketNumber)], ['Tipo', v(r.type)], ['Título', v(r.title)], ['Requerente', v(r.requesterName)],
        ['Categoria', `${v(r.category)} / ${v(r.subcategory)}`], ['Impacto / Urgência', `${v(r.impact)} / ${v(r.urgency)}`],
        ['Prioridade', v(r.priority)], ['Estado', v(r.status)], ['Grupo de suporte', v(r.supportGroup)], ['Técnico', v(r.assigneeName)],
        ['Aberto em', d(r.createdAt)], ['Prazo de resolução (SLA)', d(r.resolutionDueAt)], ['Descrição', v(r.description)],
      ];
    case 'incident':
      return [
        ['Código', v(r.incidentCode)], ['Título', v(r.title)], ['Severidade', v(r.severity)], ['Incidente grave', r.isMajor ? 'Sim' : 'Não'],
        ['Comandante', v(r.commanderName)], ['Equipas envolvidas', v(r.teamsInvolved)], ['Estado', v(r.status)], ['Aberto em', d(r.createdAt)],
        ['Descrição', v(r.description)], ['Análise de impacto', v(r.impactAnalysis)], ['Plano de recuperação', v(r.recoveryPlan)],
      ];
    case 'service_request': {
      const form = (r.formDataJson && typeof r.formDataJson === 'object' ? r.formDataJson : {}) as Record<string, unknown>;
      return [
        ['Código', v(r.requestCode)], ['Tipo de pedido', v(r.requestType)], ['Requerente', v(r.requesterName)],
        ['Estado da aprovação', v(r.approvalStatus)], ['Aprovador', v(r.approverName)], ['Execução', v(r.fulfillmentStatus)],
        ['Etapa do workflow', v(r.workflowStage)], ['Submetido em', d(r.createdAt)],
        ...Object.entries(form).slice(0, 12).map(([k, val]) => [k, v(val)] as [string, string]),
      ];
    }
    case 'change':
      return [
        ['RFC', v(r.rfcCode)], ['Título', v(r.title)], ['Tipo / Risco', `${v(r.changeType)} / ${v(r.riskLevel)}`], ['Requerente', v(r.requesterName)],
        ['Janela de manutenção', v(r.maintenanceWindow)], ['Início / Fim previstos', `${v(r.scheduledStart)} a ${v(r.scheduledEnd)}`],
        ['Estado CAB', v(r.cabStatus)], ['Membros CAB', v(r.cabMembers)], ['Descrição', v(r.description)],
        ['Plano de implementação', v(r.implementationPlan)], ['Plano de reversão', v(r.rollbackPlan)],
      ];
  }
}

export function fichaReference(kind: FichaKind, r: Record<string, any>): string {
  return String(r.ticketNumber || r.incidentCode || r.requestCode || r.rfcCode || `${kind}-${r.id}`);
}

/** Builds the PDF (separated from the download for testing). */
export async function buildFicha(kind: FichaKind, record: Record<string, any>, issuedBy: string): Promise<jsPDF> {
  const reference = fichaReference(kind, record);
  const issuedAt = new Date().toLocaleString('pt-PT');
  const rows = fieldRows(kind, record);
  const sha = await computeSha256Hex(JSON.stringify({ reference, rows }));
  const qr = await generateQrDataUrl(`BRAVE-ESD|FICHA|${reference}|${sha.slice(0, 20)}`);

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, W, 78, 'F');
  doc.setFillColor(245, 158, 11);
  doc.rect(0, 78, W, 3, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(APP_NAME.toUpperCase(), 40, 32);
  doc.setFontSize(11);
  doc.setTextColor(251, 191, 36);
  doc.text(TITLES[kind], 40, 52);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(`Referência ${reference} | Emitida por ${issuedBy} em ${issuedAt}`, 40, 67);
  doc.addImage(qr, 'PNG', W - 92, 10, 60, 60);

  autoTable(doc, {
    startY: 100,
    body: rows,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 5, valign: 'top', overflow: 'linebreak' },
    columnStyles: { 0: { cellWidth: 150, fontStyle: 'bold', fillColor: [241, 245, 249], textColor: [30, 41, 59] }, 1: { cellWidth: W - 230 } },
    margin: { left: 40, right: 40 },
  });

  let y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 120) + 18;
  const ensure = (needed: number) => {
    if (y + needed > H - 60) {
      doc.addPage();
      y = 50;
    }
  };

  ensure(60);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Declaração / Autorização', 40, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  const decl = doc.splitTextToSize(DECLARATIONS[kind], W - 80);
  doc.text(decl, 40, y + 14);
  y += 20 + decl.length * 11;

  ensure(40);
  doc.text('Observações:', 40, y + 6);
  for (let i = 0; i < 3; i++) doc.line(40, y + 22 + i * 16, W - 40, y + 22 + i * 16);
  y += 22 + 3 * 16 + 10;

  const sigs = SIGNATURES[kind];
  const colW = (W - 80 - (sigs.length - 1) * 14) / sigs.length;
  ensure(110);
  sigs.forEach((label, i) => {
    const x = 40 + i * (colW + 14);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x, y, colW, 100, 4, 4);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(doc.splitTextToSize(label, colW - 12), x + 6, y + 13);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text('Nome:', x + 6, y + 42);
    doc.line(x + 34, y + 43, x + colW - 6, y + 43);
    doc.text('Assinatura:', x + 6, y + 66);
    doc.line(x + 52, y + 67, x + colW - 6, y + 67);
    doc.text('Data:', x + 6, y + 88);
    doc.line(x + 30, y + 89, x + colW - 6, y + 89);
  });
  y += 116;

  ensure(40);
  doc.setFillColor(254, 243, 199);
  doc.roundedRect(40, y, W - 80, 30, 4, 4, 'F');
  doc.setFontSize(8);
  doc.setTextColor(120, 53, 15);
  doc.text(
    doc.splitTextToSize(`Depois de assinada, carregue esta ficha no registo ${reference}: Documentos > Carregar documento > categoria "Ficha assinada" (PDF ou fotografia, até 4 MB).`, W - 100),
    50,
    y + 12
  );

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(`${ORGANIZATION_NAME} | ${APP_NAME} | ${reference} | Controlo ${sha.slice(0, 16)} | Página ${p}/${pages}`, 40, H - 24);
  }
  return doc;
}

export async function downloadFicha(kind: FichaKind, record: Record<string, any>, issuedBy: string): Promise<void> {
  const doc = await buildFicha(kind, record, issuedBy);
  doc.save(`Ficha-${fichaReference(kind, record)}.pdf`);
}
