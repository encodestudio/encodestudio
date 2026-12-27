// Rebuilds src/lib/banks.json, the bank picker's list, from Razorpay's open-source
// IFSC dataset (MIT, https://github.com/razorpay/ifsc), which is compiled from the
// lists RBI and NPCI publish. Run it now and then: node frontend/scripts/update-banks.mjs
import { writeFile } from "node:fs/promises";

const SOURCE = "https://raw.githubusercontent.com/razorpay/ifsc/master/src";
const load = async (file) => {
  const res = await fetch(`${SOURCE}/${file}`);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json();
};
const [names, nach, branches] = await Promise.all(["banknames.json", "banks.json", "IFSC.json"].map(load));

// Still in the dataset, but merged into another bank or not a bank you can hold an account with.
const EXCLUDE = new Set(
  [
    "Allahabad Bank", "Andhra Bank", "Corporation Bank", "Dena Bank", "Oriental Bank of Commerce", "Syndicate Bank",
    "United Bank of India", "Vijaya Bank", "Laxmi Vilas Bank", "Fincare Small Finance Bank", "Royal Bank of Scotland N.V.",
    "Reserve Bank of India", "General Post Office", "Indian Clearing Corporation", "NSE Clearing Limited",
    "Deposit Insurance and Credit Guarantee Corporation", "National Bank for Agriculture and Development",
  ].map((n) => n.toLowerCase()),
);

const banks = new Map(); // keyed in lower case, since a few names repeat with different capitals
for (const [code, raw] of Object.entries(names)) {
  const name = raw.replace(/\s+/g, " ").trim();
  const key = name.toLowerCase();
  // A bank with neither a clearing record nor branches is defunct.
  if ((nach[code] || branches[code]) && !EXCLUDE.has(key) && !banks.has(key)) banks.set(key, name);
}
const list = [...banks.values()].sort((a, b) => a.localeCompare(b, "en"));
await writeFile(new URL("../src/lib/banks.json", import.meta.url), `${JSON.stringify(list, null, 0).replaceAll('","', '",\n"')}\n`);
console.log(`${list.length} banks`);
