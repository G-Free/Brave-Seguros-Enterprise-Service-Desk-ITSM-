/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useState } from 'react';
import { Copy, Download, FileUp, KeyRound, MonitorSmartphone, PackageSearch } from 'lucide-react';
import { apiFetch, formatDateTimePt } from '../lib/api';
import { can } from '../lib/permissions';
import type { AuthUser } from '../types/itsm';
import { DataTable } from '../components/DataTable';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { BarChartBlock, ChartCard, DonutChartBlock, OverviewGrid, countBy } from '../components/Charts';
import { Field, SideDrawer, inputCls, labelCls } from '../components/SideDrawer';
import { Btn, MiniTable, NotifyFn, Panel, Pill, Sections, send, useApi } from '../components/SuiteKit';
import { InventoryRow, mapInventoryRows, readCsv, readXlsx } from '../lib/inventoryImport';

const statusTone = (s: string) => (s === 'Proibido' ? 'red' : s === 'Autorizado' ? 'emerald' : 'amber');
const CATEGORIES = ['Por classificar', 'Produtividade', 'Navegador', 'Segurança', 'Base de dados', 'Desenvolvimento', 'Comunicação', 'Utilitário', 'Negócio (seguros)', 'Multimédia', 'P2P', 'Acesso remoto', 'Sistema'];

/** Activos & Configuração → Software instalado: inventory per machine, catalogue and licence reconciliation. */
export const InventorySection: React.FC<{ user: AuthUser; onNotify: NotifyFn; sections: Sections; onOpenAsset?: (assetId: number) => void }> = ({ user, onNotify, sections, onOpenAsset }) => {
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const summary = useApi<any>('/api/inventory/summary', onNotify, null);
  const catalog = useApi<any[]>('/api/inventory/catalog', onNotify, []);
  const machines = useApi<any[]>('/api/inventory/machines', onNotify, []);
  const [licenses, setLicenses] = useState<any[]>([]);
  const [selectedSw, setSelectedSw] = useState<any | null>(null);
  const [selectedMachine, setSelectedMachine] = useState<any | null>(null);
  useEffect(() => {
    apiFetch<any[]>('/api/licenses').then(setLicenses).catch(() => undefined);
  }, []);
  const reloadAll = () => {
    summary.reload();
    catalog.reload();
    machines.reload();
  };
  const s = summary.data;
  const prohibitedMachines = machines.data.filter((m) => m.prohibited > 0);
  const gaps = catalog.data.filter((c) => c.licenseGap > 0);

  return (
    <ModuleFrame
      sections={sections}
      title="Activos & Configuração"
      description="Software instalado em cada máquina, recolhido pelo agente PowerShell ou por importação, com classificação e reconciliação com as licenças."
      alerts={[
        ...(prohibitedMachines.length ? [{ label: `${prohibitedMachines.length} máquina(s) com software proibido`, severity: 'critical' as const }] : []),
        ...(gaps.length ? [{ label: `${gaps.length} produto(s) instalados em mais máquinas do que as licenças cobrem`, severity: 'warning' as const }] : []),
        ...(s?.machines?.stale ? [{ label: `${s.machines.stale} máquina(s) sem inventário há mais de ${s.staleDays} dias`, severity: 'warning' as const }] : []),
      ]}
      kpis={[
        { label: 'Máquinas com inventário', value: s?.machines?.reporting ?? '—', tone: 'indigo' },
        { label: 'Produtos no catálogo', value: s?.catalog?.total ?? '—' },
        { label: 'Por avaliar', value: s?.catalog?.pending ?? '—', tone: s?.catalog?.pending ? 'amber' : 'default' },
        { label: 'Instalações proibidas', value: s?.installs?.prohibited ?? '—', tone: s?.installs?.prohibited ? 'red' : 'emerald' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'history', 'settings']}
      tabLabelOverrides={{ records: 'Catálogo de software', history: 'Máquinas', settings: 'Agente & importação' }}
    >
      {tab === 'overview' && (
        <OverviewGrid>
          <ChartCard title="Software mais instalado (máquinas)" className="lg:col-span-2" empty={!s?.top?.length}>
            <BarChartBlock horizontal height={Math.max(220, (s?.top?.length || 0) * 30)} data={(s?.top || []).map((t: any) => ({ name: t.name.length > 32 ? `${t.name.slice(0, 31)}…` : t.name, value: t.value }))} bars={[{ key: 'value', label: 'Máquinas', color: '#0f172a' }]} />
          </ChartCard>
          <ChartCard title="Classificação do catálogo" empty={!catalog.data.length}>
            <DonutChartBlock data={countBy(catalog.data, 'status')} />
          </ChartCard>
          <ChartCard title="Sistemas operativos" empty={!s?.os?.length}>
            <DonutChartBlock data={s?.os || []} semantic={false} />
          </ChartCard>
        </OverviewGrid>
      )}

      {tab === 'records' && (
        <DataTable
          rows={catalog.data}
          loading={catalog.loading}
          searchPlaceholder="Pesquisar software ou fabricante"
          searchFilter={(r: any, q) => `${r.name} ${r.publisher} ${r.category}`.toLowerCase().includes(q)}
          filterOptions={{ label: 'Classificação', values: ['Por avaliar', 'Autorizado', 'Proibido'], getValue: (r: any) => r.status }}
          onRowClick={(r: any) => setSelectedSw(r)}
          emptyTitle="Ainda não há inventário"
          emptyDescription="Instale o agente nos postos ou importe um ficheiro em Agente & importação."
          columns={[
            { key: 'name', label: 'Software', render: (r: any) => <div><p className="text-xs font-semibold">{r.name}</p><p className="text-[11px] text-slate-500">{r.publisher || '—'}</p></div>, sortable: true, sortValue: (r: any) => r.name.toLowerCase() },
            { key: 'cat', label: 'Categoria', render: (r: any) => <span className="text-xs">{r.category}</span> },
            { key: 'ver', label: 'Versões', render: (r: any) => <span className="text-[11px] text-slate-600 line-clamp-1">{r.versions || '—'}</span> },
            { key: 'm', label: 'Máquinas', align: 'right', render: (r: any) => <span className="text-xs tabular-nums">{r.machines}</span>, sortable: true, sortValue: (r: any) => r.machines },
            { key: 'lic', label: 'Licença', render: (r: any) => (r.license ? <span className="text-[11px]">{r.license.code}{r.licenseGap ? <span className="text-red-700 font-semibold"> · faltam {r.licenseGap}</span> : null}</span> : <span className="text-[11px] text-slate-400">—</span>) },
            { key: 'st', label: 'Classificação', render: (r: any) => <Pill tone={statusTone(r.status)}>{r.status}</Pill> },
          ]}
        />
      )}

      {tab === 'history' && (
        <DataTable
          rows={machines.data}
          loading={machines.loading}
          searchPlaceholder="Pesquisar máquina, utilizador ou sistema"
          searchFilter={(r: any, q) => `${r.hostname} ${r.assetTag} ${r.lastLoggedUser} ${r.osName}`.toLowerCase().includes(q)}
          filterOptions={{ label: 'Inventário', values: ['Actualizado', 'Desactualizado ou nunca'], getValue: (r: any) => (r.stale ? 'Desactualizado ou nunca' : 'Actualizado') }}
          onRowClick={(r: any) => setSelectedMachine(r)}
          emptyTitle="Sem máquinas"
          columns={[
            { key: 'h', label: 'Máquina', render: (r: any) => <div><p className="text-xs font-semibold">{r.hostname || r.name}</p><p className="text-[11px] text-slate-500 font-mono">{r.assetTag}{r.lifecycleStage === 'Descoberto pelo inventário' ? ' · descoberta' : ''}</p></div>, sortable: true, sortValue: (r: any) => (r.hostname || r.name).toLowerCase() },
            { key: 'os', label: 'Sistema operativo', render: (r: any) => <span className="text-[11px]">{r.osName || '—'}</span> },
            { key: 'u', label: 'Último utilizador', render: (r: any) => <span className="text-[11px]">{r.lastLoggedUser || '—'}</span> },
            { key: 'sw', label: 'Programas', align: 'right', render: (r: any) => <span className="text-xs tabular-nums">{r.software}</span> },
            { key: 'p', label: 'Proibidos', align: 'right', render: (r: any) => (r.prohibited ? <Pill tone="red">{r.prohibited}</Pill> : <span className="text-[11px] text-slate-400">0</span>) },
            { key: 'last', label: 'Último inventário', render: (r: any) => <span className={`text-[11px] ${r.stale ? 'text-amber-800 font-semibold' : ''}`}>{r.lastInventoryAt ? formatDateTimePt(r.lastInventoryAt) : 'Nunca'}{r.inventorySource ? ` · ${r.inventorySource}` : ''}</span>, sortable: true, sortValue: (r: any) => r.lastInventoryAt || '' },
          ]}
        />
      )}

      {tab === 'settings' && <AgentAndImport user={user} onNotify={onNotify} onImported={reloadAll} />}

      {selectedSw && (
        <SoftwareDrawer
          sw={selectedSw}
          user={user}
          licenses={licenses}
          onNotify={onNotify}
          onClose={() => setSelectedSw(null)}
          onChanged={(row) => {
            setSelectedSw({ ...selectedSw, ...row });
            reloadAll();
          }}
          onOpenMachine={(m) => setSelectedMachine(m)}
        />
      )}
      {selectedMachine && (
        <SideDrawer open onClose={() => setSelectedMachine(null)} eyebrow={selectedMachine.assetTag} title={selectedMachine.hostname || selectedMachine.name} width="xl">
          <AssetSoftwarePanel assetId={selectedMachine.assetId || selectedMachine.id} onNotify={onNotify} />
          {onOpenAsset && <Btn variant="ghost" onClick={() => onOpenAsset(selectedMachine.assetId || selectedMachine.id)}>Abrir a ficha do activo</Btn>}
        </SideDrawer>
      )}
    </ModuleFrame>
  );
};

const SoftwareDrawer: React.FC<{ sw: any; user: AuthUser; licenses: any[]; onNotify: NotifyFn; onClose: () => void; onChanged: (r: any) => void; onOpenMachine: (m: any) => void }> = ({ sw, user, licenses, onNotify, onClose, onChanged, onOpenMachine }) => {
  const installs = useApi<any[]>(`/api/inventory/catalog/${sw.id}/installs`, onNotify, []);
  const [notes, setNotes] = useState(sw.notes || '');
  const canEdit = can(user, 'asset-management', 'edit');
  const patch = async (body: any, ok: string) => {
    const r = await send(onNotify, `/api/inventory/catalog/${sw.id}`, 'PATCH', body, ok);
    if (r) onChanged(r);
  };
  const active = installs.data.filter((i) => !i.removedAt);
  return (
    <SideDrawer open onClose={onClose} eyebrow={sw.publisher || 'Software'} title={sw.name} subtitle={<Pill tone={statusTone(sw.status)}>{sw.status}</Pill>} width="xl">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        <Field label="Máquinas com o software">{active.length}</Field>
        <Field label="Versões">{sw.versions}</Field>
        <Field label="Visto pela primeira vez">{formatDateTimePt(sw.firstSeenAt)}</Field>
      </div>
      {canEdit && (
        <Panel title="Classificação e licença" icon={<PackageSearch className="w-4 h-4 text-amber-600" />}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label>
              <span className={labelCls}>Classificação</span>
              <select value={sw.status} onChange={(e) => patch({ status: e.target.value }, `Classificado como ${e.target.value}`)} className={inputCls}>
                {['Por avaliar', 'Autorizado', 'Proibido'].map((x) => <option key={x}>{x}</option>)}
              </select>
            </label>
            <label>
              <span className={labelCls}>Categoria</span>
              <select value={sw.category} onChange={(e) => patch({ category: e.target.value }, 'Categoria actualizada')} className={inputCls}>
                {CATEGORIES.map((x) => <option key={x}>{x}</option>)}
              </select>
            </label>
            <label>
              <span className={labelCls}>Licença que o cobre</span>
              <select value={sw.licenseId || ''} onChange={(e) => patch({ licenseId: e.target.value ? Number(e.target.value) : null }, 'Licença associada')} className={inputCls}>
                <option value="">Não precisa / sem licença</option>
                {licenses.map((l) => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}
              </select>
            </label>
            <label className="sm:col-span-3">
              <span className={labelCls}>Notas</span>
              <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (sw.notes || '') && patch({ notes }, 'Notas guardadas')} className={inputCls} placeholder="Ex.: proibido pela política de uso aceitável, ponto 4.2" />
            </label>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">Ao classificar como proibido, as máquinas que já o têm são assinaladas, e cada nova instalação detectada abre um ticket de segurança. Com uma licença associada, as instalações reais passam a contar na conformidade dessa licença.</p>
        </Panel>
      )}
      <Panel title={`Máquinas (${active.length})`}>
        <MiniTable
          rows={installs.data}
          onRow={(i: any) => onOpenMachine(i)}
          empty="Nenhuma máquina."
          cols={[
            { label: 'Máquina', render: (i: any) => <span className="font-semibold">{i.hostname || i.assetTag}</span> },
            { label: 'Versão', render: (i: any) => i.version || '—' },
            { label: 'Utilizador', render: (i: any) => i.lastLoggedUser || '—' },
            { label: 'Estado', render: (i: any) => (i.removedAt ? <span className="text-slate-500">Desinstalado {formatDateTimePt(i.removedAt)}</span> : <span>Visto {formatDateTimePt(i.lastSeenAt)}</span>) },
          ]}
        />
      </Panel>
    </SideDrawer>
  );
};

/** Installed software of one machine; used in the asset record and in the inventory. */
export const AssetSoftwarePanel: React.FC<{ assetId: number; onNotify: NotifyFn }> = ({ assetId, onNotify }) => {
  const { data } = useApi<any>(`/api/assets/${assetId}/software`, onNotify, null);
  const [q, setQ] = useState('');
  if (!data) return <p className="text-xs text-slate-500">A carregar o software instalado…</p>;
  const m = data.machine;
  const list = data.installed.filter((r: any) => `${r.name} ${r.publisher}`.toLowerCase().includes(q.toLowerCase()));
  const prohibited = data.installed.filter((r: any) => r.status === 'Proibido');
  return (
    <Panel title={`Software instalado (${data.installed.length})`} icon={<MonitorSmartphone className="w-4 h-4 text-amber-600" />} tone={prohibited.length ? 'red' : 'default'}>
      {!m.lastInventoryAt ? (
        <p className="text-xs text-slate-500">Esta máquina ainda não enviou inventário. Instale o agente ou importe um ficheiro em Software instalado → Agente & importação.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
            <Field label="Hostname">{m.hostname}</Field>
            <Field label="Sistema operativo">{m.osName}{m.osVersion ? ` ${m.osVersion}` : ''}</Field>
            <Field label="Último utilizador">{m.lastLoggedUser}</Field>
            <Field label="Último inventário">{formatDateTimePt(m.lastInventoryAt)} · {m.inventorySource}{m.agentVersion ? ` ${m.agentVersion}` : ''}</Field>
          </div>
          {prohibited.length > 0 && <p className="mb-2 text-xs font-semibold text-red-700">Software proibido: {prohibited.map((p: any) => p.name).join(', ')}</p>}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrar programas" className={`${inputCls} mb-2`} aria-label="Filtrar programas" />
          <div className="max-h-80 overflow-y-auto">
            <MiniTable
              rows={list}
              empty="Nenhum programa corresponde ao filtro."
              cols={[
                { label: 'Programa', render: (r: any) => <span className="font-semibold">{r.name}</span> },
                { label: 'Versão', render: (r: any) => r.version || '—' },
                { label: 'Fabricante', render: (r: any) => r.publisher || '—' },
                { label: 'Instalado', render: (r: any) => r.installDate || '—' },
                { label: '', render: (r: any) => <span className="flex gap-1 justify-end">{r.licenseCode && <Pill tone="indigo">{r.licenseCode}</Pill>}<Pill tone={statusTone(r.status)}>{r.status}</Pill></span> },
              ]}
            />
          </div>
          {data.removed.length > 0 && (
            <details className="mt-3">
              <summary className="text-xs font-semibold text-slate-700 cursor-pointer">Desinstalados ({data.removed.length})</summary>
              <ul className="mt-2 space-y-1 text-[11px] text-slate-600">
                {data.removed.map((r: any) => <li key={r.id}>{r.name} {r.version} · removido em {formatDateTimePt(r.removedAt)}</li>)}
              </ul>
            </details>
          )}
        </>
      )}
    </Panel>
  );
};

const AgentAndImport: React.FC<{ user: AuthUser; onNotify: NotifyFn; onImported: () => void }> = ({ user, onNotify, onImported }) => {
  const status = useApi<any>('/api/inventory/key-status', onNotify, null);
  const [key, setKey] = useState<string | null>(null);
  const [parsed, setParsed] = useState<{ file: string; rows: InventoryRow[]; mapping: any; missing: string[] } | null>(null);
  const [importing, setImporting] = useState(false);
  const isAdmin = user.roleCode === 'super_admin' || can(user, 'asset-management', 'admin');
  const canEdit = can(user, 'asset-management', 'edit');

  const download = async () => {
    try {
      const r = await fetch('/api/inventory/agent-script', { credentials: 'same-origin' });
      if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || 'Não foi possível descarregar o agente.');
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = 'brave-inventory.ps1';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e: any) {
      onNotify('error', 'Erro ao descarregar o agente', e.message);
    }
  };

  const pick = async (f: File | undefined) => {
    if (!f) return;
    try {
      const table = /\.xlsx$/i.test(f.name) ? readXlsx(await f.arrayBuffer()) : readCsv(await f.text());
      setParsed({ file: f.name, ...mapInventoryRows(table) });
    } catch {
      onNotify('error', 'Ficheiro ilegível', 'Use CSV (separado por ; ou ,) ou Excel .xlsx com uma linha de cabeçalho.');
    }
  };
  const runImport = async () => {
    if (!parsed) return;
    setImporting(true);
    let machines = 0;
    let software = 0;
    const flagged: string[] = [];
    try {
      for (let i = 0; i < parsed.rows.length; i += 2000) {
        const r = await apiFetch<any>('/api/inventory/import', { method: 'POST', body: JSON.stringify({ rows: parsed.rows.slice(i, i + 2000) }) });
        machines += r.machines;
        software += r.software;
        r.prohibited?.forEach((p: any) => flagged.push(`${p.assetTag}: ${p.items.join(', ')}`));
      }
      onNotify('success', 'Importação concluída', `${machines} máquina(s), ${software} programa(s)${flagged.length ? ` · software proibido em ${flagged.length} máquina(s)` : ''}`);
      setParsed(null);
      onImported();
    } catch (e: any) {
      onNotify('error', 'Importação interrompida', e.message);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <Panel title="1. Chave do agente" icon={<KeyRound className="w-4 h-4 text-amber-600" />}>
        <p className="text-xs text-slate-600">
          A chave só serve para enviar inventário: não dá acesso a mais nada na plataforma. {status.data?.configured ? `Gerada em ${formatDateTimePt(status.data.rotatedAt)} por ${status.data.rotatedBy}.` : 'Ainda não foi gerada.'}
        </p>
        {isAdmin && (
          <div className="mt-2 flex items-center gap-2">
            <Btn variant={status.data?.configured ? 'ghost' : 'primary'} onClick={async () => { const r = await send<any>(onNotify, '/api/inventory/ingest-key', 'POST', {}, 'Chave gerada'); if (r) { setKey(r.key); status.reload(); } }}>
              {status.data?.configured ? 'Gerar nova chave' : 'Gerar chave'}
            </Btn>
            {status.data?.configured && <span className="text-[11px] text-slate-500">Uma chave nova invalida a anterior: os postos deixam de enviar até a receberem.</span>}
          </div>
        )}
        {key && (
          <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3">
            <p className="text-xs font-semibold text-slate-900">Copie agora: a chave não volta a ser mostrada.</p>
            <div className="mt-2 flex items-center gap-2">
              <code className="font-mono text-xs break-all select-all">{key}</code>
              <button type="button" aria-label="Copiar chave" className="p-1.5 rounded-lg border border-slate-300 bg-white" onClick={() => navigator.clipboard?.writeText(key).then(() => onNotify('success', 'Chave copiada'))}>
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </Panel>

      <Panel title="2. Agente PowerShell" icon={<Download className="w-4 h-4 text-amber-600" />} actions={<Btn onClick={download}><Download className="w-3.5 h-3.5" /> Descarregar brave-inventory.ps1</Btn>}>
        <p className="text-xs text-slate-600 mb-2">Windows 10/11 e Windows Server 2016 ou superior, PowerShell 5.1. O script já traz o endereço desta plataforma.</p>
        <ol className="text-xs text-slate-700 space-y-1.5 list-decimal pl-4">
          <li>
            <strong>Ensaio num posto</strong> (não envia nada):
            <code className="block mt-1 p-2 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">powershell.exe -ExecutionPolicy Bypass -File .\brave-inventory.ps1 -DryRun</code>
          </li>
          <li>
            <strong>Instalar num posto</strong> (como administrador):
            <code className="block mt-1 p-2 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">powershell.exe -ExecutionPolicy Bypass -File .\brave-inventory.ps1 -Install -Key A_SUA_CHAVE</code>
          </li>
          <li>
            <strong>Distribuir por GPO:</strong> copie o script para uma partilha só de leitura (por exemplo <code className="font-mono">\\dominio\NETLOGON\BRAVE\</code>) e crie um script de arranque do computador (Configuração do Computador → Políticas → Definições do Windows → Scripts → Arranque) com o comando de instalação acima. A tarefa fica agendada como SYSTEM: 10 minutos após o arranque e todos os dias às 10:00.
          </li>
          <li>Os postos aparecem em <strong>Máquinas</strong> após o primeiro envio. Registo local em <code className="font-mono">C:\ProgramData\BRAVE\inventory.log</code>.</li>
          <li>Para remover: <code className="font-mono">-Uninstall</code>.</li>
        </ol>
        <p className="mt-2 text-[11px] text-slate-500">A chave fica em C:\ProgramData\BRAVE, legível só por SYSTEM e Administradores. Na GPO, a chave fica visível a quem lê a partilha; restrinja o acesso ou rode a chave depois da instalação em massa.</p>
      </Panel>

      {canEdit && (
        <Panel title="3. Importar ficheiro (CSV ou Excel)" icon={<FileUp className="w-4 h-4 text-amber-600" />}>
          <p className="text-xs text-slate-600">
            Uma linha por programa e por máquina. Colunas reconhecidas: <strong>Hostname</strong> e <strong>Software</strong> (obrigatórias), Número de série, Versão, Fabricante, Data de instalação, Sistema operativo. A importação acrescenta e actualiza; não apaga o que já existe.
          </p>
          <input type="file" accept=".csv,.txt,.xlsx" onChange={(e) => pick(e.target.files?.[0])} className="mt-2 text-xs" aria-label="Ficheiro de inventário" />
          {parsed && (
            <div className="mt-3 rounded-xl border border-slate-200 p-3 text-xs space-y-2">
              <p className="font-semibold">{parsed.file}</p>
              {parsed.missing.length ? (
                <p className="text-red-700">Faltam as colunas: {parsed.missing.join(' e ')}.</p>
              ) : (
                <>
                  <p>
                    {parsed.rows.length} linhas · {new Set(parsed.rows.map((r) => r.hostname.toUpperCase())).size} máquinas. Colunas usadas:{' '}
                    {Object.entries(parsed.mapping).map(([k, v]) => `${v} → ${k}`).join(', ')}
                  </p>
                  <Btn onClick={runImport} disabled={importing || !parsed.rows.length}>{importing ? 'A importar…' : 'Importar'}</Btn>
                </>
              )}
            </div>
          )}
        </Panel>
      )}
    </div>
  );
};
