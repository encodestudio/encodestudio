import { NOW, batch, prepare, query } from "./db.js";
import { EMAIL_RE } from "./leads.js";
import { FREE_EMAIL, SOCIAL, phoneKey, scoreProspect } from "./prospects.js";

// Looks at a prospect's website, or for one that isn't listed on the map. Only the home page is
// read. A failure counts against a site only when it can't be Cloudflare being refused (many
// sites block it), because a wrong "your website is down" would embarrass whoever sends it.

const MAX_BYTES = 150_000;
const SLOW_MS = 6_000;
const PER_RUN = 2; // the free plan allows 50 requests and about 10 ms of CPU per run
const MAX_TRIES = 3;
const PLACEHOLDER =
  /domain (name )?(is |may be |has )?(for sale|parked|expired)|buy this domain|under construction|coming soon|account (has been )?suspended|default (web ?site|web|server) page|apache2 \w+ default page|welcome to nginx|^\s*index of \/|site not (published|found)|future home of/i;
// Problems that alone make a site worth writing about. The others only add to these.
const STRONG = ["dead_domain", "error", "not_found", "placeholder", "bad_certificate", "not_secure", "not_mobile"];

async function readHtml(res) {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let html = "";
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) return html + decoder.decode();
    size += value.length;
    html += decoder.decode(value, { stream: true });
  }
  await reader.cancel();
  return html;
}

/** One request → { result: ok | dead_domain | bad_certificate | not_found | error | unclear, ... } */
async function request(url) {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; crm-prospect-finder/1.0)", Accept: "text/html" },
      signal: AbortSignal.timeout(15_000),
    });
    const ms = Date.now() - started;
    const html = await readHtml(res);
    if (res.ok) {
      const isHtml = /html/i.test(res.headers.get("Content-Type") || "") && html.length > 200;
      return { result: isHtml ? "ok" : "unclear", url: res.url || url, html, ms };
    }
    // Cloudflare's own codes: 530 with 1016 is a domain with no address, 526 an invalid certificate.
    if (res.status === 530 && html.includes("1016")) return { result: "dead_domain", url };
    if (res.status === 526) return { result: "bad_certificate", url };
    if (res.status === 404 || res.status === 410) return { result: "not_found", url };
    if (res.status === 500) return { result: "error", url };
  } catch {
    // Timed out or refused: says nothing certain about the site.
  }
  return { result: "unclear", url };
}

/** Opens a site the way a visitor would: https, then http, then with or without www. */
async function open(address) {
  const url = new URL(address);
  url.protocol = "https:";
  let page = await request(url.href);
  if (page.result === "not_found" && url.pathname !== "/") {
    url.pathname = "/";
    url.search = "";
    page = await request(url.href);
  }
  if (page.result === "dead_domain") {
    url.hostname = url.hostname.startsWith("www.") ? url.hostname.slice(4) : `www.${url.hostname}`;
    page = await request(url.href);
  } else if (page.result === "unclear" || page.result === "bad_certificate") {
    url.protocol = "http:";
    const plain = await request(url.href);
    if (plain.result === "ok") page = plain;
  }
  return page;
}

/** Text without scripts, styles and tags. Written so that broken HTML can't make it slow. */
function visibleText(html) {
  return html
    .split(/<(?=(?:script|style)\b)/i)
    .map((part, i) => (i ? part.slice(part.search(/<\/(?:script|style)/i) + 1 || part.length) : part))
    .join(" ")
    .replace(/<[^<>]*>|^\/(?:script|style)>/gi, " ")
    .replace(/\s+/g, " ");
}

function findIssues(page) {
  if (page.result !== "ok") return page.result === "unclear" ? [] : [page.result];
  const { html, url, ms } = page;
  const issues = [];
  const title = /<title[^>]*>([^<]*)/i.exec(html)?.[1] || "";
  const text = html.length < 40_000 ? visibleText(html) : "";
  if (PLACEHOLDER.test(title) || (text && text.length < 1_500 && PLACEHOLDER.test(text))) return ["placeholder"];
  if (url.startsWith("http:")) issues.push("not_secure");
  if (html.length < MAX_BYTES && !/<meta[^>]+viewport/i.test(html)) issues.push("not_mobile");
  const years = [...html.matchAll(/(?:©|&copy;|&#169;|copyright)[^<]{0,40}?(20\d\d)(?:\s*[-–]\s*(20\d\d))?/gi)].map((m) => Number(m[2] || m[1]));
  const year = Math.max(0, ...years);
  if (year && year <= new Date().getUTCFullYear() - 3) issues.push(`outdated:${year}`);
  if (ms > SLOW_MS) issues.push("slow");
  return issues;
}

const isStrong = (issue) => STRONG.includes(issue);

/** Addresses worth trying for a business that lists no website. `sure` means it is surely theirs. */
function candidates(p, country) {
  const out = [];
  if (p.email && !FREE_EMAIL.test(p.email)) out.push({ url: `https://${p.email.split("@")[1]}/`, sure: true });
  const slug = p.name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b(the|pvt|private|ltd|limited|llp|llc|inc)\b/g, "")
    .replace(/['’.\s-]/g, "");
  if (/^[a-z0-9]{6,40}$/.test(slug)) {
    const local = { GB: "co.uk", AU: "com.au", NZ: "co.nz", ZA: "co.za", JP: "co.jp" }[country] || country.toLowerCase();
    for (const end of ["com", local]) if (end && !(end === local && country === "US")) out.push({ url: `https://${slug}.${end}/`, sure: false });
  }
  return out;
}

/** Whether a guessed site belongs to the business: it must show the same phone number or email. */
function mentions(html, p) {
  if (p.email && html.toLowerCase().includes(p.email.toLowerCase())) return true;
  if (!p.phone_key) return false;
  let looked = 0;
  for (const [number] of html.matchAll(/[+(]?\d[\d\s().-]{6,20}\d/g)) {
    if (phoneKey(number) === p.phone_key) return true;
    if (++looked > 400) break;
  }
  return false;
}

/** → { site_state, website, issues, email, social_url } */
export async function checkSite(p, country) {
  const unchanged = { website: p.website, issues: [], email: p.email, social_url: p.social_url };
  const judge = (page) => {
    const issues = findIssues(page);
    const website = page.url.slice(0, 500);
    if (page.result === "unclear") return { ...unchanged, website, site_state: "unclear" };
    const published = /mailto:([^"'?>\s]+)/i.exec(page.html || "")?.[1] || "";
    const email = p.email || (EMAIL_RE.test(published) && published.length <= 254 ? published : "");
    return issues.some(isStrong)
      ? { ...unchanged, website, email, issues, site_state: "weak" }
      : { ...unchanged, website, email, site_state: "good" };
  };

  if (p.website) {
    const page = await open(p.website);
    if (page.result === "ok" && SOCIAL.test(new URL(page.url).hostname)) {
      return { ...unchanged, website: "", social_url: page.url.slice(0, 500), site_state: "none" };
    }
    return judge(page);
  }
  for (const { url, sure } of candidates(p, country)) {
    const page = sure ? await open(url) : await request(url);
    if (page.result === "unclear" && sure) return judge(page);
    if (page.result !== "ok" || findIssues(page).includes("placeholder")) continue;
    if (sure || mentions(page.html, p)) return judge(page);
  }
  return { ...unchanged, site_state: "none" };
}

function saveStatement(p, country, found) {
  const checked = { ...p, ...found };
  const { score, factors } = scoreProspect(checked, country);
  // A business that lists a site we couldn't open probably has a working one.
  const skip = found.site_state === "good" || (found.site_state === "unclear" && p.website);
  return prepare(
    `UPDATE prospect SET website = ?, site_state = ?, site_issues = ?, email = ?, social_url = ?, score = ?, score_factors = ?,
       checked_at = ${NOW}, status = CASE WHEN status IN ('new', 'checking', 'skipped') THEN ? ELSE status END
     WHERE id = ?`,
    [found.website, found.site_state, JSON.stringify(found.issues), found.email, found.social_url, score, JSON.stringify(factors), skip ? "skipped" : "new", p.id],
  );
}

export async function checkProspect(p, country) {
  await batch([saveStatement(p, country, await checkSite(p, country))]);
}

/** Frequent job: checks the next few unchecked prospects. Approved ones come first, as
 *  someone may be about to write to them, then those listing a website. */
export async function runSiteChecks() {
  const rows = await query(
    `SELECT p.*, a.country FROM prospect p LEFT JOIN prospect_area a ON a.id = p.area
     WHERE p.checked_at IS NULL AND p.status IN ('new', 'checking', 'approved')
     ORDER BY p.check_tries, p.status = 'approved' DESC, p.status = 'checking' DESC, p.score DESC, p.id LIMIT ?`,
    [PER_RUN],
  );
  if (!rows.length) return;
  // Counted first, so a page that stops the Worker isn't retried for ever.
  await batch([
    prepare("UPDATE prospect SET check_tries = check_tries + 1 WHERE id IN (SELECT value FROM json_each(?))", [JSON.stringify(rows.map((r) => r.id))]),
  ]);
  const statements = await Promise.all(
    rows.map(async (p) => {
      const country = p.country || "";
      const gaveUp = { website: p.website, issues: [], email: p.email, social_url: p.social_url, site_state: "unclear" };
      return saveStatement(p, country, p.check_tries >= MAX_TRIES ? gaveUp : await checkSite(p, country));
    }),
  );
  await batch(statements);
  console.log(`Checked ${rows.length} prospect websites`);
}
