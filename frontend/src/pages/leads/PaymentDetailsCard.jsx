import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { encode } from "uqr";
import { lookupIfsc } from "../../lib/leadsApi.js";
import { IFSC_RE, accountNumberError, accountNumberWarning, cleanAccountNumber, ifscError, upiError } from "../../lib/bankDetails.js";
import BankPicker from "./BankPicker.jsx";
import { Card, Field } from "./ui.jsx";

const HINTS = {
  good: { icon: CheckCircle2, className: "text-green-700" },
  warn: { icon: AlertTriangle, className: "text-amber-800" },
  bad: { icon: XCircle, className: "text-red-700" },
};

function Hint({ tone, children }) {
  if (!children) return null;
  const { icon: Icon, className } = HINTS[tone] || { className: "text-encode-grey" };
  return (
    <p role="status" className={`mt-1.5 flex items-start gap-1.5 text-xs ${className}`}>
      {Icon && <Icon size={14} className="mt-px shrink-0" />}
      <span>{children}</span>
    </p>
  );
}

/** Checks a complete IFSC as it's typed. state: idle | checking | found | missing | offline */
function useIfsc(code) {
  const [result, setResult] = useState({ code: "", state: "idle" });
  useEffect(() => {
    if (!IFSC_RE.test(code)) return undefined;
    let current = true;
    lookupIfsc(code)
      .then(({ branch }) => current && setResult({ code, state: branch ? "found" : "missing", branch }))
      .catch(() => current && setResult({ code, state: "offline" }));
    return () => {
      current = false;
    };
  }, [code]);
  if (!IFSC_RE.test(code)) return { state: "idle" };
  return result.code === code ? result : { state: "checking" };
}

function IfscHint({ code, lookup, touched, bank, onUseBank }) {
  const { state, branch } = lookup;
  if (state === "idle") return <Hint tone="bad">{(touched || code.length === 11) && ifscError(code)}</Hint>;
  if (state === "checking") return <Hint>Checking...</Hint>;
  if (state === "missing") return <Hint tone="bad">No branch has this IFSC. Check it against your passbook or cheque.</Hint>;
  if (state === "offline") return <Hint tone="warn">Couldn't check this IFSC right now. You can still save it.</Hint>;
  const place = [branch.branch, branch.city].filter(Boolean).join(", ");
  if (bank && bank.trim().toLowerCase() !== branch.bank.toLowerCase()) {
    return (
      <Hint tone="warn">
        This IFSC belongs to {branch.bank} ({place}), not {bank}.{" "}
        <button type="button" onClick={onUseBank} className="font-semibold underline">Use {branch.bank}</button>
      </Hint>
    );
  }
  return <Hint tone="good">{branch.bank}, {place}</Hint>;
}

function QrCode({ text }) {
  const { data, size } = encode(text, { border: 2 });
  const path = data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="UPI QR code" className="h-28 w-28 shrink-0 rounded-lg border border-encode-border bg-white" shapeRendering="crispEdges">
      <path d={path} />
    </svg>
  );
}

/**
 * Only NPCI's network knows whether a UPI ID exists and who owns it, and any UPI app
 * looks that up when it opens a payment. The code leaves the name out on purpose, so
 * the app has nothing to show except the registered name.
 */
function UpiCheck({ upiId }) {
  const link = `upi://pay?pa=${upiId}&cu=INR`;
  return (
    <div className="mt-3 flex items-center gap-4 rounded-xl bg-encode-soft p-3">
      <QrCode text={link} />
      <div className="text-xs text-encode-grey">
        <p className="font-semibold text-black">Confirm it's yours</p>
        <p className="mt-1">
          The format is right. Scan this with any UPI app: it should show your registered name. If it shows an error or someone else's
          name, the ID is wrong. You don't need to pay anything.
        </p>
        <a href={link} className="mt-2 inline-block font-semibold text-black underline sm:hidden">Open in a UPI app</a>
      </div>
    </div>
  );
}

/** Bank and UPI details printed on invoices, checked as they're typed. */
export default function PaymentDetailsCard({ form, setField, readOnly }) {
  const [left, setLeft] = useState({}); // fields the user has finished with, so half-typed values aren't called wrong
  const blur = (field) => () => setLeft((l) => ({ ...l, [field]: true }));
  const ifsc = form.ifsc.trim().toUpperCase();
  const lookup = useIfsc(ifsc);
  const account = cleanAccountNumber(form.account_number);
  const upi = form.upi_id.trim();

  // The IFSC settles which bank it is, so fill that in when it's blank.
  const foundBank = lookup.state === "found" ? lookup.branch.bank : "";
  useEffect(() => {
    if (foundBank && !form.bank_name && !readOnly) setField("bank_name", foundBank);
    // Only when the IFSC changes; otherwise clearing the bank would refill it at once.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [foundBank, ifsc]);

  const input = (field, props = {}) => (
    <input
      value={form[field]}
      onChange={(e) => setField(field, e.target.value)}
      onBlur={blur(field)}
      disabled={readOnly}
      autoComplete="off"
      className="input !py-2"
      {...props}
    />
  );
  const accountError = accountNumberError(account);
  const accountWarning = accountNumberWarning(account, form.bank_name);
  const showAccount = left.account_number || account.length > 18 || /\D/.test(account);

  return (
    <Card title="Payment details">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Account name">{input("account_name")}</Field>
        <Field label="Bank">
          <BankPicker value={form.bank_name} onChange={(bank) => setField("bank_name", bank)} disabled={readOnly} />
        </Field>
        <div>
          <Field label="Account number">{input("account_number", { inputMode: "numeric", maxLength: 30 })}</Field>
          {accountError ? (
            <Hint tone="bad">{showAccount && accountError}</Hint>
          ) : accountWarning ? (
            <Hint tone="warn">{left.account_number && accountWarning}</Hint>
          ) : (
            account && <Hint tone="good">{account.length} digits</Hint>
          )}
        </div>
        <div>
          <Field label="IFSC">{input("ifsc", { maxLength: 11, className: "input !py-2 uppercase", placeholder: "e.g. SBIN0000300" })}</Field>
          <IfscHint code={ifsc} lookup={lookup} touched={left.ifsc} bank={form.bank_name} onUseBank={() => setField("bank_name", foundBank)} />
        </div>
        <div className="sm:col-span-2">
          <Field label="UPI ID">{input("upi_id", { placeholder: "e.g. encodestudio@okhdfcbank", maxLength: 100 })}</Field>
          <Hint tone="bad">{left.upi_id && upiError(upi)}</Hint>
          {upi && !upiError(upi) && !readOnly && <UpiCheck upiId={upi} />}
        </div>
      </div>
    </Card>
  );
}
