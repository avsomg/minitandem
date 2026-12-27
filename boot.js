// Starts the interface after the stylesheet. index.html loads only this file (defer), and a deferred script runs only once styles.css has
// arrived, so the stylesheet has the connection to itself and the heading and intro are painted before the scripts download: on a slow phone
// connection 27 scripts beside the stylesheet held the first paint back by about a second (Lighthouse LCP 2.4 s, 18 November 2026).
// The scripts then load in this order and run in it (async=false), as the deferred tags did. The list is ui-files.mjs SCRIPTS (site.test.mjs).
// The page is on the screen before these scripts are: what is pressed or typed until then would be lost (verify-start.mjs shows it in both
// engines). The last button pressed is marked as waiting and pressed again once app.js has run; a search typed so far is handed over.
(() => {
  const files = ['features.js', 'strings-en.js', 'strings-de.js', 'strings-fr.js', 'i18n.js', 'data.js', 'data-reviewed.js', 'data-practical.js', 'regions.js', 'data-geo.js', 'data-towns.js', 'data-summaries.js', 'data-links.js', 'data-traits.js', 'data-holidays.js',
    'planning.js', 'exchange.js', 'storage-migration.js', 'outdoor.js', 'catalogue.js', 'catalogue-i18n.js', 'childcare.js', 'format.js', 'store.js', 'sync.js', 'exports.js', 'category-icons.js', 'views.js', 'childcare-views.js',
    'toast.js', 'map.js', 'app.js'];
  let waiting = null, app = null;
  const early = event => {
    const button = event.target.closest?.('button, a[href="#"]');
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    waiting?.removeAttribute('data-pending');
    waiting = button;
    button.setAttribute('data-pending', '');
  };
  const ready = () => {
    document.removeEventListener('click', early, true);
    waiting?.removeAttribute('data-pending');
    const q = document.getElementById('q');
    if (q?.value) q.dispatchEvent(new Event('input', {bubbles: true}));
    if (waiting?.isConnected) waiting.click();
  };
  document.addEventListener('click', early, true);
  for (const file of files) {
    const script = document.createElement('script');
    script.src = file;
    script.async = false;
    document.head.appendChild(script);
    app = script;
  }
  // The last file is app.js: its load event comes after it has run and attached its own handlers.
  app.addEventListener('load', ready);
})();
