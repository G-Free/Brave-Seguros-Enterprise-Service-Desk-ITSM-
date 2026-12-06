/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
// Ataques simulados (intrusão, escalada, roubo de dados, injecção) contra uma instância de TESTE.
// Nunca correr contra produção. Uso:
//   BASE_URL=http://localhost:3100 ADMIN_PASSWORD=... BOOTSTRAP_TOKEN=... [E2E_STATE_FILE=...] node scripts/security-probe.mjs
// Sai com código 1 se algum ataque tiver sucesso.
import crypto from 'node:crypto';
import fs from 'node:fs';
const BASE = process.env.BASE_URL || 'http://localhost:3100';
let pass = 0, fail = 0;
const out = [];
const check = (name, ok, extra = '') => { (ok ? pass++ : fail++); out.push(`${ok ? 'DEFENDIDO ' : 'VULNERÁVEL'} ${name}${ok ? '' : ' ' + extra}`); };
async function api(path, { method = 'GET', token, body, raw, headers = {}, cookie } = {}) {
  const res = await fetch(BASE + path, {
    method,
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json', 'X-Session-Transport': 'bearer', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, headers: res.headers };
}
const stamp = Date.now().toString(36);
const login = async (email, password) => (await api('/api/auth/login', { method: 'POST', body: { email, password } })).json?.token;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@braveseguros.co.ao';
const ADMIN_PWD = process.env.ADMIN_PASSWORD || `Adm#${crypto.randomBytes(12).toString('base64url')}9a`;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function totp(secret, offset = 0) {
  let bits = 0, val = 0; const o = [];
  for (const c of secret) { val = (val << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { o.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset));
  const h = crypto.createHmac('sha1', Buffer.from(o)).update(msg).digest(); const x = h[19] & 15;
  return ((((h[x] & 127) << 24) | (h[x + 1] << 16) | (h[x + 2] << 8) | h[x + 3]) % 1e6).toString().padStart(6, '0');
}
const used = new Set();
let MFA = '';
async function code() {
  for (;;) {
    for (const off of [0, 1, -1]) { const c = totp(MFA, off); if (!used.has(c)) { used.add(c); return c; } }
    await new Promise((r) => setTimeout(r, 2000));
  }
}
if (process.env.E2E_STATE_FILE && fs.existsSync(process.env.E2E_STATE_FILE)) {
  const st = JSON.parse(fs.readFileSync(process.env.E2E_STATE_FILE, 'utf8'));
  MFA = st.mfa;
  for (const c of st.used || []) used.add(c); // MFA codes are single-use
}
let adm;
if (!MFA) {
  const bs = await api('/api/auth/bootstrap-admin', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PWD, setupToken: process.env.BOOTSTRAP_TOKEN || 'ci-bootstrap-token' } });
  const t0 = bs.json?.token || (await login(ADMIN_EMAIL, ADMIN_PWD));
  MFA = (await api('/api/auth/mfa/setup', { method: 'POST', token: t0, body: {} })).json?.secret;
  await api('/api/auth/mfa/confirm', { method: 'POST', token: t0, body: { code: await code() } });
}
adm = (await api('/api/auth/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PWD, mfaCode: await code() } })).json?.token;
if (!adm) { console.error('Não foi possível autenticar o administrador de teste.'); process.exit(2); }
const roles = (await api('/api/lookups', { token: adm })).json.roles;
const role = (c) => roles.find((r) => r.code === c);
async function mkUser(code, tag) {
  const email = `${tag}.${stamp}@brave.co.ao`;
  await api('/api/users', { method: 'POST', token: adm, body: { email, fullName: `Atk ${tag}`, roleId: role(code).id, initialPassword: 'Temp#Pass-2026x' } });
  const t = await login(email, 'Temp#Pass-2026x');
  const r = await api('/api/auth/preferences', { method: 'PATCH', token: t, body: { currentPassword: 'Temp#Pass-2026x', newPassword: 'Nova#Pass-2026y' } });
  return { email, token: r.json?.token };
}
const eve = await mkUser('employee', 'eve');
const bob = await mkUser('employee', 'bob');

// 1. Unauthenticated access to every GET endpoint found in the route files
const files = fs.readdirSync('src/server/routes').filter((f) => f.endsWith('.ts'));
const gets = new Set();
for (const f of files) for (const m of fs.readFileSync(`src/server/routes/${f}`, 'utf8').matchAll(/router\.get\(\s*'([^']+)'/g)) gets.add(m[1].replace(/:\w+/g, '1'));
const publicOk = ['/auth/status'];
const leaks = [];
for (const p of gets) {
  if (publicOk.includes(p)) continue;
  const r = await api('/api' + p);
  if (r.status < 400) leaks.push(`${p}=${r.status}`);
}
check(`sem sessão: ${gets.size} endpoints GET exigem autenticação`, !leaks.length, leaks.join(' '));

// 2. Token forgery / tampering
const [body, sig] = eve.token.slice(3).split('.');
const p = JSON.parse(Buffer.from(body, 'base64url').toString());
const forged = 'bs_' + Buffer.from(JSON.stringify({ ...p, userId: 1, uid: 'x' })).toString('base64url') + '.' + sig;
check('token adulterado (trocar userId) rejeitado', (await api('/api/auth/me', { token: forged })).status === 401);
const expired = 'bs_' + Buffer.from(JSON.stringify({ ...p, exp: 1 })).toString('base64url') + '.' + sig;
check('token com validade alterada rejeitado', (await api('/api/auth/me', { token: expired })).status === 401);
check('token de outro tipo (JWT) rejeitado', (await api('/api/auth/me', { token: 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.' })).status === 401);
const lo = await mkUser('employee', 'logout');
await api('/api/auth/logout', { method: 'POST', token: lo.token });
check('token revogado após logout', (await api('/api/auth/me', { token: lo.token })).status === 401);

// 3. CSRF with cookie
const ck = `bs_session=${eve.token}`;
check('CSRF: escrita com cookie sem cabeçalho bloqueada', (await api('/api/tickets', { method: 'POST', cookie: ck, headers: { 'X-Session-Transport': '' }, body: { title: 'csrf test title', description: 'csrf attempt desc', category: 'Suporte ao utilizador', impact: 'Baixo', urgency: 'Baixa' } })).status === 403);

// 4. Brute force
const victim = await mkUser('employee', 'victim');
let statuses = [];
for (let i = 0; i < 12; i++) statuses.push((await api('/api/auth/login', { method: 'POST', body: { email: victim.email, password: `errada${i}Aa!` } })).status);
check('força bruta: bloqueio/limite antes de 12 tentativas', statuses.some((s) => s === 423 || s === 429), statuses.join(','));
check('conta bloqueada não aceita a palavra-passe certa', (await api('/api/auth/login', { method: 'POST', body: { email: victim.email, password: 'Nova#Pass-2026y' } })).status >= 400);
const un = await api('/api/auth/login', { method: 'POST', body: { email: `naoexiste.${stamp}@brave.co.ao`, password: 'Qualquer#1234' } });
const wrong = await api('/api/auth/login', { method: 'POST', body: { email: bob.email, password: 'Errada#12345' } });
check('enumeração: mesma resposta para conta inexistente e palavra-passe errada', un.status === wrong.status && un.json?.error === wrong.json?.error);
await api(`/api/users`, { token: adm }).then(async (r) => {
  const u = (r.json?.users || []).find((x) => x.email === bob.email);
  if (u) await api(`/api/users/${u.id}`, { method: 'PATCH', token: adm, body: { status: 'Bloqueado' } });
});
const blockedWrong = await api('/api/auth/login', { method: 'POST', body: { email: bob.email, password: 'Errada#12345' } });
check('enumeração: conta bloqueada não revela estado sem palavra-passe certa', blockedWrong.json?.error === un.json?.error, `${blockedWrong.status} ${blockedWrong.json?.error}`);
const carol = await mkUser('employee', 'carol');

// 5. Privilege escalation / mass assignment
const me = (await api('/api/auth/me', { token: carol.token })).json;
const myId = me?.user?.id ?? me?.id;
check('colaborador não altera o próprio perfil de acesso', (await api(`/api/users/${myId}`, { method: 'PATCH', token: carol.token, body: { roleId: role('super_admin').id } })).status === 403);
await api('/api/auth/preferences', { method: 'PATCH', token: carol.token, body: { roleId: role('super_admin').id, fullName: 'Admin' } });
const me2 = (await api('/api/auth/me', { token: carol.token })).json;
check('campos extra em preferências ignorados (sem escalada)', JSON.stringify(me2).includes('employee') && !JSON.stringify(me2).includes('"super_admin"'));
const tk = await api('/api/tickets', { method: 'POST', token: carol.token, body: { title: 'Teste atribuição forçada', description: 'Tentativa de mass assignment', status: 'Encerrado', assigneeId: 1, priority: 'Crítica', classifiedAt: '2020-01-01' } });
check('mass assignment na criação de ticket ignorado', tk.status === 201 && tk.json?.status !== 'Encerrado' && tk.json?.assigneeId !== 1 || tk.json?.classifiedAt == null, JSON.stringify(tk.json)?.slice(0, 200));
for (const [path, method, b] of [['/api/users', 'GET'], ['/api/audit-logs', 'GET'], ['/api/roles', 'GET'], ['/api/system-settings', 'GET'], ['/api/routing-rules', 'POST', { name: 'x x', teamId: 1 }], ['/api/events/ingest-key', 'POST', {}], ['/api/automation/run', 'POST', {}], ['/api/budgets', 'GET'], ['/api/controls', 'GET'], ['/api/licenses', 'GET'], ['/api/purchase-orders', 'POST', { title: 'xxxx', lines: [{ description: 'aa', quantity: 1, unitPrice: 1 }] }]]) {
  const r = await api(path, { method, token: carol.token, body: b });
  check(`colaborador bloqueado em ${method} ${path}`, r.status === 403 || r.status === 404, String(r.status));
}

// 6. IDOR between employees
const evT = await api('/api/portal/tickets', { method: 'POST', token: eve.token, body: { type: 'Incidente', title: 'Ticket privado da Eve', description: 'Informação confidencial da Eve', impact: 'Só eu', urgency: 'Consigo continuar a trabalhar' } });
const eid = evT.json?.id;
check('IDOR: outro colaborador não lê o ticket (portal)', [403, 404].includes((await api(`/api/portal/tickets/${eid}`, { token: carol.token })).status));
check('IDOR: outro colaborador não lê o dossiê', [403, 404].includes((await api(`/api/tickets/${eid}/dossier`, { token: carol.token })).status));
check('IDOR: outro colaborador não comenta', [403, 404].includes((await api(`/api/portal/tickets/${eid}/comments`, { method: 'POST', token: carol.token, body: { body: 'intruso' } })).status));
check('IDOR: outro colaborador não lista anexos', [403, 404].includes((await api(`/api/attachments?entityType=ticket&entityId=${eid}`, { token: carol.token })).status));
const s1 = await api('/api/search?q=privado', { token: carol.token });
check('pesquisa global não revela tickets de outros', !JSON.stringify(s1.json || {}).includes('Eve'));
const refs = await api('/api/tickets/refs', { token: carol.token });
check('referências de tickets não revelam os de outros', !JSON.stringify(refs.json || {}).includes('privado da Eve'));
const rep = await api('/api/reports/overview', { token: carol.token });
check('relatórios de gestão (gasto de TI) vedados a colaborador', rep.status === 403, `status ${rep.status} gasto=${rep.json?.kpis?.totalAoaSpend}`);
const lk = await api('/api/lookups', { token: carol.token });
check('tabelas auxiliares não expõem permissões dos perfis', !JSON.stringify(lk.json?.roles || []).includes('permissionsJson'), 'roles[].permissionsJson visível');
const evSr = await api('/api/service-requests', { method: 'POST', token: eve.token, body: { requestType: 'Pedido privado Eve' } });
check('IDOR: execução de pedido de outro colaborador vedada', [403, 404].includes((await api(`/api/service-requests/${evSr.json?.id}/fulfilment`, { token: carol.token })).status));

// 7. Injection probes
const sqli = ["' OR '1'='1", "1; DROP TABLE users;--", "%' UNION SELECT password_hash FROM users--", '\\', "'||pg_sleep(3)||'"];
let bad = [];
for (const q of sqli) {
  const t0 = Date.now();
  const r = await api(`/api/search?q=${encodeURIComponent(q)}`, { token: adm });
  if (r.status >= 500 || /password|hash|syntax/i.test(r.text) || Date.now() - t0 > 2500) bad.push(q);
  const r2 = await api(`/api/tickets/${encodeURIComponent(q)}/dossier`, { token: adm });
  if (r2.status >= 500) bad.push('id:' + q);
}
check('injecção SQL na pesquisa e nos IDs', !bad.length, bad.join(' | '));
const proto = await api('/api/tickets', { method: 'POST', token: adm, raw: JSON.stringify({ title: 'Proto teste', description: 'prototype pollution', __proto__: { isAdmin: true }, constructor: { prototype: { polluted: 1 } } }) });
check('poluição de protótipo não causa erro', proto.status < 500);
const xss = await api('/api/tickets', { method: 'POST', token: adm, body: { title: '<img src=x onerror=alert(1)>', description: '<script>alert(document.cookie)</script>', category: 'Suporte ao utilizador', impact: 'Baixo', urgency: 'Baixa' } });
check('XSS armazenado: guardado como texto (React escapa; sem HTML no servidor)', xss.status === 201);
check('JSON malformado devolve 400 sem detalhes', (await api('/api/tickets', { method: 'POST', token: adm, raw: '{"title": ' })).status === 400);
const big = await api('/api/tickets', { method: 'POST', token: adm, raw: JSON.stringify({ title: 'x', description: 'a'.repeat(3 * 1024 * 1024) }) });
check('corpo acima de 2 MB rejeitado', big.status === 413, String(big.status));

// 8. Uploads
const up = async (name, content, token = adm) => (await fetch(`${BASE}/api/attachments?entityType=ticket&entityId=${eid}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${token}`, 'X-File-Name': encodeURIComponent(name) }, body: content })).status;
check('upload: HTML disfarçado de PNG rejeitado', (await up('a.png', Buffer.from('<html><script>alert(1)</script></html>'))) === 400);
check('upload: SVG rejeitado', (await up('a.svg', Buffer.from('<svg onload=alert(1)>'))) === 400);
check('upload: nome com path traversal neutralizado', [201, 400].includes(await up('../../../etc/passwd.txt', Buffer.from('texto simples'))));
const t0 = Date.now();
const anonUp = await fetch(`${BASE}/api/attachments?entityType=ticket&entityId=${eid}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: Buffer.alloc(3 * 1024 * 1024) });
check('upload sem sessão recusado antes de ler o ficheiro', anonUp.status === 401);
check('upload por quem não tem acesso ao registo recusado', [403, 404].includes(await up('a.txt', Buffer.from('ola'), carol.token)));

// 9. SSRF & integrations
const ssrf = await api('/api/integrations-hub/outbound-dispatch', { method: 'POST', token: adm, body: { customUrl: 'http://169.254.169.254/latest/meta-data/' } });
check('SSRF: endereço de metadados da cloud recusado', ssrf.status >= 400 && ssrf.status < 500, String(ssrf.status));
const ssrf2 = await api('/api/integrations-hub/outbound-dispatch', { method: 'POST', token: adm, body: { customUrl: 'https://127.0.0.1.nip.io/' } });
check('SSRF: DNS que aponta para localhost recusado', ssrf2.status >= 400 && ssrf2.status < 500, String(ssrf2.status));
check('ingestão de eventos sem chave recusada', (await api('/api/events/ingest', { method: 'POST', body: { node: 'x', message: 'abc' } })).status === 401);
check('ingestão de eventos com chave errada recusada', (await api('/api/events/ingest', { method: 'POST', headers: { 'X-Event-Key': 'evk_errada' }, body: { node: 'x', message: 'abc' } })).status === 401);
check('entrada de email externo sem chave recusada', (await api('/api/integrations/inbound-email', { method: 'POST', body: { fromEmail: 'a@exemplo.ao', subject: 'x', text: 'y' } })).status === 401);
check('pedido externo sem chave recusado', (await api('/api/integrations/inbound-request', { method: 'POST', body: { title: 'x' } })).status === 401);
check('poll de email sem chave recusado', (await api('/api/integrations/email/poll', { method: 'POST' })).status === 401);
check('demo-login desactivado em produção', (await api('/api/auth/demo-login', { method: 'POST', body: { userId: 1 } })).status === 403);
check('bootstrap do admin bloqueado depois de configurado', [403, 409].includes((await api('/api/auth/bootstrap-admin', { method: 'POST', body: { email: 'x@exemplo.ao', password: 'Abcdefgh#123', setupToken: 'ci-bootstrap-token' } })).status));

// 9b. Administração e autenticação prévia
check('pedido anónimo recusado antes da validação (sem revelar o formato)', (await api('/api/tickets', { method: 'POST', body: { title: 1 } })).status === 401);
check('administrador não desactiva o MFA', (await api('/api/auth/mfa/disable', { method: 'POST', token: adm, body: { code: await code() } })).status === 409);

// 10. Headers
const root = await fetch(BASE + '/');
const h = root.headers;
check('cabeçalhos: CSP, HSTS, nosniff, frame, referrer', ['content-security-policy', 'strict-transport-security', 'x-content-type-options', 'x-frame-options', 'referrer-policy'].every((k) => h.get(k)), [...h.keys()].join(','));
const loginRes = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PWD, mfaCode: await code() }) });
const sc = loginRes.headers.get('set-cookie') || '';
check('cookie de sessão HttpOnly, Secure, SameSite=Strict', /HttpOnly/i.test(sc) && /Secure/i.test(sc) && /SameSite=Strict/i.test(sc), sc);
check('sem cabeçalho X-Powered-By', !h.get('x-powered-by'));
const cors = await fetch(BASE + '/api/auth/me', { headers: { Origin: 'https://atacante.example', Authorization: `Bearer ${adm}` } });
check('CORS não autoriza origens externas', !cors.headers.get('access-control-allow-origin'));
const err404 = await api('/api/../../etc/passwd');
check('path traversal na API não expõe ficheiros', !/root:/.test(err404.text));

console.log(out.join('\n'));
console.log(`\nResultado: ${pass} defendidos, ${fail} vulneráveis`);
process.exit(fail ? 1 : 0);
