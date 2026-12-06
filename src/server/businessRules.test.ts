/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import assert from 'node:assert/strict';
import {
  calculatePriorityMatrix,
  generateCurrentMfaPreviewCode,
  hashPassword,
  hasPermission,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  verifyTotpLikeCode,
  generateTotpSecret,
  generateTotpCode,
  validatePasswordPolicy,
  redactSecrets,
} from './security.ts';

// 1. ITIL 4 Impact x Urgency Priority Matrix
assert.equal(calculatePriorityMatrix('Alto', 'Alta'), 'Crítica');
assert.equal(calculatePriorityMatrix('Alto', 'Média'), 'Alta');
assert.equal(calculatePriorityMatrix('Médio', 'Alta'), 'Alta');
assert.equal(calculatePriorityMatrix('Médio', 'Média'), 'Média');
assert.equal(calculatePriorityMatrix('Baixo', 'Baixa'), 'Baixa');

// 2. Scrypt Password Hashing & Timing-Safe Verification
const hash = hashPassword('BraveDesk#2026');
assert.equal(verifyPassword('BraveDesk#2026', hash), true);
assert.equal(verifyPassword('SenhaErrada#2026', hash), false);
assert.equal(verifyPassword('BraveDesk#2026', 'malformed'), false);

// 3. HMAC-SHA256 Session Tokens & Expiry Validation
const validToken = signSessionToken({
  userId: 1,
  uid: 'corp-1',
  email: 'admin@braveseguros.co.ao',
  exp: Date.now() + 60_000,
  mfaVerified: true,
});
const decoded = verifySessionToken(validToken);
assert.ok(decoded, 'Valid token should decode');
assert.equal(decoded.userId, 1);
assert.equal(decoded.email, 'admin@braveseguros.co.ao');

// Tampered signature must fail
const tampered = `${validToken.slice(0, -3)}xxx`;
assert.equal(verifySessionToken(tampered), null);

// Expired token must fail
const expiredToken = signSessionToken({
  userId: 1,
  uid: 'corp-1',
  email: 'admin@braveseguros.co.ao',
  exp: Date.now() - 1_000,
  mfaVerified: true,
});
assert.equal(verifySessionToken(expiredToken), null);

// 4. TOTP-compatible MFA Verification
const secret = generateTotpSecret();
const currentCode = generateCurrentMfaPreviewCode(secret);
assert.match(currentCode, /^\d{6}$/);
assert.equal(verifyTotpLikeCode(secret, currentCode), true);
assert.equal(verifyTotpLikeCode(secret, '000000'), currentCode === '000000');
assert.equal(verifyTotpLikeCode(secret, 'abc'), false);

// 5. RBAC Permission Matrix Enforcement
const superAdminPerms = { '*': ['*'] };
assert.equal(hasPermission(superAdminPerms, 'system-admin', 'delete'), true);

const l1AnalystPerms = {
  'service-desk': ['view', 'create', 'update'],
  'knowledge-base': ['view'],
};
assert.equal(hasPermission(l1AnalystPerms, 'service-desk', 'update'), true);
assert.equal(hasPermission(l1AnalystPerms, 'service-desk', 'delete'), false);
assert.equal(hasPermission(l1AnalystPerms, 'system-admin', 'view'), false);
assert.equal(hasPermission(null, 'service-desk', 'view'), false);

// 6. RFC 6238 reference vector (secret '12345678901234567890' → base32)
assert.equal(generateTotpCode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000), '287082');
assert.equal(generateTotpCode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1_111_111_109_000), '081804');

// 7. Password policy
assert.notEqual(validatePasswordPolicy('curta'), null);
assert.notEqual(validatePasswordPolicy('apenasminusculas'), null);
assert.equal(validatePasswordPolicy('Brave#Seguros2026'), null);

// 8. Secret redaction
const red = redactSecrets({ smtpPassword: 'x', nested: { outboundApiKey: 'k', host: 'h' }, inboundSecret: '' });
assert.equal(red.smtpPassword, '••••••••');
assert.equal(red.nested.outboundApiKey, '••••••••');
assert.equal(red.nested.host, 'h');
assert.equal(red.inboundSecret, '');

// 9. Every validated route has a schema (validation.ts kept in sync with the routers)
{
  const { SCHEMAS } = await import('./validation.ts');
  const fs = await import('node:fs');
  const dir = new URL('./routes/', import.meta.url);
  const files = fs.readdirSync(dir).map((f: string) => new URL(f, dir));
  files.push(new URL('./ai.ts', import.meta.url));
  for (const f of files) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/validate\('([^']+)'\)/g)) {
      const key = m[1];
      const bodyless = /logout|mfa\/setup|toggle|read-all|\/read$|\/view$|executive-brief/.test(key);
      assert.ok(SCHEMAS[key] || bodyless, `Schema em falta para ${key}`);
    }
  }
}

// 10. AES-256-GCM secret encryption round-trip + tamper detection
{
  process.env.SECRETS_ENCRYPTION_KEY = '11'.repeat(32);
  const { encryptSecret, decryptSecret } = await import('./security.ts');
  const sealed = encryptSecret('smtp-p@ss');
  assert.ok(sealed.startsWith('enc:v1:'));
  assert.notEqual(sealed, encryptSecret('smtp-p@ss')); // random IV
  assert.equal(decryptSecret(sealed), 'smtp-p@ss');
  const tampered = sealed.slice(0, -2) + (sealed.endsWith('A') ? 'BB' : 'AA');
  assert.throws(() => decryptSecret(tampered));
}

// 11. Pre-filled forms (fichas) build for every record type
{
  const { buildFicha } = await import('../lib/fichas.ts');
  const samples: Array<[import('../lib/fichas.ts').FichaKind, Record<string, unknown>]> = [
    ['ticket', { id: 1, ticketNumber: 'TKT-2026-0001', title: 'Teste', description: 'x'.repeat(3000) }],
    ['incident', { id: 1, incidentCode: 'INC-2026-001', title: 'Teste', isMajor: true }],
    ['service_request', { id: 1, requestCode: 'REQ-2026-0001', formDataJson: { Perfil: 'Perito' } }],
    ['change', { id: 1, rfcCode: 'RFC-2026-001', title: 'Teste', scheduledStart: '2026-12-06 02:00', scheduledEnd: '2026-12-06 04:00' }],
  ];
  for (const [kind, rec] of samples) {
    const doc = await buildFicha(kind, rec, 'Teste');
    const bytes = Buffer.from(doc.output('arraybuffer'));
    assert.ok(bytes.subarray(0, 5).toString() === '%PDF-' && doc.getNumberOfPages() >= 1, `ficha ${kind}`);
  }
}

// 12. Upload validation: signatures must match extensions
{
  const { validateFile, sanitizeFileName } = await import('./documents.ts');
  assert.equal(validateFile('a.pdf', Buffer.from('%PDF-1.4 x')).ok, true);
  assert.equal(validateFile('a.pdf', Buffer.from('<html>')).ok, false);
  assert.equal(validateFile('a.exe', Buffer.from('MZ')).ok, false);
  assert.equal(validateFile('a.eml', Buffer.from('From: a@b.ao\r\nSubject: x\r\n\r\nolá')).ok, true);
  assert.equal(validateFile('a.png', Buffer.from([0x89, 0x50, 0x4e, 0x47])).ok, true);
  assert.equal(sanitizeFileName('../../etc/passwd'), '_.._etc_passwd');
}

// --- Async handler errors become a 500, not a process crash (Express 4)
{
  await import('./asyncErrors.ts');
  const { default: express } = await import('express');
  const app = express();
  app.get('/boom', async () => {
    throw new Error('db down');
  });
  app.use((_err: unknown, _req: any, res: any, _next: any) => res.status(500).json({ error: 'Erro interno do servidor.' }));
  const server = app.listen(0);
  const port = (server.address() as any).port;
  const r = await fetch(`http://127.0.0.1:${port}/boom`);
  assert.equal(r.status, 500);
  server.close();
}

// --- Software inventory normalisation: one catalogue entry per product
{
  const { normalizeSoftware } = await import('./routes/inventory.ts');
  assert.equal(normalizeSoftware('7-Zip 23.01 (x64)', 'Igor Pavlov'), normalizeSoftware('7-Zip 24.08 (x64 edition)', 'Igor Pavlov'));
  assert.equal(normalizeSoftware('Python 3.12.1 (64-bit)', 'Python Software Foundation'), normalizeSoftware('Python 3.11.9 (64-bit)', 'Python Software Foundation'));
  assert.notEqual(normalizeSoftware('Microsoft Office Professional Plus 2016', 'Microsoft Corporation'), normalizeSoftware('Microsoft Office Professional Plus 2019', 'Microsoft Corporation'));
  assert.equal(normalizeSoftware('Google Chrome', 'Google LLC'), 'google chrome|google');
}

// --- GRC methodology: sampling by criticality, effectiveness and compliance status, KRIs, vendor risk
{
  const g = await import('./routes/grc.ts');
  assert.equal(g.sampleSizeFor(1000, 'Alta'), 100); // 10 %
  assert.equal(g.sampleSizeFor(1000, 'Média'), 50); // 5 %
  assert.equal(g.sampleSizeFor(1000, 'Baixa'), 20); // 2 %
  assert.equal(g.sampleSizeFor(15, 'Baixa'), 1); // minimum 1
  assert.equal(g.sampleSizeFor(3, 'Alta'), 1);
  assert.equal(g.sampleSizeFor(0, 'Alta'), 0);
  assert.equal(g.effectivenessPct(50, 2), 96);
  assert.equal(g.effectivenessPct(0, 0), null);
  assert.equal(g.complianceStatusFor(96), 'Conforme');
  assert.equal(g.complianceStatusFor(90), 'Conforme');
  assert.equal(g.complianceStatusFor(85), 'Em avaliação');
  assert.equal(g.complianceStatusFor(79), 'Não conforme');
  assert.equal(g.complianceStatusFor(null), 'Informação insuficiente');
  assert.equal(g.findingClassificationFor('Não conforme'), 'Não conformidade');
  assert.equal(g.findingClassificationFor('Em avaliação'), 'Conformidade parcial');
  assert.equal(g.findingClassificationFor('Conforme'), null);
  assert.equal(g.kriLevel({ direction: 'Maior é pior', warningThreshold: 5, criticalThreshold: 10 }, 7), 'Alerta');
  assert.equal(g.kriLevel({ direction: 'Maior é pior', warningThreshold: 5, criticalThreshold: 10 }, 10), 'Crítico');
  assert.equal(g.kriLevel({ direction: 'Menor é pior', warningThreshold: 95, criticalThreshold: 90 }, 92), 'Alerta');
  assert.equal(g.kriLevel({ direction: 'Menor é pior', warningThreshold: 95, criticalThreshold: 90 }, 99), 'Normal');
  const all = (v: number) => Object.fromEntries(g.VENDOR_CRITERIA.map((c) => [c, v]));
  assert.deepEqual(g.vendorRiskScore(all(5)), { score: 100, level: 'Crítico' });
  assert.equal(g.vendorRiskScore(all(1)).level, 'Baixo');
  assert.equal(g.vendorRiskScore({ ...all(1), 'Acesso a dados e sistemas': 5 }).level, 'Alto'); // full data access is never low risk
}

console.log('ALL_ITSM_BUSINESS_RULE_TESTS_PASSED');
