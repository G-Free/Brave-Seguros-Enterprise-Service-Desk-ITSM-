export type ModuleId =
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
  number: string;
  title: string;
  shortTitle: string;
  description: string;
  category: Exclude<ModuleCategory, 'Todos'>;
  iconName: string;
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
    id: 'service-desk',
    number: '01',
    title: 'Service Desk / Central de Atendimento',
    shortTitle: 'Service Desk',
    description: 'Centralização de tickets, triagem automática, matriz de prioridade e atendimento N1/N2/N3.',
    category: 'Operação ITSM',
    iconName: 'Headset',
  },
  {
    id: 'incident-management',
    number: '02',
    title: 'Incident Management',
    shortTitle: 'Gestão de Incidentes',
    description: 'Gestão completa de incidentes de TI e Sala de Coordenação para Major Incidents.',
    category: 'Operação ITSM',
    iconName: 'Flame',
  },
  {
    id: 'problem-management',
    number: '03',
    title: 'Problem Management',
    shortTitle: 'Gestão de Problemas',
    description: 'Análise de causa-raiz (5 Porquês e Ishikawa), erros conhecidos e soluções de contorno.',
    category: 'Operação ITSM',
    iconName: 'SearchCheck',
  },
  {
    id: 'change-management',
    number: '04',
    title: 'Change Management',
    shortTitle: 'Gestão de Mudanças',
    description: 'Pedidos RFC, avaliação de risco, aprovações CAB, janelas de manutenção e conflitos.',
    category: 'Operação ITSM',
    iconName: 'GitPullRequest',
  },
  {
    id: 'service-requests',
    number: '05',
    title: 'Service Request Management',
    shortTitle: 'Pedidos de Serviço',
    description: 'Catálogo de pedidos, formulários dinâmicos, fluxos de aprovação e execução.',
    category: 'Operação ITSM',
    iconName: 'ClipboardCheck',
  },
  {
    id: 'sla-management',
    number: '06',
    title: 'SLA & Performance Management',
    shortTitle: 'Gestão de SLA',
    description: 'Acordos de nível de serviço, calendários úteis, alertas preventivos e cumprimento.',
    category: 'Serviços & Activos',
    iconName: 'Timer',
  },
  {
    id: 'asset-management',
    number: '07',
    title: 'Asset Management',
    shortTitle: 'Gestão de Activos',
    description: 'Inventário patrimonial de hardware/software, garantias, ciclo de vida e QR Code.',
    category: 'Serviços & Activos',
    iconName: 'Laptop',
  },
  {
    id: 'cmdb',
    number: '08',
    title: 'CMDB / Configuration Management',
    shortTitle: 'CMDB & Dependências',
    description: 'Base de configuração, CIs críticos, mapa de dependências e análise de impacto.',
    category: 'Serviços & Activos',
    iconName: 'Network',
  },
  {
    id: 'knowledge-base',
    number: '09',
    title: 'Knowledge Base',
    shortTitle: 'Base de Conhecimento',
    description: 'Artigos técnicos, procedimentos operacionais, versionamento e sugestão inteligente.',
    category: 'Serviços & Activos',
    iconName: 'BookOpen',
  },
  {
    id: 'service-catalog',
    number: '10',
    title: 'Service Catalog',
    shortTitle: 'Catálogo de Serviços',
    description: 'Portfólio oficial de serviços de TI por categoria, criticidade, SLA e dependências.',
    category: 'Serviços & Activos',
    iconName: 'Layers',
  },
  {
    id: 'user-access',
    number: '11',
    title: 'User & Access Management',
    shortTitle: 'Utilizadores & Acessos',
    description: 'Directório de colaboradores, equipas, controlo RBAC, MFA e aprovações de acesso.',
    category: 'Infra & Fornecedores',
    iconName: 'UserCheck',
  },
  {
    id: 'it-operations',
    number: '12',
    title: 'IT Operations Management',
    shortTitle: 'Operações de TI',
    description: 'Monitorização de infra-estrutura, disponibilidade, capacidade e janelas de manutenção.',
    category: 'Infra & Fornecedores',
    iconName: 'Activity',
  },
  {
    id: 'contracts-vendors',
    number: '13',
    title: 'Contract & Vendor Management',
    shortTitle: 'Contratos & Fornecedores',
    description: 'Gestão de fornecedores tecnológicos, contratos, renovações e alertas de vencimento.',
    category: 'Infra & Fornecedores',
    iconName: 'FileSignature',
  },
  {
    id: 'it-financial',
    number: '14',
    title: 'IT Financial Management',
    shortTitle: 'Gestão Financeira TI',
    description: 'Orçamento CAPEX/OPEX, custos por serviço/departamento, desvios e ROI em AOA/USD/EUR.',
    category: 'Governação & BI',
    iconName: 'Wallet',
  },
  {
    id: 'risk-compliance',
    number: '15',
    title: 'IT Risk & Compliance',
    shortTitle: 'Risco & Conformidade',
    description: 'Matriz de risco 5×5, controlos internos, evidências e auditorias COBIT / ISO 27001 / 20000.',
    category: 'Governação & BI',
    iconName: 'ShieldAlert',
  },
  {
    id: 'projects-tasks',
    number: '16',
    title: 'Project & Task Management',
    shortTitle: 'Projectos & Tarefas',
    description: 'Portfólio de projectos de TI, marcos, quadro Kanban, cronograma Gantt e entregas.',
    category: 'Governação & BI',
    iconName: 'FolderKanban',
  },
  {
    id: 'reports-bi',
    number: '17',
    title: 'Reports & Business Intelligence',
    shortTitle: 'Relatórios & BI',
    description: 'Dashboards interactivos, métricas de desempenho, tendências e exportação documental.',
    category: 'Governação & BI',
    iconName: 'BarChart3',
  },
  {
    id: 'system-admin',
    number: '18',
    title: 'System Administration & Configuration',
    shortTitle: 'Administração do Sistema',
    description: 'Parametrização geral, matriz RBAC, motor de workflows, integrações e auditoria.',
    category: 'Administração',
    iconName: 'Settings2',
  },
  {
    id: 'integrations-comm',
    number: '19',
    title: 'Comunicação Service Desk & Email',
    shortTitle: 'Integração & Email',
    description: 'Configuração de integração bidireccional com outros Service Desks (receber/enviar pedidos) e gateway de Email.',
    category: 'Administração',
    iconName: 'Webhook',
  },
];
