import { config } from "./config.js";
import { NOW, query } from "./db.js";
import { EMAIL_RE, LEAD_TABLE } from "./leads.js";

// Finds Delhi NCR businesses on OpenStreetMap that have contact details but no
// website, and scores them for the portal's Prospects page. Nobody is contacted.

// OpenStreetMap relation ids of the state/district boundaries. Delhi has far more listings
// than the rest, so it is searched in two halves (bbox: south, west, north, east).
export const AREAS = {
  south_delhi: { label: "South Delhi", relation: 1942586, bbox: "28.3,76.8,28.62,77.4" },
  north_delhi: { label: "North Delhi", relation: 1942586, bbox: "28.62,76.8,29,77.4" },
  gurugram: { label: "Gurugram", relation: 3577685 },
  noida: { label: "Noida & Greater Noida", relation: 1958053 },
  ghaziabad: { label: "Ghaziabad", relation: 1958054 },
  faridabad: { label: "Faridabad", relation: 1943060 },
};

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
const SOCIAL_SITES = "facebook|instagram|business.site|sites.google|linktr.ee|wa.me|whatsapp|justdial|indiamart";
const SOCIAL = new RegExp(SOCIAL_SITES.replaceAll(".", "\\."), "i");
const FREE_EMAIL = /@(gmail|googlemail|yahoo|ymail|rocketmail|hotmail|outlook|live|msn|rediffmail|rediff|icloud|me|aol|proton|protonmail|zoho)(mail)?\.[a-z.]+$/i;
const PUBLIC_NAME =
  /\b(govt|government|sarvodaya|municipal|mcd|ndmc|nagar nigam|mohalla clinic|cghs|esic?|dgehs|dispensary|p\.?h\.?c|u\.?p\.?h\.?c|kendriya|navodaya|police|railway|primary (school|health)|health centre|charitable)\b/i;

export class SearchError extends Error {}

/** Overpass query. It drops chains, public bodies and businesses with a website, which
 *  leaves the Worker far less to parse. */
export function searchQuery(area, category) {
  const { relation, bbox } = AREAS[area];
  const filters =
    '["name"][~"^(contact:)?(phone|mobile|email)$"~"."][!"brand"][!"brand:wikidata"]' +
    '["operator:type"!~"government|public|ngo|religious"]';
  const kinds = Object.entries(CATEGORIES[category].tags).map(
    ([key, values]) => `nwr(area.a)${bbox ? `(${bbox})` : ""}["${key}"~"^(${values})$"]${filters};`,
  );
  const ownSite = ["website", "contact:website", "url"].map((key) => `nwr.found["${key}"]["${key}"!~"${SOCIAL_SITES}",i];`);
  // Overpass numbers areas as 3600000000 + the relation id.
  return (
    `[out:json][timeout:50];area(${3_600_000_000 + relation})->.a;(${kinds.join("")})->.found;` +
    `(${ownSite.join("")})->.site;(.found; - .site;);out meta center;`
  );
}

/** Phone number without punctuation, 0 or +91, so the same number always compares equal. */
export function phoneKey(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length < 8 ? "" : digits.slice(-10);
}
const isMobile = (key) => /^[6-9]\d{9}$/.test(key);

/** Every value of the given tags. Keys are spelled out in full (building them per row is slow). */
function values(tags, ...keys) {
  const out = [];
  for (const key of keys) {
    if (tags[key] === undefined) continue;
    for (const value of tags[key].split(/[;,]/)) if (value.trim()) out.push(value.trim());
  }
  return out;
}

function pickPhone(tags) {
  const phones = values(tags, "mobile", "contact:mobile", "phone", "contact:phone").filter(phoneKey);
  const phone = phones.find((p) => isMobile(phoneKey(p))) || phones[0] || "";
  const key = phoneKey(phone);
  return { key, phone: isMobile(key) ? `+91 ${key.slice(0, 5)} ${key.slice(5)}` : phone.slice(0, 30) };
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

function address(tags) {
  if (tags["addr:full"]) return tags["addr:full"];
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  const parts = [street, tags["addr:place"], tags["addr:neighbourhood"], tags["addr:suburb"], tags["addr:city"], tags["addr:postcode"]];
  return [...new Set(parts)].filter(Boolean).join(", ");
}

/** 0–100: how likely the business is to want a website, and how easy it is to reach. */
export function scoreProspect(p, now = Date.now()) {
  const factors = [];
  const add = (points, label) => points && factors.push({ points, label });
  add(30, "No website listed");
  add(p.social_url ? 15 : 0, "Has a social or directory page instead");
  add(CATEGORIES[p.category].points, CATEGORIES[p.category].label);
  add(isMobile(p.phone_key) ? 10 : p.phone ? 5 : 0, isMobile(p.phone_key) ? "Mobile number" : "Phone number");
  add(p.email ? 10 : 0, "Email address");
  add(p.email && !FREE_EMAIL.test(p.email) ? -25 : 0, "Email on its own domain, so it may have a website");
  add(p.address ? 5 : 0, "Address");
  const years = p.osm_updated_at ? (now - Date.parse(p.osm_updated_at)) / (365 * 86_400_000) : Infinity;
  add(years < 1 ? 10 : years < 3 ? 5 : 0, years < 1 ? "Listing edited in the past year" : "Listing edited in the past 3 years");
  return { score: factors.reduce((sum, f) => sum + f.points, 0), factors };
}

/** OSM element → prospect, or null when it isn't a fit. */
export function toProspect(element, area, category) {
  const tags = element.tags || {};
  const name = (tags["name:en"] || tags.name || "").trim();
  if (!name || PUBLIC_NAME.test(`${name} ${tags.name} ${tags.operator || ""}`)) return null;
  const { phone, key } = pickPhone(tags);
  const email = values(tags, "email", "contact:email").find((e) => EMAIL_RE.test(e) && e.length <= 254) || "";
  if (!phone && !email) return null;

  const [kindKey] = KIND_TAGS[category].find(([k, allowed]) => allowed.has(tags[k])) || [];
  const kind = (tags[kindKey] || "").replace(/_/g, " ");
  const prospect = {
    osm_id: `${element.type}/${element.id}`,
    name: name.slice(0, 150),
    area,
    category,
    kind: kind === "it" ? "IT company" : kind.charAt(0).toUpperCase() + kind.slice(1),
    phone,
    phone_key: key,
    email,
    address: address(tags).slice(0, 300),
    social_url: socialUrl(tags).slice(0, 500),
    osm_updated_at: element.timestamp || null,
  };
  const { score, factors } = scoreProspect(prospect);
  return { ...prospect, score, score_factors: JSON.stringify(factors) };
}

async function fetchElements(area, category) {
  let res;
  try {
    res = await fetch(config.overpassUrl, {
      method: "POST",
      headers: { "User-Agent": "crm-prospect-finder/1.0" },
      body: new URLSearchParams({ data: searchQuery(area, category) }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new SearchError("OpenStreetMap didn't respond. Try again in a few minutes.");
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new SearchError(`OpenStreetMap search is busy (${res.status}). Try again in a few minutes.`);
  }
  const data = await res.json().catch(() => null);
  // A query that times out still answers 200, with partial results and a remark.
  if (!Array.isArray(data?.elements) || /error/i.test(data.remark || "")) {
    throw new SearchError("OpenStreetMap search didn't finish. Try again in a few minutes.");
  }
  return data.elements;
}

const COLUMNS = [
  "osm_id", "name", "area", "category", "kind", "phone", "phone_key", "email", "address", "social_url",
  "score", "score_factors", "osm_updated_at",
];

/** Stores new prospects and refreshes unreviewed ones. Reviewed ones never change. Returns how many are new. */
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
     WHERE prospect.status = 'new'`,
    [createdAt, JSON.stringify(found)],
  );
  const [{ added }] = await query("SELECT COUNT(*) AS added FROM prospect WHERE created_at = ?", [createdAt]);
  return added;
}

async function search(area, category) {
  const elements = await fetchElements(area, category);
  const leads = await query(`SELECT phone, email FROM ${LEAD_TABLE}`);
  const phones = new Set(leads.map((l) => phoneKey(l.phone)).filter(Boolean));
  const emails = new Set(leads.map((l) => l.email.toLowerCase()).filter(Boolean));

  const found = [];
  for (const element of elements) {
    const p = toProspect(element, area, category);
    if (!p) continue;
    const email = p.email.toLowerCase();
    if (phones.has(p.phone_key) || emails.has(email)) continue; // already a lead, or listed twice
    if (p.phone_key) phones.add(p.phone_key);
    if (email) emails.add(email);
    found.push(p);
  }
  return { checked: elements.length, matched: found.length, added: found.length ? await saveProspects(found) : 0 };
}

/** Searches one area and category, and records the outcome. */
export async function runSearch(area, category) {
  const record = (success, added, error) =>
    query(
      `INSERT INTO prospect_search (area, category, last_attempt_at, last_success_at, added, error)
       VALUES (?, ?, ${NOW}, ${success ? NOW : "NULL"}, ?, ?)
       ON CONFLICT (area, category) DO UPDATE SET last_attempt_at = excluded.last_attempt_at,
         last_success_at = COALESCE(excluded.last_success_at, last_success_at), added = excluded.added, error = excluded.error`,
      [area, category, added, error],
    );
  // Recorded first, so if the Worker is stopped midway the daily job still moves on to the next one.
  await record(false, 0, "The search was cut off before it finished.");
  try {
    const result = await search(area, category);
    await record(true, result.added, "");
    return result;
  } catch (err) {
    await record(false, 0, err instanceof SearchError ? err.message : "Unexpected error");
    throw err;
  }
}

/** Daily job: searches the area and category that has waited longest. Tries a second one if the first fails. */
export async function runDailySearch() {
  const rows = await query("SELECT area, category, last_attempt_at FROM prospect_search");
  const attempted = new Map(rows.map((r) => [`${r.area}/${r.category}`, r.last_attempt_at.getTime()]));
  const queue = Object.keys(CATEGORIES)
    .flatMap((category) => Object.keys(AREAS).map((area) => ({ area, category, at: attempted.get(`${area}/${category}`) ?? 0 })))
    .sort((a, b) => a.at - b.at);
  for (const { area, category } of queue.slice(0, 2)) {
    try {
      const result = await runSearch(area, category);
      console.log(`Prospect search ${area}/${category}: ${result.added} new of ${result.checked} checked`);
      return;
    } catch (err) {
      console.error(`Prospect search ${area}/${category} failed`, err);
    }
  }
}
