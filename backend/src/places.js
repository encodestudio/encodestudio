import { NOW, query } from "./db.js";
import { SearchError } from "./prospects.js";

// Cities and districts for the prospect finder, looked up in Nominatim (OpenStreetMap's
// geocoder). Its free server allows one request a second and no search-as-you-type, so
// places are looked up only when someone presses the button, and then stored.
const NOMINATIM = "https://nominatim.openstreetmap.org";
const OSM_ID = /^(node|way|relation)\/\d{1,15}$/;

async function nominatim(path, params) {
  let res;
  try {
    res = await fetch(`${NOMINATIM}/${path}?${new URLSearchParams({ format: "jsonv2", addressdetails: 1, "accept-language": "en", ...params })}`, {
      headers: { "User-Agent": "crm-prospect-finder/1.0" },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new SearchError("The place lookup didn't respond. Try again in a minute.");
  }
  const data = res.ok ? await res.json().catch(() => null) : null;
  if (!Array.isArray(data)) throw new SearchError(`The place lookup failed (${res.status}). Try again in a minute.`);
  return data.filter(isSearchable).map(toPlace);
}

const TOKYO = 1543125; // a province that includes islands far out in the Pacific, so it fails the rules below

/** Cities, towns, districts and city-sized states, but not whole countries, which are too big to search. */
function isSearchable(r) {
  if (!["boundary", "place"].includes(r.category) || !OSM_ID.test(`${r.osm_type}/${r.osm_id}`)) return false;
  if (["city", "town", "municipality", "administrative"].includes(r.addresstype) || r.osm_id === TOKYO) return true;
  const [south, north, west, east] = r.boundingbox;
  return (r.place_rank >= 10 && r.place_rank <= 22) || (north - south <= 1.5 && east - west <= 1.5);
}

function toPlace(r) {
  // Overpass area ids: 3600000000 + relation id, 2400000000 + way id. A node has no boundary, only a box.
  const base = { relation: 3_600_000_000, way: 2_400_000_000 }[r.osm_type];
  const [south, north, west, east] = r.boundingbox;
  return {
    id: `${r.osm_type}/${r.osm_id}`,
    label: r.display_name.slice(0, 120),
    country: (r.address?.country_code || "").toUpperCase(),
    osm_area: base ? base + r.osm_id : null,
    bbox: base ? "" : [south, west, north, east].map(Number).join(","),
  };
}

export async function findPlaces(text) {
  const places = await nominatim("search", { q: text, limit: 8 });
  // The same city often comes back as both a boundary and a point; keep the boundary.
  const seen = new Set();
  return places
    .sort((a, b) => Number(!a.osm_area) - Number(!b.osm_area))
    .filter((p) => !seen.has(p.label) && seen.add(p.label));
}

/** Stores a place by its OSM id. Its details are read again here rather than taken from the browser. */
export async function addPlace(id) {
  if (!OSM_ID.test(id)) return null;
  const [type, number] = id.split("/");
  const [place] = await nominatim("lookup", { osm_ids: `${type[0].toUpperCase()}${number}` });
  if (!place) return null;
  await query(
    `INSERT INTO prospect_area (id, label, country, osm_area, bbox, created_at) VALUES (?, ?, ?, ?, ?, ${NOW})
     ON CONFLICT (id) DO NOTHING`,
    [place.id, place.label, place.country, place.osm_area, place.bbox],
  );
  return getPlace(place.id);
}

export async function getPlace(id) {
  const rows = await query("SELECT * FROM prospect_area WHERE id = ?", [String(id ?? "")]);
  return rows[0] || null;
}

export const listPlaces = () => query("SELECT * FROM prospect_area ORDER BY label COLLATE NOCASE");
