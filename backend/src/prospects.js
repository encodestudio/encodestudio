import { config } from "./config.js";
import { NOW, query } from "./db.js";
import { EMAIL_RE, LEAD_TABLE } from "./leads.js";

// Finds businesses anywhere in the world on OpenStreetMap that have contact details, and scores
// them for the portal's Prospects page. Those that list a website wait for src/sites.js to look
// at it first. Nobody is contacted.

// `points`: how much a website usually matters to this kind of business (a judgement call).
export const CATEGORIES = {
  health: {
    label: "Clinics & healthcare",
    points: 20,
    tags: {
      amenity: "clinic|dentist|doctors|hospital|veterinary",
      healthcare: "centre|clinic|dentist|doctor|hospital|laboratory|physiotherapist|psychology|alternative",
    },
  },
  professional: {
    label: "Offices & professional services",
    points: 20,
    tags: {
      office:
        "company|it|coworking|estate_agent|property_management|lawyer|accountant|tax_advisor|consulting|architect|" +
        "engineer|construction_company|interior_design|graphic_design|advertising_agency|event_organizer|logistics|" +
        "moving_company|employment_agency|financial|financial_advisor|insurance|publisher",
      shop: "estate_agent|interior_decoration|car_repair",
      craft: "photographer|photo_studio|print_shop|builder|carpenter|metal_construction|window_construction|hvac|electronics_repair",
    },
  },
  travel_events: {
    label: "Hotels, travel & events",
    points: 20,
    tags: {
      tourism: "hotel|guest_house|hostel|apartment|motel",
      office: "travel_agent",
      shop: "travel_agency",
      amenity: "events_venue|car_rental",
      craft: "caterer",
    },
  },
  education: {
    label: "Schools & coaching",
    points: 15,
    tags: {
      amenity: "school|kindergarten|prep_school|training|language_school|music_school|dancing_school|driving_school",
      office: "educational_institution",
      leisure: "dance",
    },
  },
  beauty_fitness: {
    label: "Salons, spas & gyms",
    points: 15,
    tags: { shop: "beauty|hairdresser|massage|tattoo", leisure: "fitness_centre|sports_centre", amenity: "dojo" },
  },
  food: {
    label: "Restaurants & cafes",
    points: 10,
    tags: { amenity: "restaurant|cafe|fast_food|bar|pub|ice_cream", shop: "bakery|confectionery|pastry" },
  },
  retail: {
    label: "Shops & showrooms",
    points: 10,
    tags: {
      shop:
        "clothes|boutique|fabric|shoes|bag|jewelry|watches|fashion_accessories|cosmetics|perfumery|furniture|bed|carpet|" +
        "kitchen|houseware|bathroom_furnishing|electronics|computer|appliance|mobile_phone|optician|florist|gift|toys|" +
        "books|sports|musical_instrument|antiques|art|pet|bicycle|motorcycle|car|medical_supply",
    },
  },
};

const KINDS = ["shop", "office", "craft", "tourism", "leisure", "amenity", "healthcare"];
// Built once: the free plan allows about 10 ms of CPU per run, and a search returns hundreds of rows.
const KIND_TAGS = Object.fromEntries(
  Object.entries(CATEGORIES).map(([key, { tags }]) => [
    key,
    KINDS.filter((k) => tags[k]).map((k) => [k, new Set(tags[k].split("|"))]),
  ]),
);
// Pages that don't count as a business having its own website.
export const SOCIAL = /facebook|instagram|business\.site|sites\.google|linktr\.ee|wa\.me|whatsapp|justdial|indiamart/i;
export const FREE_EMAIL = /@(gmail|googlemail|yahoo|ymail|rocketmail|hotmail|outlook|live|msn|gmx|web|qq|163|naver|yandex|btinternet|orange|wanadoo|libero|rediffmail|rediff|icloud|me|aol|proton|protonmail|zoho)(mail)?\.[a-z.]+$/i;
// Government clinics, schools and offices in India, which rarely have operator:type.
const INDIAN_PUBLIC_NAME =
  /\b(govt|government|sarvodaya|municipal|mcd|ndmc|nagar nigam|mohalla clinic|cghs|esic?|dgehs|dispensary|p\.?h\.?c|u\.?p\.?h\.?c|kendriya|navodaya|police|railway|primary (school|health)|health centre|charitable)\b/i;

export class SearchError extends Error {}

// Listings read per search. More than this risks the free plan's CPU limit, so big cities take several.
export const BATCH = 250;

/** Overpass query for the next batch. It drops chains and public bodies, which leaves the
 *  Worker less to parse. `after` is the last listing already read. */
export function searchQuery(place, category, after = "") {
  const filters =
    '["name"][~"^(contact:)?(phone|mobile|email)$"~"."][!"brand"][!"brand:wikidata"]' +
    '["operator:type"!~"government|public|ngo|religious"]';
  const within = `${place.osm_area ? "(area.a)" : ""}${place.bbox ? `(${place.bbox})` : ""}`;
  const kinds = Object.entries(CATEGORIES[category].tags).map(([key, values]) => `nwr${within}["${key}"~"^(${values})$"]${filters};`);
  // Results come sorted: nodes, then ways, then relations, each by id.
  const types = ["node", "way", "relation"];
  const [type, id] = after.split("/");
  const rest = types.slice(Math.max(0, types.indexOf(type))).map((t) => `${t}.all${t === type ? `(if:id()>${Number(id)})` : ""};`);
  return (
    `[out:json][timeout:50];${place.osm_area ? `area(${place.osm_area})->.a;` : ""}(${kinds.join("")})->.all;` +
    `(${rest.join("")});out meta center ${BATCH};`
  );
}

/** Phone number without punctuation, 0 or +91, so the same number always compares equal. */
export function phoneKey(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length < 8 ? "" : digits.slice(-10);
}
const isIndianMobile = (key, country) => country === "IN" && /^[6-9]\d{9}$/.test(key);

/** Every value of the given tags. Keys are spelled out in full (building them per row is slow). */
function values(tags, ...keys) {
  const out = [];
  for (const key of keys) {
    if (tags[key] === undefined) continue;
    for (const value of tags[key].split(/[;,]/)) if (value.trim()) out.push(value.trim());
  }
  return out;
}

function pickPhone(tags, country) {
  const phones = values(tags, "mobile", "contact:mobile", "phone", "contact:phone").filter(phoneKey);
  const phone = phones.find((p) => isIndianMobile(phoneKey(p), country)) || phones[0] || "";
  const key = phoneKey(phone);
  return { key, phone: isIndianMobile(key, country) ? `+91 ${key.slice(0, 5)} ${key.slice(5)}` : phone.slice(0, 30) };
}

function socialUrl(tags) {
  const site = values(tags, "website", "contact:website").find((w) => SOCIAL.test(w));
  if (site && /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/|$)/i.test(site)) return /^https?:/i.test(site) ? site : `https://${site}`;
  for (const [key, host] of [["contact:instagram", "www.instagram.com"], ["contact:facebook", "www.facebook.com"]]) {
    const handle = values(tags, key)[0];
    if (!handle) continue;
    if (/^https?:\/\//i.test(handle)) return handle;
    if (/^@?[\w.]+$/.test(handle)) return `https://${host}/${handle.replace(/^@/, "")}`;
  }
  return "";
}

/** The business's own website, or "" when it lists none (or only a social page). */
function websiteUrl(tags) {
  for (const value of values(tags, "website", "contact:website", "url")) {
    if (SOCIAL.test(value)) continue;
    try {
      const url = new URL(/^https?:\/\//i.test(value) ? value : `http://${value}`);
      if (/^[a-z0-9.-]+\.[a-z][a-z0-9-]+$/i.test(url.hostname) && !url.port && !url.username) return url.href.slice(0, 500);
    } catch {
      // Not an address.
    }
  }
  return "";
}

function address(tags) {
  if (tags["addr:full"]) return tags["addr:full"];
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  const parts = [street, tags["addr:place"], tags["addr:neighbourhood"], tags["addr:suburb"], tags["addr:city"], tags["addr:postcode"]];
  return [...new Set(parts)].filter(Boolean).join(", ");
}

// Website problems that mean there is effectively no website.
const BROKEN = ["dead_domain", "error", "not_found", "placeholder"];

/** 0–100: how likely the business is to want a website, and how easy it is to reach. */
export function scoreProspect(p, country, now = Date.now()) {
  const factors = [];
  const add = (points, label) => points && factors.push({ points, label });
  if (p.site_state === "weak") {
    const broken = p.issues.some((issue) => BROKEN.includes(issue));
    add(broken ? 35 : Math.min(30, 15 + 5 * p.issues.length), broken ? "Website isn't working" : "Website needs work");
  } else if (p.site_state === "good") add(0);
  else if (p.site_state === "unclear") add(10, "May already have a website");
  else add(p.site_state === "none" ? 35 : 30, p.site_state === "none" ? "No website found" : "No website listed");
  add(p.social_url && !p.website ? 15 : 0, "Has a social or directory page instead");
  add(CATEGORIES[p.category].points, CATEGORIES[p.category].label);
  // Indian landlines score less than mobiles; elsewhere the two can't be told apart.
  const landline = country === "IN" && !isIndianMobile(p.phone_key, country);
  add(!p.phone ? 0 : landline ? 5 : 10, landline ? "Landline number" : country === "IN" ? "Mobile number" : "Phone number");
  add(p.email ? 10 : 0, "Email address");
  add(!p.site_state && !p.website && p.email && !FREE_EMAIL.test(p.email) ? -25 : 0, "Email on its own domain, so it may have a website");
  add(p.address ? 5 : 0, "Address");
  const years = p.osm_updated_at ? (now - Date.parse(p.osm_updated_at)) / (365 * 86_400_000) : Infinity;
  add(years < 1 ? 10 : years < 3 ? 5 : 0, years < 1 ? "Listing edited in the past year" : "Listing edited in the past 3 years");
  return { score: factors.reduce((sum, f) => sum + f.points, 0), factors };
}

/** OSM element → prospect, or null when it isn't a fit. */
export function toProspect(element, place, category) {
  const tags = element.tags || {};
  const name = (tags["name:en"] || tags.name || "").trim();
  if (!name) return null;
  if (place.country === "IN" && INDIAN_PUBLIC_NAME.test(`${name} ${tags.name} ${tags.operator || ""}`)) return null;
  const { phone, key } = pickPhone(tags, place.country);
  const email = values(tags, "email", "contact:email").find((e) => EMAIL_RE.test(e) && e.length <= 254) || "";
  if (!phone && !email) return null;

  const [kindKey] = KIND_TAGS[category].find(([k, allowed]) => allowed.has(tags[k])) || [];
  const kind = (tags[kindKey] || "").replace(/_/g, " ");
  const website = websiteUrl(tags);
  const prospect = {
    osm_id: `${element.type}/${element.id}`,
    name: name.slice(0, 150),
    area: place.id,
    category,
    kind: kind === "it" ? "IT company" : kind.charAt(0).toUpperCase() + kind.slice(1),
    phone,
    phone_key: key,
    email,
    address: address(tags).slice(0, 300),
    social_url: socialUrl(tags).slice(0, 500),
    osm_updated_at: element.timestamp || null,
    website,
    status: website ? "checking" : "new",
  };
  const { score, factors } = scoreProspect(prospect, place.country);
  return { ...prospect, score, score_factors: JSON.stringify(factors) };
}

async function fetchFrom(server, body) {
  let res;
  try {
    res = await fetch(server, {
      method: "POST",
      headers: { "User-Agent": "crm-prospect-finder/1.0" },
      body: new URLSearchParams({ data: body }),
      signal: AbortSignal.timeout(80_000),
    });
  } catch {
    throw new SearchError("no response");
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new SearchError(`error ${res.status}`);
  }
  const data = await res.json().catch(() => null);
  // A query that times out still answers 200, with partial results and a remark.
  if (!Array.isArray(data?.elements) || /error/i.test(data.remark || "")) throw new SearchError("unfinished search");
  return data.elements;
}

/** Tries each map server in turn: they are free, shared, and sometimes refuse Cloudflare's addresses. */
async function fetchElements(place, category, after) {
  const body = searchQuery(place, category, after);
  const problems = [];
  for (const server of config.overpassUrls) {
    try {
      return await fetchFrom(server, body);
    } catch (err) {
      if (!(err instanceof SearchError)) throw err;
      problems.push(`${new URL(server).hostname}: ${err.message}`);
    }
  }
  console.error(`Map servers failed: ${problems.join("; ")}`);
  throw new SearchError(`None of the map servers could run this search (${problems.join("; ")}). Try again in a few minutes.`);
}

const COLUMNS = [
  "osm_id", "name", "area", "category", "kind", "phone", "phone_key", "email", "address", "social_url",
  "score", "score_factors", "osm_updated_at", "website", "status",
];

/** Stores new prospects and refreshes those not yet reviewed or checked. Returns how many are
 *  new: `added` can be reviewed now, `checking` have a website to look at first. */
async function saveProspects(found) {
  const createdAt = new Date();
  // The rows go in as one JSON parameter: D1 caps bound parameters and queries per request.
  await query(
    `INSERT INTO prospect (${COLUMNS.join(", ")}, created_at)
     SELECT ${COLUMNS.map((c) => `j.value ->> '$.${c}'`).join(", ")}, ?
     FROM json_each(?) j
     WHERE NOT EXISTS (
       SELECT 1 FROM prospect p
       WHERE p.phone_key <> '' AND p.phone_key = j.value ->> '$.phone_key' AND p.osm_id <> j.value ->> '$.osm_id'
     )
     ON CONFLICT (osm_id) DO UPDATE SET ${COLUMNS.slice(1).map((c) => `${c} = excluded.${c}`).join(", ")}
     WHERE prospect.status IN ('new', 'checking') AND prospect.checked_at IS NULL`,
    [createdAt, JSON.stringify(found)],
  );
  const [counts] = await query(
    "SELECT COUNT(*) AS total, COALESCE(SUM(status = 'checking'), 0) AS checking FROM prospect WHERE created_at = ?",
    [createdAt],
  );
  return { added: counts.total - counts.checking, checking: counts.checking };
}

async function search(place, category, after) {
  const elements = await fetchElements(place, category, after);
  const leads = await query(`SELECT phone, email FROM ${LEAD_TABLE}`);
  const phones = new Set(leads.map((l) => phoneKey(l.phone)).filter(Boolean));
  const emails = new Set(leads.map((l) => l.email.toLowerCase()).filter(Boolean));

  const found = [];
  for (const element of elements) {
    const p = toProspect(element, place, category);
    if (!p) continue;
    const email = p.email.toLowerCase();
    if (phones.has(p.phone_key) || emails.has(email)) continue; // already a lead, or listed twice
    if (p.phone_key) phones.add(p.phone_key);
    if (email) emails.add(email);
    found.push(p);
  }
  const last = elements.length === BATCH ? elements.at(-1) : null;
  return {
    checked: elements.length,
    matched: found.length,
    ...(found.length ? await saveProspects(found) : { added: 0, checking: 0 }),
    resumeAfter: last ? `${last.type}/${last.id}` : "",
  };
}

/** Searches the next batch of one place and category, and records the outcome. */
export async function runSearch(place, category) {
  const [previous] = await query("SELECT resume_after FROM prospect_search WHERE area = ? AND category = ?", [place.id, category]);
  const after = previous?.resume_after || "";
  const record = (success, added, error, resumeAfter) =>
    query(
      `INSERT INTO prospect_search (area, category, last_attempt_at, last_success_at, added, error, resume_after)
       VALUES (?, ?, ${NOW}, ${success ? NOW : "NULL"}, ?, ?, ?)
       ON CONFLICT (area, category) DO UPDATE SET last_attempt_at = excluded.last_attempt_at,
         last_success_at = COALESCE(excluded.last_success_at, last_success_at), added = excluded.added,
         error = excluded.error, resume_after = excluded.resume_after`,
      [place.id, category, added, error, resumeAfter],
    );
  // Recorded first, so if the Worker is stopped midway the daily job still moves on to the next one.
  await record(false, 0, "The search was cut off before it finished.", after);
  try {
    const { resumeAfter, ...result } = await search(place, category, after);
    await record(true, result.added, "", resumeAfter);
    return { ...result, more: Boolean(resumeAfter) };
  } catch (err) {
    await record(false, 0, err instanceof SearchError ? err.message : "Unexpected error", after);
    throw err;
  }
}

/** Daily job: searches the place and category that has waited longest. Tries a second one if the first fails. */
export async function runDailySearch() {
  const places = await query("SELECT * FROM prospect_area WHERE daily = 1 ORDER BY created_at, id");
  const rows = await query("SELECT area, category, last_attempt_at FROM prospect_search");
  const attempted = new Map(rows.map((r) => [`${r.area} ${r.category}`, r.last_attempt_at.getTime()]));
  const queue = Object.keys(CATEGORIES)
    .flatMap((category) => places.map((place) => ({ place, category, at: attempted.get(`${place.id} ${category}`) ?? 0 })))
    .sort((a, b) => a.at - b.at);
  for (const { place, category } of queue.slice(0, 2)) {
    try {
      const result = await runSearch(place, category);
      console.log(`Prospect search ${place.id} ${category}: ${result.added} new of ${result.checked} checked`);
      return;
    } catch (err) {
      console.error(`Prospect search ${place.id} ${category} failed`, err);
    }
  }
}
