import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Check, ChevronLeft, ChevronRight, ExternalLink, Mail, MapPin, Phone, Plus, Radar, RotateCcw, Search, X } from "lucide-react";
import {
  addProspectPlace,
  checkProspectSite,
  fetchProspectSearches,
  fetchProspects,
  findProspectPlaces,
  reviewProspect,
  searchProspects,
  setProspectPlaceDaily,
} from "../../lib/leadsApi.js";
import { issueLabel } from "../../lib/prospectMessage.js";
import { PageHeader } from "./PortalLayout.jsx";
import { usePortal } from "./PortalContext.jsx";
import { EmptyState, Field, Modal, ScoreRing } from "./ui.jsx";
import { formatDate, timeAgo } from "./format.js";

const TABS = [
  { value: "new", label: "To review" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "skipped", label: "Skipped" },
];

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : word.endsWith("s") ? "es" : "s"}`;

const OutLink = ({ href, children }) =>
  /^https?:\/\//.test(href) ? (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-black hover:underline">
      {children} <ExternalLink size={11} />
    </a>
  ) : null;

const Options = ({ items }) => items.map((o) => <option key={o.value} value={o.value}>{o.label}</option>);

/** Adds places to search, and chooses which ones the daily search covers. */
function PlacesModal({ places, onChanged, onAdded, onClose }) {
  const [text, setText] = useState("");
  const [matches, setMatches] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const known = new Set(places.map((p) => p.value));

  const run = async (work) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };
  const find = (e) => {
    e.preventDefault();
    run(async () => setMatches(await findProspectPlaces(text.trim())));
  };
  const add = (match) =>
    run(async () => {
      const place = await addProspectPlace(match.value);
      await onChanged();
      onAdded(place);
    });
  const toggle = (place) =>
    run(async () => {
      await setProspectPlaceDaily(place.value, !place.daily);
      await onChanged();
    });

  return (
    <Modal title="Places" onClose={onClose}>
      <form onSubmit={find} className="flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Any city in the world, e.g. Dubai" className="input !py-2" aria-label="City or district" minLength={2} maxLength={100} required autoFocus />
        <button type="submit" disabled={busy} className="btn-primary shrink-0 !px-4 !py-2 disabled:opacity-50">
          <Search size={15} /> Find
        </button>
      </form>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {matches && (
        <ul className="mt-3 divide-y divide-encode-border rounded-xl border border-encode-border">
          {matches.length === 0 && <li className="px-3 py-2.5 text-sm text-encode-grey">No city or district found. States and countries are too big to search.</li>}
          {matches.map((m) => (
            <li key={m.value} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 break-words">{m.label}</span>
              {known.has(m.value) ? (
                <span className="shrink-0 text-xs text-encode-grey">Added</span>
              ) : (
                <button onClick={() => add(m)} disabled={busy} className="btn-secondary shrink-0 !px-3 !py-1.5 text-xs disabled:opacity-50" aria-label={`Add ${m.label}`}>
                  <Plus size={13} /> Add
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <h3 className="mt-6 text-sm font-semibold">Daily search</h3>
      <p className="mt-1 text-xs text-encode-grey">
        Each morning, one category in one of the ticked places is searched, taking turns. Fewer places means each comes round sooner.
      </p>
      <ul className="mt-2 max-h-64 overflow-y-auto">
        {places.map((p) => (
          <li key={p.value}>
            <label className="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-1.5 text-sm hover:bg-encode-soft">
              <input type="checkbox" checked={p.daily} disabled={busy} onChange={() => toggle(p)} className="h-4 w-4 shrink-0 accent-black" />
              {p.label}
            </label>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function SearchModal({ options, initial, onClose, onDone, onPlaces }) {
  const [area, setArea] = useState(initial.area || options.areas[0].value);
  const [category, setCategory] = useState(initial.category || options.categories[0].value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const last = options.searches.find((s) => s.area === area && s.category === category);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onDone(await searchProspects(area, category), { area, category });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Search now" onClose={busy ? () => {} : onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <Field label="Place">
            <select value={area} onChange={(e) => setArea(e.target.value)} disabled={busy} className="input">
              <Options items={options.areas} />
            </select>
          </Field>
          <button type="button" onClick={onPlaces} disabled={busy} className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-encode-blueDark hover:underline">
            <Plus size={12} /> Add another city, anywhere in the world
          </button>
        </div>
        <Field label="Category">
          <select value={category} onChange={(e) => setCategory(e.target.value)} disabled={busy} className="input">
            <Options items={options.categories} />
          </select>
        </Field>
        <p className="text-xs text-encode-grey">
          {last?.last_success_at ? `Last searched ${timeAgo(last.last_success_at)}.` : "Not searched yet."}
          {last?.resume_after && " There are more listings: this search continues where the last one stopped."}
        </p>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={busy} className="btn-primary w-full justify-center disabled:opacity-50">
          <Radar size={16} /> {busy ? "Searching, this can take a minute..." : "Search"}
        </button>
      </form>
    </Modal>
  );
}

/** What the website check found. */
function SiteStatus({ prospect: p }) {
  const pill = (text, tone) => <span key={text} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${tone}`}>{text}</span>;
  const grey = "bg-encode-soft text-encode-grey ring-encode-border";
  const pills = {
    none: () => pill("No website found", "bg-encode-blueTint text-encode-blueDark ring-sky-200"),
    weak: () => p.site_issues.map((i) => pill(issueLabel(i), "bg-amber-50 text-amber-800 ring-amber-200")),
    good: () => pill("Website looks fine", grey),
    unclear: () => pill("Couldn't check the website", grey),
  }[p.site_state];
  return <p className="mt-1.5 flex flex-wrap items-center gap-1.5">{pills ? pills() : pill("Not checked yet", grey)}</p>;
}

function ProspectRow({ prospect: p, busy, onReview, onCheck }) {
  const why = p.score_factors.map((f) => `${f.points > 0 ? "+" : "−"}${Math.abs(f.points)} ${f.label}`);
  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:gap-4">
      <ScoreRing score={p.score} size={42} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{p.name}</p>
        <p className="text-xs text-encode-grey">{[p.kind || p.category, p.area].join(" · ")}</p>
        <SiteStatus prospect={p} />
        {p.address && <p className="mt-1 break-words text-sm text-black/70">{p.address}</p>}
        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {p.phone && <span className="inline-flex items-center gap-1.5"><Phone size={13} className="text-encode-grey" /> {p.phone}</span>}
          {p.email && <span className="inline-flex min-w-0 items-center gap-1.5 break-all"><Mail size={13} className="shrink-0 text-encode-grey" /> {p.email}</span>}
        </p>
        <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-encode-grey">
          {p.website && <OutLink href={p.website}>Website</OutLink>}
          {p.social_url && <OutLink href={p.social_url}>Social page</OutLink>}
          <OutLink href={p.osm_url}>Map listing</OutLink>
          <OutLink href={`https://www.google.com/search?q=${encodeURIComponent(`${p.name} ${p.area}`)}`}>Search Google</OutLink>
          {p.status !== "approved" && (
            <button onClick={() => onCheck(p)} disabled={busy} className="hover:text-black hover:underline disabled:opacity-50">
              {p.site_state ? "Check website again" : "Check website now"}
            </button>
          )}
          {p.osm_updated_at && <span>Listing edited {formatDate(p.osm_updated_at)}</span>}
        </p>
        <details className="mt-1.5 text-xs text-encode-grey">
          <summary className="cursor-pointer hover:text-black">Why this score</summary>
          <p className="mt-1">{why.join(" · ")}</p>
        </details>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {p.status === "new" && (
          <>
            <button onClick={() => onReview(p, "reject")} disabled={busy} className="btn-secondary !px-4 !py-2 text-xs disabled:opacity-50" aria-label={`Reject ${p.name}`}>
              <X size={14} /> Reject
            </button>
            <button onClick={() => onReview(p, "approve")} disabled={busy} className="btn-primary !px-4 !py-2 text-xs disabled:opacity-50" aria-label={`Approve ${p.name}`}>
              <Check size={14} /> Approve
            </button>
          </>
        )}
        {p.reviewed_at && (
          <span className="text-right text-xs text-encode-grey">
            {p.reviewed_by && `${p.reviewed_by}, `}
            {timeAgo(p.reviewed_at)}
          </span>
        )}
        {p.status === "approved" &&
          (p.lead_id ? (
            <Link to={`/leads/lead/${p.lead_id}`} className="btn-secondary !px-4 !py-2 text-xs">Open lead</Link>
          ) : (
            <span className="text-xs text-encode-grey">Lead deleted</span>
          ))}
        {["rejected", "skipped"].includes(p.status) && (
          <button onClick={() => onReview(p, "restore")} disabled={busy} className="btn-secondary !px-4 !py-2 text-xs disabled:opacity-50" aria-label={`${p.status === "skipped" ? "Review" : "Restore"} ${p.name}`}>
            <RotateCcw size={13} /> {p.status === "skipped" ? "Review anyway" : "Restore"}
          </button>
        )}
      </div>
    </li>
  );
}

const DONE = { approve: "added to Leads", reject: "rejected", restore: "moved back to review" };

/** Businesses without a good website, found on OpenStreetMap, to approve as leads or reject. */
export default function ProspectsPage() {
  const { notify, bumpData } = usePortal();
  const [options, setOptions] = useState({ areas: [], categories: [], searches: [] });
  const [filters, setFilters] = useState({ status: "new", site: "", area: "", category: "", search: "", page: 1 });
  const [draft, setDraft] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const [modal, setModal] = useState(null); // "search" | "places"
  const [picked, setPicked] = useState({}); // place and category to preselect in the search dialog
  const request = useRef(0); // ignores replies for filters we've left

  const loadOptions = useCallback(() => fetchProspectSearches().then(setOptions).catch((e) => setError(e.message)), []);
  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

  const load = useCallback(() => {
    const id = ++request.current;
    setLoading(true);
    return fetchProspects(filters)
      .then((d) => {
        if (id !== request.current) return;
        setData(d);
        setError("");
      })
      .catch((e) => id === request.current && setError(e.message))
      .finally(() => id === request.current && setLoading(false));
  }, [filters]);
  useEffect(() => {
    load();
  }, [load]);

  const change = (patch) => setFilters((f) => ({ ...f, page: 1, ...patch }));

  // Search as you type, after a short pause.
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.search === draft.trim() ? f : { ...f, search: draft.trim(), page: 1 })), 300);
    return () => clearTimeout(t);
  }, [draft]);

  const review = async (prospect, action) => {
    setBusy(prospect.id);
    try {
      await reviewProspect(prospect.id, action);
      notify(`${prospect.name} ${DONE[action]}`);
      if (action === "approve") bumpData();
    } catch (err) {
      notify(err.message, "error");
    }
    await load();
    setBusy(null);
  };

  const checkSite = async (prospect) => {
    setBusy(prospect.id);
    try {
      const checked = await checkProspectSite(prospect.id);
      const result = { none: "no website found", weak: "website needs work", good: "website looks fine", unclear: "couldn't check the website" }[checked.site_state];
      notify(`${prospect.name}: ${result}${checked.status !== prospect.status ? `. Moved to ${checked.status === "skipped" ? "Skipped" : "To review"}` : ""}`);
    } catch (err) {
      notify(err.message, "error");
    }
    await load();
    setBusy(null);
  };

  const searchDone = (result, slice) => {
    setModal(null);
    notify(`${result.added ? plural(result.added, "new prospect") : "No new prospects"} found${result.checking ? `, ${plural(result.checking, "website")} to check` : ""}${result.more ? ". Search again for more" : ""}`);
    setPicked(slice);
    setDraft("");
    setFilters({ status: "new", site: "", search: "", page: 1, ...slice });
    loadOptions();
  };

  const filtered = filters.site || filters.area || filters.category || filters.search;
  const lastRun = options.searches[0];
  const labelOf = (items, value) => items.find((o) => o.value === value)?.label || value;

  return (
    <div>
      <PageHeader title="Prospects" subtitle="Businesses with no website, or one that needs work.">
        <button onClick={() => setModal("places")} className="btn-secondary whitespace-nowrap !px-4 !py-2.5">
          <MapPin size={15} /> Places
        </button>
        <button onClick={() => setModal("search")} disabled={!options.areas.length} className="btn-primary whitespace-nowrap !px-4 !py-2.5 disabled:opacity-50">
          <Radar size={15} /> Search now
        </button>
      </PageHeader>

      <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-center">
        <div className="flex w-fit rounded-full border border-encode-border bg-white p-1">
          {TABS.map((t) => (
            <button
              key={t.value}
              onClick={() => change({ status: t.value })}
              aria-pressed={filters.status === t.value}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${filters.status === t.value ? "bg-black text-white" : "text-black/60 hover:text-black"}`}
            >
              {t.label} {data && <span className="ml-0.5 font-normal opacity-70">{data.counts[t.value]}</span>}
            </button>
          ))}
        </div>
        <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="relative">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-encode-grey" />
            <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Name, type, address..." className="input !py-2 !pl-9" aria-label="Search prospects" />
          </label>
          <select value={filters.site} onChange={(e) => change({ site: e.target.value })} className="input !py-2" aria-label="Website">
            <option value="">Any website</option>
            <option value="none">No website</option>
            <option value="weak">Website needs work</option>
          </select>
          <select value={filters.area} onChange={(e) => change({ area: e.target.value })} className="input !py-2" aria-label="Place">
            <option value="">All places</option>
            <Options items={options.areas} />
          </select>
          <select value={filters.category} onChange={(e) => change({ category: e.target.value })} className="input !py-2" aria-label="Category">
            <option value="">All categories</option>
            <Options items={options.categories} />
          </select>
        </div>
      </div>

      {error && (
        <div role="alert" className="mb-4 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertTriangle size={16} className="shrink-0" /> {error}
        </div>
      )}

      {filters.status === "new" && data?.counts.checking > 0 && (
        <p className="mb-3 text-sm text-encode-grey">
          {plural(data.counts.checking, "more business")} with a website still to check, about 60 an hour. They appear here only if the website needs work.
        </p>
      )}
      {filters.status === "skipped" && (
        <p className="mb-3 text-sm text-encode-grey">Businesses whose website looks fine, or blocked our check.</p>
      )}

      <div className={`rounded-2xl border border-encode-border bg-white transition-opacity ${loading && data ? "opacity-60" : ""}`}>
        {data?.results.length ? (
          <ul className="divide-y divide-encode-border">
            {data.results.map((p) => (
              <ProspectRow key={p.id} prospect={p} busy={busy !== null} onReview={review} onCheck={checkSite} />
            ))}
          </ul>
        ) : (
          <EmptyState icon={Radar} title={!data ? (loading ? "Loading..." : "Couldn't load prospects") : filtered ? "Nothing matches these filters" : "Nothing here yet"}>
            {data && !filtered && filters.status === "new" && "New businesses are added every morning. Use Search now to start right away."}
          </EmptyState>
        )}
      </div>

      {data?.pages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3 text-sm">
          <button onClick={() => change({ page: data.page - 1 })} disabled={loading || data.page <= 1} className="btn-secondary !px-3 !py-2 disabled:opacity-40" aria-label="Previous page">
            <ChevronLeft size={16} />
          </button>
          Page {data.page} of {data.pages}
          <button onClick={() => change({ page: data.page + 1 })} disabled={loading || data.page >= data.pages} className="btn-secondary !px-3 !py-2 disabled:opacity-40" aria-label="Next page">
            <ChevronRight size={16} />
          </button>
        </div>
      )}

      <p className="mt-4 text-xs text-encode-grey">
        Data ©{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline hover:text-black">OpenStreetMap contributors</a>
        , available under the ODbL.
        {lastRun &&
          ` Last search ${timeAgo(lastRun.last_attempt_at)}: ${labelOf(options.categories, lastRun.category)}, ${labelOf(options.areas, lastRun.area)}, ${
            lastRun.error ? `failed. ${lastRun.error}` : `${lastRun.added} new.`
          }`}
      </p>

      {modal === "search" && (
        <SearchModal
          options={options}
          initial={{ area: filters.area || picked.area, category: filters.category || picked.category }}
          onClose={() => setModal(null)}
          onDone={searchDone}
          onPlaces={() => setModal("places")}
        />
      )}
      {modal === "places" && (
        <PlacesModal
          places={options.areas}
          onChanged={loadOptions}
          onAdded={(place) => {
            // Straight on to searching the new place.
            change({ area: "" });
            setPicked({ area: place.value });
            setModal("search");
          }}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}
