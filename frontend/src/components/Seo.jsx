import { useContext, useEffect } from "react";
import { SeoContext } from "./SeoContext.js";
import {
  SITE_NAME,
  DEFAULT_TITLE,
  DEFAULT_DESCRIPTION,
  DEFAULT_OG_IMAGE,
  absoluteUrl,
} from "../lib/seo.js";

// <head> manager. Each page mounts one <Seo>. At build time its values are written
// into the page's static HTML (scripts/prerender.mjs); in the browser the tags are
// updated in place on route change (no duplicates, no stale metadata).

function upsertMeta(attr, key, content) {
  if (content == null || content === "") return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertLink(rel, href) {
  let el = document.head.querySelector(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", rel);
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

const JSONLD_ID = "seo-route-jsonld";

export default function Seo({
  title,
  description = DEFAULT_DESCRIPTION,
  path = "/",
  image = DEFAULT_OG_IMAGE,
  type = "website",
  noindex = false,
  schema = null,
}) {
  const fullTitle = title ? `${title} | ${SITE_NAME}` : DEFAULT_TITLE;
  const ogTitle = title || DEFAULT_TITLE;
  const canonical = absoluteUrl(path);
  const schemaString = schema ? JSON.stringify(schema) : null;

  const meta = [
    ["name", "description", description],
    ["name", "robots", noindex ? "noindex, nofollow" : "index, follow, max-image-preview:large"],
    ["property", "og:title", ogTitle],
    ["property", "og:description", description],
    ["property", "og:url", canonical],
    ["property", "og:type", type],
    ["property", "og:image", image],
    ["property", "og:site_name", SITE_NAME],
    ["property", "og:locale", "en_IN"],
    ["name", "twitter:card", "summary_large_image"],
    ["name", "twitter:title", ogTitle],
    ["name", "twitter:description", description],
    ["name", "twitter:image", image],
  ];
  const metaString = JSON.stringify(meta);

  const sink = useContext(SeoContext);
  if (sink) sink.seo = { fullTitle, canonical, meta, noindex, schemaString };

  useEffect(() => {
    document.title = fullTitle;
    upsertLink("canonical", canonical);
    for (const [attr, key, content] of JSON.parse(metaString)) upsertMeta(attr, key, content);

    document.getElementById(JSONLD_ID)?.remove();
    if (schemaString) {
      const node = document.createElement("script");
      node.type = "application/ld+json";
      node.id = JSONLD_ID;
      node.textContent = schemaString;
      document.head.appendChild(node);
    }
  }, [fullTitle, canonical, metaString, schemaString]);

  return null;
}
