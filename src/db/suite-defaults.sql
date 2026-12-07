-- BRAVE Enterprise Service Desk (ITSM)
-- Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
-- Default configuration for the ITSM suite (idempotent: each block runs only when its table is empty).

-- Event rules (monitoring alerts → incidents)
INSERT INTO event_rules (name, sort_order, match_source, match_severity, match_text, action, category)
SELECT * FROM (VALUES
  ('Alertas de manutenção programada', 5, '', '', 'manutenção programada', 'Ignorar', 'Infra-estrutura'),
  ('Críticos e maiores abrem incidente', 10, '', 'Crítico,Maior', '', 'Criar incidente', 'Infra-estrutura'),
  ('Bases de dados (menor) abre ticket', 20, '', 'Menor', 'database', 'Criar ticket', 'Bases de dados'),
  ('Avisos e informação só registam', 90, '', 'Aviso,Informação', '', 'Apenas registar', 'Infra-estrutura')
) AS v(name, sort_order, match_source, match_severity, match_text, action, category)
WHERE NOT EXISTS (SELECT 1 FROM event_rules);

-- Fulfilment tasks and estimated cost for catalogue items that need several teams
UPDATE service_catalog SET fulfillment_tasks_json = '["Aprovar perfil de acesso com a chefia","Criar conta e grupos no AD","Activar MFA e entregar credenciais"]'::jsonb
WHERE code = 'SRV-IAM-04' AND fulfillment_tasks_json = '[]'::jsonb;
UPDATE service_catalog SET fulfillment_tasks_json = '["Validar stock ou encomendar equipamento","Preparar imagem e instalar software","Entregar ao colaborador e registar o activo"]'::jsonb,
  estimated_cost = COALESCE(estimated_cost, 650000)
WHERE code = 'SRV-HW-07' AND fulfillment_tasks_json = '[]'::jsonb;

-- Control library linked to the existing risks
INSERT INTO controls (code, name, description, framework, domain, control_type, nature, frequency, owner_name, design_effectiveness, next_test_due)
SELECT * FROM (VALUES
  ('CTL-001', 'MFA obrigatório para contas privilegiadas', 'Todas as contas com privilégios administrativos exigem segundo factor no acesso.', 'ISO 27001 A.8.5', 'Controlo de acessos', 'Preventivo', 'Automático', 'Trimestral', 'Segurança da Informação', 'Eficaz', to_char(now() + interval '30 days', 'YYYY-MM-DD')),
  ('CTL-002', 'Revisão trimestral de acessos', 'Os responsáveis revêem e confirmam os acessos das suas equipas.', 'ISO 27001 A.5.18', 'Controlo de acessos', 'Detectivo', 'Manual', 'Trimestral', 'Gestão de Identidades', 'Parcialmente eficaz', to_char(now() + interval '10 days', 'YYYY-MM-DD')),
  ('CTL-003', 'Failover automático dos links regionais', 'Comutação automática para o link secundário em caso de falha.', 'COBIT DSS04', 'Continuidade', 'Correctivo', 'Automático', 'Semestral', 'Infra-estrutura & Redes', 'Parcialmente eficaz', to_char(now() + interval '45 days', 'YYYY-MM-DD')),
  ('CTL-004', 'Alerta de renovação de contratos a 90 dias', 'O sistema avisa a gestão de fornecedores antes do fim da vigência.', 'COBIT APO10', 'Gestão de fornecedores', 'Preventivo', 'Automático', 'Anual', 'Gestão de Contratos', 'Eficaz', to_char(now() + interval '120 days', 'YYYY-MM-DD'))
) AS v(code, name, description, framework, domain, control_type, nature, frequency, owner_name, design_effectiveness, next_test_due)
WHERE NOT EXISTS (SELECT 1 FROM controls);
INSERT INTO risk_controls (risk_id, control_id)
SELECT r.id, c.id FROM (VALUES ('RSK-TI-002', 'CTL-001'), ('RSK-TI-002', 'CTL-002'), ('RSK-TI-001', 'CTL-003'), ('RSK-TI-003', 'CTL-004')) AS m(risk, ctl)
JOIN risks r ON r.risk_code = m.risk JOIN controls c ON c.code = m.ctl
WHERE NOT EXISTS (SELECT 1 FROM risk_controls);

-- Regulatory and contractual obligations
INSERT INTO compliance_obligations (code, title, source, regulator, reference, description, owner_name, frequency, next_due_date)
SELECT * FROM (VALUES
  ('OBR-001', 'Reporte anual de segurança de sistemas de informação', 'Regulador', 'ARSEG', 'Norma regulamentar de sistemas de informação', 'Relatório anual sobre a segurança e continuidade dos sistemas de informação.', 'Risk & Compliance', 'Anual', to_char(date_trunc('year', now()) + interval '1 year 2 months', 'YYYY-MM-DD')),
  ('OBR-002', 'Teste ao plano de continuidade de negócio', 'Norma interna', '', 'Política de Continuidade de Negócio', 'Exercício de recuperação dos sistemas críticos com relatório de lições aprendidas.', 'Infra-estrutura & Redes', 'Semestral', to_char(now() + interval '20 days', 'YYYY-MM-DD')),
  ('OBR-003', 'Notificação de violação de dados pessoais', 'Lei', 'APD', 'Lei n.º 22/11 — Protecção de Dados Pessoais', 'Procedimento de notificação à APD em caso de violação de dados pessoais.', 'Encarregado de Protecção de Dados', 'Anual', to_char(now() + interval '200 days', 'YYYY-MM-DD'))
) AS v(code, title, source, regulator, reference, description, owner_name, frequency, next_due_date)
WHERE NOT EXISTS (SELECT 1 FROM compliance_obligations);

-- Software licences
INSERT INTO software_licenses (code, name, publisher, vendor_id, license_type, quantity, unit_cost, annual_cost, start_date, end_date, renewal_alert_days, usage_rights, service_id)
SELECT * FROM (VALUES
  ('LIC-2026-0001', 'Microsoft 365 E3', 'Microsoft', NULL::int, 'Por utilizador', 250, 18000.00, 4500000.00, to_char(date_trunc('year', now()), 'YYYY-MM-DD'), to_char(date_trunc('year', now()) + interval '1 year - 1 day', 'YYYY-MM-DD'), 60, 'Uso corporativo; instalação em até 5 dispositivos por utilizador.', (SELECT id FROM service_catalog WHERE code = 'SRV-USR-10')),
  ('LIC-2026-0002', 'Oracle Database Enterprise Edition', 'Oracle', NULL::int, 'Por núcleo', 16, 950000.00, 15200000.00, to_char(now() - interval '300 days', 'YYYY-MM-DD'), to_char(now() + interval '45 days', 'YYYY-MM-DD'), 90, 'Licenciamento por núcleo físico; apenas ambiente de produção.', (SELECT id FROM service_catalog WHERE code = 'SRV-DB-05')),
  ('LIC-2026-0003', 'EDR para postos de trabalho', 'SecurNet', NULL::int, 'Por dispositivo', 300, 9500.00, 2850000.00, to_char(now() - interval '100 days', 'YYYY-MM-DD'), to_char(now() + interval '265 days', 'YYYY-MM-DD'), 60, 'Um agente por dispositivo; consola SaaS incluída.', (SELECT id FROM service_catalog WHERE code = 'SRV-SEC-06'))
) AS v(code, name, publisher, vendor_id, license_type, quantity, unit_cost, annual_cost, start_date, end_date, renewal_alert_days, usage_rights, service_id)
WHERE NOT EXISTS (SELECT 1 FROM software_licenses);

-- Budget for the current year
INSERT INTO budgets (code, fiscal_year, name, record_type, category, department_id, planned_amount, owner_name, status)
SELECT 'ORC-' || extract(year from now())::int || '-' || lpad(v.n::text, 3, '0'), extract(year from now())::int, v.name, v.rt, v.cat, (SELECT id FROM departments WHERE code = 'DEP-TI'), v.amount, 'Direcção de TI', 'Aprovado'
FROM (VALUES
  (1, 'Licenciamento de software', 'OPEX', 'Licenciamento', 60000000.00),
  (2, 'Manutenção de infra-estrutura', 'OPEX', 'Manutenção', 45000000.00),
  (3, 'Renovação de servidores e storage', 'CAPEX', 'Infra-estrutura', 120000000.00),
  (4, 'Projectos de transformação', 'CAPEX', 'Projectos', 80000000.00)
) AS v(n, name, rt, cat, amount)
WHERE NOT EXISTS (SELECT 1 FROM budgets);

SELECT setval('code_seq_controls', GREATEST((SELECT count(*) FROM controls), 1), (SELECT count(*) FROM controls) > 0);
SELECT setval('code_seq_compliance_obligations', GREATEST((SELECT count(*) FROM compliance_obligations), 1), (SELECT count(*) FROM compliance_obligations) > 0);
SELECT setval('code_seq_software_licenses', GREATEST((SELECT count(*) FROM software_licenses), 1), (SELECT count(*) FROM software_licenses) > 0);
SELECT setval('code_seq_budgets', GREATEST((SELECT count(*) FROM budgets), 1), (SELECT count(*) FROM budgets) > 0);

-- GRC monitoring: process and criticality of the default controls
UPDATE controls SET process = domain WHERE process = '';
UPDATE controls SET criticality = 'Alta' WHERE code IN ('CTL-001', 'CTL-002', 'CTL-003') AND criticality = 'Média';

-- Approval authority matrix (alçadas) by residual risk score
INSERT INTO grc_authority_matrix (decision_type, min_score, max_score, authority, role_codes_json, sort_order)
SELECT * FROM (VALUES
  ('Reclassificação de risco', 1, 11, 'Gerência (Segurança / TI)', '["sec_manager","it_admin"]'::jsonb, 10),
  ('Reclassificação de risco', 12, 25, 'Direcção', '["super_admin"]'::jsonb, 20),
  ('Aceitação de risco', 1, 11, 'Gerência (Segurança / TI)', '["sec_manager","it_admin"]'::jsonb, 30),
  ('Aceitação de risco', 12, 25, 'Direcção', '["super_admin"]'::jsonb, 40),
  ('Encerramento de constatação', 1, 25, 'Gerência (Segurança / TI)', '["sec_manager","it_admin"]'::jsonb, 50)
) AS v(decision_type, min_score, max_score, authority, role_codes_json, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM grc_authority_matrix);

-- Automatic key risk indicators computed from platform data
INSERT INTO kris (code, name, description, unit, direction, warning_threshold, critical_threshold, frequency, source, owner_name)
SELECT * FROM (VALUES
  ('KRI-001', 'Controlos não conformes', 'Percentagem de controlos testados com efectividade abaixo do limiar.', '%', 'Maior é pior', 10, 20, 'Mensal', 'controls_non_compliant_pct', 'Gestão de Risco'),
  ('KRI-002', 'Planos de acção em atraso', 'Planos 5W2H com prazo ultrapassado.', 'nº', 'Maior é pior', 1, 5, 'Semanal', 'actions_overdue', 'Gestão de Risco'),
  ('KRI-003', 'Contas privilegiadas sem MFA', 'Contas com privilégios administrativos sem segundo factor.', 'nº', 'Maior é pior', 1, 3, 'Diário', 'privileged_without_mfa', 'Segurança da Informação'),
  ('KRI-004', 'Máquinas com software proibido', 'Postos com software classificado como proibido no inventário.', 'nº', 'Maior é pior', 1, 5, 'Semanal', 'prohibited_software_machines', 'Segurança da Informação'),
  ('KRI-005', 'Obrigações regulatórias em atraso', 'Obrigações legais e regulamentares fora do prazo.', 'nº', 'Maior é pior', 1, 2, 'Mensal', 'obligations_overdue', 'Compliance')
) AS v(code, name, description, unit, direction, warning_threshold, critical_threshold, frequency, source, owner_name)
WHERE NOT EXISTS (SELECT 1 FROM kris);
SELECT setval('code_seq_kris', GREATEST((SELECT count(*) FROM kris), 1), (SELECT count(*) FROM kris) > 0);

-- Catálogo & Pedidos: request offerings of each catalogue service (replaces the fixed list of request types)
UPDATE service_catalog SET request_offerings_json = '["Criação de Utilizador & Permissões","Recuperação de Acessos / MFA","Alteração de perfil de acesso"]'::jsonb WHERE code = 'SRV-IAM-04' AND request_offerings_json = '[]'::jsonb;
UPDATE service_catalog SET request_offerings_json = '["Instalação de Software Corporativo","Configuração de email / Teams","Apoio presencial ao posto"]'::jsonb WHERE code = 'SRV-USR-10' AND request_offerings_json = '[]'::jsonb;
UPDATE service_catalog SET request_offerings_json = '["Solicitação de Portátil / Equipamento","Substituição de periférico"]'::jsonb WHERE code = 'SRV-HW-07' AND request_offerings_json = '[]'::jsonb;
UPDATE service_catalog SET request_offerings_json = '["Acesso a Aplicações Core Seguros","Novo perfil funcional no Core"]'::jsonb WHERE code = 'SRV-CORE-01' AND request_offerings_json = '[]'::jsonb;
UPDATE service_catalog SET request_offerings_json = '["Configuração de Rede / VPN","Nova ligação de agência"]'::jsonb WHERE code = 'SRV-NET-03' AND request_offerings_json = '[]'::jsonb;
UPDATE service_catalog SET request_offerings_json = '["Acesso ao Portal de Mediadores"]'::jsonb WHERE code = 'SRV-MED-02' AND request_offerings_json = '[]'::jsonb;
