// Looks an IFSC up in Razorpay's free public API, which serves the branch lists RBI
// publishes. No key is needed, and only the branch code is sent.
import { config } from "./config.js";

/** The branch, or null if no such IFSC exists. Throws when the service can't be reached. */
export async function lookupIfsc(code) {
  const res = await fetch(`${config.ifscApiBase}/${code}`, { signal: AbortSignal.timeout(5000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`IFSC lookup failed (${res.status})`);
  const branch = await res.json();
  return { ifsc: branch.IFSC, bank: branch.BANK, branch: branch.BRANCH, city: branch.CITY, state: branch.STATE };
}
