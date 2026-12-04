// End-to-end security & functional checks against a running instance.
// Usage: BASE_URL=http://localhost:3000 BOOTSTRAP_TOKEN=... ADMIN_EMAIL=... node scripts/e2e-security.mjs
import crypto from 'node:crypto';

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@braveseguros.co.ao';
const ADMIN_PWD = process.env.ADMIN_PASSWORD || 'Brave#Seguros-Admin-2026';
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
function totp(secret) {
  let bits = 0, val = 0; const out = [];
  for (const c of secret) { val = (val << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = crypto.createHmac('sha1', Buffer.from(out)).update(msg).digest(); const o = h[19] & 15;
  return ((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).toString().padStart(6, '0');
}

console.log(`E2E against ${BASE}`);
console.log('[Plataforma]');
const hl = await api('/api/health');
check('health 200 com base de dados ligada', hl.status === 200 && hl.json?.database === 'ok');
const st = await api('/api/auth/status');
check('demo desactivado em produção', st.json?.demoProfilesAllowed === false && st.json?.demoProfiles?.length === 0);
check('demo-login bloqueado', (await api('/api/auth/demo-login', { method: 'POST', body: { userId: 1 } })).status === 403);
check('JSON malformado → 400', (await api('/api/auth/login', { method: 'POST', raw: '{bad' })).status === 400);
check('endpoint inexistente → 404 JSON', (await api('/api/nao-existe')).status === 404);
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
  admin = (await api('/api/auth/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PWD } })).json?.token;
}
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
const empPwd = 'Colab#Seguro2026';
const stamp = Date.now();
const empEmail = `colab.${stamp}@braveseguros.co.ao`;
const weak = await api('/api/users', { method: 'POST', token: admin, body: { email: `w${stamp}@b.ao`, fullName: 'W', roleId: role('employee').id, initialPassword: '12345678' } });
check('política de palavra-passe aplicada', weak.status === 400);
const empC = await api('/api/users', { method: 'POST', token: admin, body: { email: empEmail, fullName: 'Colaborador Teste', roleId: role('employee').id, initialPassword: empPwd } });
check('criar colaborador', empC.status === 201 && !('passwordHash' in (empC.json || {})), JSON.stringify(empC.json));
const emp = (await api('/api/auth/login', { method: 'POST', body: { email: empEmail, password: empPwd } })).json?.token;
check('login colaborador', Boolean(emp));

const mgrRole = lk.json.roles.find((r) => r.code !== 'super_admin' && r.permissionsJson?.['user-access']?.includes('edit') && !r.permissionsJson?.['*']);
if (mgrRole) {
  const mgrEmail = `mgr.${stamp}@braveseguros.co.ao`;
  await api('/api/users', { method: 'POST', token: admin, body: { email: mgrEmail, fullName: 'Gestor IAM', roleId: mgrRole.id, initialPassword: empPwd } });
  const mgr = (await api('/api/auth/login', { method: 'POST', body: { email: mgrEmail, password: empPwd } })).json?.token;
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
const l2 = await api('/api/auth/login', { method: 'POST', body: { email: empEmail, password: empPwd, mfaCode: totp(setup.json.secret) } });
check('login com MFA válido', Boolean(l2.json?.token));
const pw = await api('/api/auth/preferences', { method: 'PATCH', token: l2.json.token, body: { newPassword: 'Nova#Senha2026x', currentPassword: 'errada' } });
check('mudar palavra-passe exige a actual', pw.status === 400);
await api('/api/auth/logout', { method: 'POST', token: l2.json.token });
check('token revogado após logout', (await api('/api/auth/me', { token: l2.json.token })).status === 401);
check('outras sessões também revogadas', (await api('/api/auth/me', { token: emp })).status === 401);

console.log('[Sessão em cookie HttpOnly & CSRF]');
const ck = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PWD }) });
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
const adm2 = (await api('/api/auth/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: ADMIN_PWD } })).json?.token;
check('tipo inválido rejeitado (title objecto) → 400', (await api('/api/tickets', { method: 'POST', token: adm2, body: { title: { $ne: 1 }, description: 'x', category: 'y' } })).status === 400);
check('email inválido rejeitado → 400', (await api('/api/users', { method: 'POST', token: adm2, body: { email: 'nao-email', fullName: 'X Y', roleId: 1 } })).status === 400);
const ml = await api('/api/users', { method: 'POST', token: adm2, body: { email: `mass.${stamp}@braveseguros.co.ao`, fullName: 'Mass Assign', roleId: role('employee').id, tokenVersion: 99, passwordHash: 'x', status: 'Activo' } });
check('mass-assignment ignorado (campos não permitidos removidos)', ml.status === 201 && ml.json?.tokenVersion === 0);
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

console.log(`\nResultado: ${pass} OK, ${fail} falhas`);
process.exit(fail ? 1 : 0);
