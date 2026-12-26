const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const pool = require('../db/pool');
const { JWT_SECRET } = require('../utils/jwtConfig');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_VERIFY_ATTEMPTS = 3;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_HOURLY_REQUESTS = 5;
const CLOUD_RELAY_MARKER = 'CLOUD_RELAYED';
const DEFAULT_PACKAGED_CLOUD_AUTH_API_URL = 'https://cycle.anvisoftwaresolutions.in/api';
const CLOUD_RELAY_TIMEOUT_MS = 10000;

function makeServiceError(message, statusCode, code, extra = {}) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  Object.assign(err, extra);
  return err;
}

function getSmtpConfig() {
  const host = String(process.env.SMTP_HOST || '').trim() || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 587);
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  const fromName = String(process.env.SMTP_FROM_NAME || 'CyclePro ERP').trim();
  const from = String(process.env.SMTP_FROM || '').trim() || `"${fromName}" <${user}>`;
  const replyTo = String(process.env.SMTP_REPLY_TO || user).trim();
  const isPlaceholder =
    !user ||
    !pass ||
    user === 'your-email@gmail.com' ||
    pass === 'your-16-char-google-app-password' ||
    user.includes('REPLACE_WITH') ||
    pass.includes('REPLACE_WITH');
  return { host, port, user, pass, from, replyTo, isPlaceholder };
}

function resolveCloudAuthApiUrl() {
  const explicit = String(
    process.env.CLOUD_AUTH_API_URL || process.env.VPS_API_URL || ''
  ).trim();
  if (explicit) {
    if (/^(off|false|disabled|none)$/i.test(explicit)) return '';
    const cleaned = explicit.replace(/\/+$/, '');
    return cleaned.endsWith('/api') ? cleaned : `${cleaned}/api`;
  }
  if (process.env.ELECTRON_PACKAGED === '1') {
    return DEFAULT_PACKAGED_CLOUD_AUTH_API_URL;
  }
  return '';
}

async function postCloudRelay(cloudApiUrl, routePath, body) {
  let res;
  try {
    res = await fetch(`${cloudApiUrl}${routePath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CyclePro-Relay': '1',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(CLOUD_RELAY_TIMEOUT_MS),
    });
  } catch (netErr) {
    throw makeServiceError(
      'Cannot reach email verification server while offline or blocked by firewall. Please check your internet connection and try again.',
      503,
      'EMAIL_SERVICE_UNREACHABLE',
      { cause: netErr }
    );
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildEmailContent({ purpose, otp, shopName }) {
  const isReset = purpose === 'PASSWORD_RESET';
  const subject = isReset
    ? 'CyclePro ERP - Password Reset Code'
    : 'CyclePro ERP - Shop Verification Code';
  const heading = isReset ? 'Password Reset Verification' : 'Shop Email Verification';
  const actionLabel = isReset
    ? 'reset your CyclePro ERP account password'
    : 'verify your shop owner email address';
  const cleanShop = String(shopName || '').trim();

  const textLines = [
    'CyclePro ERP',
    '',
    ...(cleanShop ? [`Shop: ${cleanShop}`, ''] : []),
    `Use the following 6-digit verification code to ${actionLabel}:`,
    '',
    `Verification Code: ${otp}`,
    '',
    'This code is valid for 10 minutes. Do not share this code with anyone.',
    'If you did not request this code, you can safely ignore this message.',
  ];

  const html = `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background-color:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:8px;">
    <tr>
      <td style="padding:20px 24px;border-bottom:1px solid #e2e8f0;">
        <div style="font-size:16px;font-weight:700;color:#0F3D91;">CyclePro ERP</div>
        <div style="font-size:13px;color:#475569;margin-top:4px;">${escapeHtml(heading)}</div>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        ${cleanShop ? `<p style="margin:0 0 12px 0;font-size:14px;color:#334155;">Shop: <strong>${escapeHtml(cleanShop)}</strong></p>` : ''}
        <p style="margin:0 0 16px 0;font-size:14px;line-height:1.5;color:#334155;">
          Use the 6-digit verification code below to ${escapeHtml(actionLabel)}:
        </p>
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px 0;background-color:#f1f5f9;border:1px solid #cbd5e1;border-radius:6px;">
          <tr>
            <td style="padding:12px 24px;font-family:'Courier New',Courier,monospace;font-size:26px;font-weight:700;letter-spacing:6px;color:#0F3D91;">
              ${escapeHtml(otp)}
            </td>
          </tr>
        </table>
        <p style="margin:0 0 8px 0;font-size:13px;color:#475569;">
          This code expires in <strong>10 minutes</strong>.
        </p>
        <p style="margin:0;font-size:12px;color:#64748b;">
          If you did not request this verification code, please ignore this email.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text: textLines.join('\n'), html };
}

async function sendEmailOtp({ email, purpose = 'SHOP_REGISTRATION', shopName = '', isRelayRequest = false }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPurpose = String(purpose || 'SHOP_REGISTRATION').trim().toUpperCase();

  if (!EMAIL_REGEX.test(cleanEmail)) {
    throw makeServiceError('Please enter a valid email address.', 400, 'INVALID_EMAIL');
  }

  // 1. 60-second resend cooldown per email + purpose
  const recentRes = await pool.query(
    `SELECT EXTRACT(EPOCH FROM (NOW() - created_at))::int AS elapsed_sec
     FROM email_otp_verifications
     WHERE LOWER(email) = $1 AND purpose = $2
     ORDER BY created_at DESC
     LIMIT 1`,
    [cleanEmail, cleanPurpose]
  );
  if (recentRes.rows.length > 0) {
    const elapsed = Number(recentRes.rows[0].elapsed_sec || 0);
    if (elapsed < RESEND_COOLDOWN_SECONDS) {
      const wait = RESEND_COOLDOWN_SECONDS - elapsed;
      throw makeServiceError(
        `Please wait ${wait}s before requesting another OTP.`,
        429,
        'OTP_COOLDOWN',
        { retry_after_seconds: wait }
      );
    }
  }

  // 2. Max 5 OTP requests per email per hour
  const hourlyRes = await pool.query(
    `SELECT COUNT(*)::int AS cnt
     FROM email_otp_verifications
     WHERE LOWER(email) = $1
       AND created_at > NOW() - INTERVAL '1 hour'`,
    [cleanEmail]
  );
  if ((hourlyRes.rows[0]?.cnt || 0) >= MAX_HOURLY_REQUESTS) {
    throw makeServiceError(
      'Maximum 5 OTP requests per hour reached for this email. Please try again later.',
      429,
      'OTP_RATE_LIMIT'
    );
  }

  // 3. Direct SMTP delivery when configured on this server (e.g. VPS or configured dev .env)
  const smtp = getSmtpConfig();
  if (!smtp.isPlaceholder) {
    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = await bcrypt.hash(otp, 10);

    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.port === 465,
      auth: {
        user: smtp.user,
        pass: smtp.pass,
      },
    });

    const { subject, text, html } = buildEmailContent({ purpose: cleanPurpose, otp, shopName });
    try {
      await transporter.sendMail({
        from: smtp.from,
        replyTo: smtp.replyTo || smtp.user,
        to: cleanEmail,
        subject,
        text,
        html,
      });
    } catch (mailErr) {
      throw makeServiceError(
        `Email OTP delivery failed via SMTP (${mailErr.message}). Verify SMTP_HOST, SMTP_USER, and Google App Password in .env.`,
        502,
        'SMTP_DELIVERY_FAILED'
      );
    }

    await pool.query(
      `INSERT INTO email_otp_verifications (id, email, purpose, otp_hash, expires_at, attempts, verified)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '10 minutes', 0, FALSE)`,
      [crypto.randomUUID(), cleanEmail, cleanPurpose, otpHash]
    );

    return {
      sent: true,
      delivery_mode: 'SMTP',
      cooldown_seconds: RESEND_COOLDOWN_SECONDS,
    };
  }

  // 4. Server-to-server cloud relay for packaged Desktop EXE (keeps SMTP secrets strictly on VPS)
  const cloudApiUrl = !isRelayRequest ? resolveCloudAuthApiUrl() : '';
  if (cloudApiUrl) {
    const relayRes = await postCloudRelay(cloudApiUrl, '/auth/send-email-otp', {
      email: cleanEmail,
      purpose: cleanPurpose,
      shop_name: String(shopName || '').trim(),
    });
    if (!relayRes.ok || !relayRes.data?.sent) {
      throw makeServiceError(
        relayRes.data?.error || 'Cloud email verification service rejected the request.',
        relayRes.status || 502,
        relayRes.data?.code || 'EMAIL_RELAY_ERROR',
        relayRes.data?.retry_after_seconds
          ? { retry_after_seconds: relayRes.data.retry_after_seconds }
          : {}
      );
    }
    if (relayRes.data.delivery_mode === 'LOCAL_CONSOLE') {
      throw makeServiceError(
        'Cloud email verification server does not have SMTP configured. Please contact CyclePro support.',
        503,
        'SMTP_NOT_CONFIGURED'
      );
    }

    await pool.query(
      `INSERT INTO email_otp_verifications (id, email, purpose, otp_hash, expires_at, attempts, verified)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '10 minutes', 0, FALSE)`,
      [crypto.randomUUID(), cleanEmail, cleanPurpose, CLOUD_RELAY_MARKER]
    );

    return {
      sent: true,
      delivery_mode: 'CLOUD_SMTP_RELAY',
      cooldown_seconds: relayRes.data.cooldown_seconds || RESEND_COOLDOWN_SECONDS,
    };
  }

  // 5. Never fake success in production when neither SMTP nor cloud relay is available
  if (process.env.NODE_ENV === 'production') {
    throw makeServiceError(
      'Email verification service is not configured on this server. Connect to the internet or configure SMTP credentials.',
      503,
      'SMTP_NOT_CONFIGURED'
    );
  }

  // 6. Local dev / automated test fallback (NODE_ENV !== 'production')
  const otp = crypto.randomInt(100000, 1000000).toString();
  const otpHash = await bcrypt.hash(otp, 10);
  await pool.query(
    `INSERT INTO email_otp_verifications (id, email, purpose, otp_hash, expires_at, attempts, verified)
     VALUES ($1, $2, $3, $4, NOW() + INTERVAL '10 minutes', 0, FALSE)`,
    [crypto.randomUUID(), cleanEmail, cleanPurpose, otpHash]
  );

  console.info(`[CyclePro EmailOTP][LOCAL_CONSOLE] To=${cleanEmail} Purpose=${cleanPurpose} OTP=${otp}`);
  return {
    sent: true,
    delivery_mode: 'LOCAL_CONSOLE',
    cooldown_seconds: RESEND_COOLDOWN_SECONDS,
    dev_otp: otp,
  };
}

async function verifyEmailOtp({ email, purpose = 'SHOP_REGISTRATION', otp, isRelayRequest = false }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPurpose = String(purpose || 'SHOP_REGISTRATION').trim().toUpperCase();
  const cleanOtp = String(otp || '').trim();

  if (!EMAIL_REGEX.test(cleanEmail) || !/^\d{6}$/.test(cleanOtp)) {
    throw makeServiceError('Valid email and 6-digit OTP are required.', 400, 'INVALID_OTP_INPUT');
  }

  const res = await pool.query(
    `SELECT *
     FROM email_otp_verifications
     WHERE LOWER(email) = $1 AND purpose = $2 AND verified = FALSE
     ORDER BY created_at DESC
     LIMIT 1`,
    [cleanEmail, cleanPurpose]
  );

  if (res.rows.length === 0) {
    throw makeServiceError(
      'No pending OTP found for this email. Please request a new verification code.',
      400,
      'OTP_NOT_FOUND'
    );
  }

  const record = res.rows[0];
  if (new Date(record.expires_at).getTime() <= Date.now()) {
    throw makeServiceError('OTP has expired. Please request a new verification code.', 400, 'OTP_EXPIRED');
  }

  if (Number(record.attempts || 0) >= MAX_VERIFY_ATTEMPTS) {
    throw makeServiceError(
      'Maximum verification attempts exceeded. Please request a new OTP.',
      429,
      'OTP_MAX_ATTEMPTS'
    );
  }

  if (record.otp_hash === CLOUD_RELAY_MARKER) {
    const cloudApiUrl = !isRelayRequest ? resolveCloudAuthApiUrl() : '';
    if (!cloudApiUrl) {
      throw makeServiceError(
        'Cannot verify relayed email OTP because cloud verification service is unavailable.',
        503,
        'EMAIL_SERVICE_UNREACHABLE'
      );
    }
    const relayRes = await postCloudRelay(cloudApiUrl, '/auth/verify-email-otp', {
      email: cleanEmail,
      purpose: cleanPurpose,
      otp: cleanOtp,
    });
    if (!relayRes.ok || !relayRes.data?.verified) {
      if (relayRes.status === 400) {
        await pool.query(
          `UPDATE email_otp_verifications SET attempts = attempts + 1 WHERE id = $1`,
          [record.id]
        );
      }
      throw makeServiceError(
        relayRes.data?.error || 'Invalid or expired verification code.',
        relayRes.status || 400,
        relayRes.data?.code || 'OTP_INVALID'
      );
    }

    await pool.query(`UPDATE email_otp_verifications SET verified = TRUE WHERE id = $1`, [record.id]);
    const token = jwt.sign(
      { email: cleanEmail, purpose: cleanPurpose, type: 'EMAIL_VERIFIED' },
      JWT_SECRET,
      { expiresIn: '20m' }
    );
    return {
      verified: true,
      email: cleanEmail,
      delivery_mode: 'CLOUD_SMTP_RELAY',
      email_verification_token: token,
    };
  }

  const isMatch = await bcrypt.compare(cleanOtp, record.otp_hash);
  if (!isMatch) {
    const nextAttempts = Number(record.attempts || 0) + 1;
    await pool.query(
      `UPDATE email_otp_verifications SET attempts = $1 WHERE id = $2`,
      [nextAttempts, record.id]
    );
    const remaining = MAX_VERIFY_ATTEMPTS - nextAttempts;
    throw makeServiceError(
      remaining > 0
        ? `Invalid verification code. ${remaining} attempt(s) remaining.`
        : 'Invalid verification code. Maximum attempts reached; please request a new OTP.',
      400,
      'OTP_INVALID'
    );
  }

  await pool.query(`UPDATE email_otp_verifications SET verified = TRUE WHERE id = $1`, [record.id]);

  const token = jwt.sign(
    { email: cleanEmail, purpose: cleanPurpose, type: 'EMAIL_VERIFIED' },
    JWT_SECRET,
    { expiresIn: '20m' }
  );

  return {
    verified: true,
    email: cleanEmail,
    email_verification_token: token,
  };
}

function verifyEmailVerificationToken(token, expectedEmail, expectedPurpose) {
  if (!token) {
    const err = new Error('Email verification token is required.');
    err.statusCode = 400;
    throw err;
  }
  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch {
    const err = new Error('Email verification expired or invalid. Please verify your email again.');
    err.statusCode = 400;
    throw err;
  }
  const cleanEmail = String(expectedEmail || '').trim().toLowerCase();
  if (decoded.type !== 'EMAIL_VERIFIED' || decoded.email !== cleanEmail) {
    const err = new Error('Email verification token does not match the submitted email address.');
    err.statusCode = 400;
    throw err;
  }
  if (expectedPurpose && decoded.purpose !== expectedPurpose) {
    const err = new Error('Email verification token purpose mismatch.');
    err.statusCode = 400;
    throw err;
  }
  return decoded;
}

async function sendBackupLinkedConfirmationEmail({ toEmail, shopName, shopCode, linkedAt }) {
  const cleanEmail = String(toEmail || '').trim().toLowerCase();
  if (!EMAIL_REGEX.test(cleanEmail)) {
    return { sent: false, delivery_mode: 'SKIPPED', warning: 'Invalid email address' };
  }

  const cleanShopName = String(shopName || 'CyclePro Shop').trim();
  const cleanShopCode = String(shopCode || 'SHOP').trim();
  const formattedTs = linkedAt
    ? new Date(linkedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
    : new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

  const subject = 'CyclePro ERP — Backup Email Linked Successfully';
  const text = [
    'Hello,',
    '',
    `Your email has been successfully linked to CyclePro ERP for ${cleanShopName} (${cleanShopCode}).`,
    'Your encrypted backups will now automatically sync whenever you are connected to the internet.',
    '',
    `Linked on: ${formattedTs}`,
    '',
    'Thank you,',
    'Tech Vision Support',
    '+91 96993 53648 | +91 96042 31760 | +91 76660 84107',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background-color:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:8px;">
    <tr>
      <td style="padding:20px 24px;border-bottom:1px solid #e2e8f0;">
        <div style="font-size:16px;font-weight:700;color:#0F3D91;">CyclePro ERP</div>
        <div style="font-size:13px;color:#047857;font-weight:600;margin-top:4px;">Backup Email Linked Successfully</div>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;font-size:14px;line-height:1.6;color:#334155;">
        <p style="margin:0 0 12px 0;">Hello,</p>
        <p style="margin:0 0 12px 0;">
          Your email has been successfully linked to CyclePro ERP for <strong>${escapeHtml(cleanShopName)} (${escapeHtml(cleanShopCode)})</strong>.
        </p>
        <p style="margin:0 0 14px 0;">
          Your encrypted backups will now automatically sync whenever you are connected to the internet.
        </p>
        <p style="margin:0 0 16px 0;font-size:13px;color:#475569;">
          <strong>Linked on:</strong> ${escapeHtml(formattedTs)}
        </p>
        <p style="margin:0;font-size:13px;color:#475569;">
          Thank you,<br/>
          <strong>Tech Vision Support</strong><br/>
          +91 96993 53648 | +91 96042 31760 | +91 76660 84107
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const smtp = getSmtpConfig();
  if (smtp.isPlaceholder) {
    console.info(`[CyclePro BackupLink][LOCAL_CONSOLE] To=${cleanEmail} Shop=${cleanShopCode}`);
    return { sent: false, delivery_mode: 'LOCAL_CONSOLE' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.port === 465,
      auth: { user: smtp.user, pass: smtp.pass },
    });
    await transporter.sendMail({
      from: smtp.from,
      to: cleanEmail,
      ...(smtp.replyTo ? { replyTo: smtp.replyTo } : {}),
      subject,
      text,
      html,
    });
    return { sent: true, delivery_mode: 'SMTP' };
  } catch (err) {
    console.warn(`[CyclePro BackupLink] Confirmation email failed for ${cleanEmail}: ${err.message}`);
    return { sent: false, delivery_mode: 'ERROR', warning: err.message };
  }
}

module.exports = {
  EMAIL_REGEX,
  sendEmailOtp,
  verifyEmailOtp,
  verifyEmailVerificationToken,
  sendBackupLinkedConfirmationEmail,
};
