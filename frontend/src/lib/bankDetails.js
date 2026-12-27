// Bank-detail rules, shared by the settings form and the API so they always agree.
// Each check returns an error message, or "" when the value is fine. Blank is fine.

export const cleanAccountNumber = (value) => String(value ?? "").replace(/[\s-]/g, "");

/** RBI sets no single length; Indian account numbers run from 9 to 18 digits. */
export function accountNumberError(value) {
  if (!value) return "";
  if (!/^\d+$/.test(value)) return "Use digits only.";
  if (value.length < 9 || value.length > 18) return `Account numbers have 9 to 18 digits. This has ${value.length}.`;
  if (/^0+$/.test(value)) return "Enter a real account number.";
  return "";
}

// What these banks normally issue. Older and special accounts differ, so a mismatch
// is only ever a warning. Banks whose published figures disagree are left out.
const USUAL_LENGTH = {
  "State Bank of India": 11,
  "ICICI Bank": 12,
  "HDFC Bank": 14,
  "Axis Bank": 15,
  "Punjab National Bank": 16,
};

export function accountNumberWarning(value, bank) {
  const usual = USUAL_LENGTH[bank];
  if (!value || accountNumberError(value) || !usual || value.length === usual) return "";
  return `${bank} account numbers usually have ${usual} digits. This has ${value.length}, so please double-check it.`;
}

export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const ifscError = (value) =>
  !value || IFSC_RE.test(value) ? "" : "An IFSC has 11 characters: 4 letters, a zero, then 6 letters or digits.";

export function upiError(value) {
  if (!value) return "";
  if (/@.*\./.test(value)) return "That looks like an email address. A UPI ID ends in a handle such as @okhdfcbank.";
  return /^[a-z0-9._-]{2,256}@[a-z][a-z0-9]{1,63}$/i.test(value) ? "" : "Enter a UPI ID like name@okhdfcbank.";
}
