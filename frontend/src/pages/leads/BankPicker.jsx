import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

const COMMON = [
  "State Bank of India", "HDFC Bank", "ICICI Bank", "Axis Bank", "Kotak Mahindra Bank", "Punjab National Bank",
  "Bank of Baroda", "Canara Bank", "Union Bank of India", "IDFC FIRST Bank", "Indusind Bank", "Yes Bank",
];
const MAX_SHOWN = 50;

function search(banks, text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...COMMON, ...banks.filter((b) => !COMMON.includes(b))];
  const rank = (b) => (COMMON.includes(b) ? 0 : b.toLowerCase().startsWith(words[0]) ? 1 : 2);
  return banks
    .filter((b) => {
      const name = b.toLowerCase();
      // "sbi" and "bob" match on initials, with or without the "of".
      const parts = name.split(/[^a-z]+/).filter(Boolean);
      const initials = [parts, parts.filter((w) => w !== "of")].map((ws) => ws.map((w) => w[0]).join(""));
      return words.every((w) => name.includes(w)) || initials.some((i) => i.startsWith(words.join("")));
    })
    .sort((a, b) => rank(a) - rank(b));
}

/** Searchable list of banks in India. Any name can still be typed, in case a new bank isn't listed. */
export default function BankPicker({ value, onChange, disabled }) {
  const [banks, setBanks] = useState([]);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState(""); // what's been typed since opening; "" shows everything
  const [active, setActive] = useState(-1);
  const list = useRef(null);
  const id = useId();

  const show = () => {
    if (disabled || open) return;
    setOpen(true);
    setFilter("");
    setActive(-1);
    if (!banks.length) import("../../lib/banks.json").then((m) => setBanks(m.default)).catch(() => {});
  };
  useEffect(() => {
    if (active >= 0) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const matches = open && banks.length ? search(banks, filter) : [];
  const shown = matches.slice(0, MAX_SHOWN);
  const pick = (bank) => {
    onChange(bank);
    setOpen(false);
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) show();
      else if (shown.length) setActive((i) => (e.key === "ArrowDown" ? (i + 1) % shown.length : i <= 0 ? shown.length - 1 : i - 1));
    } else if (e.key === "Enter" && open) {
      e.preventDefault(); // choose, don't submit the form
      if (shown[active]) pick(shown[active]);
      else setOpen(false);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div className="relative">
      <input
        role="combobox"
        aria-expanded={open}
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        value={value}
        disabled={disabled}
        placeholder="Search banks"
        maxLength={100}
        onFocus={show}
        onClick={show}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        onChange={(e) => {
          show();
          onChange(e.target.value);
          setFilter(e.target.value);
          setActive(-1);
        }}
        className="input !py-2 !pr-9"
      />
      <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-encode-grey" />
      {open && banks.length > 0 && (
        // mousedown: keeps focus in the input, so a click lands before the blur closes the list.
        // click: stops the surrounding <label> from clicking the input, which would reopen it.
        <div
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => e.preventDefault()}
          className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-encode-border bg-white shadow-lg"
        >
          <ul ref={list} id={id} role="listbox" className="max-h-64 overflow-y-auto py-1 text-sm">
            {shown.map((bank, i) => (
              <li
                key={bank}
                id={`${id}-${i}`}
                role="option"
                aria-selected={bank === value}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(bank)}
                className={`cursor-pointer px-4 py-2 ${i === active ? "bg-encode-soft" : ""} ${bank === value ? "font-semibold" : ""}`}
              >
                {bank}
              </li>
            ))}
          </ul>
          {matches.length !== shown.length || !matches.length ? (
            <p className="border-t border-encode-border px-4 py-2 text-xs text-encode-grey">
              {matches.length ? `${matches.length - shown.length} more. Type to search.` : "Not in the list. You can keep the name you typed."}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
