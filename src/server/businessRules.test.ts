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
} from './security.ts';

// 1. ITIL 4 Impact x Urgency Priority Matrix
assert.equal(calculatePriorityMatrix('Alto', 'Alta'), 'Crítica');
assert.equal(calculatePriorityMatrix('Alto', 'Média'), 'Alta');
assert.equal(calculatePriorityMatrix('Médio', 'Alta'), 'Alta');
assert.equal(calculatePriorityMatrix('Médio', 'Média'), 'Média');
assert.equal(calculatePriorityMatrix('Baixo', 'Baixa'), 'Baixa');

// 2. Scrypt Password Hashing & Timing-Safe Verification
const hash = hashPassword('BraveSeguros#2026');
assert.equal(verifyPassword('BraveSeguros#2026', hash), true);
assert.equal(verifyPassword('SenhaErrada#2026', hash), false);
assert.equal(verifyPassword('BraveSeguros#2026', 'malformed'), false);

// 3. HMAC-SHA256 Session Tokens & Expiry Validation
const validToken = signSessionToken({
  userId: 1,
  uid: 'corp-1',
  email: 'geiger.carlos15@gmail.com',
  exp: Date.now() + 60_000,
  mfaVerified: true,
});
const decoded = verifySessionToken(validToken);
assert.ok(decoded, 'Valid token should decode');
assert.equal(decoded.userId, 1);
assert.equal(decoded.email, 'geiger.carlos15@gmail.com');

// Tampered signature must fail
const tampered = `${validToken.slice(0, -3)}xxx`;
assert.equal(verifySessionToken(tampered), null);

// Expired token must fail
const expiredToken = signSessionToken({
  userId: 1,
  uid: 'corp-1',
  email: 'geiger.carlos15@gmail.com',
  exp: Date.now() - 1_000,
  mfaVerified: true,
});
assert.equal(verifySessionToken(expiredToken), null);

// 4. TOTP-compatible MFA Verification
const secret = 'BRAVESEGUROSSECRETBASE32';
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

console.log('ALL_ITSM_BUSINESS_RULE_TESTS_PASSED');
