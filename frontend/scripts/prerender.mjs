// Runs after `vite build`: writes one static HTML file per public page, so
// crawlers get the full text, title and canonical without running JavaScript.
//
// The page list is public/sitemap.xml: add a URL there and it is prerendered.
// Also writes 404.html (served with a real 404 status) and app-shell.html (the
// empty app, for /leads and /invoice; see public/_redirects).
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const ssrDir = path.join(root, "dist-ssr");
const SITE = "https://encodestudio.in";
const ROOT_DIV = '<div id="root"></div>';

const escapeAttr = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function replaceOnce(html, pattern, value, label) {
  if (!pattern.test(html)) throw new Error(`prerender: ${label} not found in index.html`);
  return html.replace(pattern, () => value);
}

function setMeta(html, attr, key, content) {
  return replaceOnce(
    html,
    new RegExp(`<meta ${attr}="${key}" content="[^"]*"\\s*/?>`),
    `<meta ${attr}="${key}" content="${escapeAttr(content)}" />`,
    `meta ${key}`,
  );
}

function applySeo(html, seo) {
  html = replaceOnce(html, /<title>[^<]*<\/title>/, `<title>${escapeAttr(seo.fullTitle)}</title>`, "title");
  html = replaceOnce(
    html,
    /<link rel="canonical" href="[^"]*"\s*\/?>/,
    `<link rel="canonical" href="${escapeAttr(seo.canonical)}" />`,
    "canonical",
  );
  for (const [attr, key, content] of seo.meta) html = setMeta(html, attr, key, content);
  if (seo.schemaString) {
    const json = seo.schemaString.replace(/</g, "\\u003c");
    html = html.replace("</head>", () => `<script type="application/ld+json" id="seo-route-jsonld">${json}</script>\n  </head>`);
  }
  return html;
}

const template = await readFile(path.join(dist, "index.html"), "utf8");
if (!template.includes(ROOT_DIV)) throw new Error("prerender: empty #root not found in dist/index.html");
const { render } = await import(pathToFileURL(path.join(ssrDir, "entry-server.js")).href);

const sitemap = await readFile(path.join(dist, "sitemap.xml"), "utf8");
const routes = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);

function renderPage(route) {
  const { html, seo } = render(route);
  if (!seo) throw new Error(`prerender: ${route} rendered no <Seo>`);
  return { html, seo };
}

async function write(file, html) {
  const target = path.join(dist, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, html);
}

for (const route of routes) {
  const { html, seo } = renderPage(route);
  // Catches sitemap typos and routes missing from App.jsx before they go live.
  if (seo.noindex || seo.canonical !== SITE + route) {
    throw new Error(`prerender: ${route} is in the sitemap but renders as ${seo.canonical}`);
  }
  const page = applySeo(template, seo).replace(
    ROOT_DIV,
    () => `<div id="root" data-prerendered="${escapeAttr(route)}">${html}</div>`,
  );
  // services.html rather than services/index.html: Cloudflare then serves
  // /services itself, matching the canonical URL, with no redirect to /services/.
  await write(route === "/" ? "index.html" : `${route.slice(1)}.html`, page);
}

const missing = renderPage("/404");
await write("404.html", applySeo(template, missing.seo).replace(ROOT_DIV, () => `<div id="root">${missing.html}</div>`));

const shell = setMeta(template, "name", "robots", "noindex, nofollow")
  .replace(/\s*<link rel="canonical"[^>]*>/, "")
  .replace(/<title>[^<]*<\/title>/, "<title>Encode Studio</title>");
await write("app-shell.html", shell);

await rm(ssrDir, { recursive: true, force: true });
console.log(`Prerendered ${routes.length} pages, plus 404.html and app-shell.html`);
