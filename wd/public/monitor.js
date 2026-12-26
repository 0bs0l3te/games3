// Injected into imported HTML pages by the service worker. Forwards console output and errors to the inspector.
(function () {
  if (window.__inspectorMonitor) return;
  window.__inspectorMonitor = true;

  const send = (level, text) => {
    try {
      parent.postMessage({ __inspector: true, level, text: String(text) }, '*');
    } catch (e) {}
  };

  const fmt = (v) => {
    if (v instanceof Error) return v.stack || String(v);
    if (v && typeof v === 'object') {
      try { return JSON.stringify(v); } catch (e) { return String(v); }
    }
    return String(v);
  };

  ['log', 'info', 'warn', 'error', 'debug'].forEach((m) => {
    const orig = console[m];
    console[m] = function (...args) {
      send(m, args.map(fmt).join(' '));
      return orig.apply(this, args);
    };
  });

  // Capture phase so resource load failures (img, script, link) are included.
  addEventListener('error', (e) => {
    const t = e.target;
    if (t && t !== window && t.nodeType === 1) {
      send('error', 'Resource failed to load: ' + (t.src || t.href || t.tagName));
    } else {
      send('error', `${e.message} (${e.filename || '?'}:${e.lineno || 0})`);
    }
  }, true);

  addEventListener('unhandledrejection', (e) => {
    send('error', 'Unhandled promise rejection: ' + fmt(e.reason));
  });
})();
