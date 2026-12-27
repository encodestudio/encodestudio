import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { captureAttribution } from './lib/attribution.js'

captureAttribution()

const root = document.getElementById('root')
const app = (
  <StrictMode>
    <App />
  </StrictMode>
)

// Public pages arrive prerendered (scripts/prerender.mjs) and are hydrated. The
// app shell, the 404 page and the dev server have no matching markup, so they
// render from scratch.
const path = window.location.pathname.replace(/\/+$/, '') || '/'
if (root.dataset.prerendered === path) hydrateRoot(root, app)
else createRoot(root).render(app)
