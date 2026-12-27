import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router-dom";
import { AppRoutes } from "./App.jsx";
import { SeoContext } from "./components/SeoContext.js";

// Build-time only: scripts/prerender.mjs calls this once per public route.
// Returns the page's HTML plus the <head> values its <Seo> asked for.
export function render(url) {
  const sink = { seo: null };
  const html = renderToString(
    <StrictMode>
      <SeoContext.Provider value={sink}>
        <StaticRouter location={url}>
          <AppRoutes />
        </StaticRouter>
      </SeoContext.Provider>
    </StrictMode>,
  );
  return { html, seo: sink.seo };
}
