/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
// End-to-end security & functional checks against a running instance.
// Usage: BASE_URL=http://localhost:3000 BOOTSTRAP_TOKEN=... ADMIN_EMAIL=... node scripts/e2e-security.mjs
import crypto from 'node:crypto';

// Optional local SMTP sink (E2E_SMTP_PORT) to verify automatic replies are really sent
const SMTP_PORT = Number(process.env.E2E_SMTP_PORT || 0);
const sentMail = [];
if (SMTP_PORT) {
  const { SMTPServer } = await import('smtp-server');
  const { simpleParser } = await import('mailparser');
  const sink = new SMTPServer({
    authOptional: true,
    disabledCommands: ['STARTTLS'],
    onData(stream, _session, cb) {
      simpleParser(stream).then((m) => { sentMail.push(m); cb(); }).catch(cb);
    },
  });
  await new Promise((r) => sink.listen(SMTP_PORT, '127.0.0.1', r));
  process.on('exit', () => sink.close());
}
const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
async function upload(path, token, fileName, content, headers = {}) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${token}`, 'X-File-Name': encodeURIComponent(fileName), ...headers },
    body: content,
  });
  let json = null; try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@braveseguros.co.ao';
// No password lives in the repository: a fresh database gets a random one for this run.
const ADMIN_PWD = process.env.ADMIN_PASSWORD || `Adm#${crypto.randomBytes(12).toString('base64url')}9a`;
let ADMIN_MFA = process.env.ADMIN_MFA_SECRET || '';
const usedAdminCodes = new Set();
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${extra}`); }
};
async function api(path, { method = 'GET', token, body, raw, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Session-Transport': 'bearer', // automation clients receive the token in the body
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  let json = null; try { json = await res.json(); } catch {}
  return { status: res.status, json, headers: res.headers };
}
// RFC 6238 helper for MFA test
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function totp(secret, offset = 0) {
  let bits = 0, val = 0; const out = [];
  for (const c of secret) { val = (val << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset));
  const h = crypto.createHmac('sha1', Buffer.from(out)).update(msg).digest(); const o = h[19] & 15;
  return ((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).toString().padStart(6, '0');
}

// Each MFA code is single-use: hand out a fresh one (the server accepts the previous, current and next step).
async function adminCode() {
  for (;;) {
    for (const off of [0, 1, -1]) {
      const c = totp(ADMIN_MFA, off);
      if (!usedAdminCodes.has(c)) { usedAdminCodes.add(c); return c; }
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}
async function adminLogin() {
  return (await api('/api/auth/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PWD, mfaCode: await adminCode() } })).json?.token;
}
console.log(`E2E against ${BASE}`);
console.log('[Plataforma]');
const hl = await api('/api/health');
check('health 200 com base de dados ligada', hl.status === 200 && hl.json?.database === 'ok');
const st = await api('/api/auth/status');
check('demo desactivado em produção', st.json?.demoProfilesAllowed === false && st.json?.demoProfiles?.length === 0);
check('demo-login bloqueado', (await api('/api/auth/demo-login', { method: 'POST', body: { userId: 1 } })).status === 403);
check('JSON malformado → 400', (await api('/api/auth/login', { method: 'POST', raw: '{bad' })).status === 400);
check('endpoint inexistente sem sessão → 401 (autenticação primeiro)', (await api('/api/nao-existe')).status === 401);
check('Cache-Control no-store na API', (await api('/api/health')).headers.get('cache-control') === 'no-store');

console.log('[Bootstrap & autenticação]');
check('bootstrap sem código → 403', (await api('/api/auth/bootstrap-admin', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PWD } })).status === 403);
let admin;
if (st.json?.hasPasswordConfigured === false) {
  const bs = await api('/api/auth/bootstrap-admin', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PWD, setupToken: process.env.BOOTSTRAP_TOKEN } });
  check('bootstrap com código válido', bs.status === 200 && bs.json?.token, JSON.stringify(bs.json));
  admin = bs.json?.token;
  check('bootstrap repetido → 409', (await api('/api/auth/bootstrap-admin', { method: 'POST', body: { email: 'x@y.ao', password: ADMIN_PWD, setupToken: process.env.BOOTSTRAP_TOKEN } })).status === 409);
} else {
  admin = await adminLogin();
}
console.log('[MFA obrigatório para administração]');
const meMfa = await api('/api/auth/me', { token: admin });
if (!ADMIN_MFA) {
  check('admin sem MFA: sessão marcada para configurar MFA', meMfa.json?.user?.mfaSetupRequired === true && meMfa.json?.user?.privileged === true);
  const blockedMfa = await api('/api/lookups', { token: admin });
  check('admin sem MFA: resto da plataforma bloqueado', blockedMfa.status === 403 && blockedMfa.json?.code === 'MFA_SETUP_REQUIRED');
  const setupA = await api('/api/auth/mfa/setup', { method: 'POST', token: admin, body: {} });
  ADMIN_MFA = setupA.json?.secret;
  const confA = await api('/api/auth/mfa/confirm', { method: 'POST', token: admin, body: { code: await adminCode() } });
  check('admin activa MFA e fica desbloqueado', confA.status === 200 && (await api('/api/lookups', { token: admin })).status === 200);
}
// Hand the admin MFA secret (and the codes already spent) to the attack simulation that runs next.
const fsMod = await import('node:fs');
const saveState = () => process.env.E2E_STATE_FILE && fsMod.writeFileSync(process.env.E2E_STATE_FILE, JSON.stringify({ mfa: ADMIN_MFA, used: [...usedAdminCodes] }), { mode: 0o600 });
saveState();
process.on('exit', saveState);
check('admin não pode desactivar o MFA', (await api('/api/auth/mfa/disable', { method: 'POST', token: admin, body: { code: await adminCode() } })).status === 409);
const noCode = await api('/api/auth/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PWD } });
check('login do admin exige código MFA', noCode.json?.mfaRequired === true && !noCode.json?.token);
check('endpoint inexistente com sessão → 404 JSON', (await api('/api/nao-existe', { token: admin })).status === 404);
check('pedido anónimo é recusado antes da validação (401, não 400)', (await api('/api/tickets', { method: 'POST', body: { title: 1 } })).status === 401);
const me = await api('/api/auth/me', { token: admin });
check('admin autenticado como super_admin', me.json?.user?.roleCode === 'super_admin');
const bad1 = await api('/api/auth/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: 'errada' } });
const bad2 = await api('/api/auth/login', { method: 'POST', body: { email: 'naoexiste@x.ao', password: 'errada' } });
check('mensagem de erro genérica (sem enumeração)', bad1.json?.error === bad2.json?.error, `${bad1.json?.error} | ${bad2.json?.error}`);
check('token externo (ex.: Google ID token) rejeitado → 401', (await api('/api/auth/me', { token: 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.sig' })).status === 401);
check('token adulterado → 401', (await api('/api/auth/me', { token: admin.slice(0, -2) + 'xx' })).status === 401);

console.log('[RBAC & escalada de privilégios]');
const lk = await api('/api/lookups', { token: admin });
const role = (c) => lk.json.roles.find((r) => r.code === c);
const tempPwd = 'Colab#Seguro2026';
const empPwd = 'Pessoal#Seguro2026x';
// First access with an administrator-set password: the platform forces a personal password.
async function firstLogin(email, temp, personal) {
  const l = await api('/api/auth/login', { method: 'POST', body: { email, password: temp } });
  if (!l.json?.token) return null;
  if (l.json.mustChangePassword) {
    const ch = await api('/api/auth/preferences', { method: 'PATCH', token: l.json.token, body: { currentPassword: temp, newPassword: personal } });
    return ch.json?.token || null;
  }
  return l.json.token;
}
const stamp = Date.now();
const empEmail = `colab.${stamp}@brave.co.ao`;
const weak = await api('/api/users', { method: 'POST', token: admin, body: { email: `w${stamp}@b.ao`, fullName: 'W', roleId: role('employee').id, initialPassword: '12345678' } });
check('política de palavra-passe aplicada', weak.status === 400);
const empC = await api('/api/users', { method: 'POST', token: admin, body: { email: empEmail, fullName: 'Colaborador Teste', roleId: role('employee').id, initialPassword: tempPwd } });
check('criar colaborador', empC.status === 201 && !('passwordHash' in (empC.json || {})), JSON.stringify(empC.json));
const lTemp = await api('/api/auth/login', { method: 'POST', body: { email: empEmail, password: tempPwd } });
check('primeiro login indica troca obrigatória', lTemp.json?.mustChangePassword === true);
const blockedTemp = await api('/api/tickets', { token: lTemp.json?.token });
check('com palavra-passe temporária só a troca é permitida (403)', blockedTemp.status === 403 && blockedTemp.json?.code === 'PASSWORD_CHANGE_REQUIRED');
check('mesma palavra-passe rejeitada na troca', (await api('/api/auth/preferences', { method: 'PATCH', token: lTemp.json?.token, body: { currentPassword: tempPwd, newPassword: tempPwd } })).status === 400);
const emp = await firstLogin(empEmail, tempPwd, empPwd);
check('login colaborador', Boolean(emp));

const mgrRole = lk.json.roles.find((r) => r.code !== 'super_admin' && r.permissionsJson?.['user-access']?.includes('edit') && !r.permissionsJson?.['*']);
if (mgrRole) {
  const mgrEmail = `mgr.${stamp}@brave.co.ao`;
  await api('/api/users', { method: 'POST', token: admin, body: { email: mgrEmail, fullName: 'Gestor IAM', roleId: mgrRole.id, initialPassword: tempPwd } });
  const mgr = await firstLogin(mgrEmail, tempPwd, empPwd);
  const esc = await api(`/api/users/${empC.json.id}`, { method: 'PATCH', token: mgr, body: { roleId: role('super_admin').id } });
  check(`perfil "${mgrRole.code}" não consegue promover a super_admin`, esc.status === 403, String(esc.status));
  const esc2 = await api('/api/users', { method: 'POST', token: mgr, body: { email: `evil${stamp}@x.ao`, fullName: 'Evil', roleId: role('super_admin').id } });
  check('não consegue criar super_admin', esc2.status === 403 || esc2.status === 401, String(esc2.status));
} else {
  console.log('  (sem perfil intermédio com user-access:edit — teste ignorado)');
}
check('colaborador sem acesso à gestão de utilizadores', (await api('/api/users', { token: emp })).status === 403);
check('colaborador sem acesso à administração', (await api('/api/admin/overview', { token: emp })).status === 403);

console.log('[Isolamento de dados (IDOR)]');
const empTickets = await api('/api/tickets', { token: emp });
check('colaborador vê apenas os seus tickets', Array.isArray(empTickets.json) && empTickets.json.length === 0, `n=${empTickets.json?.length}`);
const allTickets = await api('/api/tickets', { token: admin });
const foreign = allTickets.json?.[0];
if (foreign) {
  const d = await api(`/api/tickets/${foreign.id}/dossier`, { token: emp });
  check('dossiê de ticket alheio → 404', d.status === 404 || d.status === 403, String(d.status));
}
const nt = await api('/api/tickets', { method: 'POST', token: emp, body: { title: 'Teste e2e', description: 'Impressora', category: 'Hardware' } });
check('colaborador cria ticket', nt.status === 201, JSON.stringify(nt.json));
check('ticket com ano corrente', String(nt.json?.ticketNumber || '').includes(String(new Date().getFullYear())));
const empN = await api('/api/notifications', { token: emp });
check('notificações filtradas por utilizador', Array.isArray(empN.json) && empN.json.every((n) => n.userId === null ? false : true), `n=${empN.json?.length}`);

console.log('[Integrações, segredos e SSRF]');
await api('/api/integrations-hub/external-sd', { method: 'PATCH', token: admin, body: { outboundApiKey: 'SUPER-SECRET-KEY-123' } });
const ov = await api('/api/admin/overview', { token: admin });
check('segredos ocultados no overview', !JSON.stringify(ov.json).includes('SUPER-SECRET-KEY-123'));
const bk = await api('/api/admin/backup', { token: admin });
check('segredos ocultados no backup', !JSON.stringify(bk.json).includes('SUPER-SECRET-KEY-123') && !JSON.stringify(bk.json).includes('bsd_in_'));
for (const u of ['http://169.254.169.254/latest/meta-data', 'https://127.0.0.1/', 'https://localhost/', 'https://10.0.0.5/', 'https://[::1]/']) {
  const r = await api('/api/integrations-hub/outbound-dispatch', { method: 'POST', token: admin, body: { customUrl: u } });
  check(`SSRF bloqueado: ${u}`, r.status === 400, String(r.status));
}
check('webhook de entrada sem chave → 401', (await api('/api/integrations/inbound-request', { method: 'POST', body: { title: 'x' } })).status === 401);
check('webhook com token de colaborador → 401', (await api('/api/integrations/inbound-request', { method: 'POST', token: emp, body: { title: 'x' } })).status === 401);
check('envio de email sem permissão → 403', (await api('/api/integrations-hub/send-email', { method: 'POST', token: emp, body: { to: 'a@b.ao' } })).status === 403);

console.log('[MFA TOTP & sessões]');
const setup = await api('/api/auth/mfa/setup', { method: 'POST', token: emp });
check('MFA setup devolve QR e segredo base32', /^[A-Z2-7]{32}$/.test(setup.json?.secret || '') && String(setup.json?.qrDataUrl).startsWith('data:image/png'));
check('MFA confirm com código errado → 400', (await api('/api/auth/mfa/confirm', { method: 'POST', token: emp, body: { code: '000000' } })).status === 400);
check('MFA confirm com código válido', (await api('/api/auth/mfa/confirm', { method: 'POST', token: emp, body: { code: totp(setup.json.secret) } })).status === 200);
const l1 = await api('/api/auth/login', { method: 'POST', body: { email: empEmail, password: empPwd } });
check('login exige MFA', l1.json?.mfaRequired === true && !l1.json?.token);
const usedCode = totp(setup.json.secret);
const l2 = await api('/api/auth/login', { method: 'POST', body: { email: empEmail, password: empPwd, mfaCode: usedCode } });
check('login com MFA válido', Boolean(l2.json?.token));
check('código MFA não pode ser reutilizado', (await api('/api/auth/login', { method: 'POST', body: { email: empEmail, password: empPwd, mfaCode: usedCode } })).status === 401);
const pw = await api('/api/auth/preferences', { method: 'PATCH', token: l2.json.token, body: { newPassword: 'Nova#Senha2026x', currentPassword: 'errada' } });
check('mudar palavra-passe exige a actual', pw.status === 400);
await api('/api/auth/logout', { method: 'POST', token: l2.json.token });
check('token revogado após logout', (await api('/api/auth/me', { token: l2.json.token })).status === 401);
check('outras sessões também revogadas', (await api('/api/auth/me', { token: emp })).status === 401);

console.log('[Sessão em cookie HttpOnly & CSRF]');
const ck = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PWD, mfaCode: await adminCode() }) });
const setCookie = ck.headers.get('set-cookie') || '';
const ckBody = await ck.json();
check('login de browser define cookie HttpOnly SameSite=Strict', /bs_session=bs_/.test(setCookie) && /HttpOnly/i.test(setCookie) && /SameSite=Strict/i.test(setCookie));
check('token não exposto ao JavaScript do browser', ckBody.ok === true && !ckBody.token);
const cookie = setCookie.split(';')[0];
check('sessão por cookie funciona', (await api('/api/auth/me', { headers: { Cookie: cookie, 'X-Session-Transport': '' } })).json?.user?.roleCode === 'super_admin');
const csrf1 = await fetch(BASE + '/api/notifications/read-all', { method: 'POST', headers: { Cookie: cookie } });
check('escrita por cookie sem X-Requested-With → 403 (CSRF)', csrf1.status === 403);
const csrf2 = await fetch(BASE + '/api/notifications/read-all', { method: 'POST', headers: { Cookie: cookie, 'X-Requested-With': 'XMLHttpRequest' } });
check('escrita por cookie com cabeçalho anti-CSRF → 200', csrf2.status === 200);

console.log('[Validação Zod, paginação, numeração, cabeçalhos]');
const adm2 = await adminLogin();
check('tipo inválido rejeitado (title objecto) → 400', (await api('/api/tickets', { method: 'POST', token: adm2, body: { title: { $ne: 1 }, description: 'x', category: 'y' } })).status === 400);
check('email inválido rejeitado → 400', (await api('/api/users', { method: 'POST', token: adm2, body: { email: 'nao-email', fullName: 'X Y', roleId: 1 } })).status === 400);
const ml = await api('/api/users', { method: 'POST', token: adm2, body: { email: `mass.${stamp}@brave.co.ao`, fullName: 'Mass Assign', roleId: role('employee').id, tokenVersion: 99, passwordHash: 'x', status: 'Activo' } });
const mlLogin = await api('/api/auth/login', { method: 'POST', body: { email: `mass.${stamp}@brave.co.ao`, password: 'x' } });
check('mass-assignment ignorado (passwordHash/tokenVersion injectados sem efeito)', ml.status === 201 && !('passwordHash' in ml.json) && ml.json?.mustChangePassword === true && mlLogin.status === 401);
const pg = await api('/api/tickets?limit=2&offset=0', { token: adm2 });
check('paginação limit=2 + X-Total-Count', Array.isArray(pg.json) && pg.json.length === 2 && Number(pg.headers.get('x-total-count')) > 2);
const par = await Promise.all([1, 2, 3, 4].map((i) => api('/api/tickets', { method: 'POST', token: adm2, body: { title: `Concorrente ${i}`, description: 'x', category: 'Rede' } })));
const nums = par.map((r) => r.json?.ticketNumber);
check('numeração concorrente sem colisões (sequência Postgres)', par.every((r) => r.status === 201) && new Set(nums).size === 4, JSON.stringify(nums));
const hub = await api('/api/hub/summary', { token: adm2 });
check('hub agregado em SQL', hub.status === 200 && hub.json?.moduleMetrics?.['service-desk']?.count > 0);
const h = await fetch(BASE + '/api/health');
check('CSP presente e sem origens Google de autenticação', (h.headers.get('content-security-policy') || '').includes("object-src 'none'") && !(h.headers.get('content-security-policy') || '').includes('accounts.google.com'));
check('X-Request-Id presente', Boolean(h.headers.get('x-request-id')));
const rlEmail = `rl.${stamp}@x.ao`;
let last;
for (let i = 0; i < 11; i++) last = await api('/api/auth/login', { method: 'POST', body: { email: rlEmail, password: 'x' } });
check('rate limit partilhado por conta (11.º pedido → 429)', last.status === 429, String(last.status));

console.log('[Módulo Utilizadores & Acessos]');
const adm3 = await adminLogin();
const u1Email = `novo.${stamp}@brave.co.ao`;
const u1 = await api('/api/users', { method: 'POST', token: adm3, body: { email: u1Email, fullName: 'Novo Colaborador', roleId: role('employee').id } });
check('criação sem palavra-passe gera temporária forte', u1.status === 201 && /^Bs.{14}$/.test(u1.json?.temporaryPassword || '') && u1.json?.mustChangePassword === true);
check('email duplicado → 409', (await api('/api/users', { method: 'POST', token: adm3, body: { email: u1Email, fullName: 'Dup', roleId: role('employee').id } })).status === 409);
const u1Tok = await firstLogin(u1Email, u1.json.temporaryPassword, 'Nova#Pessoal2026');
check('primeiro acesso com temporária + troca → acesso normal', (await api('/api/tickets', { token: u1Tok })).status === 200);
const ed = await api(`/api/users/${u1.json.id}`, { method: 'PATCH', token: adm3, body: { fullName: 'Colaborador Editado', jobTitle: 'Analista', phone: '+244 900 000 000' } });
check('editar dados do utilizador', ed.status === 200 && ed.json?.fullName === 'Colaborador Editado' && ed.json?.phone === '+244 900 000 000');
check('alterar email para um existente → 409', (await api(`/api/users/${u1.json.id}`, { method: 'PATCH', token: adm3, body: { email: empEmail } })).status === 409);
const rp = await api(`/api/users/${u1.json.id}/reset-password`, { method: 'POST', token: adm3, body: {} });
check('redefinir palavra-passe devolve temporária', rp.status === 200 && Boolean(rp.json?.temporaryPassword));
check('redefinição termina sessões abertas', (await api('/api/auth/me', { token: u1Tok })).status === 401);
const u1Tok2 = await firstLogin(u1Email, rp.json.temporaryPassword, 'Outra#Pessoal2026');
for (let i = 0; i < 5; i++) await api('/api/auth/login', { method: 'POST', body: { email: u1Email, password: 'errada' } });
check('conta bloqueada após 5 falhas', (await api('/api/auth/login', { method: 'POST', body: { email: u1Email, password: 'Outra#Pessoal2026' } })).status === 423);
check('desbloquear conta', (await api(`/api/users/${u1.json.id}/unlock`, { method: 'POST', token: adm3, body: {} })).status === 200);
const relog = await api('/api/auth/login', { method: 'POST', body: { email: u1Email, password: 'Outra#Pessoal2026' } });
check('login após desbloqueio', Boolean(relog.json?.token), JSON.stringify({ s: relog.status, b: relog.json }));
const ms = await api('/api/auth/mfa/setup', { method: 'POST', token: relog.json.token });
await api('/api/auth/mfa/confirm', { method: 'POST', token: relog.json.token, body: { code: totp(ms.json.secret) } });
check('repor MFA pelo administrador', (await api(`/api/users/${u1.json.id}/reset-mfa`, { method: 'POST', token: adm3, body: {} })).status === 200 &&
  (await api(`/api/users/${u1.json.id}`, { token: adm3 })).json?.mfaEnabled === false);
const relog2 = (await api('/api/auth/login', { method: 'POST', body: { email: u1Email, password: 'Outra#Pessoal2026' } })).json?.token;
check('terminar sessões', (await api(`/api/users/${u1.json.id}/revoke-sessions`, { method: 'POST', token: adm3, body: {} })).status === 200 &&
  (await api('/api/auth/me', { token: relog2 })).status === 401);
const act = await api(`/api/users/${u1.json.id}/activity`, { token: adm3 });
check('histórico de actividade do utilizador', act.status === 200 && ['CREATE', 'PASSWORD_RESET_BY_ADMIN', 'ACCOUNT_UNLOCK', 'SESSIONS_REVOKED'].every((op) => act.json.some((a) => a.operation === op)));
const meId = (await api('/api/auth/me', { token: adm3 })).json.user.id;
check('administrador não redefine a própria conta por aqui', (await api(`/api/users/${meId}/reset-password`, { method: 'POST', token: adm3, body: {} })).status === 403);
check('colaborador sem acesso às acções de segurança', (await api(`/api/users/${u1.json.id}/reset-password`, { method: 'POST', token: u1Tok2 || emp, body: {} })).status >= 401);
const cr = await api('/api/roles', { method: 'POST', token: adm3, body: { name: 'Perfil Teste', code: `custom_t${stamp}`, dataScope: 'own', permissionsJson: { 'service-desk': ['view'] } } });
check('criar perfil RBAC personalizado', cr.status === 201);
const pr = await api(`/api/roles/${cr.json.id}`, { method: 'PATCH', token: adm3, body: { permissionsJson: { 'service-desk': ['view', 'create'], 'knowledge-base': ['view'] }, dataScope: 'department' } });
check('editar matriz de permissões', pr.status === 200 && pr.json?.permissionsJson?.['knowledge-base']?.[0] === 'view' && pr.json?.dataScope === 'department');
check('perfil Super Administrador não editável', (await api(`/api/roles/${role('super_admin').id}`, { method: 'PATCH', token: adm3, body: { name: 'x' } })).status === 400);
await api(`/api/users/${u1.json.id}`, { method: 'PATCH', token: adm3, body: { roleId: cr.json.id } });
check('não remove perfil com utilizadores (409)', (await api(`/api/roles/${cr.json.id}`, { method: 'DELETE', token: adm3 })).status === 409);
await api(`/api/users/${u1.json.id}`, { method: 'PATCH', token: adm3, body: { roleId: role('employee').id } });
check('remove perfil sem utilizadores', (await api(`/api/roles/${cr.json.id}`, { method: 'DELETE', token: adm3 })).status === 200);
check('perfil de sistema não removível', (await api(`/api/roles/${role('employee').id}`, { method: 'DELETE', token: adm3 })).status === 400);

console.log('[Documentos: fichas, comprovativos e evidências]');
const adm4 = await adminLogin();
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const tA = await api('/api/tickets', { method: 'POST', token: adm4, body: { title: 'Pedido com ficha', description: 'x', category: 'Acessos' } });
const up1 = await upload(`/api/attachments?entityType=ticket&entityId=${tA.json.id}&category=${encodeURIComponent('Ficha assinada')}`, adm4, 'Ficha assinada.pdf', pdf);
check('carregar ficha assinada (PDF)', up1.status === 201 && up1.json?.category === 'Ficha assinada' && up1.json?.sha256?.length === 64, JSON.stringify(up1.json));
const lst = await api(`/api/attachments?entityType=ticket&entityId=${tA.json.id}`, { token: adm4 });
check('listar documentos do registo', lst.json?.attachments?.length === 1 && !('content' in lst.json.attachments[0]));
const dl = await fetch(`${BASE}/api/attachments/${up1.json.id}/download`, { headers: { Authorization: `Bearer ${adm4}` } });
const dlBuf = Buffer.from(await dl.arrayBuffer());
check('descarregar documento íntegro (download forçado, sandbox, nosniff)', dlBuf.equals(pdf) && /attachment/.test(dl.headers.get('content-disposition') || '') && /sandbox/.test(dl.headers.get('content-security-policy') || '') && dl.headers.get('x-content-type-options') === 'nosniff');
check('tipo não permitido (.exe) rejeitado', (await upload(`/api/attachments?entityType=ticket&entityId=${tA.json.id}`, adm4, 'virus.exe', Buffer.from('MZ\x90\x00'))).status === 400);
check('extensão falsa (.pdf com conteúdo HTML) rejeitada', (await upload(`/api/attachments?entityType=ticket&entityId=${tA.json.id}`, adm4, 'falso.pdf', Buffer.from('<script>alert(1)</script>'))).status === 400);
check('ficheiro acima de 4 MB rejeitado', (await upload(`/api/attachments?entityType=ticket&entityId=${tA.json.id}`, adm4, 'grande.pdf', Buffer.concat([pdf, Buffer.alloc(4 * 1024 * 1024 + 10)]))).status >= 400);
const eml = Buffer.from('From: Cliente <cliente@exemplo.ao>\r\nTo: suporte@brave.co.ao\r\nSubject: Comprovativo de pagamento\r\nDate: Fri, 04 Dec 2026 10:00:00 +0100\r\nMessage-ID: <c1@exemplo.ao>\r\n\r\nSegue o comprovativo.\r\n');
const upE = await upload(`/api/attachments?entityType=ticket&entityId=${tA.json.id}&category=${encodeURIComponent('Comprovativo de email')}`, adm4, 'comprovativo.eml', eml);
check('anexar email como comprovativo (.eml) com metadados', upE.status === 201 && /Assunto: Comprovativo de pagamento/.test(upE.json?.description || ''), JSON.stringify(upE.json));
const colabEmail2 = `docs.${stamp}@brave.co.ao`;
const cu = await api('/api/users', { method: 'POST', token: adm4, body: { email: colabEmail2, fullName: 'Colab Docs', roleId: role('employee').id, initialPassword: tempPwd } });
const colabTok = await firstLogin(colabEmail2, tempPwd, empPwd);
check('colaborador não vê documentos de ticket alheio', (await api(`/api/attachments?entityType=ticket&entityId=${tA.json.id}`, { token: colabTok })).status === 404);
check('colaborador não descarrega documento alheio', (await fetch(`${BASE}/api/attachments/${up1.json.id}/download`, { headers: { Authorization: `Bearer ${colabTok}` } })).status === 404);
check('colaborador não visualiza documento alheio', (await fetch(`${BASE}/api/attachments/${up1.json.id}/view`, { headers: { Authorization: `Bearer ${colabTok}` } })).status === 404);
check('visualização sem sessão recusada', (await fetch(`${BASE}/api/attachments/${up1.json.id}/view`)).status === 401);
const vw = await fetch(`${BASE}/api/attachments/${up1.json.id}/view`, { headers: { Authorization: `Bearer ${adm4}` } });
const vwBuf = Buffer.from(await vw.arrayBuffer());
check('visualizar na plataforma: bytes íntegros, sem execução pelo browser', vwBuf.equals(pdf) && vw.headers.get('content-type') === 'application/octet-stream' && /sandbox/.test(vw.headers.get('content-security-policy') || '') && vw.headers.get('x-file-type') === 'application/pdf' && vw.headers.get('cache-control') === 'no-store');
const vwAudit = await api('/api/admin/overview', { token: adm4 });
check('visualização registada na auditoria', JSON.stringify(vwAudit.json || '').includes('ATTACHMENT_VIEW'), String(vwAudit.status));
const ownT = await api('/api/tickets', { method: 'POST', token: colabTok, body: { title: 'Meu pedido', description: 'x', category: 'Acessos' } });
const upOwn = await upload(`/api/attachments?entityType=ticket&entityId=${ownT.json.id}&category=${encodeURIComponent('Ficha assinada')}`, colabTok, 'ficha.pdf', pdf);
check('colaborador carrega ficha no seu próprio ticket', upOwn.status === 201);
check('colaborador não remove documento de outro', (await api(`/api/attachments/${up1.json.id}`, { method: 'DELETE', token: colabTok })).status >= 403);
check('autor remove o seu documento (24h)', (await api(`/api/attachments/${upOwn.json.id}`, { method: 'DELETE', token: colabTok })).status === 200);
const srs = await api('/api/service-requests', { token: adm4 });
const sr0 = srs.json?.[0];
check('ficha num pedido de serviço/acesso', (await upload(`/api/attachments?entityType=service_request&entityId=${sr0.id}&category=${encodeURIComponent('Ficha assinada')}`, adm4, 'pedido-acesso.pdf', pdf)).status === 201);
const chs = await api('/api/changes', { token: adm4 });
check('autorização numa mudança (RFC)', (await upload(`/api/attachments?entityType=change&entityId=${chs.json[0].id}&category=${encodeURIComponent('Autorização')}`, adm4, 'autorizacao-cab.pdf', pdf)).status === 201);
check('tipo de registo inválido → 400', (await api('/api/attachments?entityType=users&entityId=1', { token: adm4 })).status === 400);

console.log('[Incidentes por email com resposta automática]');
const cfgPatch = await api('/api/integrations-hub/email', { method: 'PATCH', token: adm4, body: {
  inboundEnabled: true, autoReplyEnabled: true, emailTicketType: 'Incidente', allowedSenderDomains: 'brave.co.ao, exemplo.ao',
  smtpEnabled: Boolean(SMTP_PORT), smtpHost: '127.0.0.1', smtpPort: SMTP_PORT || 2525, smtpEncryption: 'NENHUMA', smtpUser: '', senderEmail: 'servicedesk@brave.co.ao', inboundMailbox: 'suporte@brave.co.ao',
} });
const mailKey = cfgPatch.json?.generatedMailSecret;
check('configurar recepção de email', cfgPatch.status === 200 && Boolean(mailKey), JSON.stringify(cfgPatch.json).slice(0, 200));
const mime = (from, subject, msgId, extraHeaders = '', body = 'A impressora do piso 2 não imprime.', attach = '') => Buffer.from(
  `From: Utilizador <${from}>\r\nTo: suporte@brave.co.ao\r\nSubject: ${subject}\r\nMessage-ID: ${msgId}\r\nDate: ${new Date().toUTCString()}\r\nMIME-Version: 1.0\r\n${extraHeaders}` +
  (attach ? `Content-Type: multipart/mixed; boundary="b1"\r\n\r\n--b1\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n${attach}--b1--\r\n` : `Content-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n`)).toString('base64');
const inbound = (raw, key = mailKey) => api('/api/integrations/inbound-email', { method: 'POST', headers: { 'X-MailGateway-Key': key || '' }, body: { rawMime: raw } });
check('webhook de email sem chave → 401', (await inbound(mime(colabEmail2, 'x', `<k${stamp}@x>`), 'errada')).status === 401);
const pdfPart = `--b1\r\nContent-Type: application/pdf; name="relatorio.pdf"\r\nContent-Disposition: attachment; filename="relatorio.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n${pdf.toString('base64')}\r\n--b1\r\nContent-Type: application/octet-stream; name="setup.exe"\r\nContent-Disposition: attachment; filename="setup.exe"\r\nContent-Transfer-Encoding: base64\r\n\r\nTVqQAAMAAAAEAAAA\r\n`;
const m1 = await inbound(mime(colabEmail2, 'Impressora avariada', `<m1.${stamp}@brave.co.ao>`, '', 'A impressora do piso 2 não imprime.', pdfPart));
check('email abre incidente', m1.status === 201 && m1.json?.action === 'created' && /^TKT-/.test(m1.json?.ticketNumber || ''), JSON.stringify(m1.json));
check('anexos do email guardados no ticket (exe bloqueado)', m1.json?.attachmentsStored === 2 && m1.json?.attachmentsSkipped?.some((x) => x.startsWith('setup.exe')));
const tk = (await api(`/api/tickets/${m1.json.ticketId}/dossier`, { token: adm4 })).json?.ticket;
check('ticket criado como Incidente associado ao colaborador', tk?.type === 'Incidente' && tk?.category === 'Submissão por Email' && tk?.requesterName === 'Utilizador');
if (SMTP_PORT) {
  const got = await waitFor(() => sentMail.some((m) => (m.subject || '').includes(m1.json.ticketNumber)));
  const reply = sentMail.find((m) => (m.subject || '').includes(m1.json.ticketNumber));
  check('resposta automática enviada com nº do ticket', got && m1.json.autoReplied === true && reply?.to?.text?.includes(colabEmail2));
  check('resposta automática marcada (Auto-Submitted, In-Reply-To)', reply?.headers?.get('auto-submitted') === 'auto-replied' && reply?.inReplyTo === `<m1.${stamp}@brave.co.ao>`);
}
check('email repetido (mesmo Message-ID) não duplica', (await inbound(mime(colabEmail2, 'Impressora avariada', `<m1.${stamp}@brave.co.ao>`))).json?.action === 'duplicate');
const m2 = await inbound(mime(colabEmail2, `RE: [${m1.json.ticketNumber}] Recebemos o seu pedido`, `<m2.${stamp}@brave.co.ao>`, '', 'Já experimentei reiniciar.\r\n\r\nEm 5 dez 2026, Service Desk escreveu:\r\n> texto antigo'));
const dos = (await api(`/api/tickets/${m1.json.ticketId}/dossier`, { token: adm4 })).json;
check('resposta com [TKT-…] vira comentário (sem histórico citado)', m2.json?.action === 'commented' && dos.comments.some((c) => c.body === 'Já experimentei reiniciar.'));
const m3 = await inbound(mime(`intruso.${stamp}@exemplo.ao`, `RE: [${m1.json.ticketNumber}] quero ver`, `<m3.${stamp}@exemplo.ao>`));
check('terceiro com o nº do ticket não escreve no ticket alheio', m3.json?.action === 'created' && m3.json?.ticketId !== m1.json.ticketId);
const before = sentMail.length;
const m4 = await inbound(mime(`robot.${stamp}@exemplo.ao`, 'Out of office', `<m4.${stamp}@exemplo.ao>`, 'Auto-Submitted: auto-replied\r\n'));
check('email automático não recebe resposta (anti-loop)', m4.json?.autoReplied === false && /Auto-Submitted/.test(m4.json?.detail || ''));
const m5 = await inbound(mime(`alguem@gmail.com`, 'Spam', `<m5.${stamp}@gmail.com>`));
check('domínio não autorizado rejeitado', m5.status === 422 && m5.json?.action === 'rejected');
const m6 = await inbound(mime('servicedesk@brave.co.ao', `[${m1.json.ticketNumber}] eco`, `<m6.${stamp}@brave.co.ao>`));
check('emails da própria plataforma ignorados (anti-loop)', m6.json?.action === 'rejected');
if (SMTP_PORT) check('sem respostas automáticas extra', sentMail.length - before <= 1, `+${sentMail.length - before}`);
const stw = await api('/api/integrations/inbound-email', { method: 'POST', headers: { 'X-MailGateway-Key': mailKey }, body: { fromEmail: colabEmail2, subject: 'Formato estruturado', bodyText: 'Sem MIME', messageId: `<s1.${stamp}@x>`, attachments: [{ fileName: 'evidencia.png', contentBase64: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64') }] } });
check('webhook em formato estruturado (JSON + anexos base64)', stw.status === 201 && stw.json?.attachmentsStored === 2, JSON.stringify(stw.json));
const lg = await api('/api/integrations/email/log', { token: adm4 });
check('registo de emails (entrada e respostas)', lg.status === 200 && lg.json.some((r) => r.action === 'created') && (!SMTP_PORT || lg.json.some((r) => r.action === 'auto_reply')));
check('poll IMAP sem autorização → 401', (await api('/api/integrations/email/poll', { method: 'POST', headers: { 'X-Session-Transport': '' } })).status === 401);
const pl = await api('/api/integrations/email/poll', { method: 'POST', token: adm4 });
check('poll IMAP desactivado responde sem erro', pl.status === 200 && /desactivada/.test(pl.json?.detail || ''));


console.log('[Notificações, fornecedores, financeiro e formação]');
const allN = await api('/api/notifications', { token: adm4 });
check('master vê notificações de todos os utilizadores', allN.status === 200 && allN.json.some((n) => n.isOwn === false) && allN.json.every((n) => 'recipientName' in n), `n=${allN.json?.length}`);
const colabN = await api('/api/notifications', { token: colabTok });
check('utilizador comum só vê as suas notificações', colabN.status === 200 && colabN.json.every((n) => n.isOwn === true && n.recipientName === undefined));
if (allN.json?.find((n) => n.isOwn === false)) {
  const other = allN.json.find((n) => n.isOwn === false);
  check('master não marca como lida a notificação de outro', (await api(`/api/notifications/${other.id}/read`, { method: 'PATCH', token: adm4 })).status === 404);
}
check('email recebido notifica a equipa (sem difusão anónima)', allN.json.filter((n) => n.eventType === 'Ticket Aberto por Email').every((n) => n.userId !== null));

const pv = await api('/api/vendors', { method: 'POST', token: adm4, body: { name: `Proposta ${stamp}`, status: 'Proposta recebida', proposalSubject: 'Licenças', proposalDate: '2026-12-01', proposalValue: '1500000', proposalCurrency: 'AOA' } });
check('regista fornecedor só com proposta', pv.status === 201 && pv.json?.status === 'Proposta recebida' && Number(pv.json?.proposalValue) === 1500000, JSON.stringify(pv.json));
check('estado de fornecedor inválido → 400', (await api(`/api/vendors/${pv.json.id}`, { method: 'PATCH', token: adm4, body: { status: 'Qualquer' } })).status === 400);
const pv2 = await api(`/api/vendors/${pv.json.id}`, { method: 'PATCH', token: adm4, body: { status: 'Activo', performanceScore: 80 } });
check('fornecedor passa de proposta a activo', pv2.status === 200 && pv2.json?.status === 'Activo');
check('proposta anexada ao fornecedor', (await upload(`/api/attachments?entityType=vendor&entityId=${pv.json.id}&category=Proposta`, adm4, 'proposta.pdf', pdf)).status === 201);
const ct = await api('/api/contracts', { method: 'POST', token: adm4, body: { vendorId: pv.json.id, title: 'Contrato e2e', contractValue: '1000', endDate: '2027-06-30' } });
check('contrato assinado anexado', (await upload(`/api/attachments?entityType=contract&entityId=${ct.json.id}&category=${encodeURIComponent('Contrato assinado')}`, adm4, 'contrato.pdf', pdf)).status === 201);
const rn = await api(`/api/contracts/${ct.json.id}`, { method: 'PATCH', token: adm4, body: { renewYears: 1, status: 'Vigente' } });
check('renovação +1 ano calcula a nova data', rn.json?.endDate === '2028-06-30', rn.json?.endDate);
const fr = await api('/api/financial', { method: 'POST', token: adm4, body: { description: 'Licenças e2e', budgetAmount: '1000', actualAmount: '900', vendorId: pv.json.id, contractId: ct.json.id, status: 'Aprovado' } });
check('lançamento financeiro com contrato', fr.status === 201 && fr.json?.contractId === ct.json.id);
const fd = await api(`/api/financial/${fr.json.id}`, { token: adm4 });
check('detalhe financeiro mostra contrato e documentos do contrato', fd.status === 200 && fd.json?.contract?.id === ct.json.id && fd.json.documents.contract.some((d) => d.category === 'Contrato assinado'));
const fp = await api(`/api/financial/${fr.json.id}`, { method: 'PATCH', token: adm4, body: { status: 'Pago', invoiceRef: 'FT 2026/1' } });
check('actualiza estado do lançamento', fp.json?.status === 'Pago' && fp.json?.invoiceRef === 'FT 2026/1');
const cnt = await api('/api/attachments/counts?entityType=contract', { token: adm4 });
check('contagem de documentos por contrato', cnt.json?.[ct.json.id]?.contracts === 1);
check('colaborador sem acesso ao financeiro', (await api(`/api/financial/${fr.json.id}`, { token: colabTok })).status === 403);
check('colaborador sem acesso às contagens de contratos', (await api('/api/attachments/counts?entityType=contract', { token: colabTok })).status === 403);
check('contagens só para tipos permitidos', (await api('/api/attachments/counts?entityType=ticket', { token: adm4 })).status === 400);

const tr = await api('/api/trainings', { method: 'POST', token: adm4, body: { title: 'Formação e2e', area: 'Cloud', startDate: '2027-01-10', endDate: '2027-01-12', hours: '16', cost: '500', currency: 'USD', capacity: 1 } });
check('regista formação', tr.status === 201 && /^FORM-\d{4}-\d{3}$/.test(tr.json?.code || ''), JSON.stringify(tr.json));
check('datas incoerentes rejeitadas', (await api(`/api/trainings/${tr.json.id}`, { method: 'PATCH', token: adm4, body: { endDate: '2027-01-01' } })).status === 400);
const tp = await api(`/api/trainings/${tr.json.id}/participants`, { method: 'POST', token: adm4, body: { participantName: 'Formando Externo' } });
check('inscreve participante', tp.status === 201);
check('lotação respeitada', (await api(`/api/trainings/${tr.json.id}/participants`, { method: 'POST', token: adm4, body: { participantName: 'Outro' } })).status === 409);
const tpu = await api(`/api/training-participants/${tp.json.id}`, { method: 'PATCH', token: adm4, body: { attendance: 'Concluiu', score: '88', certificateCode: 'CERT-1' } });
check('regista conclusão e certificado', tpu.json?.attendance === 'Concluiu' && tpu.json?.certificateCode === 'CERT-1');
check('certificado anexado à formação', (await upload(`/api/attachments?entityType=training&entityId=${tr.json.id}&category=Certificado`, adm4, 'certificado.pdf', pdf)).status === 201);
const tl = await api('/api/trainings', { token: adm4 });
check('lista de formações com contagens', tl.json?.find((t) => t.id === tr.json.id)?.completed === 1);
check('colaborador sem acesso à formação', (await api('/api/trainings', { token: colabTok })).status === 403);


console.log('[Políticas & normativos, ticket como entrada única]');
const redEmail = `redactor.${stamp}@brave.co.ao`;
await api('/api/users', { method: 'POST', token: adm4, body: { email: redEmail, fullName: 'Redactor GRC', roleId: role('sec_manager').id, initialPassword: tempPwd } });
const red0 = await firstLogin(redEmail, tempPwd, empPwd);
check('perfil de segurança sem MFA fica bloqueado', (await api('/api/policies', { token: red0 })).json?.code === 'MFA_SETUP_REQUIRED');
const redSetup = await api('/api/auth/mfa/setup', { method: 'POST', token: red0, body: {} });
await api('/api/auth/mfa/confirm', { method: 'POST', token: red0, body: { code: totp(redSetup.json.secret) } });
const red = red0;
const pol = await api('/api/policies', { method: 'POST', token: red, body: { docType: 'Política', title: 'Política de Teste e2e', content: '# Objectivo\nTeste.', audience: 'Todos', requiresAck: true } });
check('cria política em rascunho', pol.status === 201 && pol.json?.status === 'Rascunho' && /^POL-\d{4}-\d{3}$/.test(pol.json?.code || ''), JSON.stringify(pol.json));
check('colaborador não gere normativos', (await api('/api/policies', { method: 'POST', token: colabTok, body: { title: 'x x x' } })).status === 403);
check('não publica sem aprovação', (await api(`/api/policies/${pol.json.id}/publish`, { method: 'POST', token: adm4 })).status === 409);
check('submete para aprovação', (await api(`/api/policies/${pol.json.id}/submit`, { method: 'POST', token: red })).json?.status === 'Em revisão');
check('quem redigiu não aprova (segregação)', (await api(`/api/policies/${pol.json.id}/approve`, { method: 'POST', token: red })).status === 403);
check('outro aprovador aprova', (await api(`/api/policies/${pol.json.id}/approve`, { method: 'POST', token: adm4 })).json?.status === 'Aprovado');
check('texto bloqueado depois de aprovado', (await api(`/api/policies/${pol.json.id}`, { method: 'PATCH', token: red, body: { content: 'mudado' } })).status === 409);
check('publica', (await api(`/api/policies/${pol.json.id}/publish`, { method: 'POST', token: adm4 })).json?.status === 'Publicado');
const pubList = await api('/api/policies/published', { token: colabTok });
const mine = pubList.json?.find((p) => p.id === pol.json.id);
check('colaborador vê a política publicada por confirmar', Boolean(mine) && mine.acknowledgedAt === null);
check('colaborador lê o conteúdo', (await api(`/api/policies/${pol.json.id}/read`, { token: colabTok })).json?.content === '# Objectivo\nTeste.');
check('confirma leitura', (await api(`/api/policies/${pol.json.id}/acknowledge`, { method: 'POST', token: colabTok })).status === 200);
const det = await api(`/api/policies/${pol.json.id}`, { token: adm4 });
check('gestor vê quem confirmou', det.json?.readers?.some((r) => r.acknowledgedAt) && det.json?.publishedVersion === 1);
const nv = await api(`/api/policies/${pol.json.id}/new-version`, { method: 'POST', token: red, body: { note: 'revisão anual' } });
check('nova versão volta a rascunho (v2)', nv.json?.status === 'Rascunho' && nv.json?.version === 2);
check('v1 continua em vigor para os leitores', (await api(`/api/policies/${pol.json.id}/read`, { token: colabTok })).json?.version === 1);
const memoDept = await api('/api/policies', { method: 'POST', token: adm4, body: { docType: 'Memorando', title: 'Memo só para um departamento', audience: 'Departamento', departmentId: 999999, content: 'x' } });
check('departamento inexistente rejeitado', memoDept.status === 400);

const incNew = await api('/api/incidents', { method: 'POST', token: adm4, body: { title: 'Incidente directo e2e', description: 'Sem ticket prévio', severity: 'Alta' } });
check('incidente criado no módulo abre ticket no Service Desk', incNew.status === 201 && incNew.json?.ticketId && /^TKT-/.test(incNew.json?.ticketNumber || ''), JSON.stringify(incNew.json));
const tkE = await api('/api/tickets', { method: 'POST', token: adm4, body: { title: 'Servidor lento e2e', description: 'Lentidão generalizada', category: 'Infra-estrutura', impact: 'Alto', urgency: 'Alta' } });
const escl = await api(`/api/tickets/${tkE.json.id}/escalate-incident`, { method: 'POST', token: adm4, body: { isMajor: true } });
check('escala ticket para Major Incident', escl.status === 201 && escl.json?.ticketId === tkE.json.id && escl.json?.isMajor === true);
check('não escala duas vezes', (await api(`/api/tickets/${tkE.json.id}/escalate-incident`, { method: 'POST', token: adm4 })).status === 409);
const dosE = await api(`/api/tickets/${tkE.json.id}/dossier`, { token: adm4 });
check('dossiê mostra o incidente ligado', dosE.json?.linked?.incident?.code === escl.json.incidentCode);
await api(`/api/incidents/${escl.json.id}`, { method: 'PATCH', token: adm4, body: { status: 'Resolvido' } });
const tkAfter = await api(`/api/tickets/${tkE.json.id}/dossier`, { token: adm4 });
check('resolver o incidente resolve o ticket', tkAfter.json?.ticket?.status === 'Resolvido');
const tk2 = await api('/api/tickets', { method: 'POST', token: adm4, body: { title: 'Preciso de acesso ao BI', description: 'Acesso ao relatório', category: 'Acessos', type: 'Pedido' } });
const conv = await api(`/api/tickets/${tk2.json.id}/convert-request`, { method: 'POST', token: adm4, body: {} });
check('converte ticket em pedido de serviço', conv.status === 201 && conv.json?.ticketId === tk2.json.id);
await api(`/api/service-requests/${conv.json.id}`, { method: 'PATCH', token: adm4, body: { approvalStatus: 'Rejeitado' } });
check('pedido rejeitado encerra o ticket', (await api(`/api/tickets/${tk2.json.id}/dossier`, { token: adm4 })).json?.ticket?.status === 'Encerrado');
const srNew = await api('/api/service-requests', { method: 'POST', token: adm4, body: { requestType: 'Novo portátil e2e' } });
check('pedido criado no módulo abre ticket', srNew.status === 201 && srNew.json?.ticketId && /^TKT-/.test(srNew.json?.ticketNumber || ''));
const refs = await api(`/api/tickets/refs?ids=${incNew.json.ticketId},${srNew.json.ticketId}`, { token: adm4 });
check('referências de tickets', Boolean(refs.json?.[incNew.json.ticketId]?.ticketNumber));
const colabRefs = await api(`/api/tickets/refs?ids=${incNew.json.ticketId}`, { token: colabTok });
check('colaborador não vê tickets de outros nas referências', colabRefs.status === 403 || Object.keys(colabRefs.json || {}).length === 0);
const ciCreate = await api('/api/cmdb/items', { method: 'POST', token: adm4, body: { name: 'CI e2e', assetId: 1 } });
check('CI associado a activo', ciCreate.status === 201 && ciCreate.json?.assetId === 1);

// ── Ciclo de vida do incidente (portal → classificação → atribuição → investigação → resolução → indicadores)
const pOpt = await api('/api/portal/options', { token: colabTok });
check('portal: opções de impacto e urgência', pOpt.status === 200 && pOpt.json?.impacts?.length === 3 && pOpt.json?.urgencies?.length === 3);
const pt = await api('/api/portal/tickets', { method: 'POST', token: colabTok, body: { type: 'Incidente', title: 'Base de dados de apólices não responde', description: 'Erro de ligação à base de dados ao emitir apólices', impact: 'Vários departamentos ou clientes', urgency: 'Não consigo trabalhar' } });
check('portal: colaborador abre ticket (canal Portal, por classificar)', pt.status === 201 && pt.json?.channel === 'Portal' && !pt.json?.classifiedAt, JSON.stringify(pt.json));
const myList = await api('/api/portal/tickets', { token: colabTok });
check('portal: lista mostra o pedido com o ciclo de vida', myList.json?.some((t) => t.id === pt.json.id && t.lifecycle?.length === 6));
const otherPortal = await api(`/api/portal/tickets/${tkE.json.id}`, { token: colabTok });
check('portal: colaborador não abre tickets de outros', otherPortal.status === 403 || otherPortal.status === 404);
check('portal: colaborador não classifica', (await api(`/api/tickets/${pt.json.id}/classify`, { method: 'POST', token: colabTok, body: { category: 'Bases de dados', impact: 'Alto', urgency: 'Alta' } })).status === 403);
const cls = await api(`/api/tickets/${pt.json.id}/classify`, { method: 'POST', token: adm4, body: { category: 'Bases de dados', impact: 'Alto', urgency: 'Alta', critical: true } });
const clt = cls.json?.ticket;
check('classificação: crítico define prioridade e SLA', cls.status === 200 && clt?.priority === 'Crítica' && Boolean(clt?.classifiedAt) && Boolean(clt?.resolutionDueAt), JSON.stringify(cls.json));
check('atribuição automática: equipa da regra e técnico', Boolean(clt?.teamId) && Boolean(clt?.routingRuleId) && Boolean(clt?.assigneeId) && Boolean(clt?.assignedAt), JSON.stringify(cls.json));
check('investigação: checklist por omissão (logs, integrações, BD, disponibilidade)', clt?.investigationJson?.length === 4);
const blocked = await api(`/api/tickets/${pt.json.id}/resolve`, { method: 'POST', token: adm4, body: { resolutionCode: 'Corrigido', resolutionSummary: 'Reiniciado o serviço de base de dados.' } });
check('resolução: incidente crítico com verificações pendentes é bloqueado', blocked.status === 409 || blocked.status === 400);
const inv = await api(`/api/tickets/${pt.json.id}/investigation`, { method: 'PATCH', token: adm4, body: { checks: [
  { key: 'logs', status: 'Anomalia detectada', notes: 'Timeouts no pool de ligações' },
  { key: 'integrations', status: 'Sem anomalia' }, { key: 'database', status: 'Anomalia detectada' }, { key: 'availability', status: 'Sem anomalia' },
] } });
check('investigação: registo das verificações e início da investigação', inv.status === 200 && Boolean(inv.json?.investigationStartedAt) && inv.json?.status === 'Em progresso', JSON.stringify(inv.json));
check('investigação: estado inválido rejeitado', (await api(`/api/tickets/${pt.json.id}/investigation`, { method: 'PATCH', token: adm4, body: { checks: [{ key: 'logs', status: 'Talvez' }] } })).status === 400);
check('resolução: resumo curto rejeitado', (await api(`/api/tickets/${pt.json.id}/resolve`, { method: 'POST', token: adm4, body: { resolutionCode: 'Corrigido', resolutionSummary: 'ok' } })).status === 400);
const meta = await api('/api/ticket-flow/meta', { token: adm4 });
const code = meta.json?.resolutionCodes?.[0];
const res1 = await api(`/api/tickets/${pt.json.id}/resolve`, { method: 'POST', token: adm4, body: { resolutionCode: code, resolutionSummary: 'Aumentado o pool de ligações e reiniciado o serviço.', rootCause: 'Pool saturado', createKb: true } });
check('resolução: resolvido, documentado e artigo na base de conhecimento', res1.status === 200 && res1.json?.status === 'Resolvido' && Boolean(res1.json?.kbArticleId), JSON.stringify(res1.json));
const reo = await api(`/api/portal/tickets/${pt.json.id}/reopen`, { method: 'POST', token: colabTok, body: { reason: 'Voltou a falhar esta manhã' } });
check('portal: requerente reabre com motivo', reo.status === 200 && reo.json?.status === 'Reaberto', JSON.stringify(reo.json));
await api(`/api/tickets/${pt.json.id}/resolve`, { method: 'POST', token: adm4, body: { resolutionCode: code, resolutionSummary: 'Corrigida a configuração do pool em definitivo.' } });
const conf = await api(`/api/portal/tickets/${pt.json.id}/confirm`, { method: 'POST', token: colabTok, body: { satisfactionScore: 5 } });
check('portal: requerente confirma e o ticket fecha', conf.status === 200 && conf.json?.status === 'Encerrado' && conf.json?.satisfactionScore === 5, JSON.stringify(conf.json));
const pDet = await api(`/api/portal/tickets/${pt.json.id}`, { token: colabTok });
check('portal: ciclo de vida completo', pDet.json?.ticket?.lifecycle?.every((s) => Boolean(s.at)), JSON.stringify(pDet.json?.ticket?.lifecycle));
const kpis = await api('/api/service-desk/kpis?days=30', { token: adm4 });
check('indicadores: SLA, MTTR, pendentes e produtividade', kpis.status === 200 && 'slaCompliancePct' in (kpis.json || {}) && 'mttrHours' in (kpis.json || {}) && Array.isArray(kpis.json?.productivity) && typeof kpis.json?.totals?.open === 'number', JSON.stringify(kpis.json)?.slice(0, 300));
check('indicadores: colaborador sem acesso', (await api('/api/service-desk/kpis', { token: colabTok })).status === 403);
const rules = await api('/api/routing-rules', { token: adm4 });
check('regras de encaminhamento por omissão', rules.json?.length >= 9);
const nr = await api('/api/routing-rules', { method: 'POST', token: adm4, body: { name: 'Regra e2e', teamId: rules.json[0].teamId, matchCategory: 'E2E', sortOrder: 5 } });
check('admin cria regra de encaminhamento', nr.status === 201);
check('admin altera regra', (await api(`/api/routing-rules/${nr.json.id}`, { method: 'PATCH', token: adm4, body: { active: false } })).json?.active === false);
check('colaborador não cria regras', (await api('/api/routing-rules', { method: 'POST', token: colabTok, body: { name: 'Regra intrusa', teamId: 1 } })).status === 403);
const dosLc = await api(`/api/tickets/${pt.json.id}/dossier`, { token: adm4 });
check('dossiê: reaberturas contadas e confirmação do requerente', dosLc.json?.ticket?.reopenCount === 1 && Boolean(dosLc.json?.ticket?.requesterConfirmedAt) && dosLc.json?.lifecycle?.length === 6);
check('admin apaga regra', (await api(`/api/routing-rules/${nr.json.id}`, { method: 'DELETE', token: adm4 })).status === 200);

// ── Suite ITSM: SLA proactivo, recorrência, eventos, mudanças, pedidos multi-tarefa, licenças, finanças, GRC, projectos
const yr = new Date().getFullYear();
const tdy = new Date().toISOString().slice(0, 10);
const plusDays = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

// SLA em risco e execução das automatismos
const atRisk = await api('/api/sla/at-risk', { token: adm4 });
check('SLA: lista de tickets em risco', atRisk.status === 200 && Array.isArray(atRisk.json?.rows) && typeof atRisk.json?.totals?.breached === 'number');
check('SLA: colaborador sem acesso à lista em risco', (await api('/api/sla/at-risk', { token: colabTok })).status === 403);
const auto = await api('/api/automation/run', { method: 'POST', token: adm4 });
check('automatismos: escalonamento SLA, fecho, recorrência e renovações', auto.status === 200 && auto.json?.sla && 'renewalAlerts' in auto.json, JSON.stringify(auto.json));

// Incidentes recorrentes → problema
const rec = [];
for (let i = 0; i < 3; i++) {
  const t = await api('/api/tickets', { method: 'POST', token: adm4, body: { title: `Impressora rede piso ${i + 2} sem imprimir spooler`, description: 'Spooler pára e a impressora de rede deixa de imprimir', category: 'Equipamentos', impact: 'Baixo', urgency: 'Média', type: 'Incidente' } });
  rec.push(t.json.id);
}
const recur = await api('/api/problems/recurrence', { token: adm4 });
const cl = recur.json?.find((c) => rec.every((rid) => c.tickets.some((t) => t.id === rid)));
check('recorrência: três incidentes semelhantes agrupados', Boolean(cl), JSON.stringify(recur.json)?.slice(0, 300));
const prb = await api('/api/problems/from-recurrence', { method: 'POST', token: adm4, body: { ticketIds: rec } });
check('recorrência: problema aberto e incidentes ligados', prb.status === 201 && prb.json?.linkedIncidentIds?.length === 3, JSON.stringify(prb.json));
check('recorrência: incidentes ligados saem da lista', !(await api('/api/problems/recurrence', { token: adm4 })).json?.some((c) => c.tickets.some((t) => rec.includes(t.id))));

// Gestão de eventos
const ev1 = await api('/api/events', { method: 'POST', token: adm4, body: { source: 'Zabbix', node: 'SRV-CORE-DB01', severity: 'Crítico', message: 'Disco /data a 98% de ocupação' } });
check('eventos: crítico cria incidente automaticamente', ev1.status === 201 && ev1.json?.action === 'Criar incidente' && Boolean(ev1.json?.event?.ticketId) && Boolean(ev1.json?.event?.incidentId), JSON.stringify(ev1.json));
const ev2 = await api('/api/events', { method: 'POST', token: adm4, body: { source: 'Zabbix', node: 'SRV-CORE-DB01', severity: 'Crítico', message: 'Disco /data a 99% de ocupação' } });
check('eventos: repetição é deduplicada (sem novo ticket)', ev2.json?.outcome === 'deduplicated' && ev2.json?.event?.occurrences === 2 && ev2.json?.event?.ticketId === ev1.json.event.ticketId, JSON.stringify(ev2.json));
const ev3 = await api('/api/events', { method: 'POST', token: adm4, body: { source: 'Zabbix', node: 'SRV-CORE-DB01', severity: 'Maior', message: 'Latência de I/O elevada' } });
check('eventos: alerta do mesmo nó correlaciona com o ticket aberto', ev3.json?.correlated === true && ev3.json?.event?.ticketId === ev1.json.event.ticketId, JSON.stringify(ev3.json));
const ev4 = await api('/api/events', { method: 'POST', token: adm4, body: { source: 'PRTG', node: 'SW-AGENCIA-07', severity: 'Aviso', message: 'CPU a 80%' } });
check('eventos: aviso só regista', ev4.json?.action === 'Apenas registar' && !ev4.json?.event?.ticketId);
const ok1 = await api('/api/events', { method: 'POST', token: adm4, body: { source: 'Zabbix', node: 'SRV-CORE-DB01', severity: 'Crítico', message: 'Disco /data a 97% de ocupação', state: 'ok' } });
check('eventos: recuperação fecha o evento', ok1.json?.outcome === 'resolved');
check('eventos: ingestão sem chave recusada', (await api('/api/events/ingest', { method: 'POST', body: { node: 'x', message: 'teste alerta' } })).status === 401);
const key = await api('/api/events/ingest-key', { method: 'POST', token: adm4 });
check('eventos: chave de integração gerada', key.status === 200 && /^evk_/.test(key.json?.key || ''));
const ing = await api('/api/events/ingest', { method: 'POST', headers: { 'X-Event-Key': key.json.key }, body: { events: [{ source: 'Azure Monitor', node: 'APP-PORTAL-MED', severity: 'Maior', message: 'HTTP 502 acima do limiar' }] } });
check('eventos: ingestão com chave cria incidente', ing.status === 202 && ing.json?.results?.[0]?.outcome === 'created' && Boolean(ing.json.results[0].ticketId), JSON.stringify(ing.json));
check('eventos: colaborador não vê eventos', (await api('/api/events', { token: colabTok })).status === 403);
const er = await api('/api/event-rules', { method: 'POST', token: adm4, body: { name: 'Regra e2e eventos', sortOrder: 1, action: 'Ignorar', matchText: 'teste-e2e-ignorar' } });
check('eventos: regra configurável', er.status === 201);
const ev5 = await api('/api/events', { method: 'POST', token: adm4, body: { node: 'X', severity: 'Crítico', message: 'teste-e2e-ignorar alerta' } });
check('eventos: regra "Ignorar" aplicada', ev5.json?.event?.status === 'Ignorado' && !ev5.json?.event?.ticketId);

// Mudanças: plano de testes, resultados e fecho com reversão
const chg = await api('/api/changes', { method: 'POST', token: adm4, body: { title: 'Upgrade e2e motor BD', description: 'Upgrade de versão', implementationPlan: 'Passos de upgrade', rollbackPlan: 'Restaurar snapshot', scheduledStart: plusDays(3), scheduledEnd: plusDays(3), maintenanceWindow: 'Domingo 02:00', changeType: 'Normal' } });
const cid = chg.json?.id;
await api(`/api/changes/${cid}`, { method: 'PATCH', token: adm4, body: { technicalApproval: 'Aprovada', businessApproval: 'Aprovada', cabStatus: 'Aprovado CAB' } });
check('mudanças: não agenda sem plano de testes', (await api(`/api/changes/${cid}`, { method: 'PATCH', token: adm4, body: { status: 'Agendada' } })).status === 409);
check('mudanças: não fecha sem testes aprovados', (await api(`/api/changes/${cid}/close`, { method: 'POST', token: adm4, body: { implementationOutcome: 'Sucesso', postValidation: 'Serviço validado pelos utilizadores' } })).status === 409);
check('mudanças: resultado exige plano e resultados', (await api(`/api/changes/${cid}/testing`, { method: 'PATCH', token: adm4, body: { testStatus: 'Aprovado em testes' } })).status === 400);
const tst = await api(`/api/changes/${cid}/testing`, { method: 'PATCH', token: adm4, body: { testPlan: 'Testes de regressão em homologação', testResults: 'Todos os 42 casos passaram', testStatus: 'Aprovado em testes' } });
check('mudanças: testes aprovados registados', tst.json?.testStatus === 'Aprovado em testes');
check('mudanças: agenda depois dos testes', (await api(`/api/changes/${cid}`, { method: 'PATCH', token: adm4, body: { status: 'Agendada' } })).json?.status === 'Agendada');
check('mudanças: revertida exige reversão executada', (await api(`/api/changes/${cid}/close`, { method: 'POST', token: adm4, body: { implementationOutcome: 'Revertida', postValidation: 'Erros após o upgrade', rollbackNotes: 'Snapshot restaurado' } })).status === 400);
const cls2 = await api(`/api/changes/${cid}/close`, { method: 'POST', token: adm4, body: { implementationOutcome: 'Revertida', postValidation: 'Erros após o upgrade no módulo de sinistros', rollbackExecuted: true, rollbackNotes: 'Snapshot restaurado às 03:10, serviço normal' } });
check('mudanças: fecho revertida → Falhada', cls2.status === 200 && cls2.json?.status === 'Falhada' && cls2.json?.rollbackExecuted === true, JSON.stringify(cls2.json));

// Pedidos multi-tarefa com aprovação por centro de custo
const cat = await api('/api/service-catalog', { token: adm4 });
const hw = (cat.json?.rows || cat.json || []).find((s) => s.code === 'SRV-HW-07');
const sr = await api('/api/service-requests', { method: 'POST', token: colabTok, body: { requestType: 'Solicitação de Portátil / Equipamento', catalogItemId: hw?.id } });
check('pedidos: tarefas do catálogo criadas e custo pendente', sr.status === 201 && sr.json?.costApprovalStatus === 'Pendente', JSON.stringify(sr.json));
const ful = await api(`/api/service-requests/${sr.json.id}/fulfilment`, { token: adm4 });
check('pedidos: três tarefas sequenciais', ful.json?.tasks?.length === 3 && ful.json.tasks.every((t) => t.dependsOnPrevious));
check('pedidos: requerente não aprova o próprio custo', (await api(`/api/service-requests/${sr.json.id}/cost-approval`, { method: 'POST', token: colabTok, body: { decision: 'Aprovada' } })).status === 403);
await api(`/api/service-requests/${sr.json.id}`, { method: 'PATCH', token: adm4, body: { approvalStatus: 'Aprovado' } });
const [t1, t2, t3] = ful.json.tasks;
check('pedidos: não executa com custo pendente', (await api(`/api/request-tasks/${t1.id}`, { method: 'PATCH', token: adm4, body: { status: 'Em curso' } })).status === 409);
check('pedidos: aprovação do custo pelo aprovador financeiro', (await api(`/api/service-requests/${sr.json.id}/cost-approval`, { method: 'POST', token: adm4, body: { decision: 'Aprovada', note: 'Dentro do orçamento' } })).json?.costApprovalStatus === 'Aprovada');
check('pedidos: tarefa 2 bloqueada pela tarefa 1', (await api(`/api/request-tasks/${t2.id}`, { method: 'PATCH', token: adm4, body: { status: 'Em curso' } })).status === 409);
check('pedidos: não conclui o pedido com tarefas abertas', (await api(`/api/service-requests/${sr.json.id}`, { method: 'PATCH', token: adm4, body: { fulfillmentStatus: 'Concluído' } })).status === 409);
await api(`/api/request-tasks/${t1.id}`, { method: 'PATCH', token: adm4, body: { status: 'Concluída' } });
await api(`/api/request-tasks/${t2.id}`, { method: 'PATCH', token: adm4, body: { status: 'Concluída' } });
const lastTask = await api(`/api/request-tasks/${t3.id}`, { method: 'PATCH', token: adm4, body: { status: 'Concluída' } });
check('pedidos: última tarefa conclui o pedido e resolve o ticket', lastTask.json?.requestCompleted === true);
const srAfter = await api(`/api/service-requests/${sr.json.id}/fulfilment`, { token: adm4 });
check('pedidos: estado Concluído', srAfter.json?.request?.fulfillmentStatus === 'Concluído');

// Licenças de software
const lics = await api('/api/licenses', { token: adm4 });
check('licenças: lista com conformidade e expiração', lics.status === 200 && lics.json?.length >= 3 && 'compliance' in lics.json[0]);
const lic = await api('/api/licenses', { method: 'POST', token: adm4, body: { name: 'Licença e2e por dispositivo', licenseType: 'Por dispositivo', quantity: 1, unitCost: 1000, endDate: plusDays(20), renewalAlertDays: 30 } });
check('licenças: criada com estado "A expirar"', lic.status === 201);
check('licenças: por dispositivo exige activo', (await api(`/api/licenses/${lic.json.id}/assignments`, { method: 'POST', token: adm4, body: { userId: 1 } })).status === 400);
check('licenças: associada a activo', (await api(`/api/licenses/${lic.json.id}/assignments`, { method: 'POST', token: adm4, body: { assetId: 1 } })).status === 201);
check('licenças: sem direitos disponíveis bloqueia', (await api(`/api/licenses/${lic.json.id}/assignments`, { method: 'POST', token: adm4, body: { assetId: 2 } })).status === 409);
const licD = await api(`/api/licenses/${lic.json.id}`, { token: adm4 });
check('licenças: detalhe com utilização e estado', licD.json?.license?.used === 1 && licD.json?.license?.status === 'A expirar' && licD.json?.license?.compliance === 'No limite');
check('licenças: activo mostra licenças instaladas', (await api('/api/assets/1/licenses', { token: adm4 })).json?.some((x) => x.licenseId === lic.json.id));

// Finanças: orçamento, ordem de compra com segregação, investimento, custo por serviço
const bud = await api(`/api/budgets?year=${yr}`, { token: adm4 });
check('orçamento: rubricas do ano com execução', bud.status === 200 && bud.json?.rows?.length >= 4 && 'available' in bud.json.rows[0]);
const capexB = bud.json.rows.find((b) => b.recordType === 'CAPEX' && b.category === 'Infra-estrutura');
const po = await api('/api/purchase-orders', { method: 'POST', token: adm4, body: { title: 'Servidores e2e', budgetId: capexB.id, lines: [{ description: 'Servidor rack 2U', quantity: 2, unitPrice: 4500000, createAsset: true, assetCategory: 'Servidor' }], submit: true } });
check('compras: ordem submetida com total calculado', po.status === 201 && Number(po.json?.totalAmount) === 9000000 && po.json?.status === 'Pendente aprovação');
const big = await api('/api/purchase-orders', { method: 'POST', token: adm4, body: { title: 'Compra acima do orçamento e2e', budgetId: capexB.id, lines: [{ description: 'Datacenter', quantity: 1, unitPrice: 999999999 }], submit: true } });
check('compras: aprovação bloqueada por orçamento insuficiente', (await api(`/api/purchase-orders/${big.json.id}/approve`, { method: 'POST', token: adm4 })).status === 409);
check('compras: rejeição exige motivo', (await api(`/api/purchase-orders/${big.json.id}/reject`, { method: 'POST', token: adm4 })).status === 400);
check('compras: aprovada', (await api(`/api/purchase-orders/${po.json.id}/approve`, { method: 'POST', token: adm4 })).json?.status === 'Aprovada');
const bud2 = await api(`/api/budgets?year=${yr}`, { token: adm4 });
check('orçamento: valor comprometido reflecte a ordem aprovada', bud2.json.rows.find((b) => b.id === capexB.id)?.committed === 9000000);
check('compras: não recebe antes de encomendar', (await api(`/api/purchase-orders/${po.json.id}/receive`, { method: 'POST', token: adm4 })).status === 409);
await api(`/api/purchase-orders/${po.json.id}/order`, { method: 'POST', token: adm4 });
const rcv = await api(`/api/purchase-orders/${po.json.id}/receive`, { method: 'POST', token: adm4, body: { invoiceRef: 'FT 2026/123' } });
check('compras: recepção regista custo e cria activos', rcv.json?.status === 'Recebida' && /^FIN-/.test(rcv.json?.financialRecordRef || '') && rcv.json?.assetsCreated?.length === 2, JSON.stringify(rcv.json));
const bud3 = await api(`/api/budgets?year=${yr}`, { token: adm4 });
const b3 = bud3.json.rows.find((b) => b.id === capexB.id);
check('orçamento: custo real após recepção', b3?.actual >= 9000000 && b3?.committed === 0);
const invS = await api('/api/investments', { method: 'POST', token: adm4, body: { title: 'Migração para cloud e2e', capex: 100000000, annualOpex: 10000000, annualBenefit: 60000000, years: 5, discountRate: 15 } });
check('investimentos: VAL, TIR, ROI e payback calculados', invS.status === 201 && invS.json?.npv > 0 && invS.json?.paybackYears === 2 && invS.json?.irrPct > 15 && invS.json?.recommendation === 'Viável', JSON.stringify(invS.json));
const ca = await api(`/api/financial/cost-analysis?year=${yr}`, { token: adm4 });
check('custos: por serviço e por departamento', ca.status === 200 && Array.isArray(ca.json?.byService) && ca.json.byService.some((s) => s.licenses > 0) && Array.isArray(ca.json?.byDepartment));
check('custos: colaborador sem acesso', (await api('/api/financial/cost-analysis', { token: colabTok })).status === 403);

// GRC: controlos, testes, risco residual, obrigações
const ctls = await api('/api/controls', { token: adm4 });
check('GRC: biblioteca de controlos ligada a riscos', ctls.json?.length >= 4 && ctls.json.some((c) => c.riskIds.length));
const ctl = await api('/api/controls', { method: 'POST', token: adm4, body: { name: 'Controlo e2e de backups', controlType: 'Correctivo', frequency: 'Mensal', ownerName: 'Equipa de Backups', riskIds: [ctls.json[0].riskIds[0]] } });
check('GRC: controlo criado com próximo teste', ctl.status === 201 && Boolean(ctl.json?.nextTestDue));
check('GRC: teste ineficaz exige plano de acção', (await api(`/api/controls/${ctl.json.id}/tests`, { method: 'POST', token: adm4, body: { testDate: tdy, result: 'Ineficaz' } })).status === 400);
const ctS = await api(`/api/controls/${ctl.json.id}/tests`, { method: 'POST', token: adm4, body: { testDate: tdy, method: 'Reexecução', sampleSize: 25, exceptions: 0, result: 'Eficaz', evidenceRef: 'EV-BCK-001' } });
check('GRC: teste registado', ctS.status === 201);
const ctlD = await api(`/api/controls/${ctl.json.id}`, { token: adm4 });
check('GRC: eficácia operacional e próximo teste actualizados', ctlD.json?.control?.operatingEffectiveness === 'Eficaz' && ctlD.json?.control?.nextTestDue > tdy);
const resid = await api('/api/risks/residual', { token: adm4 });
const rr = resid.json?.find((r) => r.controls.length);
check('GRC: risco inerente vs residual sugerido', Boolean(rr) && rr.suggested.score <= rr.inherent.score);
check('GRC: residual acima do inerente rejeitado', (await api(`/api/risks/${rr.id}/residual`, { method: 'PATCH', token: adm4, body: { residualLikelihood: 5, residualImpact: 5 } })).status === 400 || rr.inherent.score === 25);
check('GRC: residual registado', (await api(`/api/risks/${rr.id}/residual`, { method: 'PATCH', token: adm4, body: { residualLikelihood: 1, residualImpact: 2, treatment: 'Mitigar' } })).status === 200);
const obs = await api('/api/obligations', { token: adm4 });
check('GRC: obrigações com prazo', obs.json?.length >= 3 && 'daysToDue' in obs.json[0]);
const semi = obs.json.find((o) => o.frequency === 'Semestral');
const done = await api(`/api/obligations/${semi.id}/complete`, { method: 'POST', token: adm4, body: { completedAt: tdy, evidenceRef: 'Relatório teste BCP' } });
check('GRC: cumprimento com evidência reagenda o prazo', done.status === 200 && done.json?.nextDueDate > semi.nextDueDate && done.json?.lastCompletedAt === tdy);
check('GRC: resumo de conformidade', (await api('/api/grc/summary', { token: adm4 })).json?.controls?.total >= 5);

// Projectos: dependências, custos, riscos, saúde
const prj = await api('/api/projects', { method: 'POST', token: adm4, body: { name: 'Projecto e2e de migração', objective: 'Migrar o core', startDate: tdy, endDate: plusDays(90), budget: '20000000' } });
const pid = prj.json.id;
const ta = await api(`/api/projects/${pid}/plan-tasks`, { method: 'POST', token: adm4, body: { title: 'Análise', startDate: tdy, dueDate: plusDays(10) } });
check('projectos: dependência não pode começar antes da anterior terminar', (await api(`/api/projects/${pid}/plan-tasks`, { method: 'POST', token: adm4, body: { title: 'Construção', startDate: plusDays(5), dueDate: plusDays(40), dependsOnTaskId: ta.json.id } })).status === 400);
const tb = await api(`/api/projects/${pid}/plan-tasks`, { method: 'POST', token: adm4, body: { title: 'Construção', startDate: plusDays(11), dueDate: plusDays(40), dependsOnTaskId: ta.json.id } });
const mile = await api(`/api/projects/${pid}/plan-tasks`, { method: 'POST', token: adm4, body: { title: 'Go-live', startDate: plusDays(41), dueDate: plusDays(41), isMilestone: true, dependsOnTaskId: tb.json.id } });
check('projectos: marco criado', mile.status === 201 && mile.json?.isMilestone === true);
check('projectos: tarefa bloqueada pela dependência', (await api(`/api/project-tasks/${tb.json.id}`, { method: 'PATCH', token: adm4, body: { status: 'Em Progresso' } })).status === 409);
check('projectos: ciclo de dependências rejeitado', (await api(`/api/project-tasks/${ta.json.id}`, { method: 'PATCH', token: adm4, body: { dependsOnTaskId: mile.json.id } })).status === 400);
check('projectos: rota antiga também respeita dependências', (await api(`/api/tasks/${tb.json.id}`, { method: 'PATCH', token: adm4, body: { status: 'Em Progresso' } })).status === 409);
const doneA = await api(`/api/project-tasks/${ta.json.id}`, { method: 'PATCH', token: adm4, body: { status: 'Concluído' } });
check('projectos: progresso ponderado pela duração', doneA.json?.projectProgress > 0 && doneA.json?.projectProgress < 50, JSON.stringify(doneA.json));
check('projectos: depois da dependência a tarefa avança', (await api(`/api/project-tasks/${tb.json.id}`, { method: 'PATCH', token: adm4, body: { status: 'Em Progresso' } })).status === 200);
check('projectos: não apaga tarefa com dependentes', (await api(`/api/project-tasks/${tb.json.id}`, { method: 'DELETE', token: adm4 })).status === 409);
await api(`/api/projects/${pid}/costs`, { method: 'POST', token: adm4, body: { description: 'Consultoria', category: 'Serviços', plannedAmount: 8000000, actualAmount: 9000000, costDate: tdy } });
await api(`/api/projects/${pid}/risks`, { method: 'POST', token: adm4, body: { title: 'Atraso do fornecedor', probability: 4, impact: 4, mitigation: 'Penalizações contratuais' } });
const ws = await api(`/api/projects/${pid}/workspace`, { token: adm4 });
check('projectos: painel com custos, riscos e saúde', ws.status === 200 && ws.json?.metrics?.actualCost === 9000000 && ws.json?.metrics?.openRisks === 1 && ['Verde', 'Amarelo', 'Vermelho'].includes(ws.json?.metrics?.health), JSON.stringify(ws.json?.metrics));
check('projectos: não conclui com tarefas abertas', (await api(`/api/projects/${pid}`, { method: 'PATCH', token: adm4, body: { status: 'Concluído' } })).status === 409);

// ── Correcções da auditoria de segurança
check('relatórios de gestão vedados a colaborador', (await api('/api/reports/overview', { token: colabTok })).status === 403);
check('relatórios de gestão acessíveis ao admin', (await api('/api/reports/overview', { token: adm4 })).status === 200);
const lkC = await api('/api/lookups', { token: colabTok });
check('tabelas auxiliares sem matriz de permissões para colaborador', lkC.status === 200 && lkC.json.roles.every((r) => !('permissionsJson' in r)));
check('tabelas auxiliares com matriz para o admin', (await api('/api/lookups', { token: adm4 })).json.roles.some((r) => 'permissionsJson' in r));
const blkEmail = `blk.${stamp}@brave.co.ao`;
const blkU = await api('/api/users', { method: 'POST', token: adm4, body: { email: blkEmail, fullName: 'Conta Bloqueada', roleId: role('employee').id, initialPassword: tempPwd } });
await api(`/api/users/${blkU.json?.id}`, { method: 'PATCH', token: adm4, body: { status: 'Bloqueado' } });
const blkWrong = await api('/api/auth/login', { method: 'POST', body: { email: blkEmail, password: 'Errada#123456' } });
const noUser = await api('/api/auth/login', { method: 'POST', body: { email: `ninguem.${stamp}@brave.co.ao`, password: 'Errada#123456' } });
check('estado da conta não é revelado sem a palavra-passe certa', blkWrong.status === noUser.status && blkWrong.json?.error === noUser.json?.error, JSON.stringify(blkWrong.json));
check('conta bloqueada com palavra-passe certa continua recusada', (await api('/api/auth/login', { method: 'POST', body: { email: blkEmail, password: tempPwd } })).status === 403);
const anonUp2 = await fetch(`${BASE}/api/attachments?entityType=ticket&entityId=1`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: Buffer.alloc(1024) });
check('upload sem sessão recusado', anonUp2.status === 401);

// ── Inventário de software (agente PowerShell + importação)
console.log('[Inventário de software]');
const invMachine = (host, serial, software, extra = {}) => ({ hostname: host, serialNumber: serial, manufacturer: 'Dell Inc.', model: 'Latitude 5440', osName: 'Microsoft Windows 11 Pro', osVersion: '10.0.22631 (build 22631)', lastUser: 'BRAVE\\joao.silva', agentVersion: '1.0.0', software, ...extra });
const baseSw = [
  { name: '7-Zip 23.01 (x64)', version: '23.01', publisher: 'Igor Pavlov', installDate: '20240115' },
  { name: 'Google Chrome', version: '131.0.6778.86', publisher: 'Google LLC', installDate: '20241120' },
  { name: 'Google Chrome', version: '131.0.6778.86', publisher: 'Google LLC', installDate: '20241120' },
  { name: 'Microsoft 365 Apps for enterprise - pt-pt', version: '16.0.18129.20158', publisher: 'Microsoft Corporation' },
  { name: 'Oracle Client 19c', version: '19.3.0', publisher: 'Oracle Corporation' },
];
check('inventário: envio sem chave recusado', (await api('/api/inventory/ingest', { method: 'POST', body: invMachine('PC-X', 'SNX', baseSw) })).status === 401);
check('inventário: colaborador não gera a chave', (await api('/api/inventory/ingest-key', { method: 'POST', token: colabTok })).status === 403);
const ivk = await api('/api/inventory/ingest-key', { method: 'POST', token: adm4 });
check('inventário: chave gerada pelo administrador', /^ivk_/.test(ivk.json?.key || ''));
const IVH = { 'X-Inventory-Key': ivk.json.key };
const inv1 = await api('/api/inventory/ingest', { method: 'POST', headers: IVH, body: invMachine(`PC-E2E-${stamp}`, `SN-${stamp}`, baseSw) });
check('inventário: máquina nova registada como activo descoberto', inv1.status === 202 && inv1.json?.created === true && inv1.json?.software === 4, JSON.stringify(inv1.json));
const aid = inv1.json.assetId;
const sw1 = await api(`/api/assets/${aid}/software`, { token: adm4 });
check('inventário: software da máquina e dados (SO, utilizador)', sw1.json?.installed?.length === 4 && sw1.json?.machine?.osName === 'Microsoft Windows 11 Pro' && /joao/.test(sw1.json?.machine?.lastLoggedUser || ''));
const inv2 = await api('/api/inventory/ingest', { method: 'POST', headers: IVH, body: invMachine(`PC-E2E-${stamp}-RENOMEADO`, `SN-${stamp}`, [{ name: '7-Zip 24.08 (x64)', version: '24.08', publisher: 'Igor Pavlov' }, ...baseSw.slice(1, 4)]) });
check('inventário: mesma máquina pelo número de série (renomeada)', inv2.json?.assetId === aid && inv2.json?.created === false);
check('inventário: programas desinstalados ficam no histórico', inv2.json?.removed === 2, JSON.stringify(inv2.json));
const sw2 = await api(`/api/assets/${aid}/software`, { token: adm4 });
check('inventário: histórico mostra o que saiu', sw2.json?.removed?.some((r) => /Oracle/.test(r.name)) && sw2.json?.installed?.some((r) => r.version === '24.08'));
const catI = await api('/api/inventory/catalog', { token: adm4 });
const zip = catI.json?.filter((c) => /^7-zip/i.test(c.name));
check('inventário: versões diferentes no mesmo produto do catálogo', zip?.length === 1 && zip[0].status === 'Por avaliar', JSON.stringify(zip));
const chrome = catI.json.find((c) => c.name === 'Google Chrome');
check('inventário: colaborador não classifica software', (await api(`/api/inventory/catalog/${chrome.id}`, { method: 'PATCH', token: colabTok, body: { status: 'Autorizado' } })).status === 403);
const bad = await api('/api/inventory/ingest', { method: 'POST', headers: IVH, body: invMachine(`PC-B-${stamp}`, `SNB-${stamp}`, [{ name: 'uTorrent', version: '3.6', publisher: 'BitTorrent Inc.' }]) });
const ut = (await api('/api/inventory/catalog', { token: adm4 })).json.find((c) => c.name === 'uTorrent');
check('inventário: classificar como proibido', (await api(`/api/inventory/catalog/${ut.id}`, { method: 'PATCH', token: adm4, body: { status: 'Proibido', category: 'P2P' } })).json?.status === 'Proibido');
const bad2I = await api('/api/inventory/ingest', { method: 'POST', headers: IVH, body: invMachine(`PC-C-${stamp}`, `SNC-${stamp}`, [{ name: 'uTorrent', version: '3.6', publisher: 'BitTorrent Inc.' }]) });
check('inventário: software proibido abre ticket de segurança', bad2I.json?.prohibited?.includes('uTorrent') && /^TKT-/.test(bad2I.json?.ticketNumber || ''), JSON.stringify(bad2I.json));
const bad3 = await api('/api/inventory/ingest', { method: 'POST', headers: IVH, body: invMachine(`PC-C-${stamp}`, `SNC-${stamp}`, [{ name: 'uTorrent', version: '3.6', publisher: 'BitTorrent Inc.' }]) });
check('inventário: sem ticket repetido no envio seguinte', !bad3.json?.ticketNumber);
const lic1 = await api('/api/licenses', { method: 'POST', token: adm4, body: { name: 'Licença e2e 7-Zip', licenseType: 'Por dispositivo', quantity: 1, unitCost: 10 } });
await api('/api/inventory/ingest', { method: 'POST', headers: IVH, body: invMachine(`PC-D-${stamp}`, `SND-${stamp}`, [{ name: '7-Zip 23.01 (x64)', version: '23.01', publisher: 'Igor Pavlov' }]) });
check('inventário: software ligado a uma licença', (await api(`/api/inventory/catalog/${zip[0].id}`, { method: 'PATCH', token: adm4, body: { licenseId: lic1.json.id, status: 'Autorizado' } })).json?.licenseId === lic1.json.id);
const licD2 = await api(`/api/licenses/${lic1.json.id}`, { token: adm4 });
check('inventário: conformidade da licença conta as instalações reais', licD2.json?.license?.detectedInstalls === 2 && licD2.json?.license?.compliance === 'Excesso de utilização', JSON.stringify(licD2.json?.license));
check('inventário: catálogo mostra o défice de licenças', (await api('/api/inventory/catalog', { token: adm4 })).json.find((c) => c.id === zip[0].id)?.licenseGap === 1);
const imp = await api('/api/inventory/import', { method: 'POST', token: adm4, body: { rows: [
  { hostname: `SRV-IMP-${stamp}`, serialNumber: '', name: 'Oracle Database 19c Enterprise Edition', version: '19.21', publisher: 'Oracle', osName: 'Windows Server 2022 Standard' },
  { hostname: `SRV-IMP-${stamp}`, name: 'Veeam Agent for Microsoft Windows', version: '6.1', publisher: 'Veeam Software Group GmbH' },
] } });
check('inventário: importação de ficheiro regista a máquina e o software', imp.status === 200 && imp.json?.machines === 1 && imp.json?.software === 2, JSON.stringify(imp.json));
const machines = await api('/api/inventory/machines', { token: adm4 });
check('inventário: lista de máquinas com contagens', machines.json?.some((m) => m.id === aid && m.software === 3 && !m.stale) && machines.json?.some((m) => m.prohibited === 1));
check('inventário: resumo', (await api('/api/inventory/summary', { token: adm4 })).json?.machines?.reporting >= 4);
check('inventário: colaborador não vê o inventário', (await api('/api/inventory/machines', { token: colabTok })).status === 403);
check('inventário: chave de inventário não abre a ingestão de eventos', (await api('/api/events/ingest', { method: 'POST', headers: { 'X-Event-Key': ivk.json.key }, body: { node: 'x', message: 'abc' } })).status === 401);
const scr = await fetch(`${BASE}/api/inventory/agent-script`, { headers: { Authorization: `Bearer ${adm4}` } });
const scrText = await scr.text();
check('inventário: agente descarregável com o endereço da plataforma', scr.status === 200 && scrText.includes('/api/inventory/ingest') && !scrText.includes('__BRAVE_API_URL__') && scrText.includes('\r\n'));
check('inventário: lista acima de 3000 programas recusada', (await api('/api/inventory/ingest', { method: 'POST', headers: IVH, body: invMachine('PC-BIG', 'SN-BIG', Array.from({ length: 3001 }, (_, i) => ({ name: `App ${i}` }))) })).status === 400);

// ── GRC: monitorização, constatações, 5W2H, reclassificação com alçadas
console.log('[GRC: monitorização e melhoria contínua]');
const redMe = (await api('/api/auth/me', { token: red })).json?.user;
const ctlList = (await api('/api/controls', { token: adm4 })).json;
const ctl2 = ctlList.find((c) => c.code === 'CTL-002');
check('GRC: controlo com processo e criticidade', ctl2?.criticality === 'Alta' && Boolean(ctl2?.process), JSON.stringify(ctl2));
check('GRC: teste sem amostra nem resultado recusado', (await api(`/api/controls/${ctl2.id}/tests`, { method: 'POST', token: adm4, body: { testDate: '2026-11-02' } })).status === 400);
check('GRC: amostra maior do que a população recusada', (await api(`/api/controls/${ctl2.id}/tests`, { method: 'POST', token: adm4, body: { testDate: '2026-11-02', population: 10, sampleSize: 20, actionPlan: 'x' } })).status === 400);
const gt1 = await api(`/api/controls/${ctl2.id}/tests`, { method: 'POST', token: adm4, body: { testDate: '2026-11-02', testType: 'Efectividade', method: 'Inspecção', population: 500, exceptions: 15, maturity: 2, findings: 'Revisões sem evidência de aprovação', actionPlan: 'Exigir aprovação registada na revisão' } });
check('GRC: amostra automática 10% (criticidade alta) e efectividade calculada', gt1.status === 201 && gt1.json?.sampleSize === 50 && gt1.json?.effectivenessPct === 70 && gt1.json?.complianceStatus === 'Não conforme', JSON.stringify(gt1.json));
check('GRC: teste não conforme abre constatação de não conformidade', gt1.json?.finding?.classification === 'Não conformidade' && /^CNS-\d{4}-\d{4}$/.test(gt1.json?.finding?.code || ''));
const ctl2b = (await api(`/api/controls/${ctl2.id}`, { token: adm4 })).json?.control;
check('GRC: controlo actualizado com % de efectividade, estado e maturidade', ctl2b?.effectivenessPct === 70 && ctl2b?.complianceStatus === 'Não conforme' && ctl2b?.maturity === 2);
const gt2 = await api(`/api/controls/${ctl2.id}/tests`, { method: 'POST', token: adm4, body: { testDate: '2026-11-20', population: 500, exceptions: 6, actionPlan: 'Reforçar o procedimento' } });
check('GRC: 88% fica em avaliação e é detectada a reincidência', gt2.json?.complianceStatus === 'Em avaliação' && gt2.json?.finding?.classification === 'Conformidade parcial' && gt2.json?.finding?.recurrence === true, JSON.stringify(gt2.json?.finding));
const fId = gt1.json.finding.id;
check('GRC: colaborador não vê constatações', (await api('/api/grc/findings', { token: colabTok })).status === 403);
check('GRC: lista de constatações', (await api('/api/grc/findings', { token: adm4 })).json?.some((f) => f.id === fId && f.control?.code === 'CTL-002'));
check('GRC: não encerra sem plano de acção', (await api(`/api/grc/findings/${fId}/close`, { method: 'POST', token: adm4, body: { notes: 'tentativa de fecho' } })).status === 409);
const pa = await api(`/api/grc/findings/${fId}/actions`, { method: 'POST', token: adm4, body: { what: 'Registar a aprovação de cada revisão de acessos', why: 'Evidência para auditoria', where: 'Gestão de identidades', ownerName: redMe.fullName, ownerId: redMe.id, dueDate: '2026-12-31', how: 'Workflow de aprovação no BRAVE', cost: '150000' } });
check('GRC: plano de acção 5W2H criado', pa.status === 201 && /^PA-\d{4}$/.test(pa.json?.code || '') && pa.json?.status === 'Pendente', JSON.stringify(pa.json));
check('GRC: constatação passa a em tratamento', (await api(`/api/grc/findings/${fId}`, { token: adm4 })).json?.finding?.status === 'Em tratamento');
check('GRC: submeter exige evidência', (await api(`/api/grc/actions/${pa.json.id}/submit`, { method: 'POST', token: red, body: {} })).status === 400);
check('GRC: responsável submete o plano concluído', (await api(`/api/grc/actions/${pa.json.id}/submit`, { method: 'POST', token: red, body: { evidenceRef: 'Relatório de revisão Q4 assinado' } })).json?.status === 'Em validação');
check('GRC: quem executou não valida (independência)', (await api(`/api/grc/actions/${pa.json.id}/validate`, { method: 'POST', token: red, body: { effective: true, notes: 'auto-validação' } })).status === 403);
check('GRC: validação independente conclui o plano', (await api(`/api/grc/actions/${pa.json.id}/validate`, { method: 'POST', token: adm4, body: { effective: true, notes: 'Evidência conferida em amostra' } })).json?.status === 'Concluído');
check('GRC: sem teste de follow-up não encerra', (await api(`/api/grc/findings/${fId}/close`, { method: 'POST', token: adm4, body: { notes: 'plano concluído' } })).status === 409);
const fu = await api(`/api/controls/${ctl2.id}/tests`, { method: 'POST', token: adm4, body: { testDate: '2026-12-05', population: 500, exceptions: 1, followUpOfFindingId: fId } });
check('GRC: teste de follow-up conforme sem nova constatação', fu.json?.complianceStatus === 'Conforme' && fu.json?.finding === null, JSON.stringify(fu.json));
check('GRC: constatação encerrada após follow-up', (await api(`/api/grc/findings/${fId}/close`, { method: 'POST', token: adm4, body: { notes: 'Follow-up conforme (98%)' } })).json?.status === 'Encerrada');

const rcls = (await api('/api/grc/reclassifications', { token: adm4 })).json;
const rclAuto = rcls.find((r) => r.automatic && r.findingId === fId);
check('GRC: não conformidade abre reclassificação do risco ligado', Boolean(rclAuto) && rclAuto.status === 'Por analisar' && rclAuto.trigger === 'Nova constatação', JSON.stringify(rcls.slice(0, 2)));
const prop = await api(`/api/grc/reclassifications/${rclAuto.id}/propose`, { method: 'POST', token: red, body: { proposedLikelihood: 4, proposedImpact: 4, justification: 'Controlo de revisão de acessos falhou duas vezes' } });
check('GRC: proposta de reclassificação com direcção e alçada', prop.json?.status === 'Proposta' && prop.json?.direction && prop.json?.requiredAuthority === 'Direcção', JSON.stringify(prop.json));
check('GRC: quem propôs não valida tecnicamente', (await api(`/api/grc/reclassifications/${rclAuto.id}/review`, { method: 'POST', token: red, body: { approve: true, notes: 'ok ok' } })).status === 403);
check('GRC: não decide antes da validação técnica', (await api(`/api/grc/reclassifications/${rclAuto.id}/decide`, { method: 'POST', token: adm4, body: { approve: true, notes: 'ok ok' } })).status === 409);
check('GRC: validação técnica', (await api(`/api/grc/reclassifications/${rclAuto.id}/review`, { method: 'POST', token: adm4, body: { approve: true, notes: 'Critérios de P e I confirmados' } })).json?.status === 'Validada tecnicamente');
check('GRC: quem propôs não aprova', (await api(`/api/grc/reclassifications/${rclAuto.id}/decide`, { method: 'POST', token: red, body: { approve: true, notes: 'aprovo' } })).status === 403);
const dec = await api(`/api/grc/reclassifications/${rclAuto.id}/decide`, { method: 'POST', token: adm4, body: { approve: true, notes: 'Aprovado pela Direcção' } });
check('GRC: alçada aprova e o risco é reclassificado', dec.json?.status === 'Aprovada');
const gResid = (await api('/api/risks/residual', { token: adm4 })).json.find((r) => r.id === rclAuto.riskId);
check('GRC: risco com novo residual e data de revisão', gResid?.residual?.score === 16 && Boolean(gResid?.lastReviewedAt), JSON.stringify(gResid?.residual));
check('GRC: nova reclassificação aceite depois da decisão', (await api('/api/grc/reclassifications', { method: 'POST', token: adm4, body: { riskId: rclAuto.riskId, trigger: 'Revisão periódica', triggerDetail: 'revisão anual' } })).status === 201);
check('GRC: segunda reclassificação em curso recusada', (await api('/api/grc/reclassifications', { method: 'POST', token: adm4, body: { riskId: rclAuto.riskId, trigger: 'Revisão periódica', triggerDetail: 'revisão anual' } })).status === 409);
const hiRisk = (await api('/api/risks/residual', { token: adm4 })).json.find((r) => r.id !== rclAuto.riskId && (r.residual?.score ?? r.inherent.score) >= 12);
if (hiRisk) {
  const gM2 = await api('/api/grc/reclassifications', { method: 'POST', token: adm4, body: { riskId: hiRisk.id, trigger: 'Alteração regulatória', triggerDetail: 'Nova norma do regulador', proposedLikelihood: 2, proposedImpact: 3, justification: 'Novos controlos implementados reduzem a probabilidade' } });
  check('GRC: proposta manual directa', gM2.status === 201 && gM2.json?.status === 'Proposta' && gM2.json?.direction === 'Reduzir', JSON.stringify(gM2.json));
  await api(`/api/grc/reclassifications/${gM2.json.id}/review`, { method: 'POST', token: red, body: { approve: true, notes: 'Validado pela segurança' } });
  const d2 = await api(`/api/grc/reclassifications/${gM2.json.id}/decide`, { method: 'POST', token: red, body: { approve: true, notes: 'aprovo' } });
  check('GRC: alçada insuficiente (gerência em risco alto) recusada', d2.status === 403 && /Alçada/.test(d2.json?.error || ''), JSON.stringify(d2.json));
}
check('GRC: matriz de alçadas com falhas de intervalo recusada', (await api('/api/grc/authority-matrix', { method: 'PUT', token: adm4, body: { rows: [{ decisionType: 'Reclassificação de risco', minScore: 1, maxScore: 10, authority: 'Gerência', roleCodes: [] }] } })).status === 400);
check('GRC: perfil inexistente na matriz recusado', (await api('/api/grc/authority-matrix', { method: 'PUT', token: adm4, body: { rows: [{ decisionType: 'Reclassificação de risco', minScore: 1, maxScore: 25, authority: 'Gerência', roleCodes: ['nao_existe'] }] } })).status === 400);
check('GRC: colaborador não altera a metodologia', (await api('/api/grc/methodology', { method: 'PATCH', token: colabTok, body: { thresholds: { compliant: 95, review: 85 } } })).status === 403);
check('GRC: limiares incoerentes recusados', (await api('/api/grc/methodology', { method: 'PATCH', token: adm4, body: { thresholds: { compliant: 80, review: 90 } } })).status === 400);
check('GRC: metodologia com critérios de P e I', (await api('/api/grc/methodology', { token: adm4 })).json?.impactCriteria?.length === 5);

const gen = await api('/api/grc/plan/generate', { method: 'POST', token: adm4, body: { year: 2027 } });
check('GRC: plano anual gerado pelo risco', gen.status === 201 && gen.json?.created >= 4, JSON.stringify(gen.json));
check('GRC: plano não duplica ao gerar de novo', (await api('/api/grc/plan/generate', { method: 'POST', token: adm4, body: { year: 2027 } })).json?.created === 0);
const plan27 = (await api('/api/grc/plan?year=2027', { token: adm4 })).json;
check('GRC: controlo crítico testado trimestralmente', plan27.filter((p) => p.controlId === ctl2.id).length === 4);
check('GRC: adiar exige justificação', (await api(`/api/grc/plan/${plan27[0].id}`, { method: 'PATCH', token: adm4, body: { status: 'Adiada' } })).status === 400);

const kl = (await api('/api/grc/kris', { token: adm4 })).json;
check('GRC: KRIs automáticos calculados', kl?.some((k) => k.source === 'privileged_without_mfa' && k.currentValue !== null), JSON.stringify(kl?.map((k) => [k.code, k.currentValue])));
check('GRC: KRI com limiar crítico menos severo recusado', (await api('/api/grc/kris', { method: 'POST', token: adm4, body: { name: 'Disponibilidade core', direction: 'Menor é pior', warningThreshold: 95, criticalThreshold: 99 } })).status === 400);
const kri = await api('/api/grc/kris', { method: 'POST', token: adm4, body: { name: 'Disponibilidade do core', direction: 'Menor é pior', unit: '%', warningThreshold: 99.5, criticalThreshold: 99, frequency: 'Mensal' } });
check('GRC: KRI manual criado', kri.status === 201 && /^KRI-\d{3}$/.test(kri.json?.code || ''));
check('GRC: medição manual classificada', (await api(`/api/grc/kris/${kri.json.id}/measurements`, { method: 'POST', token: adm4, body: { value: 98.7 } })).json?.level === 'Crítico');
check('GRC: KRI automático não aceita medição manual', (await api(`/api/grc/kris/${kl.find((k) => k.source !== 'manual').id}/measurements`, { method: 'POST', token: adm4, body: { value: 1 } })).status === 409);

const vr = (await api('/api/grc/vendor-risk', { token: adm4 })).json;
const v1 = vr.vendors[0];
check('GRC: avaliação de terceiro exige todos os critérios', (await api(`/api/grc/vendors/${v1.id}/assessments`, { method: 'POST', token: adm4, body: { scores: { 'Criticidade do serviço': 5 } } })).status === 400);
const va = await api(`/api/grc/vendors/${v1.id}/assessments`, { method: 'POST', token: adm4, body: { scores: Object.fromEntries(vr.criteria.map((c) => [c, 4])), dataAccess: 'Dados pessoais' } });
check('GRC: risco de terceiro classificado com próxima revisão', va.status === 201 && va.json?.level === 'Alto' && va.json?.score === 80, JSON.stringify(va.json));

const dr = await api('/api/grc/dr-plans', { method: 'POST', token: adm4, body: { name: 'Recuperação do core segurador', serviceName: 'Core segurador', rtoHours: 4, rpoHours: 1, strategy: 'Réplica no site secundário', testFrequency: 'Semestral' } });
check('GRC: plano de DR registado', dr.status === 201 && /^DRP-\d{3}$/.test(dr.json?.code || ''));
const drt = await api(`/api/grc/dr-plans/${dr.json.id}/tests`, { method: 'POST', token: adm4, body: { testDate: '2026-12-01', result: 'Sucesso parcial', achievedRtoHours: 6, achievedRpoHours: 1, notes: 'Restauro da base de dados demorou mais do que o previsto' } });
check('GRC: teste de DR fora do RTO abre não conformidade', drt.json?.finding?.classification === 'Não conformidade' && drt.json?.plan?.nextTestDue === '2027-06-01', JSON.stringify(drt.json?.plan));

const dash = (await api('/api/grc/monitoring-dashboard?year=2027', { token: adm4 })).json;
check('GRC: painel de monitorização', dash?.findings?.total >= 3 && dash?.findings?.byClassification?.length && Array.isArray(dash?.byProcess) && dash?.plan?.total >= 4 && dash?.reclassifications?.approved >= 1, JSON.stringify(dash?.findings));

// ── Consolidação de módulos: Catálogo & Pedidos, riscos de projecto no registo GRC
console.log('[Consolidação: Catálogo & Pedidos, riscos de projecto]');
const reqCat = await api('/api/service-requests/catalog', { token: colabTok });
const iam = reqCat.json?.find?.((c) => c.code === 'SRV-IAM-04');
check('catálogo para pedidos visível a quem pode pedir', reqCat.status === 200 && iam?.requestOfferings?.includes('Recuperação de Acessos / MFA'), JSON.stringify(reqCat.json?.slice?.(0, 2)));
check('colaborador não altera o catálogo', (await api(`/api/service-catalog/${iam.id}`, { method: 'PATCH', token: colabTok, body: { requestOfferings: ['x pedido'] } })).status === 403);
check('pedido fora das ofertas do serviço recusado', (await api('/api/service-requests', { method: 'POST', token: colabTok, body: { catalogItemId: iam.id, requestType: 'Pedido inventado' } })).status === 400);
const okReq = await api('/api/service-requests', { method: 'POST', token: colabTok, body: { catalogItemId: iam.id, requestType: 'Recuperação de Acessos / MFA', formDataJson: { Justificação: 'Perdi o telemóvel' } } });
check('pedido de uma oferta do catálogo', okReq.status === 201 && okReq.json?.catalogItemId === iam.id && okReq.json?.requestType === 'Recuperação de Acessos / MFA', JSON.stringify(okReq.json));
const upd = await api(`/api/service-catalog/${iam.id}`, { method: 'PATCH', token: adm4, body: { requestOfferings: ['Criação de Utilizador & Permissões', 'Recuperação de Acessos / MFA', 'Revogação de acessos'], publicationStatus: 'Publicado' } });
check('gestor do catálogo define as ofertas do serviço', upd.status === 200 && upd.json?.requestOfferingsJson?.includes('Revogação de acessos'));
const draftSrv = (await api('/api/service-requests/catalog', { token: adm4 })).json.find((c) => c.code === 'SRV-DEV-09');
await api(`/api/service-catalog/${draftSrv.id}`, { method: 'PATCH', token: adm4, body: { publicationStatus: 'Rascunho' } });
check('serviço em rascunho sai do formulário e não aceita pedidos', !(await api('/api/service-requests/catalog', { token: colabTok })).json.some((c) => c.id === draftSrv.id) && (await api('/api/service-requests', { method: 'POST', token: colabTok, body: { catalogItemId: draftSrv.id, requestType: draftSrv.name } })).status === 400);
await api(`/api/service-catalog/${draftSrv.id}`, { method: 'PATCH', token: adm4, body: { publicationStatus: 'Publicado' } });
const prR = await api('/api/projects', { method: 'POST', token: adm4, body: { name: 'Projecto e2e riscos', objective: 'Testar escalada', startDate: tdy, endDate: plusDays(60), budget: '1000000' } });
const hiR = await api(`/api/projects/${prR.json.id}/risks`, { method: 'POST', token: adm4, body: { title: 'Fornecedor atrasa entrega', probability: 4, impact: 4, mitigation: 'Penalizações contratuais' } });
check('risco de projecto alto (≥12) escalado automaticamente', hiR.status === 201 && Boolean(hiR.json?.escalatedRiskId), JSON.stringify(hiR.json));
const reg = (await api('/api/risks?limit=500', { token: adm4 })).json;
const regRow = (reg.rows || reg).find((r) => r.id === hiR.json.escalatedRiskId);
check('risco escalado aparece no registo GRC (categoria Projectos)', regRow?.category === 'Projectos' && regRow?.likelihood === 4 && /Fornecedor atrasa entrega/.test(regRow?.title || ''), JSON.stringify(regRow));
const loR = await api(`/api/projects/${prR.json.id}/risks`, { method: 'POST', token: adm4, body: { title: 'Equipa de férias', probability: 2, impact: 2 } });
check('risco baixo fica só no projecto', loR.status === 201 && !loR.json?.escalatedRiskId);
const escR = await api(`/api/project-risks/${loR.json.id}/escalate`, { method: 'POST', token: adm4, body: {} });
check('escalada manual de risco baixo', escR.status === 201 && /^RSK-TI-/.test(escR.json?.registerCode || ''));
check('não escala duas vezes', (await api(`/api/project-risks/${loR.json.id}/escalate`, { method: 'POST', token: adm4, body: {} })).status === 409);
const wsR = await api(`/api/projects/${prR.json.id}/workspace`, { token: adm4 });
check('espaço do projecto mostra o código no registo', wsR.json?.risks?.every((r) => /^RSK-TI-/.test(r.registerCode || '')));
check('licenças: rota aceita a área de activos', (await api('/api/licenses', { token: adm4 })).status === 200);

console.log(`\nResultado: ${pass} OK, ${fail} falhas`);
process.exit(fail ? 1 : 0);
