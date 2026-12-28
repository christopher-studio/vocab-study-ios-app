/*
 * native-shell.js — app-side shell for the VOCAB + Focus Study Capacitor app.
 *
 * This file is NOT part of the website. It lives only inside the app
 * package: tools/inject-native-shell.cjs copies it into the bundled
 * www/ snapshot and loads it from <head> of every bundled page, before
 * any page script runs. The live website never references it.
 *
 * Everything here is gated on the Capacitor native bridge being present
 * and reporting a native platform, so the file is completely inert when
 * served to a regular browser.
 *
 * It does three jobs (see LEARNING-2026-12-26.md §2-1 / §6-3(a) / §6-4):
 *
 *  1. Service Worker kill switch. `capacitor://` cannot register a
 *     Service Worker (WebKit requires http/https), but the bundled site
 *     pages still try — and a registration left over from another build
 *     could serve stale content. On native we unregister everything,
 *     drop SW caches, and replace `register` with a no-op that resolves
 *     to a harmless stub so site code (which always .catch()es or
 *     try/catches) proceeds exactly as if registration succeeded.
 *
 *  2. Media fallback (JS-side, the chosen design — no native scheme
 *     handler patching). FULL-layer media (photos, posters, models) is
 *     deliberately NOT in the app bundle. When an <img>/<video>/<audio>/
 *     <source> that points at the app origin fails to load, its src is
 *     rewritten once to the same path on the live origin, where the
 *     file exists. Remote URLs (TMDB, fonts, …) are left untouched —
 *     they were never bundle content. Range requests against the live
 *     server behave normally, unlike the bundled-file handler.
 *
 *  3. State backup/restore via @capacitor/preferences. Important site
 *     state lives in localStorage (learning progress, language choice,
 *     watched/star/note marks). WKWebView can lose JS-side state when
 *     the WebContent process is terminated under memory pressure, and
 *     localStorage itself is not guaranteed across storage eviction.
 *     We mirror all localStorage entries into Preferences whenever the
 *     app goes to background (and periodically), and on launch we
 *     restore any keys that are missing locally. Restore is async, so
 *     on the very first page after an eviction a script may read a key
 *     before the restore lands; from the next navigation on, the state
 *     is back. Mirroring is skipped if the payload grows past ~1.5 MB
 *     (Preferences is a small-store API; this app's state is a few KB).
 *
 * Plus minimal native chrome wiring: the splash screen is hidden once
 * the first page has loaded (config sets launchAutoHide: false so this
 * file controls the timing), and the status bar uses light content to
 * match the app's dark surfaces.
 */
(function () {
  'use strict';

  var LIVE_ORIGIN = 'https://christopher-studio.github.io';
  var MIRROR_KEY = 'vocabstudy.ls.mirror.v1';
  var MIRROR_MAX_BYTES = 1500000;

  var cap = window.Capacitor;
  var isNative = !!(
    cap &&
    typeof cap.isNativePlatform === 'function' &&
    cap.isNativePlatform()
  );
  if (!isNative) return;

  var plugins = cap.Plugins || {};

  /* ------------------------------------------------------------------ */
  /* 1. Service Worker kill switch                                       */
  /* ------------------------------------------------------------------ */

  function disableServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    var container = navigator.serviceWorker;

    // Clean up anything a previous build may have registered, and any
    // caches the site SW populated — inside the app they can only serve
    // stale copies of pages that are also in the bundle.
    try {
      if (typeof container.getRegistrations === 'function') {
        container.getRegistrations().then(function (regs) {
          regs.forEach(function (r) {
            try { r.unregister(); } catch (e) {}
          });
        }).catch(function () {});
      }
    } catch (e) {}
    try {
      if (window.caches && typeof caches.keys === 'function') {
        caches.keys().then(function (keys) {
          keys.forEach(function (k) {
            try { caches.delete(k); } catch (e) {}
          });
        }).catch(function () {});
      }
    } catch (e) {}

    // Block future registrations. The stub registration quacks just
    // enough (addEventListener / update / unregister) that site code
    // paths which touch the resolved value do not throw.
    var stubRegistration = {
      scope: window.location.origin + '/',
      installing: null,
      waiting: null,
      active: null,
      addEventListener: function () {},
      removeEventListener: function () {},
      update: function () { return Promise.resolve(); },
      unregister: function () { return Promise.resolve(true); }
    };
    var blocked = {
      register: function () { return Promise.resolve(stubRegistration); },
      getRegistration: function () { return Promise.resolve(undefined); },
      getRegistrations: function () { return Promise.resolve([]); },
      ready: Promise.resolve(stubRegistration),
      addEventListener: function () {},
      removeEventListener: function () {}
    };
    try {
      Object.defineProperty(navigator, 'serviceWorker', {
        value: blocked,
        configurable: true,
        writable: false
      });
    } catch (e) {
      // Fall back to patching the methods on the real container.
      try { container.register = blocked.register; } catch (e2) {}
      try { container.getRegistrations = blocked.getRegistrations; } catch (e3) {}
    }
  }

  /* ------------------------------------------------------------------ */
  /* 2. Media fallback: bundled-missing media -> live origin             */
  /* ------------------------------------------------------------------ */

  // Returns the live-origin URL for a src that belongs to the app
  // origin, or null when the src is not bundle content (external host,
  // data:/blob:, unparseable).
  function toLiveUrl(src) {
    if (!src || typeof src !== 'string') return null;
    if (src.indexOf('data:') === 0 || src.indexOf('blob:') === 0) return null;
    var u;
    try {
      u = new URL(src, window.location.href);
    } catch (e) {
      return null;
    }
    var sameOrigin = u.origin === window.location.origin;
    var appScheme =
      u.protocol === 'capacitor:' || u.protocol === 'file:';
    if (!sameOrigin && !appScheme) return null;
    if (u.pathname === '/' || u.pathname === '') return null;
    return LIVE_ORIGIN + u.pathname + u.search;
  }

  function retryWithLive(el) {
    try {
      if (el.dataset && el.dataset.nsFallback === 'live') return;
      var src = el.currentSrc || el.getAttribute('src') || el.src || '';
      var live = toLiveUrl(src);
      if (!live || live === src) return;
      if (el.dataset) el.dataset.nsFallback = 'live';
      el.src = live;
      // A <source> only takes effect when its media parent reloads.
      var parent = el.parentElement;
      if (
        el.tagName === 'SOURCE' &&
        parent &&
        (parent.tagName === 'VIDEO' || parent.tagName === 'AUDIO') &&
        typeof parent.load === 'function'
      ) {
        try { parent.load(); } catch (e) {}
      }
    } catch (e) {}
  }

  function installMediaFallback() {
    // Resource error events do not bubble, but they do capture — one
    // capture-phase listener on window sees every media failure,
    // including elements the rooms create dynamically later.
    window.addEventListener(
      'error',
      function (ev) {
        var el = ev && ev.target;
        if (!el || el === window || !el.tagName) return;
        var tag = el.tagName;
        if (
          tag === 'IMG' ||
          tag === 'VIDEO' ||
          tag === 'AUDIO' ||
          tag === 'SOURCE'
        ) {
          retryWithLive(el);
        }
      },
      true
    );

    // Belt and braces: images that already failed before listeners were
    // useful (e.g. instantly-cached failures) show up as complete with
    // zero natural size. Sweep once the DOM is ready, and keep an eye
    // on later DOM insertions.
    function sweep(root) {
      try {
        var imgs = (root || document).querySelectorAll('img');
        for (var i = 0; i < imgs.length; i++) {
          var im = imgs[i];
          if (im.complete && im.naturalWidth === 0 && im.currentSrc) {
            retryWithLive(im);
          }
        }
      } catch (e) {}
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        sweep(document);
      });
    } else {
      sweep(document);
    }
    try {
      var mo = new MutationObserver(function (mutations) {
        for (var i = 0; i < mutations.length; i++) {
          var added = mutations[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            var n = added[j];
            if (n && n.nodeType === 1) {
              if (n.tagName === 'IMG') retrySoon(n);
              else if (n.querySelectorAll) sweep(n);
            }
          }
        }
      });
      function retrySoon(img) {
        // Newly inserted images get their chance via the error listener;
        // the sweep path only matters if the failure already happened.
        if (img.complete && img.naturalWidth === 0 && img.currentSrc) {
          retryWithLive(img);
        }
      }
      document.addEventListener('DOMContentLoaded', function () {
        try {
          mo.observe(document.documentElement, {
            childList: true,
            subtree: true
          });
        } catch (e) {}
      });
    } catch (e) {}
  }

  /* ------------------------------------------------------------------ */
  /* 3. State backup / restore via @capacitor/preferences                */
  /* ------------------------------------------------------------------ */

  function installStateMirror() {
    var prefs = plugins.Preferences;
    if (!prefs || typeof prefs.get !== 'function') return;

    // Restore: fill in any localStorage keys that exist in the mirror
    // but are missing locally (e.g. after WebView storage eviction).
    try {
      prefs
        .get({ key: MIRROR_KEY })
        .then(function (res) {
          if (!res || !res.value) return;
          var data;
          try {
            data = JSON.parse(res.value);
          } catch (e) {
            return;
          }
          if (!data || typeof data !== 'object') return;
          Object.keys(data).forEach(function (k) {
            try {
              if (window.localStorage.getItem(k) === null) {
                window.localStorage.setItem(k, data[k]);
              }
            } catch (e) {}
          });
        })
        .catch(function () {});
    } catch (e) {}

    var saveTimer = null;
    function saveNow() {
      try {
        var dump = {};
        for (var i = 0; i < window.localStorage.length; i++) {
          var k = window.localStorage.key(i);
          if (k) dump[k] = window.localStorage.getItem(k);
        }
        var payload = JSON.stringify(dump);
        if (payload.length > MIRROR_MAX_BYTES) return;
        prefs.set({ key: MIRROR_KEY, value: payload }).catch(function () {});
      } catch (e) {}
    }
    function saveSoon() {
      if (saveTimer) return;
      saveTimer = setTimeout(function () {
        saveTimer = null;
        saveNow();
      }, 1000);
    }

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') saveNow();
    });
    window.addEventListener('pagehide', saveNow);
    // Periodic mirror while the page is alive (cheap; state is small).
    setInterval(saveSoon, 15000);

    var app = plugins.App;
    if (app && typeof app.addListener === 'function') {
      try {
        app.addListener('appStateChange', function (state) {
          if (state && state.isActive === false) saveNow();
        });
        app.addListener('pause', saveNow);
      } catch (e) {}
    }
  }

  /* ------------------------------------------------------------------ */
  /* Native chrome: splash + status bar                                  */
  /* ------------------------------------------------------------------ */

  function installChromeWiring() {
    window.addEventListener('load', function () {
      try {
        if (plugins.SplashScreen && plugins.SplashScreen.hide) {
          plugins.SplashScreen.hide();
        }
      } catch (e) {}
      try {
        if (plugins.StatusBar && plugins.StatusBar.setStyle) {
          // 'LIGHT' = dark text/icons, for this app's light surfaces
          // (theme colour #EEF3F2).
          plugins.StatusBar.setStyle({ style: 'LIGHT' });
        }
      } catch (e) {}
    });
  }

  /* ------------------------------------------------------------------ */

  disableServiceWorker();
  installMediaFallback();
  installStateMirror();
  installChromeWiring();

  // Exposed for the node-side smoke test only; harmless in production.
  window.__vocabStudyNativeShell = {
    version: 1,
    liveOrigin: LIVE_ORIGIN,
    toLiveUrl: toLiveUrl
  };
})();
