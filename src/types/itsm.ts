/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
export type ModuleId =
  | 'support-portal'
  | 'hub'
  | 'executive-dashboard'
  | 'service-desk'
  | 'incident-management'
  | 'problem-management'
  | 'change-management'
  | 'service-requests'
  | 'sla-management'
  | 'asset-management'
  | 'cmdb'
  | 'knowledge-base'
  | 'service-catalog'
  | 'user-access'
  | 'it-operations'
  | 'contracts-vendors'
  | 'it-financial'
  | 'risk-compliance'
  | 'projects-tasks'
  | 'training'
  | 'reports-bi'
  | 'system-admin'
  | 'integrations-comm'
  | 'ai-assistant';

export type ModuleCategory =
  | 'Todos'
  | 'Operação ITSM'
  | 'Serviços & Activos'
  | 'Infra & Fornecedores'
  | 'Governação & BI'
  | 'Administração';

export interface ModuleDefinition {
  id: Exclude<ModuleId, 'hub' | 'executive-dashboard' | 'ai-assistant'>;
  title: string;
  shortTitle: string;
  description: string;
  category: Exclude<ModuleCategory, 'Todos'>;
  iconName: string;
  /** Permission area shown inside another module (kept for RBAC, hidden from navigation). */
  mergedInto?: ModuleId;
}

export interface AuthUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  jobTitle: string;
  avatarUrl: string;
  status: string;
  mfaEnabled: boolean;
  mustChangePassword?: boolean;
  privileged?: boolean;
  mfaSetupRequired?: boolean;
  roleId: number;
  roleCode: string;
  roleName: string;
  dataScope: string;
  permissions: Record<string, string[]>;
  departmentId: number | null;
  departmentName: string;
  teamId: number | null;
  teamName: string;
  notificationPrefs: {
    inApp: boolean;
    email: boolean;
    teams: boolean;
    slaAlerts: boolean;
    approvals: boolean;
  };
}

export interface LookupsData {
  departments: Array<{ id: number; code: string; name: string; branch: string; unit: string; costCenter: string; managerName: string }>;
  teams: Array<{ id: number; name: string; departmentId: number | null; supportLevel: string; leadName: string; queueName: string }>;
  users: Array<{ id: number; fullName: string; email: string; departmentId: number | null; teamId: number | null; roleId: number; status: string }>;
  services: Array<{ id: number; code: string; name: string; category: string; criticality: string; approvalRequired: boolean; slaPolicyId: number | null }>;
  assets: Array<{ id: number; assetTag: string; name: string; status: string }>;
  slaPolicies: Array<{ id: number; name: string; priority: string; firstResponseMinutes: number; resolutionMinutes: number }>;
  roles: Array<{ id: number; code: string; name: string; description: string; dataScope: string; permissionsJson: Record<string, string[]> }>;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  description?: string;
}

export const MODULES_CATALOG: ModuleDefinition[] = [
  {
    id: 'support-portal',
    title: 'Portal de Suporte',
    shortTitle: 'Portal de Suporte',
    description: 'Peça ajuda à equipa de TI, acompanhe os seus pedidos etapa a etapa e confirme a resolução.',
    category: 'Operação ITSM',
    iconName: 'LifeBuoy',
  },
  {
    id: 'service-desk',
    title: 'Service Desk / Central de Atendimento',
    shortTitle: 'Service Desk',
    description: 'Centralização de tickets, triagem automática, matriz de prioridade e atendimento N1/N2/N3.',
    category: 'Operação ITSM',
    iconName: 'Headset',
  },
  {
    id: 'incident-management',
    title: 'Incident Management',
    shortTitle: 'Gestão de Incidentes',
    description: 'Gestão completa de incidentes de TI e Sala de Coordenação para Major Incidents.',
    category: 'Operação ITSM',
    iconName: 'Flame',
  },
  {
    id: 'problem-management',
    title: 'Problem Management',
    shortTitle: 'Gestão de Problemas',
    description: 'Análise de causa-raiz (5 Porquês e Ishikawa), erros conhecidos e soluções de contorno.',
    category: 'Operação ITSM',
    iconName: 'SearchCheck',
  },
  {
    id: 'change-management',
    title: 'Change Management',
    shortTitle: 'Gestão de Mudanças',
    description: 'Pedidos RFC, avaliação de risco, aprovações CAB, janelas de manutenção e conflitos.',
    category: 'Operação ITSM',
    iconName: 'GitPullRequest',
  },
  {
    id: 'service-requests',
    title: 'Service Request Management',
    shortTitle: 'Pedidos de Serviço',
    description: 'Catálogo de pedidos, formulários dinâmicos, fluxos de aprovação e execução.',
    category: 'Operação ITSM',
    iconName: 'ClipboardCheck',
  },
  {
    id: 'sla-management',
    title: 'SLA & Performance Management',
    shortTitle: 'Gestão de SLA',
    description: 'Acordos de nível de serviço, calendários úteis, alertas preventivos e cumprimento.',
    category: 'Serviços & Activos',
    iconName: 'Timer',
  },
  {
    id: 'asset-management',
    title: 'Activos & Configuração (CMDB)',
    shortTitle: 'Activos & CMDB',
    description: 'Inventário patrimonial, garantias e ciclo de vida, com a base de configuração (CIs), dependências e análise de impacto.',
    category: 'Serviços & Activos',
    iconName: 'Laptop',
  },
  {
    id: 'cmdb',
    title: 'CMDB / Configuration Management',
    shortTitle: 'CMDB & Dependências',
    description: 'Base de configuração, CIs críticos, mapa de dependências e análise de impacto.',
    category: 'Serviços & Activos',
    iconName: 'Network',
    mergedInto: 'asset-management',
  },
  {
    id: 'knowledge-base',
    title: 'Knowledge Base',
    shortTitle: 'Base de Conhecimento',
    description: 'Artigos técnicos, procedimentos operacionais, versionamento e sugestão inteligente.',
    category: 'Serviços & Activos',
    iconName: 'BookOpen',
  },
  {
    id: 'service-catalog',
    title: 'Service Catalog',
    shortTitle: 'Catálogo de Serviços',
    description: 'Portfólio oficial de serviços de TI por categoria, criticidade, SLA e dependências.',
    category: 'Serviços & Activos',
    iconName: 'Layers',
  },
  {
    id: 'user-access',
    title: 'User & Access Management',
    shortTitle: 'Utilizadores & Acessos',
    description: 'Directório de colaboradores, equipas, controlo RBAC, MFA e aprovações de acesso.',
    category: 'Infra & Fornecedores',
    iconName: 'UserCheck',
  },
  {
    id: 'it-operations',
    title: 'IT Operations Management',
    shortTitle: 'Operações de TI',
    description: 'Monitorização de infra-estrutura, disponibilidade, capacidade e janelas de manutenção.',
    category: 'Infra & Fornecedores',
    iconName: 'Activity',
  },
  {
    id: 'contracts-vendors',
    title: 'Contract & Vendor Management',
    shortTitle: 'Contratos & Fornecedores',
    description: 'Gestão de fornecedores tecnológicos, contratos, renovações e alertas de vencimento.',
    category: 'Infra & Fornecedores',
    iconName: 'FileSignature',
  },
  {
    id: 'it-financial',
    title: 'IT Financial Management',
    shortTitle: 'Gestão Financeira TI',
    description: 'Orçamento CAPEX/OPEX, custos por serviço/departamento, desvios e ROI em AOA/USD/EUR.',
    category: 'Governação & BI',
    iconName: 'Wallet',
  },
  {
    id: 'risk-compliance',
    title: 'IT Risk & Compliance',
    shortTitle: 'Risco & Conformidade',
    description: 'Matriz de risco 5×5, controlos e políticas, memorandos, normas e procedimentos com aprovação e confirmação de leitura.',
    category: 'Governação & BI',
    iconName: 'ShieldAlert',
  },
  {
    id: 'projects-tasks',
    title: 'Project & Task Management',
    shortTitle: 'Projectos & Tarefas',
    description: 'Portfólio de projectos de TI, marcos, quadro Kanban, cronograma Gantt e entregas.',
    category: 'Governação & BI',
    iconName: 'FolderKanban',
  },
  {
    id: 'training',
    title: 'Controlo de Formação',
    shortTitle: 'Formação',
    description: 'Plano de formação da área de TI: acções, fornecedores, participantes, horas, custos e certificações.',
    category: 'Governação & BI',
    iconName: 'GraduationCap',
  },
  {
    id: 'reports-bi',
    title: 'Reports & Business Intelligence',
    shortTitle: 'Relatórios & BI',
    description: 'Dashboards interactivos, métricas de desempenho, tendências e exportação documental.',
    category: 'Governação & BI',
    iconName: 'BarChart3',
  },
  {
    id: 'system-admin',
    title: 'System Administration & Configuration',
    shortTitle: 'Administração do Sistema',
    description: 'Parametrização geral, estrutura orgânica, motor de workflows e trilha de auditoria.',
    category: 'Administração',
    iconName: 'Settings2',
  },
  {
    id: 'integrations-comm',
    title: 'Integrações & Comunicação',
    shortTitle: 'Integrações',
    description: 'Ponto único de integrações: Service Desks externos, email de entrada e saída e integrações API / AD.',
    category: 'Administração',
    iconName: 'Webhook',
  },
];
