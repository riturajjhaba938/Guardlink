const nodemailer = require("nodemailer");

function getEmailProvider() {
  if (process.env.BREVO_API_KEY) return "brevo";
  if (process.env.RESEND_API_KEY) return "resend";
  if (process.env.EMAIL_WEBHOOK_URL) return "webhook";

  const user = process.env.SMTP_USER || process.env.EMAIL_USER;
  const pass = process.env.SMTP_PASS || process.env.EMAIL_PASS;
  const host = process.env.SMTP_HOST;
  const service = process.env.SMTP_SERVICE;
  if (user && pass && (host || service)) return "smtp";

  return null;
}

function extractEmailAddress(value) {
  if (!value) return "";
  const match = String(value).match(/<([^>]+)>/);
  return (match ? match[1] : String(value)).trim();
}

function isSmtpConfigured() {
  return Boolean(getEmailProvider());
}

function createTransporter() {
  const user = process.env.SMTP_USER || process.env.EMAIL_USER;
  const pass = process.env.SMTP_PASS || process.env.EMAIL_PASS;
  const timeouts = {
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  };

  if (process.env.SMTP_SERVICE) {
    return nodemailer.createTransport({
      service: process.env.SMTP_SERVICE,
      auth: { user, pass },
      ...timeouts,
    });
  }

  const port = Number(process.env.SMTP_PORT || 587);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user, pass },
    ...timeouts,
  });
}

async function sendViaWebhook({ to, subject, text, html }) {
  const headers = { "Content-Type": "application/json" };
  if (process.env.EMAIL_WEBHOOK_SECRET) {
    headers["x-webhook-secret"] = process.env.EMAIL_WEBHOOK_SECRET;
  }

  const res = await fetch(process.env.EMAIL_WEBHOOK_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({ to, subject, text, html }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Email webhook failed (${res.status}): ${body}`);
  }
}

async function sendViaBrevo({ to, subject, text, html }) {
  const apiKey = String(process.env.BREVO_API_KEY || "").trim();
  const senderEmail =
    extractEmailAddress(process.env.BREVO_SENDER_EMAIL) ||
    extractEmailAddress(process.env.SMTP_USER) ||
    extractEmailAddress(process.env.EMAIL_USER) ||
    extractEmailAddress(process.env.SMTP_FROM);
  const senderName = process.env.BREVO_SENDER_NAME || process.env.EMAIL_SENDER_NAME || "GuardianLink";

  if (!senderEmail) {
    throw new Error("Brevo sender email missing. Set BREVO_SENDER_EMAIL or SMTP_USER.");
  }
  if (apiKey.startsWith("xsmtpsib-")) {
    throw new Error("BREVO_API_KEY must be an API key (starts with xkeysib-), not an SMTP key (xsmtpsib-).");
  }

  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Brevo API failed (${res.status}): ${body}`);
  }
}

async function sendViaResend({ to, subject, text, html }) {
  const from = process.env.RESEND_FROM || "GuardianLink <onboarding@resend.dev>";

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to: [to], subject, text, html }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Resend API failed (${res.status}): ${body}`);
  }
}

/**
 * Sends a 6-digit verification OTP to the child's email when a parent tries to connect.
 * Supports HTTPS email APIs (Webhook / Brevo / Resend) for hosts like Render Free Tier
 * that block outbound SMTP ports, with Nodemailer SMTP and console fallback.
 */
async function sendChildLinkOtpEmail({ to, childName, parentName, parentEmail, otp, expiresInMinutes = 10 }) {
  const subject = "GuardianLink: Child Connection Verification Code";
  const requester = parentName ? `${parentName}${parentEmail ? ` (${parentEmail})` : ""}` : "A parent account";
  const text = [
    `Hello ${childName || "there"},`,
    "",
    `${requester} is requesting to connect your GuardianLink account.`,
    `Your verification OTP is: ${otp}`,
    "",
    `This code expires in ${expiresInMinutes} minutes. Share it only with your parent/guardian.`,
    "If you did not expect this request, you can safely ignore this email.",
  ].join("\n");

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
      <h2 style="color: #111827; margin-top: 0;">GuardianLink Connection Request</h2>
      <p style="color: #374151; font-size: 15px; line-height: 1.5;">
        Hello ${childName || "there"},<br/>
        <strong>${requester}</strong> is trying to connect your GuardianLink account.
      </p>
      <div style="background: #f3f4f6; border-radius: 8px; padding: 16px; text-align: center; margin: 20px 0;">
        <div style="color: #6b7280; font-size: 12px; text-transform: uppercase; letter-spacing: 1px;">Verification OTP</div>
        <div style="font-size: 32px; font-weight: bold; letter-spacing: 8px; color: #3366FF; margin-top: 6px;">${otp}</div>
      </div>
      <p style="color: #6b7280; font-size: 13px; line-height: 1.5;">
        This code expires in ${expiresInMinutes} minutes. Only share this code with your parent/guardian to confirm the connection.
      </p>
    </div>
  `;

  const provider = getEmailProvider();

  if (!provider) {
    console.warn(
      `[OTP][DEV FALLBACK] Email not configured (set EMAIL_WEBHOOK_URL, BREVO_API_KEY, RESEND_API_KEY, or SMTP_*). ` +
      `Child linking OTP for ${to}: ${otp}`
    );
    return { mode: "console" };
  }

  if (provider === "webhook") {
    await sendViaWebhook({ to, subject, text, html });
    return { mode: "webhook" };
  }

  if (provider === "brevo") {
    await sendViaBrevo({ to, subject, text, html });
    return { mode: "brevo" };
  }

  if (provider === "resend") {
    await sendViaResend({ to, subject, text, html });
    return { mode: "resend" };
  }

  const transporter = createTransporter();
  const from = process.env.SMTP_FROM || process.env.SMTP_USER || process.env.EMAIL_USER;
  await transporter.sendMail({
    from,
    to,
    subject,
    text,
    html,
  });

  return { mode: "smtp" };
}

module.exports = { sendChildLinkOtpEmail, isSmtpConfigured, getEmailProvider };
