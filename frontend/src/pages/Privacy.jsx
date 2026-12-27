import { useEffect } from "react";
import { Link } from "react-router-dom";
import SectionLabel from "../components/SectionLabel.jsx";
import Seo from "../components/Seo.jsx";
import { schemaGraph, breadcrumbList } from "../lib/seo.js";

// Keep this in step with what the site really does: the contact form and Meta lead
// forms (backend/src/routes), invoicing, and the Google tags in index.html.
const LAST_UPDATED = "26 December 2026";
const CONTACT_EMAIL = "shivam@encodestudio.in";

const mail = (
  <a href={`mailto:${CONTACT_EMAIL}`} className="font-medium text-encode-blueDark underline underline-offset-2">
    {CONTACT_EMAIL}
  </a>
);

const external = (href, label) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="text-encode-blueDark underline underline-offset-2">
    {label}
  </a>
);

const sections = [
  {
    id: "who-we-are",
    title: "Who we are",
    body: (
      <p>
        Encode Studio is a technology and product studio based in Greater Noida, India. This policy covers
        encodestudio.in, our enquiry forms on Facebook and Instagram, and the invoices we send to clients. Our
        separate products, such as Encode Campus, aren't covered here.
      </p>
    ),
  },
  {
    id: "what-we-collect",
    title: "What we collect",
    body: (
      <>
        <p>
          <strong>When you use our contact form:</strong> your name, email address and message and, if you give them,
          your phone number, company, area of interest, project description and timeline.
        </p>
        <p>
          <strong>When you submit one of our forms on Facebook or Instagram:</strong> Meta passes us the answers you
          entered, such as your name, email address and phone number, along with which platform and ad campaign the form
          came from.
        </p>
        <p>
          <strong>How you found us:</strong> with a contact form submission we also save the page you first landed on, the
          site that referred you and any campaign tags in the link you followed.
        </p>
        <p>
          <strong>When you become a client:</strong> your billing name, company, contact details, address and GSTIN, your
          invoices, and records of payments. If you pay online, Razorpay handles your card, UPI or bank details. We
          receive the amount, date, payment method and a payment reference, not your card number.
        </p>
        <p>
          <strong>When you contact us another way:</strong> what you tell us by phone, email or message, and our notes
          of the conversation.
        </p>
        <p>
          <strong>When you browse the site:</strong> usage data through Google Analytics, and technical data such as your
          IP address, which we use to deliver the site and block spam.
        </p>
      </>
    ),
  },
  {
    id: "how-we-use-it",
    title: "How we use it",
    body: (
      <ul>
        <li>To reply to your enquiry and discuss your project.</li>
        <li>To provide our services, send invoices and record payments.</li>
        <li>To meet our tax, accounting and other legal obligations.</li>
        <li>To understand which pages and campaigns bring people to us.</li>
        <li>To keep the site secure and limit spam.</li>
      </ul>
    ),
  },
  {
    id: "who-we-share-it-with",
    title: "Who we share it with",
    body: (
      <>
        <p>We don't sell your personal data. We use these providers to run the site and our business:</p>
        <ul>
          <li>
            <strong>Cloudflare</strong> hosts the site and our database. {external("https://www.cloudflare.com/privacypolicy/", "Privacy policy")}
          </li>
          <li>
            <strong>Google</strong> provides our email, website analytics and fonts. {external("https://policies.google.com/privacy", "Privacy policy")}
          </li>
          <li>
            <strong>Meta</strong> runs our Facebook and Instagram pages and forms. {external("https://www.facebook.com/privacy/policy/", "Privacy policy")}
          </li>
          <li>
            <strong>Razorpay</strong> processes online invoice payments. {external("https://razorpay.com/privacy-policy/", "Privacy policy")}
          </li>
        </ul>
        <p>
          These providers may process data outside India. We may also share information with our accountants or other
          professional advisers, or where the law requires it.
        </p>
      </>
    ),
  },
  {
    id: "cookies",
    title: "Cookies and analytics",
    body: (
      <p>
        Google Analytics sets cookies to measure visits. You can block or delete cookies in your browser, or install{" "}
        {external("https://tools.google.com/dlpage/gaoptout", "Google's opt-out add-on")}; the site will still work. We also
        keep how you found us in your browser's session storage. It clears when you close the tab, and reaches us only if
        you send the contact form.
      </p>
    ),
  },
  {
    id: "how-long-we-keep-it",
    title: "How long we keep it",
    body: (
      <p>
        We keep enquiries for as long as we need them to respond, follow up and maintain a record of our dealings with you.
        We keep invoices and payment records for as long as Indian tax and accounting law requires. You can ask us to delete
        your data sooner, as described below.
      </p>
    ),
  },
  {
    id: "your-choices",
    title: "Your choices and data deletion",
    body: (
      <>
        <p>
          You can ask us for a copy of your personal data, ask us to correct or delete it, or withdraw your consent to our
          using it. This includes anything you sent through a Facebook or Instagram form.
        </p>
        <p>
          Email {mail} with the subject "Privacy request" and the email address or phone number you gave us, so we can find
          your record. We may need to confirm it's you. If we have to keep something by law, such as an invoice, we'll tell
          you.
        </p>
      </>
    ),
  },
  {
    id: "security",
    title: "Security",
    body: (
      <p>
        The site uses encrypted connections, and enquiries are visible only to team members who sign in. No system is
        completely secure, so please don't send passwords or other sensitive information through our forms.
      </p>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: (
      <p>
        This site is for businesses and institutions, and isn't meant for anyone under 18. If you think a child has sent us
        personal data, email us and we'll delete it.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes and contact",
    body: (
      <p>
        If we change this policy, we'll update this page and the date at the top. For questions or complaints about how we
        handle your data, email {mail}.
      </p>
    ),
  },
];

export default function Privacy() {
  // Sections render after the browser has tried to follow the #link, so do it here.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return undefined;
    const frame = requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div>
      <Seo
        title="Privacy Policy"
        description="What personal data Encode Studio collects through its website, Facebook and Instagram forms and invoices, how it's used, and how to have it deleted."
        path="/privacy"
        schema={schemaGraph([
          breadcrumbList([
            { name: "Home", path: "/" },
            { name: "Privacy Policy", path: "/privacy" },
          ]),
        ])}
      />
      <section className="grid-bg py-20 md:py-24">
        <div className="container-page">
          <div className="mx-auto max-w-3xl">
            <SectionLabel>Legal</SectionLabel>
            <h1 className="text-display-lg font-display font-bold text-balance">Privacy Policy</h1>
            <p className="mt-6 text-encode-grey">Last updated: {LAST_UPDATED}</p>
          </div>
        </div>
      </section>

      <section className="pb-24 pt-12 md:pb-32">
        <div className="container-page">
          <div className="mx-auto max-w-3xl space-y-12">
            {sections.map(({ id, title, body }) => (
              <section key={id} id={id} className="scroll-mt-28">
                <h2 className="text-2xl font-display font-bold tracking-tight">{title}</h2>
                <div className="mt-4 space-y-4 leading-relaxed text-black/80 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
                  {body}
                </div>
              </section>
            ))}
            <p className="border-t border-encode-border pt-8 text-sm text-encode-grey">
              Have a project in mind instead?{" "}
              <Link to="/contact" className="font-medium text-encode-blueDark underline underline-offset-2">
                Contact us
              </Link>
              .
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
