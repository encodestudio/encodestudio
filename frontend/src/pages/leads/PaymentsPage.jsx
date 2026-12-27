import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ExternalLink, IndianRupee, RefreshCw } from "lucide-react";
import { fetchInvoiceSettings, fetchRazorpay, fetchRazorpaySummary } from "../../lib/leadsApi.js";
import { financialYear, todayInIndia } from "../../lib/invoiceMath.js";
import { PageHeader } from "./PortalLayout.jsx";
import { EmptyState } from "./ui.jsx";
import { formatDate, formatInr } from "./format.js";

const money = (value, currency = "INR") =>
  value == null ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(value);

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// ---- Period filter (calendar days in India)
const dayStart = (day) => Date.parse(`${day}T00:00:00+05:30`) / 1000;
const PERIODS = [
  { value: "all", label: "All time", from: () => null },
  { value: "month", label: "This month", from: (today) => dayStart(`${today.slice(0, 7)}-01`) },
  { value: "90d", label: "Last 90 days", from: (today) => dayStart(today) - 89 * 86400 },
  { value: "fy", label: "This financial year", from: (today) => dayStart(`${financialYear(today).slice(0, 4)}-04-01`) },
];

// ---- Cells
const TONES = {
  good: "bg-green-50 text-green-700 ring-green-200",
  bad: "bg-red-50 text-red-700 ring-red-200",
  open: "bg-encode-blueTint text-encode-blueDark ring-sky-200",
  warn: "bg-amber-50 text-amber-800 ring-amber-200",
  muted: "bg-encode-soft text-encode-grey ring-encode-border",
};
const STATUS_TONE = {
  captured: "good", paid: "good", processed: "good",
  failed: "bad",
  created: "open", issued: "open", initiated: "open", pending: "open",
  authorized: "warn", partially_paid: "warn", refunded: "warn",
};

function Status({ status, partlyRefunded }) {
  const label = partlyRefunded ? "Part refunded" : (status || "unknown").replace(/_/g, " ");
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ring-1 ring-inset ${
        TONES[partlyRefunded ? "warn" : STATUS_TONE[status] || "muted"]
      }`}
    >
      {label}
    </span>
  );
}

const Id = ({ children }) => <span className="font-mono text-[12px]">{children}</span>;

function Customer({ row }) {
  const { name, email, phone } = row.customer;
  const contact = [email, phone].filter(Boolean);
  const title = row.lead?.name || name || contact.shift() || "—";
  return (
    <>
      {row.lead ? (
        <Link to={`/leads/lead/${row.lead.id}`} className="font-medium hover:underline">{title}</Link>
      ) : (
        <p className="font-medium">{title}</p>
      )}
      {contact.map((line) => (
        <p key={line} className="text-xs text-encode-grey">{line}</p>
      ))}
    </>
  );
}

const CrmInvoice = ({ row }) =>
  row.invoice ? (
    <Link to={`/leads/invoices/${row.invoice.id}`} className="whitespace-nowrap font-semibold hover:underline">{row.invoice.number}</Link>
  ) : (
    <span className="text-encode-grey">—</span>
  );

const OpenLink = ({ href, children }) =>
  /^https:\/\//.test(href) ? (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold hover:underline">
      {children} <ExternalLink size={12} />
    </a>
  ) : (
    children
  );

const dateColumn = { label: "Date", cell: (r) => <span className="whitespace-nowrap text-encode-grey">{formatDate(r.created_at, true)}</span> };
const customerColumn = { label: "Customer", cell: (r) => <Customer row={r} /> };
const invoiceColumn = { label: "CRM invoice", cell: (r) => <CrmInvoice row={r} /> };
const amountColumn = { label: "Amount", right: true, cell: (r) => <span className="font-semibold">{money(r.amount, r.currency)}</span> };
const paidColumn = { label: "Paid", right: true, cell: (r) => money(r.amount_paid, r.currency) };
const statusColumn = { label: "Status", cell: (r) => <Status status={r.status} /> };

const TABS = [
  {
    value: "payments",
    label: "Payments",
    empty: "No payments",
    columns: [
      dateColumn,
      customerColumn,
      {
        label: "Payment",
        cell: (r) => (
          <>
            <OpenLink href={`https://dashboard.razorpay.com/app/payments/${r.id}`}><Id>{r.id}</Id></OpenLink>
            <p className="text-xs text-encode-grey">
              <span className={r.method === "upi" ? "uppercase" : "capitalize"}>{r.method}</span>
              {r.method_detail && ` · ${r.method_detail}`}
            </p>
          </>
        ),
      },
      invoiceColumn,
      amountColumn,
      { label: "Fee", right: true, cell: (r) => <span className="text-encode-grey">{money(r.fee)}</span> },
      {
        label: "Status",
        cell: (r) => (
          <>
            <Status status={r.status} partlyRefunded={r.status === "captured" && r.amount_refunded > 0} />
            {r.error && <p className="mt-1 w-56 text-xs text-encode-grey">{r.error}</p>}
          </>
        ),
      },
    ],
  },
  {
    value: "payment-links",
    label: "Payment links",
    empty: "No payment links",
    columns: [
      dateColumn,
      customerColumn,
      {
        label: "Link",
        cell: (r) => (
          <>
            <OpenLink href={r.url}>{r.reference || <Id>{r.id}</Id>}</OpenLink>
            {r.description && <p className="max-w-[280px] truncate text-xs text-encode-grey" title={r.description}>{r.description}</p>}
          </>
        ),
      },
      invoiceColumn,
      amountColumn,
      paidColumn,
      statusColumn,
    ],
  },
  {
    value: "invoices",
    label: "Razorpay invoices",
    empty: "No invoices made in Razorpay",
    note: "Only invoices made in the Razorpay Dashboard. Invoices made in this CRM are on the Invoices page.",
    columns: [
      dateColumn,
      customerColumn,
      { label: "Invoice", cell: (r) => <OpenLink href={r.url}>{r.number || <Id>{r.id}</Id>}</OpenLink> },
      amountColumn,
      paidColumn,
      statusColumn,
    ],
  },
  {
    value: "refunds",
    label: "Refunds",
    empty: "No refunds",
    columns: [
      dateColumn,
      { label: "Refund", cell: (r) => <Id>{r.id}</Id> },
      { label: "Payment", cell: (r) => <OpenLink href={`https://dashboard.razorpay.com/app/payments/${r.payment_id}`}><Id>{r.payment_id}</Id></OpenLink> },
      invoiceColumn,
      { label: "Bank ref.", cell: (r) => <Id>{r.arn || "—"}</Id> },
      amountColumn,
      statusColumn,
    ],
  },
  {
    value: "settlements",
    label: "Settlements",
    empty: "No settlements",
    note: "Transfers from Razorpay to your bank account. Match the UTR with your bank statement.",
    columns: [
      dateColumn,
      { label: "Settlement", cell: (r) => <Id>{r.id}</Id> },
      { label: "UTR", cell: (r) => <Id>{r.utr || "—"}</Id> },
      amountColumn,
      statusColumn,
    ],
  },
];

function Stat({ label, value, hint, tone = "" }) {
  return (
    <div className="rounded-2xl border border-encode-border bg-white p-4">
      <p className="text-xs font-semibold text-encode-grey">{label}</p>
      <p className={`mt-1 font-display text-xl font-bold tabular-nums ${tone}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-encode-grey">{hint}</p>}
    </div>
  );
}

const EMPTY = { items: [], next: null, loading: true, error: "" };

/** Everything in the Razorpay account, read live. Admins only. */
export default function PaymentsPage() {
  const [connection, setConnection] = useState(null);
  const [tab, setTab] = useState(TABS[0]);
  const [period, setPeriod] = useState("all");
  const [refresh, setRefresh] = useState(0);
  const [summary, setSummary] = useState({ data: null, error: "" });
  const [list, setList] = useState(EMPTY);
  const request = useRef(0); // ignores replies for a tab or period we've left

  const from = PERIODS.find((p) => p.value === period).from(todayInIndia());

  useEffect(() => {
    fetchInvoiceSettings()
      .then((s) => setConnection(s.razorpay))
      .catch((e) => setConnection({ enabled: false, error: e.message }));
  }, []);
  const enabled = connection?.enabled;

  useEffect(() => {
    if (!enabled) return undefined;
    let current = true;
    setSummary({ data: null, error: "" });
    fetchRazorpaySummary({ from })
      .then((data) => current && setSummary({ data, error: "" }))
      .catch((e) => current && setSummary({ data: null, error: e.message }));
    return () => {
      current = false;
    };
  }, [enabled, from, refresh]);

  const load = useCallback(
    (skip) => {
      const id = ++request.current;
      setList((l) => (skip ? { ...l, loading: true, error: "" } : EMPTY));
      fetchRazorpay(tab.value, { from, skip })
        .then((page) => {
          if (id !== request.current) return;
          setList((l) => {
            // A payment arriving between pages shifts the offsets, so rows can repeat.
            const seen = new Set(l.items.map((r) => r.id));
            return { items: [...l.items, ...page.items.filter((r) => !seen.has(r.id))], next: page.next_skip, loading: false, error: "" };
          });
        })
        .catch((e) => id === request.current && setList((l) => ({ ...l, loading: false, error: e.message })));
    },
    [tab, from],
  );
  useEffect(() => {
    if (enabled) load(0);
  }, [enabled, load, refresh]);

  if (!connection) return <p className="text-sm text-encode-grey">Loading...</p>;

  if (!enabled) {
    return (
      <div>
        <PageHeader title="Payments" />
        <div className="rounded-2xl border border-encode-border bg-white">
          <EmptyState icon={IndianRupee} title={connection.error || "Razorpay isn't connected"}>
            {!connection.error && (
              <>
                Add your Razorpay API keys to see payments here. The steps are in{" "}
                <Link to="/leads/invoices/settings" className="font-semibold text-black underline">Invoice settings</Link>.
              </>
            )}
          </EmptyState>
        </div>
      </div>
    );
  }

  const s = summary.data;
  return (
    <div>
      <PageHeader title="Payments" subtitle="Everything in your Razorpay account, live.">
        {connection.mode === "test" && (
          <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">Test mode</span>
        )}
        <select value={period} onChange={(e) => setPeriod(e.target.value)} className="input !w-auto !py-2" aria-label="Period">
          {PERIODS.map((p) => (
            <option key={p.value} value={p.value}>{p.label}</option>
          ))}
        </select>
        <button onClick={() => setRefresh((n) => n + 1)} className="btn-secondary !px-4 !py-2.5">
          <RefreshCw size={15} /> Refresh
        </button>
      </PageHeader>

      {!summary.error && (
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat
            label="Collected"
            value={s ? formatInr(s.collected) : "…"}
            hint={s && `${plural(s.collected_count, "payment")}${s.failed_count ? `, ${s.failed_count} failed` : ""}`}
            tone="text-green-700"
          />
          <Stat label="Refunded" value={s ? formatInr(s.refunded) : "…"} hint={s && (s.refunded_count == null ? "Unavailable" : plural(s.refunded_count, "refund"))} />
          <Stat label="Razorpay fees" value={s ? formatInr(s.fees) : "…"} hint="incl. GST" />
          <Stat label="Settled to bank" value={s ? formatInr(s.settled) : "…"} hint={s && (s.settled_count == null ? "Unavailable" : plural(s.settled_count, "settlement"))} />
          {s?.truncated && (
            <p className="col-span-full text-xs text-amber-800">
              These totals cover only the latest 500 records of each type. Choose a shorter period for exact figures.
            </p>
          )}
        </div>
      )}

      <div className="mb-4 flex w-fit max-w-full flex-wrap gap-1 rounded-3xl border border-encode-border bg-white p-1">
        {TABS.map((t) => (
          <button
            key={t.value}
            onClick={() => setTab(t)}
            aria-pressed={tab.value === t.value}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${tab.value === t.value ? "bg-black text-white" : "text-black/60 hover:text-black"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab.note && <p className="mb-3 text-sm text-encode-grey">{tab.note}</p>}

      {list.error && (
        <div role="alert" className="mb-4 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertTriangle size={16} className="shrink-0" /> {list.error}
        </div>
      )}

      {list.items.length > 0 ? (
        <div className="overflow-x-auto rounded-2xl border border-encode-border bg-white">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-encode-border text-left text-xs font-semibold text-encode-grey">
                {tab.columns.map((c) => (
                  <th key={c.label} className={`px-4 py-3 ${c.right ? "text-right" : ""}`}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-encode-border">
              {list.items.map((row) => (
                <tr key={row.id} className="align-top hover:bg-encode-soft">
                  {tab.columns.map((c) => (
                    <td key={c.label} className={`px-4 py-3 ${c.right ? "text-right tabular-nums" : ""}`}>{c.cell(row)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        !list.error && (
          <div className="rounded-2xl border border-encode-border bg-white">
            <EmptyState icon={IndianRupee} title={list.loading ? "Loading from Razorpay..." : `${tab.empty}${period === "all" ? "" : " in this period"}`} />
          </div>
        )
      )}

      {list.next != null && (
        <div className="mt-4 text-center">
          <button onClick={() => load(list.next)} disabled={list.loading} className="btn-secondary !px-5 !py-2.5 disabled:opacity-50">
            {list.loading ? "Loading..." : "Load more"}
          </button>
        </div>
      )}
    </div>
  );
}
