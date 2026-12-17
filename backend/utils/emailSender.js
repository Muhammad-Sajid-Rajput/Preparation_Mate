const nodemailer = require('nodemailer')
const { normalizeClientUrl } = require('../config/env')

// Two transports: Resend over HTTPS when RESEND_API_KEY is set
// (preferred on hosts that block outbound SMTP ports, such as
// Render free web services), otherwise SMTP via nodemailer.
const isResendConfigured = (env = process.env) => Boolean(
  env.RESEND_API_KEY && env.EMAIL_FROM
)
const isSmtpConfigured = (env = process.env) => Boolean(
  env.EMAIL_HOST && env.EMAIL_PORT && env.EMAIL_USER && env.EMAIL_PASS && env.EMAIL_FROM
)
const isEmailConfigured = (env = process.env) => isResendConfigured(env) || isSmtpConfigured(env)

// Timeouts are explicit: nodemailer's defaults let a dead SMTP host
// hang an OTP request (and the health check) for minutes. Port 465
// is implicit TLS; 587 upgrades with STARTTLS.
const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST,
  port: parseInt(process.env.EMAIL_PORT, 10),
  secure: parseInt(process.env.EMAIL_PORT, 10) === 465,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
  connectionTimeout: 10000,
  greetingTimeout: 10000,
  socketTimeout: 20000,
})

// Cached transporter verification for the health endpoint. A verify
// opens a real SMTP connection and authenticates; running one per
// platform probe would hammer the provider and could trip its rate
// limits, so results are cached (success longer than failure, so a
// fixed credential is noticed quickly) and concurrent callers share
// one in-flight verify. The verify itself is time-bounded: a hung
// SMTP host must not hang /api/health.
const createEmailVerifier = (verify, {
  isConfigured = () => true,
  successTtlMs = 5 * 60 * 1000,
  failureTtlMs = 60 * 1000,
  timeoutMs = 3000,
  now = () => Date.now(),
} = {}) => {
  let cache = null
  let inFlight = null

  return async () => {
    if (!isConfigured()) {
      return { status: 'not_configured', checkedAt: new Date(now()).toISOString() }
    }
    if (cache && now() - cache.at < cache.ttlMs) {
      return { status: cache.status, checkedAt: cache.checkedAt, cached: true }
    }
    if (inFlight) return inFlight
    inFlight = (async () => {
      let timer
      try {
        await Promise.race([
          verify(),
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(new Error(`Email verify timed out after ${timeoutMs}ms`)), timeoutMs)
            if (timer.unref) timer.unref()
          }),
        ])
        cache = { status: 'ok', at: now(), ttlMs: successTtlMs }
      } catch {
        cache = { status: 'error', at: now(), ttlMs: failureTtlMs }
      } finally {
        clearTimeout(timer)
        inFlight = null
      }
      cache.checkedAt = new Date(cache.at).toISOString()
      return { status: cache.status, checkedAt: cache.checkedAt, cached: false }
    })()
    return inFlight
  }
}

// Resend has no ping endpoint. A sending-access key is rejected by
// read endpoints with a restricted-key error, which still proves the
// key is valid; an invalid key returns a different error. Treat only
// the restricted response (or a successful read) as healthy.
const verifyResend = async (fetchImpl = fetch) => {
  const res = await fetchImpl('https://api.resend.com/domains', {
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
    signal: AbortSignal.timeout(5000),
  })
  if (res.ok) return
  let name = ''
  try { name = (await res.json())?.name || '' } catch { /* non-JSON error body */ }
  if (name === 'restricted_api_key') return
  throw new Error(`Resend verify failed with HTTP ${res.status}`)
}

const sendEmail = async ({ to, subject, text, html }) => {
  if (!isResendConfigured()) {
    await transporter.sendMail({ from: process.env.EMAIL_FROM, to, subject, text, html })
    return
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to: [to],
      subject,
      ...(text ? { text } : {}),
      ...(html ? { html } : {}),
    }),
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) {
    let detail = ''
    try { detail = (await res.json())?.message || '' } catch { /* non-JSON error body */ }
    throw new Error(`Resend send failed with HTTP ${res.status}${detail ? `: ${detail}` : ''}`)
  }
}

const verifyEmailTransport = createEmailVerifier(
  () => (isResendConfigured() ? verifyResend() : transporter.verify()),
  { isConfigured: () => isEmailConfigured() }
)

exports.isEmailConfigured = isEmailConfigured
exports.isResendConfigured = isResendConfigured
exports.verifyResend = verifyResend
exports.sendEmail = sendEmail
exports.createEmailVerifier = createEmailVerifier
exports.verifyEmailTransport = verifyEmailTransport

exports.sendOTPEmail = async (to, otp, type) => {
  const subject = type === 'verify'
    ? 'Verify your Preparation Mate account'
    : 'Reset your Preparation Mate password'

  const text = type === 'verify'
    ? `Your verification code is: ${otp}\n\nExpires in 10 minutes.`
    : `Your password reset code is: ${otp}\n\nExpires in 10 minutes.`

  await sendEmail({
    to,
    subject,
    text,
  })
}

exports.sendResetLinkEmail = async (to, resetLink) => {
  const html = `
    <div style="font-family:sans-serif;background:#fdfcfb;max-width:480px;margin:0 auto;padding:32px 24px">
      <h2 style="font-size:20px;font-weight:700;color:#2e2e2e;margin-bottom:8px">Reset your password</h2>
      <p style="color:#6b6962;font-size:14px;margin-bottom:24px">
        Click the button below to set a new password for your Preparation Mate account.
        This link expires in <strong>30 minutes</strong> and can only be used once.
      </p>
      <a href="${resetLink}"
         style="display:inline-block;background:#2e2e2e;color:#fff;font-size:14px;font-weight:600;
                padding:12px 24px;border-radius:999px;text-decoration:none">
        Reset Password
      </a>
      <p style="color:#a8a69c;font-size:12px;margin-top:24px">
        If you didn't request this, you can safely ignore this email.
      </p>
    </div>
  `
  await sendEmail({
    to,
    subject: 'Reset your Preparation Mate password',
    html,
    text: `Reset your password: ${resetLink}\n\nThis link expires in 30 minutes and can only be used once.`,
  })
}

exports.sendPasswordChangedEmail = async (to) => {
  const html = `
    <div style="font-family:sans-serif;background:#fdfcfb;max-width:480px;margin:0 auto;padding:32px 24px">
      <h2 style="font-size:20px;font-weight:700;color:#2e2e2e;margin-bottom:8px">Password Changed Successfully</h2>
      <p style="color:#6b6962;font-size:14px;margin-bottom:16px">
        Your password has been changed successfully.
      </p>
      <p style="color:#6b6962;font-size:14px;margin-bottom:24px">
        If you did not perform this action, please contact support immediately.
      </p>
    </div>
  `
  await sendEmail({
    to,
    subject: 'Password Changed Successfully',
    html,
    text: `Your password has been changed successfully.\n\nIf you did not perform this action, please contact support immediately.`,
  })
}

// Sent when someone registers with an email that already has an
// account. The register response stays indistinguishable from a new
// registration (no account enumeration), so this email is how the
// account owner learns what happened and how to get in.
exports.sendAccountExistsEmail = async (to) => {
  const loginLink = `${normalizeClientUrl(process.env.CLIENT_URL)}/login`
  await sendEmail({
    to,
    subject: 'You already have a Preparation Mate account',
    text: [
      'Someone (hopefully you) tried to register a Preparation Mate account with this email address, but an account already exists for it.',
      '',
      `Log in here: ${loginLink}`,
      'If you have not verified your email yet, log in and request a new verification code, or use the resend code option on the registration page.',
      'If you forgot your password, use the forgot password option on the login page.',
      '',
      'If this was not you, you can safely ignore this email. No new account was created and your password was not changed.',
    ].join('\n'),
  })
}
