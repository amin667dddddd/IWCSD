(() => {
  'use strict';
  if (window.__IWCSD_200_INSTALLED__) return;
  window.__IWCSD_200_INSTALLED__ = true;

  const STATE_KEY = 'iwcsdArmed';
  const CLICKED_PREFIX = 'iwcsdClicked:';
  let armed = false;
  let observer = null;
  let fallbackTimer = null;
  let scanQueued = false;
  let currentUrl = location.href;
  let retryJobId = null;
  let clickPending = false;

  const normalize = value => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();

  function eligiblePage() {
    return location.hostname === 'www.nexusmods.com' &&
      /^\/[^/]+\/mods\/\d+/i.test(location.pathname);
  }

  function currentKey() {
    return CLICKED_PREFIX + location.pathname + location.search + location.hash;
  }

  function visible(el) {
    if (!(el instanceof HTMLElement)) return false;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' &&
      s.opacity !== '0' && r.width > 0 && r.height > 0;
  }

  function disabled(el) {
    return el.matches(':disabled') || el.hasAttribute('disabled') ||
      el.getAttribute('aria-disabled') === 'true';
  }

  function labelOf(el) {
    return normalize([
      el.innerText, el.textContent, el.getAttribute('aria-label'), el.getAttribute('title')
    ].filter(Boolean).join(' '));
  }

  function findControl() {
    const candidates = document.querySelectorAll(
      'button, a, [role="button"], input[type="button"], input[type="submit"]'
    );
    for (const el of candidates) {
      if (!visible(el) || disabled(el)) continue;
      const label = labelOf(el);
      if (!/\bslow download\b/.test(label)) continue;
      if (/\bpremium\b|\bdownload with manager\b|\bmanual download\b/.test(label)) continue;
      return el;
    }
    return null;
  }

  function stopWatching() {
    if (observer) observer.disconnect();
    observer = null;
    if (fallbackTimer !== null) clearInterval(fallbackTimer);
    fallbackTimer = null;
  }

  function scanNow() {
    scanQueued = false;
    if (!armed || !eligiblePage()) return;

    const key = currentKey();
    if (sessionStorage.getItem(key) === '1') {
      stopWatching();
      return;
    }

    const button = findControl();
    if (!button || clickPending) return;

    // Register the job with the service worker BEFORE clicking. This closes the
    // race where Chrome emits downloads.onCreated before the click telemetry arrives.
    clickPending = true;
    const pendingRetryId = retryJobId;
    chrome.runtime.sendMessage({
      type: 'IWCSD_PREPARE_CLICK',
      url: location.href,
      retryJobId: pendingRetryId
    }).then(response => {
      if (!response?.ok || !response.jobId) throw new Error('Could not register download job');
      sessionStorage.setItem(key, '1');
      stopWatching();
      button.click();
      chrome.runtime.sendMessage({
        type: 'IWCSD_CLICKED',
        url: location.href,
        label: 'Slow Download',
        jobId: response.jobId
      }).catch(() => {});
      retryJobId = null;
      console.info('[IWCSD 2.0.0] Slow Download clicked:', location.href);
    }).catch(error => {
      console.warn('[IWCSD] Could not prepare download tracking:', error);
      clickPending = false;
    });
  }

  function queueScan() {
    if (scanQueued) return;
    scanQueued = true;
    queueMicrotask(scanNow);
  }

  function startForCurrentPage() {
    stopWatching();
    if (!armed || !eligiblePage()) return;
    scanNow();
    if (sessionStorage.getItem(currentKey()) === '1') return;
    observer = new MutationObserver(queueScan);
    observer.observe(document.documentElement, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ['class', 'style', 'disabled', 'aria-disabled', 'aria-label']
    });
    fallbackTimer = setInterval(scanNow, 500);
  }

  function onNavigation() {
    if (location.href === currentUrl) return;
    currentUrl = location.href;
    startForCurrentPage();
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'IWCSD_RETRY_CLICK') {
      if (!armed || !eligiblePage()) {
        sendResponse({ok: false, reason: 'page_not_ready'});
        return;
      }
      retryJobId = message.jobId || null;
      clickPending = false;
      sessionStorage.removeItem(currentKey());
      startForCurrentPage();
      sendResponse({ok: true});
    }
    return true;
  });

  for (const method of ['pushState', 'replaceState']) {
    const original = history[method];
    history[method] = function (...args) {
      const result = original.apply(this, args);
      queueMicrotask(onNavigation);
      return result;
    };
  }
  window.addEventListener('popstate', onNavigation);
  window.addEventListener('hashchange', onNavigation);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[STATE_KEY]) return;
    armed = changes[STATE_KEY].newValue === true;
    if (armed) startForCurrentPage();
    else stopWatching();
  });

  chrome.storage.local.get(STATE_KEY).then(result => {
    armed = result[STATE_KEY] === true;
    if (armed) startForCurrentPage();
  }).catch(error => console.warn('[IWCSD] Could not load state:', error));
})();