/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Eye, FileDown, FileText, Mail, Paperclip, Trash2, Upload } from 'lucide-react';
import { DocumentViewer, ViewerSource, canPreview } from './DocumentViewer';
import { apiFetch, formatDateTimePt } from '../lib/api';
import type { FichaKind } from '../lib/fichas';
import { AuthUser } from '../types/itsm';

interface Attachment {
  id: number;
  category: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  description: string | null;
  source: string;
  uploadedById: number | null;
  uploadedByName: string;
  createdAt: string;
}

const CATEGORY_HINTS: Record<string, string> = {
  'Ficha assinada': 'Ficha descarregada, assinada e digitalizada',
  'Comprovativo de email': 'Email exportado (.eml ou .msg) que comprova um pedido ou autorização',
  Autorização: 'Despacho, aprovação ou parecer formal',
  Evidência: 'Capturas de ecrã, relatórios, fotografias',
  Outro: 'Outro documento de suporte',
  'Contrato assinado': 'Contrato digitalizado com assinaturas',
  Adenda: 'Adenda ou aditamento ao contrato',
  Proposta: 'Proposta técnica/comercial recebida',
  Factura: 'Factura ou factura-proforma',
  'Nota de encomenda': 'Nota de encomenda / requisição',
  'Comprovativo de pagamento': 'Comprovativo de transferência ou pagamento',
  'Certidão / Alvará': 'Documentos legais do fornecedor',
  Certificado: 'Certificado de conclusão ou certificação obtida',
  'Lista de presenças': 'Folha de presenças assinada',
  Programa: 'Programa / conteúdo programático',
  'Documento assinado': 'Versão assinada pelo aprovador (digitalizada)',
  Parecer: 'Parecer jurídico, de compliance ou técnico',
};
const FICHA_CATEGORIES = ['Ficha assinada', 'Comprovativo de email', 'Autorização', 'Evidência', 'Outro'];

export type DocEntityType = FichaKind | 'financial_record' | 'contract' | 'vendor' | 'training' | 'policy';
const FICHA_TYPES: DocEntityType[] = ['ticket', 'incident', 'service_request', 'change'];

/** Upload categories per kind of record (the server accepts the union). */
const CATEGORIES_BY_TYPE: Partial<Record<DocEntityType, string[]>> = {
  financial_record: ['Factura', 'Contrato assinado', 'Nota de encomenda', 'Comprovativo de pagamento', 'Proposta', 'Autorização', 'Comprovativo de email', 'Outro'],
  contract: ['Contrato assinado', 'Adenda', 'Proposta', 'Factura', 'Autorização', 'Comprovativo de email', 'Outro'],
  vendor: ['Proposta', 'Certidão / Alvará', 'Contrato assinado', 'Comprovativo de email', 'Outro'],
  training: ['Certificado', 'Lista de presenças', 'Programa', 'Factura', 'Proposta', 'Outro'],
  policy: ['Documento assinado', 'Parecer', 'Autorização', 'Comprovativo de email', 'Evidência', 'Outro'],
};
const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.eml,.msg,.docx,.xlsx,.txt';
const MAX_BYTES = 4 * 1024 * 1024;

const fmtSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

/**
 * Documents of a record: download the pre-filled form (ficha), upload the signed form,
 * email proofs and evidence, list/download/remove. Access is enforced by the API.
 */
export const RecordDocuments: React.FC<{
  entityType: DocEntityType;
  record: Record<string, any> & { id: number };
  user: AuthUser;
  onNotify: NotifyFn;
  tone?: 'light' | 'dark';
  title?: string;
  onChanged?: (count: number) => void;
}> = ({ entityType, record, user, onNotify, tone = 'light', title, onChanged }) => {
  const hasFicha = FICHA_TYPES.includes(entityType);
  const uploadCategories = CATEGORIES_BY_TYPE[entityType] || FICHA_CATEGORIES;
  const [items, setItems] = useState<Attachment[] | null>(null);
  const [category, setCategory] = useState(uploadCategories[0]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [viewing, setViewing] = useState<{ source: ViewerSource; attachment?: Attachment; ficha?: boolean } | null>(null);
  const dark = tone === 'dark';

  const load = async () => {
    try {
      const res = await apiFetch<{ attachments: Attachment[] }>(`/api/attachments?entityType=${entityType}&entityId=${record.id}`);
      setItems(res.attachments);
      onChanged?.(res.attachments.length);
    } catch {
      setItems([]);
    }
  };

  useEffect(() => {
    load();
  }, [entityType, record.id]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      onNotify('error', 'Ficheiro demasiado grande', 'O limite é 4 MB por documento.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/attachments?entityType=${entityType}&entityId=${record.id}&category=${encodeURIComponent(category)}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Requested-With': 'XMLHttpRequest', 'X-File-Name': encodeURIComponent(file.name) },
        body: file,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Erro ${res.status}`);
      onNotify('success', 'Documento carregado', `${json.fileName} · ${json.category}`);
      await load();
    } catch (e: any) {
      onNotify('error', 'Não foi possível carregar', e.message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const download = async (a: Attachment) => {
    try {
      const res = await fetch(`/api/attachments/${a.id}/download`, { credentials: 'same-origin' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Erro ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = a.fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e: any) {
      onNotify('error', 'Falha no download', e.message);
    }
  };

  const remove = async (a: Attachment) => {
    if (!window.confirm(`Remover "${a.fileName}"? A remoção fica registada na auditoria.`)) return;
    try {
      await apiFetch(`/api/attachments/${a.id}`, { method: 'DELETE' });
      onNotify('success', 'Documento removido');
      await load();
    } catch (e: any) {
      onNotify('error', 'Não foi possível remover', e.message);
    }
  };

  const ficha = async () => {
    try {
      const { downloadFicha } = await import('../lib/fichas');
      await downloadFicha(entityType as FichaKind, record, user.fullName);
    } catch (e: any) {
      onNotify('error', 'Erro ao gerar ficha', e.message);
    }
  };

  const viewFicha = async () => {
    try {
      const { buildFicha, fichaReference } = await import('../lib/fichas');
      const doc = await buildFicha(entityType as FichaKind, record, user.fullName);
      setViewing({ source: { kind: 'bytes', data: doc.output('arraybuffer'), fileName: `Ficha-${fichaReference(entityType as FichaKind, record)}.pdf`, mimeType: 'application/pdf' }, ficha: true });
    } catch (e: any) {
      onNotify('error', 'Erro ao gerar ficha', e.message);
    }
  };

  const view = (a: Attachment) => setViewing({ source: { kind: 'attachment', id: a.id, fileName: a.fileName, mimeType: a.mimeType }, attachment: a });

  const signed = items?.filter((a) => a.category === 'Ficha assinada' || a.category === 'Autorização') || [];
  const contractDoc = items?.find((a) => a.category === 'Contrato assinado');
  const box = dark ? 'bg-slate-800/60 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-800';
  const muted = dark ? 'text-slate-400' : 'text-slate-500';
  const btn = `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-semibold ${dark ? 'border-slate-600 hover:bg-slate-700' : 'border-slate-200 hover:bg-slate-50'}`;

  return (
    <section className={`rounded-xl border p-3.5 space-y-3 ${box}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-bold flex items-center gap-1.5">
          <Paperclip className="w-3.5 h-3.5" /> {title || (hasFicha ? 'Documentos & autorizações' : 'Documentos anexos')}
          {items && <span className={`font-normal ${muted}`}>({items.length})</span>}
        </h4>
        {hasFicha && (
          <span className="flex gap-1.5">
            <button type="button" onClick={viewFicha} className={btn}>
              <Eye className="w-3.5 h-3.5" /> Ver ficha
            </button>
            <button type="button" onClick={ficha} className={btn}>
              <FileDown className="w-3.5 h-3.5" /> Descarregar ficha
            </button>
          </span>
        )}
      </div>

      {!hasFicha ? (
        contractDoc ? (
          <p className="text-[11px] flex items-center gap-1.5 text-emerald-600">
            <CheckCircle2 className="w-3.5 h-3.5" /> Contrato carregado: {contractDoc.fileName}
          </p>
        ) : null
      ) : signed.length > 0 ? (
        <p className="text-[11px] flex items-center gap-1.5 text-emerald-600">
          <CheckCircle2 className="w-3.5 h-3.5" /> Ficha/autorização carregada por {signed[0].uploadedByName} em {formatDateTimePt(signed[0].createdAt)}
        </p>
      ) : (
        <p className={`text-[11px] ${muted}`}>Descarregue a ficha pré-preenchida, recolha as assinaturas e carregue-a aqui como "Ficha assinada".</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <select value={category} onChange={(e) => setCategory(e.target.value)} className={`px-2 py-1.5 rounded-lg border text-[11px] ${dark ? 'bg-slate-900 border-slate-600' : 'bg-white border-slate-200'}`} aria-label="Categoria do documento">
          {uploadCategories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
        <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className={`${btn} ${dark ? 'bg-amber-500/10' : 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'}`}>
          <Upload className="w-3.5 h-3.5" /> {busy ? 'A carregar…' : 'Carregar documento'}
        </button>
        <span className={`text-[10px] ${muted}`}>{CATEGORY_HINTS[category]} · PDF, imagem, .eml, .msg, Office · máx. 4 MB</span>
      </div>

      <ul className="space-y-1.5">
        {items === null && <li className={`text-[11px] ${muted}`}>A carregar…</li>}
        {items?.length === 0 && <li className={`text-[11px] ${muted}`}>Sem documentos anexados.</li>}
        {items?.map((a) => {
          const Icon = /\.(eml|msg)$/i.test(a.fileName) ? Mail : FileText;
          const canRemove = a.uploadedById === user.id || user.roleCode === 'super_admin';
          return (
            <li key={a.id} className={`flex items-start gap-2.5 text-[11px] p-2 rounded-lg ${dark ? 'bg-slate-900/50' : 'bg-slate-50'}`}>
              <Icon className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
              <div className="flex-1 min-w-0">
                {canPreview(a.fileName, a.mimeType) ? (
                  <button type="button" onClick={() => view(a)} className="font-semibold truncate max-w-full text-left hover:underline" title="Abrir na plataforma">{a.fileName}</button>
                ) : (
                  <p className="font-semibold truncate">{a.fileName}</p>
                )}
                <p className={muted}>
                  {a.category} · {fmtSize(a.sizeBytes)} · {a.uploadedByName} · {formatDateTimePt(a.createdAt)}
                  {a.source === 'Email' && ' · via email'}
                </p>
                {a.description && <p className={`${muted} truncate`} title={a.description}>{a.description}</p>}
              </div>
              {canPreview(a.fileName, a.mimeType) && (
                <button type="button" onClick={() => view(a)} className="p-1 rounded hover:bg-slate-200/40" aria-label={`Ver ${a.fileName}`} title="Ver na plataforma">
                  <Eye className="w-3.5 h-3.5" />
                </button>
              )}
              <button type="button" onClick={() => download(a)} className="p-1 rounded hover:bg-slate-200/40" aria-label={`Descarregar ${a.fileName}`} title="Descarregar">
                <Download className="w-3.5 h-3.5" />
              </button>
              {canRemove && (
                <button type="button" onClick={() => remove(a)} className="p-1 rounded hover:bg-red-100 text-red-500" aria-label={`Remover ${a.fileName}`}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <DocumentViewer
        source={viewing?.source || null}
        onClose={() => setViewing(null)}
        watermark={user.fullName}
        subtitle={viewing?.attachment ? `${viewing.attachment.category} · ${viewing.attachment.uploadedByName} · ${formatDateTimePt(viewing.attachment.createdAt)}` : viewing?.ficha ? 'Ficha pré-preenchida (não assinada)' : undefined}
        onDownload={viewing ? () => (viewing.attachment ? download(viewing.attachment) : ficha()) : undefined}
      />
    </section>
  );
};
