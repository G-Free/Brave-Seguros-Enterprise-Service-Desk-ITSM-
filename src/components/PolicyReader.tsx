/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useState } from 'react';
import { CheckCircle2, FileDown, ScrollText } from 'lucide-react';
import { apiFetch, formatDateTimePt } from '../lib/api';
import { downloadPolicyPdf } from '../lib/policyPdf';
import type { AuthUser } from '../types/itsm';
import { PolicyContent } from './PolicyContent';
import { SideDrawer } from './SideDrawer';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

export type PublishedPolicy = {
  id: number;
  code: string;
  docType: string;
  title: string;
  summary: string;
  version: number;
  publishedAt: string;
  effectiveDate: string;
  requiresAck: boolean;
  acknowledgedAt: string | null;
};

export function usePublishedPolicies(enabled = true) {
  const [items, setItems] = useState<PublishedPolicy[]>([]);
  const reload = async () => {
    try {
      setItems(await apiFetch<PublishedPolicy[]>('/api/policies/published'));
    } catch {
      setItems([]);
    }
  };
  useEffect(() => {
    if (enabled) reload();
  }, [enabled]);
  return { items, reload };
}

/** Hub card: documents in force for the user and how many still need a read confirmation. */
export const PoliciesHubCard: React.FC<{ items: PublishedPolicy[]; onOpen: () => void }> = ({ items, onOpen }) => {
  if (!items.length) return null;
  const pending = items.filter((p) => p.requiresAck && !p.acknowledgedAt).length;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`w-full text-left rounded-2xl border p-4 flex items-center justify-between gap-3 transition ${
        pending ? 'bg-amber-50 border-amber-300 hover:bg-amber-100' : 'bg-white border-slate-200 hover:bg-slate-50'
      }`}
    >
      <span className="flex items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
          <ScrollText className="w-5 h-5" />
        </span>
        <span>
          <span className="block text-sm font-bold text-slate-900">Políticas & normativos em vigor ({items.length})</span>
          <span className="block text-xs text-slate-600">
            {pending ? `Tem ${pending} documento(s) por ler e confirmar.` : 'Todas as leituras confirmadas.'}
          </span>
        </span>
      </span>
      <span className="text-xs font-semibold text-slate-900 shrink-0">Abrir</span>
    </button>
  );
};

export const PolicyReader: React.FC<{
  open: boolean;
  initialId?: number | null;
  items: PublishedPolicy[];
  user: AuthUser;
  onNotify: NotifyFn;
  onClose: () => void;
  onChanged: () => void;
}> = ({ open, initialId, items, user, onNotify, onClose, onChanged }) => {
  const [selected, setSelected] = useState<number | null>(initialId ?? null);
  const [doc, setDoc] = useState<any | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    setSelected(initialId ?? null);
  }, [initialId, open]);

  useEffect(() => {
    if (!selected) {
      setDoc(null);
      return;
    }
    apiFetch<any>(`/api/policies/${selected}/read`)
      .then(setDoc)
      .catch((e) => {
        onNotify('error', 'Documento indisponível', e.message);
        setSelected(null);
      });
  }, [selected]);

  const acknowledge = async () => {
    if (!doc) return;
    setConfirming(true);
    try {
      await apiFetch(`/api/policies/${doc.id}/acknowledge`, { method: 'POST' });
      onNotify('success', 'Leitura confirmada', `${doc.code} v${doc.version}`);
      setDoc({ ...doc, acknowledgedAt: new Date().toISOString() });
      onChanged();
    } catch (e: any) {
      onNotify('error', 'Não foi possível confirmar', e.message);
    } finally {
      setConfirming(false);
    }
  };

  const pendingFirst = [...items].sort((a, b) => Number(!!a.acknowledgedAt || !a.requiresAck) - Number(!!b.acknowledgedAt || !b.requiresAck));

  return (
    <SideDrawer
      open={open}
      onClose={onClose}
      width="xl"
      eyebrow={doc ? `${doc.docType} ${doc.code} · versão ${doc.version}` : 'Políticas & normativos'}
      title={doc ? doc.title : 'Documentos em vigor'}
      subtitle={doc ? `Em vigor desde ${doc.effectiveDate || '—'}${doc.approvedByName ? ` · aprovado por ${doc.approvedByName}` : ''}` : `${items.length} documento(s) aplicáveis a si`}
      footer={
        doc ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={() => setSelected(null)} className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold">
              Voltar à lista
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => downloadPolicyPdf({ ...doc, status: 'Publicado' }, user.fullName)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
              >
                <FileDown className="w-3.5 h-3.5" /> PDF
              </button>
              {doc.requiresAck &&
                (doc.acknowledgedAt ? (
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 text-emerald-800 text-xs font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Lido em {formatDateTimePt(doc.acknowledgedAt)}
                  </span>
                ) : (
                  <button type="button" disabled={confirming} onClick={acknowledge} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold disabled:opacity-50">
                    Li e tomei conhecimento
                  </button>
                ))}
            </div>
          </div>
        ) : undefined
      }
    >
      {doc ? (
        <article className="space-y-4">
          {doc.summary && <p className="text-sm text-slate-600 italic">{doc.summary}</p>}
          {doc.changeNote && doc.version > 1 && (
            <p className="text-xs p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900">
              Alterações nesta versão: {doc.changeNote}
            </p>
          )}
          <PolicyContent text={doc.content} />
        </article>
      ) : (
        <ul className="space-y-2">
          {pendingFirst.map((p) => {
            const pending = p.requiresAck && !p.acknowledgedAt;
            return (
              <li key={p.id}>
                <button type="button" onClick={() => setSelected(p.id)} className="w-full text-left p-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 flex justify-between gap-3">
                  <span>
                    <span className="block text-[11px] font-mono text-slate-500">
                      {p.docType} {p.code} · v{p.version}
                    </span>
                    <span className="block text-sm font-semibold text-slate-900">{p.title}</span>
                    {p.summary && <span className="block text-xs text-slate-600 mt-0.5 line-clamp-2">{p.summary}</span>}
                  </span>
                  <span className={`shrink-0 self-start text-[11px] font-semibold px-2 py-1 rounded-lg ${pending ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
                    {pending ? 'Por confirmar' : p.requiresAck ? 'Lido' : 'Informativo'}
                  </span>
                </button>
              </li>
            );
          })}
          {items.length === 0 && <li className="text-xs text-slate-500">Não há documentos publicados para si.</li>}
        </ul>
      )}
    </SideDrawer>
  );
};
