// First message to a prospect, written from what the website check found. Staff edit and send
// it themselves, so it claims only what was seen and never promises prices or results.

// Issue codes from backend/src/sites.js: a short label for the CRM, and a line for the message.
const ISSUES = {
  dead_domain: ["Address doesn't work", "The web address doesn't open for me at all."],
  error: ["Shows an error", "It showed an error when I opened it."],
  not_found: ["Page not found", "The home page said \"not found\" when I opened it."],
  placeholder: ["Placeholder page", "It shows a placeholder page instead of your business."],
  bad_certificate: ["Invalid certificate", "Its security certificate isn't valid, so browsers may warn visitors before opening it."],
  not_secure: ["Not secure (no https)", "It opens without a secure connection, so browsers may mark it \"Not secure\"."],
  not_mobile: ["Not set up for phones", "It doesn't seem to be set up for phones, so it can be hard to read on a small screen."],
  slow: ["Slow to open", "It took a while to open for me."],
};

export function issueLabel(issue) {
  const [code, year] = issue.split(":");
  return code === "outdated" ? `Footer says ${year}` : ISSUES[code]?.[0] || code;
}
function issueLine(issue) {
  const [code, year] = issue.split(":");
  return code === "outdated" ? `The footer still says ${year}, which can make it look inactive.` : ISSUES[code]?.[1];
}

const BENEFITS = {
  health: "A simple website would let patients check your services, timings and location, and contact you in one tap.",
  professional: "A simple website would let clients see what you do and get in touch, even outside office hours.",
  travel_events: "A simple website would let guests see photos and details, and send you enquiries directly.",
  education: "A simple website would let parents and students see your courses and timings, and send enquiries.",
  beauty_fitness: "A simple website would let customers see your services, prices and timings, and book or call in one tap.",
  food: "A simple website would let customers see your menu, timings and location, and call to order or book.",
  retail: "A simple website would let customers see what you sell, and find or call your shop.",
};

const SITE = "https://encodestudio.in";
const host = (url) => new URL(url).hostname.replace(/^www\./, "");

/** What the message can truthfully say, given what the check found. */
function contents(p) {
  const met = `I came across ${p.name} online`;
  if (p.website && p.site_state === "weak") {
    const unopened = p.site_issues.some((i) => ["dead_domain", "bad_certificate"].includes(i));
    const lines = p.site_issues.map(issueLine).filter(Boolean);
    return {
      subject: `About the ${p.name} website`,
      found: `${met} and ${unopened ? "tried to open" : "opened"} your website, ${host(p.website)}.`,
      detail: `${lines.length > 1 ? "A few things I noticed" : "One thing I noticed"}:\n${lines.map((l) => `- ${l}`).join("\n")}`,
      shortDetail: lines[0],
      question: "Would you like me to send a short note on how I'd fix this?",
    };
  }
  // It looked fine, or couldn't be opened, or hasn't been checked: say nothing about its state.
  if (p.website) {
    return {
      subject: `About the ${p.name} website`,
      found: `${met} and saw that your website is ${host(p.website)}.`,
      question: "Are you planning any changes to your website this year?",
    };
  }
  if (p.site_state === "none") {
    return {
      subject: `A website for ${p.name}`,
      found: `${met} and couldn't find a website for it${p.social_url ? ", only a social or directory page" : ""}.`,
      detail: BENEFITS[p.category_key],
      shortDetail: BENEFITS[p.category_key],
      question: "Would you like me to send a short outline of what yours could look like?",
    };
  }
  // Not checked yet: ask, rather than claim there isn't one.
  return { subject: `A question for ${p.name}`, found: `${met}.`, question: "Do you have a website at the moment, or are you planning one?" };
}

/** → { subject, email, whatsapp } */
export function draftMessage(p, sender) {
  const { subject, found, detail, shortDetail, question } = contents(p);
  const optOut = "If you'd rather not hear from me, just say so and I won't write again.";
  const join = (...parts) => parts.filter(Boolean).join("\n\n");
  return {
    subject,
    email: join("Hello,", `I'm ${sender} from Encode Studio. We build websites and software. ${found}`, detail, question, `${sender}\nEncode Studio\n${SITE}`, optOut),
    whatsapp: join(`Hello, I'm ${sender} from Encode Studio (${SITE}). ${found}`, shortDetail, question, optOut),
  };
}
