// The campaign shipyard, hires and draft share the current end-to-end Pirates flow.
process.env.NAVAL_BROWSER??=process.env.BROWSER_EXECUTABLE;
await import('./verify-polish-browser.mjs');
