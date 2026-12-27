import { Hono } from "hono";
import { requireStaff } from "../auth.js";
import { config } from "../config.js";
import { RESOURCES, accountSummary, listResource } from "../razorpayAccount.js";

// The Razorpay account, read-only. Admins only: it covers every customer's
// contact details and the bank settlements, not just CRM invoices.
const router = new Hono({ strict: false });
router.use(requireStaff);
router.use(async (c, next) => {
  if (!c.get("user").is_superuser) return c.json({ detail: "Only admins can see Razorpay payments." }, 403);
  if (!config.razorpay.enabled) return c.json({ detail: "Razorpay isn't connected." }, 503);
  await next();
});

/** ?from=&to= as unix seconds; anything else is ignored. */
const unix = (value) => (/^\d{9,10}$/.test(value ?? "") ? Number(value) : null);
const range = (c) => ({ from: unix(c.req.query("from")), to: unix(c.req.query("to")) });

// Always 502, never Razorpay's own status: a 401 from bad keys must not log the user out.
function failed(c, err) {
  console.error("Razorpay request failed", err);
  return c.json({ detail: `Razorpay: ${err.message}` }, 502);
}

// GET /api/razorpay/summary?from=&to=
router.get("/summary", async (c) => {
  try {
    return c.json(await accountSummary(range(c)));
  } catch (err) {
    return failed(c, err);
  }
});

// GET /api/razorpay/payments|payment-links|invoices|refunds|settlements?from=&to=&skip=
router.get("/:resource", async (c) => {
  const resource = c.req.param("resource");
  if (!Object.hasOwn(RESOURCES, resource)) return c.json({ detail: "Not found." }, 404);
  const skip = Math.max(0, Math.trunc(Number(c.req.query("skip"))) || 0);
  try {
    return c.json(await listResource(resource, { ...range(c), count: 25, skip }));
  } catch (err) {
    return failed(c, err);
  }
});

export default router;
