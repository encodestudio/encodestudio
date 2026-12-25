import { WorkerMailer } from "worker-mailer";
import { config } from "./config.js";
import { SOURCES, logActivity, markEmailSent } from "./leads.js";

/** "Name <email>" → { name, email }. */
function parseAddress(value) {
  const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(value);
  return match ? { name: match[1].replace(/^"|"$/g, ""), email: match[2] } : { email: value.trim() };
}

// SMTP over Cloudflare TCP sockets (Gmail on 587 with STARTTLS, as before).
async function send({ replyTo, ...message }) {
  if (config.email.useConsole) {
    // Same idea as Django's console backend: print instead of sending.
    console.log(`[email:console] to=${[message.to, message.cc].flat().filter(Boolean).join(", ")} subject="${message.subject}"\n${message.text}\n`);
    return;
  }
  const { email } = config;
  await WorkerMailer.send(
    {
      host: email.host,
      port: email.port,
      secure: email.useSsl,
      startTls: email.useTls,
      credentials: email.user ? { username: email.user, password: email.password } : undefined,
      authType: ["plain", "login"],
      socketTimeoutMs: 10_000,
      responseTimeoutMs: 10_000,
    },
    { from: parseAddress(email.from), reply: replyTo, ...message },
  );
}

const escapeHtml = (value = "") =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const formatDate = (value) =>
  new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";

function confirmationHtml(lead) {
  const line = (label, value) =>
    value
      ? `<p style="margin:0 0 6px 0; font-size:14px; color:#111827;"><strong>${label}:</strong> ${escapeHtml(value)}</p>`
      : "";
  return `<!doctype html>
<html>
  <body style="margin:0; padding:0; background-color:#F7F9FB; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F7F9FB; padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px; background-color:#ffffff; border-radius:16px; overflow:hidden; border:1px solid #E5E7EB;">
            <tr>
              <td style="background-color:#000000; padding:28px 32px;">
                <span style="color:#ffffff; font-size:18px; font-weight:700; letter-spacing:-0.02em;">ENCODE<span style="color:#38B6FF;">STUDIO</span></span>
              </td>
            </tr>
            <tr>
              <td style="padding:36px 32px 8px 32px;">
                <p style="margin:0 0 4px 0; font-size:12px; font-weight:700; letter-spacing:0.14em; text-transform:uppercase; color:#38B6FF;">Message received</p>
                <h1 style="margin:0 0 20px 0; font-size:24px; line-height:1.3; color:#000000;">Thanks for reaching out, ${escapeHtml(lead.name || "there")}.</h1>
                <p style="margin:0 0 16px 0; font-size:15px; line-height:1.6; color:#374151;">
                  We've received your message and a member of the Encode Studio team will get back
                  to you shortly to start the conversation.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px 24px 32px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F7F9FB; border-radius:12px; padding:4px;">
                  <tr><td style="padding:16px 20px;">
                    <p style="margin:0 0 10px 0; font-size:11px; font-weight:700; letter-spacing:0.1em; text-transform:uppercase; color:#6B7280;">What you told us</p>
                    ${line("Interested in", lead.interest)}
                    ${line("Project", lead.project_description)}
                    ${line("Timeline", lead.timeline)}
                    <p style="margin:6px 0 0 0; font-size:14px; color:#111827; white-space:pre-wrap;"><strong>Message:</strong> ${escapeHtml(lead.message)}</p>
                  </td></tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px 36px 32px;">
                <p style="margin:0; font-size:14px; line-height:1.6; color:#6B7280;">
                  In the meantime, feel free to explore what we're building at
                  <a href="https://encodestudio.in" style="color:#38B6FF; text-decoration:none;">encodestudio.in</a>.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px; background-color:#F7F9FB; border-top:1px solid #E5E7EB;">
                <p style="margin:0; font-size:12px; color:#6B7280;">Encode Studio — We design, build and operate digital products that solve real-world problems.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** Where a lead came from, for the team notification. */
function origin(lead) {
  if (lead.utm_medium === "lead_form" && lead.source === "meta") return "a Meta lead form";
  const form = "encodestudio.in/contact";
  return lead.source === "website" ? form : `${form} (${SOURCES[lead.source] || lead.source})`;
}

function notificationHtml(lead, leadUrl) {
  const row = (label, value, html) =>
    value
      ? `<tr>
                    <td style="padding:8px 0; border-bottom:1px solid #E5E7EB; font-size:13px; color:#6B7280; width:140px;">${label}</td>
                    <td style="padding:8px 0; border-bottom:1px solid #E5E7EB; font-size:14px; color:#111827;">${html ?? escapeHtml(value)}</td>
                  </tr>`
      : "";
  return `<!doctype html>
<html>
  <body style="margin:0; padding:0; background-color:#F7F9FB; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F7F9FB; padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px; background-color:#ffffff; border-radius:16px; overflow:hidden; border:1px solid #E5E7EB;">
            <tr>
              <td style="background-color:#38B6FF; padding:24px 32px;">
                <span style="color:#000000; font-size:13px; font-weight:700; letter-spacing:0.1em; text-transform:uppercase;">New Lead</span>
              </td>
            </tr>
            <tr>
              <td style="padding:32px 32px 8px 32px;">
                <h1 style="margin:0 0 4px 0; font-size:22px; color:#000000;">${escapeHtml(lead.name)}</h1>
                <p style="margin:0 0 24px 0; font-size:14px; color:#6B7280;">Submitted ${formatDate(lead.created_at)} via ${escapeHtml(origin(lead))}</p>

                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  ${row("Email", lead.email, `<a href="mailto:${escapeHtml(lead.email)}" style="color:#38B6FF;">${escapeHtml(lead.email)}</a>`)}
                  ${row("Phone", lead.phone)}
                  ${row("Company", lead.company)}
                  ${row("Interested in", lead.interest)}
                  ${row("Project", lead.project_description)}
                  ${row("Timeline", lead.timeline)}
                </table>

                <p style="margin:20px 0 6px 0; font-size:11px; font-weight:700; letter-spacing:0.1em; text-transform:uppercase; color:#6B7280;">Message</p>
                <p style="margin:0 0 28px 0; font-size:14px; line-height:1.6; color:#111827; white-space:pre-wrap; background-color:#F7F9FB; padding:14px 16px; border-radius:10px;">${escapeHtml(lead.message)}</p>

                <a href="${escapeHtml(leadUrl)}" style="display:inline-block; background-color:#000000; color:#ffffff; text-decoration:none; font-size:14px; font-weight:600; padding:12px 22px; border-radius:999px;">Open in Lead Manager →</a>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px; background-color:#F7F9FB; border-top:1px solid #E5E7EB;">
                <p style="margin:0; font-size:12px; color:#6B7280;">Encode Studio — automated lead notification.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** Thank-you confirmation to the person who submitted the form. */
export async function sendLeadConfirmationEmail(lead) {
  if (!lead.email) return null; // e.g. a Meta form that only asked for a phone number
  const text =
    `Hi ${lead.name || "there"},\n\n` +
    "Thanks for reaching out to Encode Studio. We've received your message and a " +
    "member of our team will get back to you shortly to start the conversation.\n\n" +
    `Interested in: ${lead.interest || "-"}\n` +
    `Project: ${lead.project_description || "-"}\n` +
    `Timeline: ${lead.timeline || "-"}\n` +
    `Message: ${lead.message}\n\n` +
    "— Encode Studio\n" +
    "https://encodestudio.in";
  try {
    await send({
      to: lead.email,
      subject: "We've received your message — Encode Studio",
      text,
      html: confirmationHtml(lead),
    });
    await markEmailSent(lead.id, "confirmation_email_sent_at");
    await logActivity(lead.id, null, "email_sent", `Confirmation email sent to ${lead.email}`);
    return true;
  } catch (err) {
    console.error(`Failed to send lead confirmation email to ${lead.email} (lead #${lead.id})`, err);
    return false;
  }
}

/** Notify the studio team that a new lead came in via the website. */
export async function sendLeadAdminNotificationEmail(lead) {
  const leadUrl = `${config.leadsPortalUrl}?lead=${lead.id}`;
  const text =
    `New lead submitted via ${origin(lead)}\n\n` +
    `Name: ${lead.name}\n` +
    `Email: ${lead.email || "-"}\n` +
    `Phone: ${lead.phone || "-"}\n` +
    `Company: ${lead.company || "-"}\n` +
    `Interested in: ${lead.interest || "-"}\n` +
    `Project: ${lead.project_description || "-"}\n` +
    `Timeline: ${lead.timeline || "-"}\n\n` +
    `Message:\n${lead.message}\n\n` +
    `Manage this lead: ${leadUrl}`;
  try {
    await send({
      to: config.email.adminTo,
      cc: config.email.adminCc.length ? config.email.adminCc : undefined,
      replyTo: lead.email || undefined,
      subject: `New lead: ${lead.name} (${lead.interest || "General enquiry"})`,
      text,
      html: notificationHtml(lead, leadUrl),
    });
    await markEmailSent(lead.id, "admin_notification_sent_at");
    await logActivity(lead.id, null, "email_sent", `Team notified at ${config.email.adminTo}`);
    return true;
  } catch (err) {
    console.error(`Failed to send admin notification email for lead #${lead.id}`, err);
    return false;
  }
}

/** Sends both emails for a new lead. */
export async function sendLeadEmails(lead) {
  await sendLeadConfirmationEmail(lead);
  await sendLeadAdminNotificationEmail(lead);
}

const inr = (n) => `₹${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const longDate = (iso) =>
  iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";

function invoiceHtml(invoice, business, message) {
  const row = (label, value, strong = false) =>
    `<tr>
                    <td style="padding:8px 0; border-bottom:1px solid #E5E7EB; font-size:13px; color:#6B7280;">${label}</td>
                    <td style="padding:8px 0; border-bottom:1px solid #E5E7EB; font-size:14px; color:#111827; text-align:right;${strong ? " font-weight:700;" : ""}">${value}</td>
                  </tr>`;
  const paid = invoice.amount_paid > 0;
  return `<!doctype html>
<html>
  <body style="margin:0; padding:0; background-color:#F7F9FB; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F7F9FB; padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px; background-color:#ffffff; border-radius:16px; overflow:hidden; border:1px solid #E5E7EB;">
            <tr>
              <td style="background-color:#000000; padding:28px 32px;">
                <span style="color:#ffffff; font-size:18px; font-weight:700; letter-spacing:-0.02em;">ENCODE<span style="color:#38B6FF;">STUDIO</span></span>
              </td>
            </tr>
            <tr>
              <td style="padding:36px 32px 8px 32px;">
                <p style="margin:0 0 4px 0; font-size:12px; font-weight:700; letter-spacing:0.14em; text-transform:uppercase; color:#38B6FF;">Invoice ${escapeHtml(invoice.number)}</p>
                <h1 style="margin:0 0 20px 0; font-size:24px; line-height:1.3; color:#000000;">Hi ${escapeHtml(invoice.client_name)},</h1>
                <p style="margin:0 0 16px 0; font-size:15px; line-height:1.6; color:#374151; white-space:pre-wrap;">${escapeHtml(
                  message || `Please find your invoice from ${business.business_name} below. You can view, download or print it using the button.`,
                )}</p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px 0;">
                  ${row("Invoice number", escapeHtml(invoice.number))}
                  ${row("Invoice date", longDate(invoice.issue_date))}
                  ${invoice.due_date ? row("Due date", longDate(invoice.due_date)) : ""}
                  ${row("Invoice total", inr(invoice.total))}
                  ${paid ? row("Paid so far", inr(invoice.amount_paid)) : ""}
                  ${row("Amount due", inr(invoice.balance), true)}
                </table>
                ${
                  invoice.payment_link_url
                    ? `<a href="${escapeHtml(invoice.payment_link_url)}" style="display:inline-block; background-color:#38B6FF; color:#000000; text-decoration:none; font-size:14px; font-weight:700; padding:12px 22px; border-radius:999px; margin:0 8px 8px 0;">Pay ${inr(invoice.balance)} now →</a>`
                    : ""
                }<a href="${escapeHtml(invoice.public_url)}" style="display:inline-block; background-color:#000000; color:#ffffff; text-decoration:none; font-size:14px; font-weight:600; padding:12px 22px; border-radius:999px; margin:0 0 8px 0;">View &amp; download invoice</a>
                ${
                  invoice.payment_link_url
                    ? `<p style="margin:12px 0 0 0; font-size:12px; color:#6B7280;">Pay securely online by UPI, card, net banking or wallet via Razorpay.</p>`
                    : ""
                }
              </td>
            </tr>
            <tr>
              <td style="padding:24px 32px 32px 32px;">
                <p style="margin:0; font-size:13px; line-height:1.6; color:#6B7280;">
                  Questions about this invoice? Just reply to this email.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px; background-color:#F7F9FB; border-top:1px solid #E5E7EB;">
                <p style="margin:0; font-size:12px; color:#6B7280;">${escapeHtml(business.legal_name || business.business_name)}${business.gstin ? ` · GSTIN ${escapeHtml(business.gstin)}` : ""}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** Emails the client a link to their invoice; the team is CC'd. Returns true when sent. */
export async function sendInvoiceEmail(invoice, business, { to, message = "" }) {
  const text =
    `Hi ${invoice.client_name},\n\n` +
    `${message || `Please find your invoice from ${business.business_name} below.`}\n\n` +
    `Invoice number: ${invoice.number}\n` +
    `Invoice date: ${longDate(invoice.issue_date)}\n` +
    (invoice.due_date ? `Due date: ${longDate(invoice.due_date)}\n` : "") +
    `Invoice total: ${inr(invoice.total)}\n` +
    `Amount due: ${inr(invoice.balance)}\n\n` +
    (invoice.payment_link_url ? `Pay online (UPI, card, net banking): ${invoice.payment_link_url}\n` : "") +
    `View and download: ${invoice.public_url}\n\n` +
    `— ${business.business_name}`;
  try {
    await send({
      to,
      cc: config.email.adminTo !== to ? config.email.adminTo : undefined,
      replyTo: business.email || config.email.adminTo,
      subject: `Invoice ${invoice.number} from ${business.business_name} — ${inr(invoice.balance)} due`,
      text,
      html: invoiceHtml(invoice, business, message),
    });
    return true;
  } catch (err) {
    console.error(`Failed to send invoice ${invoice.number} to ${to}`, err);
    return false;
  }
}
