// Read-only view of the whole Razorpay account for the portal's Payments page.
//
// Everything is read live from Razorpay, so it always matches the dashboard,
// including payments that didn't come from a CRM invoice. Rows are matched to CRM
// invoices and leads on the way out; nothing here is stored.
import { query } from "./db.js";
import { razorpayApi } from "./razorpay.js";

const MAX_COUNT = 100; // Razorpay's page-size limit
const SUMMARY_PAGES = 5; // per resource; the free plan allows 50 subrequests per request

/** Razorpay amounts are in the currency's smallest unit (paise for INR). */
function major(amount, currency = "INR") {
  if (amount == null) return null;
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  return amount / 10 ** digits;
}

const iso = (unixSeconds) => (unixSeconds ? new Date(unixSeconds * 1000).toISOString() : null);

const customer = (c) => ({
  name: c?.name || "",
  // Razorpay fills this in when the customer gave no email.
  email: c?.email && c.email !== "void@razorpay.com" ? c.email : "",
  phone: c?.contact || "",
});

const base = (x) => ({
  id: x.id,
  status: x.status,
  amount: major(x.amount, x.currency),
  currency: x.currency || "INR",
  created_at: iso(x.created_at),
});

export const RESOURCES = {
  payments: {
    path: "/payments",
    shape: (p) => ({
      ...base(p),
      customer: customer({ name: p.notes?.name, email: p.email, contact: p.contact }),
      method: p.method || "",
      method_detail: p.vpa || p.wallet || p.bank || (p.card ? `${p.card.network || "Card"} •••• ${p.card.last4}` : ""),
      description: p.description || "",
      fee: p.fee == null ? null : major(p.fee), // includes tax; always in INR
      amount_refunded: major(p.amount_refunded || 0, p.currency),
      error: p.status === "failed" ? p.error_description || "" : "",
      invoice_number: p.notes?.invoice_number || "",
    }),
  },
  "payment-links": {
    path: "/payment_links",
    key: "payment_links",
    shape: (l) => ({
      ...base(l),
      customer: customer(l.customer),
      amount_paid: major(l.amount_paid || 0, l.currency),
      description: l.description || "",
      reference: l.reference_id || "",
      url: l.short_url || "",
      invoice_number: l.notes?.invoice_number || "",
    }),
  },
  invoices: {
    path: "/invoices",
    params: { type: "invoice" },
    shape: (i) => ({
      ...base(i),
      customer: customer(i.customer_details),
      number: i.invoice_number || i.receipt || "",
      amount_paid: major(i.amount_paid || 0, i.currency),
      description: i.description || "",
      url: i.short_url || "",
    }),
  },
  refunds: {
    path: "/refunds",
    shape: (r) => ({
      ...base(r),
      payment_id: r.payment_id,
      arn: r.acquirer_data?.arn || r.acquirer_data?.rrn || "",
    }),
  },
  settlements: {
    path: "/settlements",
    shape: (s) => ({ ...base(s), fee: major(s.fees || 0), tax: major(s.tax || 0), utr: s.utr || "" }),
  },
};

async function fetchPage(resource, { from, to, count, skip }) {
  const { path, params, key = "items" } = RESOURCES[resource];
  const search = new URLSearchParams({ ...params, count, skip });
  if (from) search.set("from", from);
  if (to) search.set("to", to);
  const data = await razorpayApi("GET", `${path}?${search}`);
  return data[key] || [];
}

const last10 = (phone) => String(phone || "").replace(/\D/g, "").slice(-10);
const unique = (values) => [...new Set(values.filter(Boolean))];
const marks = (values) => values.map(() => "?").join(", ");

/** Adds `invoice` (CRM invoice) and `lead` to rows that match one. */
async function attachCrm(resource, rows) {
  // The recorded ids are certain matches; the number in the notes covers the rest
  // (e.g. failed attempts on an invoice's link).
  const ids = unique(rows.map((r) => (resource === "refunds" ? r.payment_id : r.id)));
  const numbers = unique(rows.map((r) => r.invoice_number));
  const emails = unique(rows.map((r) => r.customer?.email.toLowerCase()));
  const phones = unique(rows.map((r) => last10(r.customer?.phone))).filter((p) => p.length === 10);
  const none = [];

  const [byId, byNumber, byEmail, byPhone] = await Promise.all([
    !ids.length
      ? none
      : resource === "payment-links"
        ? query(`SELECT payment_link_id AS ref, id, number, lead_id FROM invoice WHERE payment_link_id IN (${marks(ids)})`, ids)
        : query(
            `SELECT p.gateway_payment_id AS ref, i.id, i.number, i.lead_id FROM invoice_payment p
             JOIN invoice i ON i.id = p.invoice_id WHERE p.gateway_payment_id IN (${marks(ids)})`,
            ids,
          ),
    numbers.length ? query(`SELECT number AS ref, id, number, lead_id FROM invoice WHERE number IN (${marks(numbers)})`, numbers) : none,
    // Oldest first, so the Map below keeps the newest lead for each person.
    emails.length
      ? query(`SELECT LOWER(email) AS ref, id, name FROM contact_lead WHERE email IN (${marks(emails)}) ORDER BY created_at`, emails)
      : none,
    phones.length
      ? query(
          `SELECT ref, id, name FROM (
             SELECT SUBSTR(REPLACE(REPLACE(REPLACE(phone, ' ', ''), '-', ''), '+', ''), -10) AS ref, id, name, created_at FROM contact_lead
           ) WHERE ref IN (${marks(phones)}) ORDER BY created_at`,
          phones,
        )
      : none,
  ]);
  const invoices = new Map([...byNumber, ...byId].map((r) => [r.ref, r]));
  const leadsByContact = new Map([...byPhone, ...byEmail].map((r) => [r.ref, r]));

  const leadIds = unique([...invoices.values()].map((i) => i.lead_id));
  const invoiceLeads = new Map(
    (leadIds.length ? await query(`SELECT id, name FROM contact_lead WHERE id IN (${marks(leadIds)})`, leadIds) : none).map((l) => [l.id, l]),
  );

  return rows.map((row) => {
    const invoice = invoices.get(resource === "refunds" ? row.payment_id : row.id) || invoices.get(row.invoice_number);
    const lead =
      invoiceLeads.get(invoice?.lead_id) ||
      leadsByContact.get(row.customer?.email.toLowerCase()) ||
      leadsByContact.get(last10(row.customer?.phone));
    return {
      ...row,
      invoice: invoice ? { id: invoice.id, number: invoice.number } : null,
      lead: lead ? { id: lead.id, name: lead.name } : null,
    };
  });
}

/** One page, newest first. `next_skip` is null on the last page. */
export async function listResource(resource, { from, to, count, skip }) {
  const items = await fetchPage(resource, { from, to, count, skip });
  const rows = items.map(RESOURCES[resource].shape);
  return {
    items: resource === "settlements" ? rows : await attachCrm(resource, rows),
    next_skip: items.length === count ? skip + count : null,
  };
}

async function fetchAll(resource, range) {
  const all = [];
  for (let page = 0; page < SUMMARY_PAGES; page++) {
    const items = await fetchPage(resource, { ...range, count: MAX_COUNT, skip: page * MAX_COUNT });
    all.push(...items);
    if (items.length < MAX_COUNT) return { items: all, truncated: false };
  }
  return { items: all, truncated: true };
}

/** Rupee value in paise. Foreign payments carry their INR value as base_amount. */
const paise = (x) => (!x.currency || x.currency === "INR" ? x.amount : (x.base_amount ?? 0));
const total = (items, value) => items.reduce((sum, x) => sum + (value(x) || 0), 0) / 100;

/** Totals in ₹ for a period. A figure Razorpay wouldn't return is null, not 0. */
export async function accountSummary(range) {
  const results = await Promise.allSettled(["payments", "refunds", "settlements"].map((r) => fetchAll(r, range)));
  // With no payments data there's nothing useful to show (bad keys, Razorpay down).
  if (results[0].status === "rejected") throw results[0].reason;
  const [payments, refunds, settlements] = results.map((r) => (r.status === "fulfilled" ? r.value : null));
  const captured = payments.items.filter((p) => p.captured);
  const processed = settlements?.items.filter((s) => s.status === "processed");
  const refunded = refunds?.items.filter((r) => r.status !== "failed");
  return {
    collected: total(captured, paise),
    collected_count: captured.length,
    failed_count: payments.items.filter((p) => p.status === "failed").length,
    fees: total(captured, (p) => p.fee),
    refunded: refunded ? total(refunded, paise) : null,
    refunded_count: refunded?.length ?? null,
    settled: processed ? total(processed, (s) => s.amount) : null,
    settled_count: processed?.length ?? null,
    truncated: [payments, refunds, settlements].some((r) => r?.truncated),
  };
}
