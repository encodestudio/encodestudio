// Leads from Meta (Facebook / Instagram) instant forms, the ones Meta Business
// Suite lists under Leads.
//
// Meta's `leadgen` webhook only says "lead <id> was submitted". The answers are
// then read from the Graph API with a Page access token. Meta retries failed
// deliveries for up to 36 hours, so each lead is stored once by its Meta id.
import { config } from "./config.js";
import { query } from "./db.js";
import { EMAIL_RE, LEAD_TABLE, createLead } from "./leads.js";
import { hmacHex, safeEqual } from "./signatures.js";

/** Webhook: "sha256=" + HMAC-SHA256 of the raw body with the app secret, hex. */
export async function verifyMetaSignature(rawBody, header) {
  if (!config.meta.appSecret || !header) return false;
  return safeEqual(`sha256=${await hmacHex(config.meta.appSecret, rawBody)}`, header);
}

/** Subscription check: the token typed into the Meta App Dashboard must match ours. */
export function verifyMetaToken(token) {
  return Boolean(config.meta.verifyToken) && safeEqual(config.meta.verifyToken, token);
}

/** Lead ids in a webhook body. Ids can exceed JavaScript's safe integers, so
 *  long bare numbers are quoted before parsing to keep every digit. */
export function leadgenIds(rawBody) {
  const body = JSON.parse(rawBody.replace(/:\s*(\d{15,})(?=\s*[,}])/g, ':"$1"'));
  if (body?.object !== "page") return [];
  const ids = (body.entry || [])
    .flatMap((entry) => entry.changes || [])
    .filter((change) => change.field === "leadgen")
    .map((change) => String(change.value?.leadgen_id ?? ""));
  return [...new Set(ids)].filter((id) => /^\d+$/.test(id));
}

async function graphGet(path, fields) {
  const { apiBase, apiVersion, pageAccessToken } = config.meta;
  if (!pageAccessToken) throw new Error("META_PAGE_ACCESS_TOKEN is not set.");
  const res = await fetch(`${apiBase}/${apiVersion}/${path}?fields=${fields}`, {
    headers: { Authorization: `Bearer ${pageAccessToken}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `Meta request failed (${res.status})`);
  return data;
}

const BASE_FIELDS = "id,created_time,form_id,field_data";

async function fetchLead(leadgenId) {
  try {
    return await graphGet(leadgenId, `${BASE_FIELDS},platform,campaign_name,ad_name`);
  } catch (err) {
    // Ad details need extra permissions; the answers matter more than the campaign name.
    console.warn(`Meta lead ${leadgenId}: retrying without ad details (${err.message})`);
    return graphGet(leadgenId, BASE_FIELDS);
  }
}

/** "what_is_your_budget?" → "What is your budget?" */
const humanize = (key) => {
  const text = key.replace(/_/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Meta's form answers → our lead fields. Anything without a field of its own,
 *  including unusable emails or phone numbers, is kept in the message. */
export function mapMetaLead(lead) {
  const answers = new Map((lead.field_data || []).map((f) => [String(f.name), (f.values || []).join(", ").trim()]));
  const take = (names, isValid = () => true) => {
    for (const name of names) {
      const value = answers.get(name);
      if (value && isValid(value)) {
        answers.delete(name);
        return value;
      }
    }
    return "";
  };
  const find = (pattern) => [...answers].find(([key, value]) => value && pattern.test(key))?.[1].slice(0, 100) ?? "";

  const email = take(["email", "work_email"], (v) => v.length <= 254 && EMAIL_RE.test(v));
  const phone = take(["phone_number", "work_phone_number", "phone"], (v) => v.length <= 30 && /\d{6}/.test(v.replace(/\D/g, "")));
  const company = take(["company_name"], (v) => v.length <= 150);
  const fullName = take(["full_name"]);
  const parts = [take(["first_name"]), take(["last_name"])].filter(Boolean).join(" ");

  return {
    name: (fullName || parts || email || phone || "Meta lead").slice(0, 150),
    email,
    phone,
    company,
    interest: find(/service|interest/i),
    timeline: find(/timeline|how_soon|when_/i),
    message: [...answers]
      .filter(([, value]) => value)
      .map(([key, value]) => `${humanize(key)}: ${value}`)
      .join("\n")
      .slice(0, 10000),
  };
}

/** Stores a Meta lead. Returns the new lead, or null when we already have it. */
export async function importMetaLead(leadgenId) {
  const externalId = `meta:${leadgenId}`;
  const existing = await query(`SELECT id FROM ${LEAD_TABLE} WHERE external_id = ?`, [externalId]);
  if (existing.length) return null;

  const lead = await fetchLead(leadgenId);
  const platform = { fb: "facebook", ig: "instagram" }[lead.platform] || lead.platform || "";
  try {
    return await createLead(mapMetaLead(lead), {
      source: "meta",
      activity: `Lead received from a Meta${platform ? ` (${humanize(platform)})` : ""} lead form`,
      extra: {
        external_id: externalId,
        utm_source: platform.slice(0, 100),
        utm_medium: "lead_form",
        utm_campaign: String(lead.campaign_name || lead.ad_name || "").slice(0, 100),
      },
    });
  } catch (err) {
    // Two deliveries of the same lead at once: the unique index lets one through.
    if (/UNIQUE constraint failed.*external_id/i.test(err.message)) return null;
    throw err;
  }
}
