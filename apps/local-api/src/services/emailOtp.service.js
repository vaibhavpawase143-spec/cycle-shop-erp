const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const pool = require('../db/pool');

const JWT_SECRET = process.env.JWT_SECRET || 'cyclepro_dev_secret_change_in_prod';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_VERIFY_ATTEMPTS = 3;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_HOURLY_REQUESTS = 5;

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

async function sendEmailOtp({ email, purpose = 'SHOP_REGISTRATION', shopName = '' }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPurpose = String(purpose || 'SHOP_REGISTRATION').trim().toUpperCase();

  if (!EMAIL_REGEX.test(cleanEmail)) {
    const err = new Error('Please enter a valid email address.');
    err.statusCode = 400;
    throw err;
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
      const err = new Error(`Please wait ${wait}s before requesting another OTP.`);
      err.statusCode = 429;
      err.retry_after_seconds = wait;
      throw err;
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
    const err = new Error('Maximum 5 OTP requests per hour reached for this email. Please try again later.');
    err.statusCode = 429;
    throw err;
  }

  // 3. Cryptographically random 6-digit OTP + bcrypt hash
  const otp = crypto.randomInt(100000, 1000000).toString();
  const otpHash = await bcrypt.hash(otp, 10);

  await pool.query(
    `INSERT INTO email_otp_verifications (id, email, purpose, otp_hash, expires_at, attempts, verified)
     VALUES ($1, $2, $3, $4, NOW() + INTERVAL '10 minutes', 0, FALSE)`,
    [crypto.randomUUID(), cleanEmail, cleanPurpose, otpHash]
  );

  // 4. .env-driven SMTP delivery (or clean LOCAL_CONSOLE fallback)
  const smtpHost = String(process.env.SMTP_HOST || '').trim();
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPass = String(process.env.SMTP_PASS || '').trim();
  const fromName = String(process.env.SMTP_FROM_NAME || 'CyclePro ERP').trim();
  const smtpFrom = String(process.env.SMTP_FROM || '').trim() || `"${fromName}" <${smtpUser}>`;
  const replyTo = String(process.env.SMTP_REPLY_TO || smtpUser).trim();

  const isPlaceholderSmtp =
    !smtpUser ||
    !smtpPass ||
    smtpUser === 'your-email@gmail.com' ||
    smtpPass === 'your-16-char-google-app-password' ||
    smtpUser.includes('REPLACE_WITH') ||
    smtpPass.includes('REPLACE_WITH');

  if (isPlaceholderSmtp) {
    console.info(`[CyclePro EmailOTP][LOCAL_CONSOLE] To=${cleanEmail} Purpose=${cleanPurpose} OTP=${otp}`);
    return {
      sent: true,
      delivery_mode: 'LOCAL_CONSOLE',
      cooldown_seconds: RESEND_COOLDOWN_SECONDS,
      ...(process.env.NODE_ENV !== 'production' ? { dev_otp: otp } : {}),
    };
  }

  const transporter = nodemailer.createTransport({
    host: smtpHost || 'smtp.gmail.com',
    port: smtpPort,
    secure: smtpPort === 465,
    auth: {
      user: smtpUser,
      pass: smtpPass,
    },
  });

  const { subject, text, html } = buildEmailContent({ purpose: cleanPurpose, otp, shopName });
  try {
    await transporter.sendMail({
      from: smtpFrom,
      replyTo: replyTo || smtpUser,
      to: cleanEmail,
      subject,
      text,
      html,
    });
  } catch (mailErr) {
    const err = new Error(
      `Email OTP delivery failed via SMTP (${mailErr.message}). Verify SMTP_HOST, SMTP_USER, and Google App Password in .env.`
    );
    err.statusCode = 502;
    throw err;
  }

  return {
    sent: true,
    delivery_mode: 'SMTP',
    cooldown_seconds: RESEND_COOLDOWN_SECONDS,
  };
}

async function verifyEmailOtp({ email, purpose = 'SHOP_REGISTRATION', otp }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPurpose = String(purpose || 'SHOP_REGISTRATION').trim().toUpperCase();
  const cleanOtp = String(otp || '').trim();

  if (!EMAIL_REGEX.test(cleanEmail) || !/^\d{6}$/.test(cleanOtp)) {
    const err = new Error('Valid email and 6-digit OTP are required.');
    err.statusCode = 400;
    throw err;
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
    const err = new Error('No pending OTP found for this email. Please request a new verification code.');
    err.statusCode = 400;
    throw err;
  }

  const record = res.rows[0];
  if (new Date(record.expires_at).getTime() <= Date.now()) {
    const err = new Error('OTP has expired. Please request a new verification code.');
    err.statusCode = 400;
    throw err;
  }

  if (Number(record.attempts || 0) >= MAX_VERIFY_ATTEMPTS) {
    const err = new Error('Maximum verification attempts exceeded. Please request a new OTP.');
    err.statusCode = 429;
    throw err;
  }

  const isMatch = await bcrypt.compare(cleanOtp, record.otp_hash);
  if (!isMatch) {
    const nextAttempts = Number(record.attempts || 0) + 1;
    await pool.query(
      `UPDATE email_otp_verifications SET attempts = $1 WHERE id = $2`,
      [nextAttempts, record.id]
    );
    const remaining = MAX_VERIFY_ATTEMPTS - nextAttempts;
    const err = new Error(
      remaining > 0
        ? `Invalid verification code. ${remaining} attempt(s) remaining.`
        : 'Invalid verification code. Maximum attempts reached; please request a new OTP.'
    );
    err.statusCode = 400;
    throw err;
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

  const smtpHost = String(process.env.SMTP_HOST || '').trim();
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPass = String(process.env.SMTP_PASS || '').trim();
  const fromName = String(process.env.SMTP_FROM_NAME || 'CyclePro ERP').trim();
  const smtpFrom = String(process.env.SMTP_FROM || '').trim() || `"${fromName}" <${smtpUser}>`;
  const replyTo = String(process.env.SMTP_REPLY_TO || smtpUser).trim();

  const isPlaceholderSmtp =
    !smtpUser ||
    !smtpPass ||
    smtpUser === 'your-email@gmail.com' ||
    smtpPass === 'your-16-char-google-app-password' ||
    smtpUser.includes('REPLACE_WITH') ||
    smtpPass.includes('REPLACE_WITH');

  if (isPlaceholderSmtp) {
    console.info(`[CyclePro BackupLink][LOCAL_CONSOLE] To=${cleanEmail} Shop=${cleanShopCode}`);
    return { sent: false, delivery_mode: 'LOCAL_CONSOLE' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: smtpHost || 'smtp.gmail.com',
      port: smtpPort,
      secure: smtpPort === 465,
      auth: { user: smtpUser, pass: smtpPass },
    });
    await transporter.sendMail({
      from: smtpFrom,
      to: cleanEmail,
      ...(replyTo ? { replyTo } : {}),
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
