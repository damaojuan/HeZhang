// Resolve the saved appearance before the first paint, even while the app modules load.
document.documentElement.dataset.theme=globalThis.initialLedgerTheme==='dark'?'dark':'light';
