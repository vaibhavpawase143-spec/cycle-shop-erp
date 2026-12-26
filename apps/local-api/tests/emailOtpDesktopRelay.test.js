const { loadAppEnv } = require('../src/config/env');
loadAppEnv();

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const pool = require('../src/db/pool');
const { runAutoMigrations } = require('../src/db/autoMigrate');
const {
  sendEmailOtp,
  verifyEmailOtp,
  verifyEmailVerificationToken,
} = require('../src/services/emailOtp.service');

const createdEmails = [];

function makeEmail(tag) {
  const email = `otp-relay-${tag}-${crypto.randomBytes(3).toString('hex')}@example.com`;
  createdEmails.push(email);
  return email;
}

function saveEnv(keys) {
  const snap = {};
  for (const k of keys) snap[k] = process.env[k];
  return snap;
}

function restoreEnv(snap) {
  for (const [k, v] of Object.entries(snap)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

const ENV_KEYS = [
  'NODE_ENV',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASS',
  'CLOUD_AUTH_API_URL',
  'VPS_API_URL',
  'ELECTRON_PACKAGED',
];

let relayServer;
let relayBaseUrl;
let lastRelayOtp = '654321';
let sawRelayHeader = false;
let relayReturnsLocalConsole = false;

test.before(async () => {
  await runAutoMigrations();
  relayServer = http.createServer((req, res) => {
    sawRelayHeader = req.headers['x-cyclepro-relay'] === '1';
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/auth/send-email-otp' && req.method === 'POST') {
        if (relayReturnsLocalConsole) {
          res.statusCode = 200;
          res.end(JSON.stringify({ sent: true, delivery_mode: 'LOCAL_CONSOLE', cooldown_seconds: 60 }));
          return;
        }
        res.statusCode = 200;
        res.end(JSON.stringify({ sent: true, delivery_mode: 'SMTP', cooldown_seconds: 60 }));
        return;
      }
      if (req.url === '/api/auth/verify-email-otp' && req.method === 'POST') {
        if (body.otp === lastRelayOtp) {
          res.statusCode = 200;
          res.end(JSON.stringify({ verified: true, email: body.email, email_verification_token: 'cloud-secret-tok' }));
          return;
        }
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Invalid verification code.', code: 'OTP_INVALID' }));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'Not found' }));
    });
  });
  await new Promise((resolve) => {
    relayServer.listen(0, '127.0.0.1', () => {
      relayBaseUrl = `http://127.0.0.1:${relayServer.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  try {
    if (createdEmails.length > 0) {
      await pool.query('DELETE FROM email_otp_verifications WHERE LOWER(email) = ANY($1::text[])', [
        createdEmails.map((e) => e.toLowerCase()),
      ]);
    }
  } finally {
    relayServer?.closeAllConnections?.();
    await new Promise((resolve) => (relayServer ? relayServer.close(resolve) : resolve()));
    await pool.end();
  }
});

test('EXE packaged mode relays send/verify via cloud API and mints local verification token', async () => {
  const snap = saveEnv(ENV_KEYS);
  const email = makeEmail('exe');
  try {
    process.env.NODE_ENV = 'production';
    process.env.ELECTRON_PACKAGED = '1';
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    process.env.CLOUD_AUTH_API_URL = relayBaseUrl;
    relayReturnsLocalConsole = false;
    sawRelayHeader = false;

    const sendRes = await sendEmailOtp({ email, purpose: 'SHOP_REGISTRATION', shopName: 'EXE Test Shop' });
    assert.equal(sendRes.sent, true);
    assert.equal(sendRes.delivery_mode, 'CLOUD_SMTP_RELAY');
    assert.equal(sendRes.dev_otp, undefined);
    assert.equal(sawRelayHeader, true);

    const rowRes = await pool.query(
      'SELECT otp_hash, verified FROM email_otp_verifications WHERE LOWER(email) = $1 ORDER BY created_at DESC LIMIT 1',
      [email]
    );
    assert.equal(rowRes.rows[0].otp_hash, 'CLOUD_RELAYED');
    assert.equal(rowRes.rows[0].verified, false);

    // Wrong OTP -> 400 and increments attempts
    await assert.rejects(
      () => verifyEmailOtp({ email, purpose: 'SHOP_REGISTRATION', otp: '000000' }),
      (err) => err.statusCode === 400
    );
    const attRes = await pool.query(
      'SELECT attempts FROM email_otp_verifications WHERE LOWER(email) = $1 ORDER BY created_at DESC LIMIT 1',
      [email]
    );
    assert.equal(attRes.rows[0].attempts, 1);

    // Correct OTP -> marks local row verified and mints LOCAL token (not cloud-secret-tok)
    const verRes = await verifyEmailOtp({ email, purpose: 'SHOP_REGISTRATION', otp: lastRelayOtp });
    assert.equal(verRes.verified, true);
    assert.equal(verRes.delivery_mode, 'CLOUD_SMTP_RELAY');
    assert.notEqual(verRes.email_verification_token, 'cloud-secret-tok');
    const decoded = verifyEmailVerificationToken(verRes.email_verification_token, email, 'SHOP_REGISTRATION');
    assert.equal(decoded.email, email);
  } finally {
    restoreEnv(snap);
  }
});

test('Offline/unreachable cloud relay returns 503 EMAIL_SERVICE_UNREACHABLE without burning cooldown', async () => {
  const snap = saveEnv(ENV_KEYS);
  const email = makeEmail('offline');
  try {
    process.env.NODE_ENV = 'production';
    process.env.ELECTRON_PACKAGED = '1';
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    process.env.CLOUD_AUTH_API_URL = 'http://127.0.0.1:1';

    await assert.rejects(
      () => sendEmailOtp({ email, purpose: 'SHOP_REGISTRATION' }),
      (err) => err.statusCode === 503 && err.code === 'EMAIL_SERVICE_UNREACHABLE'
    );

    const rowRes = await pool.query(
      'SELECT COUNT(*)::int AS cnt FROM email_otp_verifications WHERE LOWER(email) = $1',
      [email]
    );
    assert.equal(rowRes.rows[0].cnt, 0);
  } finally {
    restoreEnv(snap);
  }
});

test('Production without SMTP and without relay (or loop relay header) returns 503 SMTP_NOT_CONFIGURED', async () => {
  const snap = saveEnv(ENV_KEYS);
  const email = makeEmail('prod-nosmtp');
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.ELECTRON_PACKAGED;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    process.env.CLOUD_AUTH_API_URL = 'off';

    await assert.rejects(
      () => sendEmailOtp({ email, purpose: 'SHOP_REGISTRATION' }),
      (err) => err.statusCode === 503 && err.code === 'SMTP_NOT_CONFIGURED'
    );

    // Relay loop guard: server receiving X-CyclePro-Relay: 1 must not re-relay
    process.env.CLOUD_AUTH_API_URL = relayBaseUrl;
    await assert.rejects(
      () => sendEmailOtp({ email, purpose: 'SHOP_REGISTRATION', isRelayRequest: true }),
      (err) => err.statusCode === 503 && err.code === 'SMTP_NOT_CONFIGURED'
    );

    // Cloud returning LOCAL_CONSOLE must be rejected instead of faking sent email
    relayReturnsLocalConsole = true;
    await assert.rejects(
      () => sendEmailOtp({ email, purpose: 'SHOP_REGISTRATION', isRelayRequest: false }),
      (err) => err.statusCode === 503 && err.code === 'SMTP_NOT_CONFIGURED'
    );
  } finally {
    relayReturnsLocalConsole = false;
    restoreEnv(snap);
  }
});

test('Non-production local dev fallback returns LOCAL_CONSOLE dev_otp and verifies locally', async () => {
  const snap = saveEnv(ENV_KEYS);
  const email = makeEmail('dev');
  try {
    process.env.NODE_ENV = 'test';
    delete process.env.ELECTRON_PACKAGED;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    delete process.env.CLOUD_AUTH_API_URL;
    delete process.env.VPS_API_URL;

    const sendRes = await sendEmailOtp({ email, purpose: 'SHOP_REGISTRATION' });
    assert.equal(sendRes.delivery_mode, 'LOCAL_CONSOLE');
    assert.match(sendRes.dev_otp, /^\d{6}$/);

    const verRes = await verifyEmailOtp({ email, purpose: 'SHOP_REGISTRATION', otp: sendRes.dev_otp });
    assert.equal(verRes.verified, true);
    verifyEmailVerificationToken(verRes.email_verification_token, email, 'SHOP_REGISTRATION');
  } finally {
    restoreEnv(snap);
  }
});
