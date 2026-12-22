/*
 * Bridge: lets the dashboard run outside Google (Netlify / installed app).
 * It replaces google.script.run with HTTPS calls to your Apps Script doPost (same login, same permissions).
 */
(function () {
  var KEY = 'km_api_url';
  var cfg = window.KM_CONFIG || {};
  var qs = new URLSearchParams(location.search);
  var valid = function (u) { return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(u || '').trim()); };
  if (valid(qs.get('api'))) try { localStorage.setItem(KEY, qs.get('api').trim()); } catch (e) { }
  if (qs.get('setup') === '1') try { localStorage.removeItem(KEY); } catch (e) { }
  var stored = ''; try { stored = localStorage.getItem(KEY) || ''; } catch (e) { }
  var url = valid(cfg.apiUrl) ? cfg.apiUrl.trim() : (valid(stored) ? stored : '');
  var resolveReady, ready = new Promise(function (r) { resolveReady = r; });
  if (url) resolveReady(url);
  // the notification worker (sw.js) needs the link too: it cannot read localStorage
  ready.then(function (u) { try { if (window.caches) caches.open('km-cfg').then(function (c) { c.put('api-url', new Response(u)); }); } catch (e) { } });

  function post(fn, args) {
    return ready.then(function (u) {
      var ctl = window.AbortController ? new AbortController() : null, tm = ctl && setTimeout(function () { ctl.abort(); }, 75000); // very weak network: stop waiting
      return fetch(u, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ fn: fn, args: args }), signal: ctl ? ctl.signal : undefined }).then(function (r) { return r.ok ? r.text().then(function (t) { clearTimeout(tm); return { ok: true, t: t }; }) : r; });
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.t;
    }).then(function (t) {
      var j; try { j = JSON.parse(t); } catch (e) { throw new Error(navigator.onLine ? 'BAD_SERVER' : 'OFFLINE'); }
      if (j.err) throw new Error(j.err);
      return j.res;
    }, function (e) { throw new Error(navigator.onLine ? (e.message === 'Failed to fetch' || e.name === 'AbortError' || e.name === 'TypeError' ? 'NO_SERVER' : e.message) : 'OFFLINE'); });
  }
  function runner(ok, fail) {
    return new Proxy({}, {
      get: function (_, name) {
        if (name === 'withSuccessHandler') return function (h) { return runner(h, fail); };
        if (name === 'withFailureHandler') return function (h) { return runner(ok, h); };
        return function () {
          var args = Array.prototype.slice.call(arguments);
          post(name, args).then(function (res) { ok && ok(res); }, function (err) { if (fail) fail(err); else console.error(err); });
        };
      }
    });
  }
  window.google = {
    script: {
      get run() { return runner(); },
      url: { getLocation: function (cb) { var p = {}; qs.forEach(function (v, k) { p[k] = v; }); cb({ parameter: p, hash: location.hash.slice(1) }); } }
    }
  };

  // ---------- first-launch setup screen (only if no link is configured)
  function setup() {
    var fr = (navigator.language || 'fr').slice(0, 2) !== 'en';
    var d = document.createElement('div');
    d.id = 'km_setup';
    d.style.cssText = 'position:fixed;inset:0;background:#111827;color:#fff;z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;font-family:system-ui,Arial,sans-serif';
    d.innerHTML = '<div style="background:#fff;color:#111827;border-radius:14px;padding:22px;max-width:460px;width:100%">' +
      '<img src="icons/icon-192.png" width="56" height="56" style="border-radius:12px"><h2 style="margin:10px 0 4px">' + (cfg.appName || 'Store') + '</h2>' +
      '<p style="color:#6b7280;margin:0 0 12px">' + (fr ? 'Collez le lien de votre application (Apps Script → Déployer → Gérer les déploiements, le lien qui finit par <b>/exec</b>).' : 'Paste your app link (Apps Script → Deploy → Manage deployments, the link ending with <b>/exec</b>).') + '</p>' +
      '<input id="km_url" placeholder="https://script.google.com/macros/s/…/exec" style="width:100%;padding:12px;border:1px solid #d1d5db;border-radius:8px;font-size:15px;box-sizing:border-box">' +
      '<div id="km_err" style="color:#b91c1c;font-size:13px;margin-top:6px"></div>' +
      '<button id="km_go" style="margin-top:12px;width:100%;padding:12px;border:0;border-radius:8px;background:#b45309;color:#fff;font-size:16px;font-weight:700">' + (fr ? 'Connecter' : 'Connect') + '</button></div>';
    document.body.appendChild(d);
    document.getElementById('km_go').onclick = function () {
      var u = document.getElementById('km_url').value.trim().replace(/\/u\/\d+\//, '/');
      var err = document.getElementById('km_err');
      if (/\/dev$/.test(u)) { err.textContent = fr ? 'Ce lien /dev ne marche que pour vous. Utilisez le lien /exec.' : 'This /dev link only works for you. Use the /exec link.'; return; }
      if (!valid(u)) { err.textContent = fr ? 'Lien invalide : il doit commencer par https://script.google.com/macros/s/ et finir par /exec' : 'Invalid link: it must start with https://script.google.com/macros/s/ and end with /exec'; return; }
      err.textContent = fr ? 'Connexion…' : 'Connecting…';
      fetch(u, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ fn: 'publicInfo', args: [] }) })
        .then(function (r) { return r.text(); }).then(function (t) {
          var j = JSON.parse(t); if (j.err) throw new Error(j.err);
          try { localStorage.setItem(KEY, u); } catch (e) { }
          d.remove(); resolveReady(u);
        }).catch(function (e) {
          err.innerHTML = (fr ? 'Impossible de joindre le serveur. Vérifiez : <br>• Code.gs à jour (avec doPost) <br>• Nouveau déploiement « Tout le monde » <br>• le lien /exec' : 'Cannot reach the server. Check:<br>• Code.gs updated (with doPost)<br>• deployment access "Anyone"<br>• the /exec link') + '<br><small>' + e.message + '</small>';
        });
    };
  }
  if (!url) document.addEventListener('DOMContentLoaded', setup);
  window.KM_resetServer = function () { try { localStorage.removeItem(KEY); } catch (e) { } location.reload(); };

  // ---------- offline banner
  function net() { var b = document.getElementById('km_off'); if (navigator.onLine) { if (b) b.remove(); return; } if (b) return; b = document.createElement('div'); b.id = 'km_off'; b.style.cssText = 'position:fixed;bottom:0;left:0;right:0;background:#b91c1c;color:#fff;text-align:center;padding:8px;z-index:9998;font:600 14px system-ui'; b.textContent = (navigator.language || 'fr').slice(0, 2) === 'en' ? 'No internet connection' : 'Pas de connexion internet'; document.body.appendChild(b); }
  window.addEventListener('online', net); window.addEventListener('offline', net); document.addEventListener('DOMContentLoaded', net);

  // ---------- install button (Android / PC: Chrome, Edge) + iPhone hint
  var deferred = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; showInstall(); });
  function standalone() { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone; }
  function showInstall() {
    if (standalone() || document.getElementById('km_inst')) return;
    var fr = (navigator.language || 'fr').slice(0, 2) !== 'en';
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (!deferred && !ios) return;
    var b = document.createElement('button');
    b.id = 'km_inst';
    b.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:9997;background:#b45309;color:#fff;border:0;border-radius:999px;padding:12px 16px;font:700 14px system-ui;box-shadow:0 4px 14px rgba(0,0,0,.25)';
    b.textContent = '⬇ ' + (fr ? 'Installer l\'application' : 'Install the app');
    b.onclick = function () {
      if (deferred) { deferred.prompt(); deferred.userChoice.then(function () { deferred = null; b.remove(); }); }
      else alert(fr ? 'Sur iPhone : touchez le bouton Partager (carré avec flèche) puis « Sur l\'écran d\'accueil ».' : 'On iPhone: tap the Share button (square with arrow), then "Add to Home Screen".');
    };
    var x = document.createElement('span'); x.textContent = '  ✕'; x.style.opacity = '.7'; x.onclick = function (e) { e.stopPropagation(); b.remove(); try { localStorage.setItem('km_noinst', '1'); } catch (er) { } }; b.appendChild(x);
    try { if (localStorage.getItem('km_noinst')) return; } catch (e) { }
    document.body.appendChild(b);
  }
  document.addEventListener('DOMContentLoaded', function () { setTimeout(showInstall, 1500); });
  window.addEventListener('appinstalled', function () { var b = document.getElementById('km_inst'); if (b) b.remove(); });

  if ('serviceWorker' in navigator) window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () { }); });
})();
