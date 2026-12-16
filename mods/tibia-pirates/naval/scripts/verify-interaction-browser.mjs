// Interaction and repair share the same real-input regression suite.
// Use NAVAL_BROWSER (or BROWSER_EXECUTABLE) for an existing Chromium installation.
process.env.NAVAL_BROWSER??=process.env.BROWSER_EXECUTABLE;
await import('./verify-repair-hammer-browser.mjs');
