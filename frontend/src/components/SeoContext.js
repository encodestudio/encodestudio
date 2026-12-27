import { createContext } from "react";

// Set only while prerendering, so <Seo> can hand its values to the build script.
export const SeoContext = createContext(null);
