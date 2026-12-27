import { Hono } from "hono";
import { NOW, now, query, userNameSql } from "../db.js";
import { requireStaff } from "../auth.js";
import { createLead } from "../leads.js";
import { CATEGORIES, SearchError, runSearch } from "../prospects.js";
import { addPlace, findPlaces, getPlace, listPlaces } from "../places.js";
import { checkProspect } from "../sites.js";

// Businesses found on OpenStreetMap, waiting to be approved as leads or rejected.
const router = new Hono({ strict: false });
router.use(requireStaff);

// "checking" prospects list a website that hasn't been looked at yet; they have no tab.
const STATUSES = ["new", "approved", "rejected", "skipped"];
const PAGE_SIZE = 25;
const SEARCH_FIELDS = ["p.name", "p.kind", "p.address", "p.phone", "p.email"];
const NOT_FOUND = { detail: "Prospect not found." };
const ALREADY_REVIEWED = { detail: "Someone has already reviewed this prospect. Refresh the page." };

const osmUrl = (osmId) => `https://www.openstreetmap.org/${osmId}`;

function toJson(p) {
  return {
    id: p.id,
    name: p.name,
    area: p.area_label || p.area,
    category: CATEGORIES[p.category]?.label || p.category,
    kind: p.kind,
    phone: p.phone,
    email: p.email,
    address: p.address,
    social_url: p.social_url,
    website: p.website,
    site_state: p.site_state,
    site_issues: JSON.parse(p.site_issues),
    category_key: p.category,
    country: p.area_country || "",
    osm_url: osmUrl(p.osm_id),
    score: p.score,
    score_factors: JSON.parse(p.score_factors),
    osm_updated_at: p.osm_updated_at,
    status: p.status,
    lead_id: p.lead_id,
    reviewed_by: p.reviewer_name,
    reviewed_at: p.reviewed_at,
    created_at: p.created_at,
  };
}

const PROSPECT_SELECT = `
  SELECT p.*, a.label AS area_label, a.country AS area_country, ${userNameSql("u")} AS reviewer_name
  FROM prospect p
  LEFT JOIN prospect_area a ON a.id = p.area
  LEFT JOIN auth_user u ON u.id = p.reviewed_by`;

async function getProspect(c) {
  const rows = await query(`${PROSPECT_SELECT} WHERE p.id = ?`, [Number(c.req.param("id")) || 0]);
  return rows[0] || null;
}

/** Moves a prospect between statuses; false if it wasn't in `from` (e.g. two people clicked at once). */
async function move(id, from, to, userId) {
  const { affectedRows } = await query(
    `UPDATE prospect SET status = ?, reviewed_by = ?, reviewed_at = ${to === "new" ? "NULL" : NOW} WHERE id = ? AND status = ?`,
    [to, to === "new" ? null : userId, id, from],
  );
  return affectedRows > 0;
}

// GET /api/prospects/?status=new|approved|rejected|skipped&site=none|weak&area=&category=&search=&page=
router.get("/", async (c) => {
  const q = c.req.query();
  const status = STATUSES.includes(q.status) ? q.status : "new";
  const where = [];
  const params = [];
  for (const field of ["area", "category"]) {
    if (!q[field]) continue;
    where.push(`p.${field} = ?`);
    params.push(q[field]);
  }
  if (q.site === "weak") where.push("p.site_state = 'weak'");
  if (q.site === "none") where.push("p.website = ''");
  for (const term of (q.search || "").trim().split(/\s+/).filter(Boolean).slice(0, 8)) {
    where.push(`(${SEARCH_FIELDS.map((f) => `${f} LIKE ? ESCAPE '\\'`).join(" OR ")})`);
    params.push(...SEARCH_FIELDS.map(() => `%${term.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`));
  }
  const filters = where.length ? where.join(" AND ") : "1";

  const counts = { checking: 0, ...Object.fromEntries(STATUSES.map((s) => [s, 0])) };
  for (const row of await query(`SELECT p.status, COUNT(*) AS n FROM prospect p WHERE ${filters} GROUP BY p.status`, params)) {
    counts[row.status] = row.n;
  }
  const pages = Math.max(1, Math.ceil(counts[status] / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(q.page)) || 1));
  const rows = await query(
    `${PROSPECT_SELECT}
     WHERE ${filters} AND p.status = ?
     ORDER BY ${status === "new" ? "p.score DESC" : "p.reviewed_at DESC"}, p.id LIMIT ? OFFSET ?`,
    [...params, status, PAGE_SIZE, (page - 1) * PAGE_SIZE],
  );
  return c.json({ counts, page, pages, results: rows.map(toJson) });
});

// Map and place lookups fail now and then; say why instead of a generic 500.
async function orLookupError(c, work) {
  try {
    return c.json(await work());
  } catch (err) {
    if (!(err instanceof SearchError)) throw err;
    return c.json({ detail: err.message }, 502);
  }
}

const placeJson = (p) => ({ value: p.id, label: p.label, daily: Boolean(p.daily) });

// GET /api/prospects/searches/ — filter options, and when each place and category was last searched.
router.get("/searches", async (c) => {
  const categories = Object.entries(CATEGORIES).map(([value, { label }]) => ({ value, label }));
  const searches = await query("SELECT * FROM prospect_search ORDER BY last_attempt_at DESC");
  return c.json({ areas: (await listPlaces()).map(placeJson), categories, searches });
});

// GET /api/prospects/places/?q=Dubai — cities and districts anywhere in the world.
router.get("/places", (c) => {
  const q = (c.req.query("q") || "").trim().slice(0, 100);
  return q.length < 2 ? c.json([]) : orLookupError(c, async () => (await findPlaces(q)).map(({ id, label }) => ({ value: id, label })));
});

// POST /api/prospects/places/ { place: "relation/123" } — add one to the search list.
router.post("/places", (c) =>
  orLookupError(c, async () => {
    const place = await addPlace(String(c.get("body").place ?? ""));
    if (!place) throw new SearchError("That place can't be searched. Choose a city or district.");
    return placeJson(place);
  }),
);

// PATCH /api/prospects/places/ { place, daily } — include it in the daily search, or not.
router.patch("/places", async (c) => {
  const { place, daily } = c.get("body");
  if (typeof daily !== "boolean" || !(await getPlace(place))) return c.json({ detail: "Place not found." }, 404);
  await query("UPDATE prospect_area SET daily = ? WHERE id = ?", [daily, place]);
  return c.json(placeJson(await getPlace(place)));
});

// POST /api/prospects/search/ { area, category } — search now instead of waiting for the daily job.
router.post("/search", async (c) => {
  const { area, category } = c.get("body");
  const place = await getPlace(area);
  if (!place || !Object.hasOwn(CATEGORIES, category)) return c.json({ detail: "Choose a place and a category." }, 400);
  // The map changes slowly, and the search servers are free, shared ones. Unread batches can go ahead.
  const recent = await query(
    `SELECT 1 FROM prospect_search
     WHERE area = ? AND category = ? AND resume_after = '' AND last_success_at > ${now("-1 hour")}`,
    [area, category],
  );
  if (recent.length) return c.json({ detail: "This was searched in the last hour. Try another place or category." }, 429);
  return orLookupError(c, () => runSearch(place, category));
});

// GET /api/prospects/lead/:leadId/ — the prospect a lead came from, or null; used to draft a message.
router.get("/lead/:leadId", async (c) => {
  const rows = await query(`${PROSPECT_SELECT} WHERE p.lead_id = ?`, [Number(c.req.param("leadId")) || 0]);
  return c.json(rows[0] ? toJson(rows[0]) : null);
});

// POST /api/prospects/:id/check/ — look at its website now.
router.post("/:id/check", async (c) => {
  const prospect = await getProspect(c);
  if (!prospect) return c.json(NOT_FOUND, 404);
  await checkProspect(prospect, prospect.area_country || "");
  return c.json(toJson(await getProspect(c)));
});

// POST /api/prospects/:id/approve/ — turn it into a lead. Nothing is sent to the business.
router.post("/:id/approve", async (c) => {
  const user = c.get("user");
  const prospect = await getProspect(c);
  if (!prospect) return c.json(NOT_FOUND, 404);
  if (!(await move(prospect.id, "new", "approved", user.id))) return c.json(ALREADY_REVIEWED, 409);
  try {
    const { name, phone, email, kind, address, social_url, osm_id } = prospect;
    const notes = [
      `${kind || CATEGORIES[prospect.category]?.label} in ${prospect.area_label || prospect.area}, ${prospect.website ? "found" : "with no website listed"} on OpenStreetMap.`,
      prospect.website && `Website: ${prospect.website}`,
      address && `Address: ${address}`,
      social_url && `Social page: ${social_url}`,
      `Map listing: ${osmUrl(osm_id)} (© OpenStreetMap contributors)`,
    ].filter(Boolean);
    const lead = await createLead(
      { name, company: name, phone, email, interest: "Website / Web Application" },
      {
        source: "prospecting",
        userId: user.id,
        activity: "Approved from Prospects",
        extra: { notes: notes.join("\n"), external_id: `osm:${osm_id}` },
      },
    );
    await query("UPDATE prospect SET lead_id = ? WHERE id = ?", [lead.id, prospect.id]);
    return c.json({ lead_id: lead.id }, 201);
  } catch (err) {
    await move(prospect.id, "approved", "new", user.id);
    throw err;
  }
});

// POST /api/prospects/:id/reject/ — hide it for good; later searches skip it.
// POST /api/prospects/:id/restore/ — put a rejected or skipped one up for review.
for (const [action, from, to] of [["reject", ["new"], "rejected"], ["restore", ["rejected", "skipped"], "new"]]) {
  router.post(`/:id/${action}`, async (c) => {
    const prospect = await getProspect(c);
    if (!prospect) return c.json(NOT_FOUND, 404);
    if (!from.includes(prospect.status) || !(await move(prospect.id, prospect.status, to, c.get("user").id))) return c.json(ALREADY_REVIEWED, 409);
    return c.json({ status: to });
  });
}

export default router;
