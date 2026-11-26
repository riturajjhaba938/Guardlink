const nodemailer = require("nodemailer");

function isSmtpConfigured() {
  const user = process.env.SMTP_USER || process.env.EMAIL_USER;
  const pass = process.env.SMTP_PASS || process.env.EMAIL_PASS;
  const host = process.env.SMTP_HOST;
  const service = process.env.SMTP_SERVICE;
  return Boolean(user && pass && (host || service));
}

function createTransporter() {
  const user = process.env.SMTP_USER || process.env.EMAIL_USER;
  const pass = process.env.SMTP_PASS || process.env.EMAIL_PASS;

  if (process.env.SMTP_SERVICE) {
    return nodemailer.createTransport({
      service: process.env.SMTP_SERVICE,
      auth: { user, pass },
    });
  }

  const port = Number(process.env.SMTP_PORT || 587);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
}

/**
 * Sends a 6-digit verification OTP to the child's email when a parent tries to connect.
 * Falls back to logging the OTP on the server console when SMTP env vars are not set.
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

  if (!isSmtpConfigured()) {
    console.warn(
      `[OTP][DEV FALLBACK] SMTP not configured (set SMTP_HOST/SMTP_SERVICE, SMTP_USER, SMTP_PASS in server/.env). ` +
      `Child linking OTP for ${to}: ${otp}`
    );
    return { mode: "console" };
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

module.exports = { sendChildLinkOtpEmail, isSmtpConfigured };
