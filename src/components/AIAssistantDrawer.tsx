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
  ArrowUpRight,
  BookOpen,
  Bot,
  ChevronRight,
  MessageSquare,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { AuthUser, MODULES_CATALOG, ModuleId } from '../types/itsm';

interface ChatItem {
  role: 'user' | 'model';
  text: string;
}

interface ManualChapter {
  id: string;
  badge: string;
  title: string;
  summary: string;
  steps: string[];
  rules: string;
  targetModule?: ModuleId;
}

const MANUAL_SECTIONS: ManualChapter[] = [
  {
    id: 'gov-itil',
    badge: 'Capítulo 01 · Governação',
    title: 'Arquitectura ITIL 4, RBAC e Âmbito de Dados',
    summary:
      'A plataforma BRAVE Enterprise Service Desk (ITSM) centraliza operações de TI segundo ITIL 4, COBIT e ISO/IEC 20000 com segregação rigorosa de acessos.',
    steps: [
      'Acesso por perfil RBAC: o sistema aplica controlo de permissões no servidor e no cliente (Super Administrador tem acesso integral aos 18 módulos).',
      'Âmbitos de dados: "all" (toda a organização), "department" (direcção do utilizador) e "own" (apenas tickets/pedidos próprios).',
      'Trilha de auditoria imutável: todas as criações, aprovações CAB, alterações de estado e exportações são registadas em Administração do Sistema.',
    ],
    rules:
      'A IA apenas consulta registos autorizados ao perfil activo e nunca executa alterações sem confirmação humana explícita.',
  },
  {
    id: 'sla-matrix',
    badge: 'Capítulo 02 · SLA & Prioridade',
    title: 'Matriz de Prioridade (Impacto × Urgência) e SLAs',
    summary:
      'A prioridade e os prazos contratuais de resposta/resolução são calculados automaticamente pelo motor de negócio ao abrir ou actualizar um ticket.',
    steps: [
      'Impacto Alto + Urgência Alta → Prioridade Crítica (ex.: indisponibilidade do Core Bancário/Seguros).',
      'Impacto Alto + Urgência Média ou Impacto Médio + Urgência Alta → Prioridade Alta.',
      'Impacto Baixo + Urgência Baixa → Prioridade Baixa; restantes combinações → Prioridade Média.',
      'Os prazos de Primeira Resposta e Resolução são associados à política de SLA activa e monitorizados em Gestão de SLA.',
    ],
    rules:
      'Tickets em estado "Pendente" podem pausar a contagem de SLA conforme política operacional configurada.',
    targetModule: 'sla-management',
  },
  ...MODULES_CATALOG.filter((mod) => !mod.mergedInto).map((mod) => ({
    id: mod.id,
    badge: mod.category,
    title: mod.title,
    summary: mod.description,
    steps: getModuleManualSteps(mod.id),
    rules: getModuleManualRules(mod.id),
    targetModule: mod.id as ModuleId,
  })),
];

function getModuleManualSteps(id: string): string[] {
  switch (id) {
    case 'service-desk':
      return [
        'Abra um novo registo na aba "Novo Registo" indicando título, serviço afectado, impacto e urgência.',
        'Use o botão "Triagem Assistida por IA" para sugerir categoria, prioridade e artigos relacionados da Base de Conhecimento.',
        'Clique em qualquer ticket para abrir o Dossiê 360° com comentários públicos/internos, histórico e eventos SLA.',
      ];
    case 'incident-management':
      return [
        'Registe incidentes críticos e active a marcação "Major Incident" quando existir impacto transversal ao negócio.',
        'Coordene equipas N2/N3 na Sala de Coordenação (War Room), actualizando a linha temporal e o plano de recuperação.',
      ];
    case 'problem-management':
      return [
        'Investigue incidentes recorrentes criando um Problema e documente a análise 5 Porquês e o diagrama de Ishikawa.',
        'Utilize "Gerar Análise RCA com IA" para estruturar causa-raiz e solução de contorno (Error Conhecido).',
      ];
    case 'change-management':
      return [
        'Submeta Pedidos de Mudança (RFC) com tipo (Normal, Padrão ou Emergência), nível de risco e plano de reversão.',
        'Encaminhe para avaliação técnica e de negócio do comité CAB antes de agendar a janela de manutenção.',
      ];
    case 'service-requests':
      return [
        'Submeta pedidos padronizados de acesso, equipamento ou software associados ao Catálogo de Serviços.',
        'Acompanhe a aprovação da chefia/TI e a execução técnica até à entrega confirmada.',
      ];
    case 'asset-management':
      return [
        'Registe hardware e software com número de série, IP, MAC, garantia e valor patrimonial.',
        'Abra a ficha de qualquer activo para gerar e imprimir a etiqueta de Código QR e registar manutenções.',
      ];
    case 'cmdb':
      return [
        'Consulte o Mapa Interactivo de Dependências para identificar quais os serviços críticos afectados por um servidor ou base de dados.',
        'Registe novos Configuration Items (CI) e relacione dependências antes de aprovar mudanças CAB.',
      ];
    case 'contracts-vendors':
      return [
        'Mantenha o directório de fornecedores tecnológicos e respectivos contratos SLA em AOA/USD/EUR.',
        'Monitorize alertas automáticos de renovação para contratos com estado "A Vencer".',
      ];
    case 'risk-compliance':
      return [
        'Avalie riscos tecnológicos na Matriz 5×5 (Probabilidade × Impacto) com pontuação automática de exposição.',
        'Associe controlos internos, evidências e planos de mitigação alinhados a COBIT, ISO 27001 e ISO 20000.',
      ];
    case 'projects-tasks':
      return [
        'Alterne entre o quadro Kanban e o cronograma Gantt para gerir entregas e marcos de projectos de TI.',
        'Actualize o estado das tarefas directamente nos cartões Kanban.',
      ];
    case 'reports-bi':
      return [
        'Filtre indicadores por departamento e prioridade e alterne para o Dashboard Executivo quando necessário.',
        'Exporte relatórios oficiais em PDF (com SHA-256 e Código QR), Excel (.xlsx) ou CSV.',
      ];
    case 'system-admin':
      return [
        'Configure parâmetros institucionais, unidades orgânicas, matriz de perfis RBAC e integrações.',
        'Crie regras automáticas SE → ENTÃO no motor de workflows e exporte cópias de segurança/auditoria.',
      ];
    case 'integrations-comm':
      return [
        'Configure o URL de saída, autenticação e chave de entrada Webhook para trocar pedidos completos com outros Service Desks.',
        'Active o envio SMTP e a recepção por Email (Email-to-Request) para converter emails recebidos automaticamente em Pedidos de Serviço.',
        'Utilize os painéis de teste integrados e consulte o Histórico de Comunicações auditado.',
      ];
    default:
      return [
        'Consulte os KPIs de resumo no topo do módulo e utilize a pesquisa e filtros na tabela principal.',
        'Clique em "Novo Registo" para criar entradas persistidas no PostgreSQL ou utilize "Exportar" para gerar documento oficial.',
      ];
  }
}

function getModuleManualRules(id: string): string {
  switch (id) {
    case 'change-management':
      return 'Mudanças de risco Alto/Crítico disparam automaticamente alertas de aprovação CAB via motor de workflows.';
    case 'service-desk':
      return 'Tickets críticos em aberto geram notificações imediatas para a gestão de Service Desk.';
    case 'it-financial':
      return 'Os valores podem ser convertidos dinamicamente entre AOA, USD e EUR com base nas taxas operacionais.';
    default:
      return 'Todas as operações respeitam o perfil RBAC activo e são registadas na trilha de auditoria.';
  }
}

export const AIAssistantDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  user: AuthUser;
  onNavigate: (mod: ModuleId) => void;
}> = ({ open, onClose, user, onNavigate }) => {
  const [activeTab, setActiveTab] = useState<'chat' | 'manual'>('chat');
  const [messages, setMessages] = useState<ChatItem[]>([
    {
      role: 'model',
      text: `Olá ${user.fullName}. Sou o Assistente Inteligente do BRAVE Enterprise Service Desk (ITSM). Posso analisar tendências, resumir incidentes visíveis ao seu perfil (${user.roleName}), explicar processos do Manual da Plataforma e apoiar análises de causa-raiz. Nota: nunca executo alterações nem aprovações sem confirmação humana explícita.`,
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [briefLoading, setBriefLoading] = useState(false);

  const [manualSearch, setManualSearch] = useState('');
  const [selectedChapterId, setSelectedChapterId] = useState<string>(MANUAL_SECTIONS[0].id);

  if (!open) return null;

  const sendMessage = async (textToSend?: string) => {
    const q = (textToSend ?? input).trim();
    if (!q || loading) return;
    if (!textToSend) setInput('');
    const nextHistory = [...messages, { role: 'user' as const, text: q }];
    setMessages(nextHistory);
    setLoading(true);
    try {
      const res = await apiFetch<{ reply: string }>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({ message: q, history: messages }),
      });
      setMessages([...nextHistory, { role: 'model', text: res.reply }]);
    } catch (err: any) {
      setMessages([
        ...nextHistory,
        {
          role: 'model',
          text: `Não foi possível processar o pedido: ${err?.message || 'Erro de comunicação com o modelo IA.'}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const generateExecBrief = async () => {
    setBriefLoading(true);
    try {
      const res = await apiFetch<{ brief: string }>('/api/ai/executive-brief', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setMessages((prev) => [
        ...prev,
        { role: 'user', text: 'Gerar resumo executivo operacional com base nos meus dados autorizados.' },
        { role: 'model', text: res.brief },
      ]);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        { role: 'model', text: `Erro ao gerar resumo executivo: ${err.message}` },
      ]);
    } finally {
      setBriefLoading(false);
    }
  };

  const filteredChapters = MANUAL_SECTIONS.filter((ch) => {
    if (!manualSearch.trim()) return true;
    const q = manualSearch.toLowerCase();
    return (
      ch.title.toLowerCase().includes(q) ||
      ch.badge.toLowerCase().includes(q) ||
      ch.summary.toLowerCase().includes(q) ||
      ch.steps.some((s) => s.toLowerCase().includes(q))
    );
  });

  const activeChapter =
    filteredChapters.find((c) => c.id === selectedChapterId) ||
    filteredChapters[0] ||
    MANUAL_SECTIONS[0];

  const askAiAboutChapter = (chapter: ManualChapter) => {
    setActiveTab('chat');
    sendMessage(
      `Explica-me como operar "${chapter.title}" (${chapter.badge}) segundo as boas práticas ITIL 4 na BRAVE.`
    );
  };

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-2xl bg-white border-l border-slate-200 shadow-2xl flex flex-col no-print">
      {/* Header */}
      <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
            {activeTab === 'chat' ? <Bot className="w-4 h-4" /> : <BookOpen className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold truncate">
              Assistente IA & Manual da Plataforma
            </h3>
            <p className="text-[11px] text-amber-300 truncate">
              Âmbito RBAC: {user.roleName} ({user.dataScope})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg bg-slate-800 p-0.5 border border-slate-700">
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'chat'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chat IA</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('manual')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'manual'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Manual</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white"
            aria-label="Fechar painel"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {activeTab === 'chat' ? (
        <>
          {/* Governance Notice */}
          <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 flex items-start gap-2 text-[11px] text-amber-900">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <span>
              Controlo humano obrigatório: a IA apenas consulta dados autorizados e não encerra
              tickets, não aprova RFCs nem altera permissões.
            </span>
          </div>

          {/* Quick Prompts */}
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={generateExecBrief}
              disabled={briefLoading}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 text-white text-[11px] font-semibold hover:bg-slate-800 disabled:opacity-50"
            >
              <Sparkles className="w-3 h-3 text-amber-400" />
              <span>{briefLoading ? 'A gerar...' : 'Resumo Executivo'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                sendMessage('Quais são os incidentes recorrentes ou críticos visíveis neste momento?')
              }
              className="px-2.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              Tendências & Recorrências
            </button>
            <button
              type="button"
              onClick={() =>
                sendMessage('Como configurar MFA e recuperar acesso segundo a Base de Conhecimento?')
              }
              className="px-2.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              Guia MFA (KB)
            </button>
          </div>

          {/* Chat Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-800 shadow-2xs'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            ))}
            {loading && (
              <div className="text-xs text-slate-500 italic px-1">
                A analisar dados autorizados...
              </div>
            )}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="p-3.5 border-t border-slate-200 bg-white flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Coloque uma questão operacional, peça apoio ITIL ou consulte procedimentos..."
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-slate-900 focus:outline-none text-xs"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white disabled:opacity-40"
              aria-label="Enviar mensagem"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </>
      ) : (
        /* Interactive Manual Format */
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
          {/* Chapter Index */}
          <div className="sm:w-64 border-b sm:border-b-0 sm:border-r border-slate-200 bg-slate-50 flex flex-col min-h-0">
            <div className="p-3 border-b border-slate-200">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={manualSearch}
                  onChange={(e) => setManualSearch(e.target.value)}
                  placeholder="Pesquisar no manual..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1 max-h-48 sm:max-h-none">
              {filteredChapters.map((ch) => {
                const selected = ch.id === activeChapter.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setSelectedChapterId(ch.id)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors flex items-center justify-between gap-2 ${
                      selected
                        ? 'bg-slate-900 text-white font-semibold'
                        : 'text-slate-700 hover:bg-slate-200/70'
                    }`}
                  >
                    <div className="min-w-0">
                      <p
                        className={`text-[10px] font-mono truncate ${
                          selected ? 'text-amber-400' : 'text-slate-500'
                        }`}
                      >
                        {ch.badge}
                      </p>
                      <p className="truncate">{ch.title}</p>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Chapter Content */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 bg-white">
            <div>
              <p className="text-xs font-mono font-semibold text-amber-700">
                {activeChapter.badge}
              </p>
              <h4 className="text-lg font-extrabold text-slate-900 mt-1">
                {activeChapter.title}
              </h4>
              <p className="text-xs text-slate-600 leading-relaxed mt-2">
                {activeChapter.summary}
              </p>
            </div>

            <div className="space-y-2.5">
              <h5 className="text-xs font-bold text-slate-900">
                Procedimento Operacional Passo-a-Passo
              </h5>
              <ol className="space-y-2">
                {activeChapter.steps.map((step, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800"
                  >
                    <span className="w-5 h-5 rounded-md bg-slate-900 text-amber-400 font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
                      {i + 1}
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
              <p className="font-bold text-amber-900 mb-1">Regra de Negócio & Controlo</p>
              <p className="leading-relaxed">{activeChapter.rules}</p>
            </div>

            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => askAiAboutChapter(activeChapter)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Perguntar à IA sobre este capítulo</span>
              </button>
              {activeChapter.targetModule && (
                <button
                  type="button"
                  onClick={() => {
                    onNavigate(activeChapter.targetModule!);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
                >
                  <span>Abrir Módulo</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
