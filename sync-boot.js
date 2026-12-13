// ============================================================
//  sync-boot.js — Supabase cloud sync for Bhakta Mithai
//  Uses the shared ledger_state row (id = 'main').
//  Optimistic locking via ledger_state.version.
//  cloudVersion = null  →  no cloud row yet (safe to INSERT)
//  cloudVersion = 0..N  →  row exists (UPDATE guarded by version)
// ============================================================

(function () {
  'use strict';

  var SUPABASE_URL      = 'https://cfcizvsoxrhhfbdytihe.supabase.co';
  var SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNmY2l6dnNveHJoaGZiZHl0aWhlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA4NjU5MjcsImV4cCI6MjEwNjQ0MTkyN30.ojR3qD9wNoZAV5lnsmoCUrHNmB1ZMybKX500FI6UXKg';

  import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')
    .then(function (mod) { startSync(mod.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)); })
    .catch(function (err) { console.error('[sync] Failed to load Supabase:', err); });

  function startSync(supabase) {
    var panel = document.getElementById('syncPanel');
    if (!panel) { console.warn('[sync] Sync panel not in DOM. Skipping.'); return; }

    var head       = document.getElementById('syncHead');
    var dot        = document.getElementById('syncDot');
    var label      = document.getElementById('syncLabel');
    var chev       = document.getElementById('syncChev');
    var signedOut  = document.getElementById('syncSignedOut');
    var signedIn   = document.getElementById('syncSignedIn');
    var emailInput = document.getElementById('syncEmail');
    var signInBtn  = document.getElementById('syncSignIn');
    var signOutBtn = document.getElementById('syncSignOut');
    var syncNowBtn = document.getElementById('syncNow');
    var userEl     = document.getElementById('syncUser');
    var msgEl      = document.getElementById('syncMsg');
    var msg2El     = document.getElementById('syncMsg2');

    var currentUser    = null;
    var isPushing      = false;
    var lastPushedHash = null;
    var cloudVersion   = null;   // null = no row yet; >=0 = row exists at that version

    function setStatus(s, text) { dot.className = 'dot ' + s; label.textContent = text; }
    function showMsg(el, text, isError) { if (!el) return; el.textContent = text; el.className = isError ? 'err' : ''; }

    head.addEventListener('click', function () {
      panel.classList.toggle('open');
      chev.textContent = panel.classList.contains('open') ? '▴' : '▾';
    });

    signInBtn.addEventListener('click', function () {
      var email = emailInput.value.trim();
      if (!email) { showMsg(msgEl, 'Enter your email', true); return; }
      setStatus('busy', 'Sending link...');
      supabase.auth.signInWithOtp({ email: email }).then(function (res) {
        if (res.error) { setStatus('err', 'Sign-in failed'); showMsg(msgEl, res.error.message, true); }
        else           { setStatus('ok', 'Check your email'); showMsg(msgEl, 'Magic link sent! Check your inbox.'); }
      });
    });

    signOutBtn.addEventListener('click', function () {
      supabase.auth.signOut().then(function () {
        currentUser = null; ready = false; lastPushedHash = null; cloudVersion = null;
        signedIn.hidden = true; signedOut.hidden = false;
        setStatus('', 'Sign in');
      });
    });

    supabase.auth.onAuthStateChange(function (event, session) {
      if (session && session.user) {
        currentUser = session.user;
        userEl.textContent = currentUser.email;
        signedIn.hidden = false; signedOut.hidden = true;
        if (!ready) setTimeout(reconcile, 0);
      } else {
        currentUser = null; ready = false;
        signedIn.hidden = true; signedOut.hidden = false;
        setStatus('', 'Sign in');
      }
    });

    // ---- Helpers ----
    function fetchCloud() {
      return supabase.from('ledger_state').select('*').eq('id', 'main').maybeSingle();
    }

    var ready = false;      // nothing is uploaded until a successful compare
    var busy  = false;
    var BASE_KEY = 'bm-sync-base';

    function stable(v) {
      if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
      if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(function (k) {
        return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
      return JSON.stringify(v);
    }
    function hasRecords(d) {
      return !!d && ['sales','expenses','employees','advances','savings','inventory']
        .some(function (k) { return d[k] && d[k].length; });
    }
    function stateHasData(s) { return !!(s && s.fyData) && Object.values(s.fyData).some(hasRecords); }
    // Fingerprint of the records. Ignores key order, the selected year and empty years.
    function sig(s) {
      var config = Object.assign({}, (s && s.config) || {});
      delete config.currentFY; delete config.fyList;
      var years = {};
      Object.keys((s && s.fyData) || {}).forEach(function (k) { if (hasRecords(s.fyData[k])) years[k] = s.fyData[k]; });
      var t = stable({ config: config, years: years }), h = 5381;
      for (var i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
      return t.length + ':' + h;
    }
    function getBase() { try { return JSON.parse(localStorage.getItem(BASE_KEY)); } catch (e) { return null; } }
    function setBase(h) {
      lastPushedHash = h;
      localStorage.setItem(BASE_KEY, JSON.stringify({ version: cloudVersion, hash: h }));
    }
    function synced(text) {
      ready = true; setStatus('ok', text);
      showMsg(msg2El, 'Last sync: ' + new Date().toLocaleTimeString());
    }
    function fail(err) {
      console.error('[sync]', err);
      setStatus('err', 'Sync error'); showMsg(msg2El, err.message || String(err), true);
    }
    function loadCloud(state) {
      window.LedgerBridge.setState(state);
      setBase(sig(window.LedgerBridge.getState()));
      synced('Loaded from cloud');
    }

    // ---- Compare device and cloud, then load, push or ask ----
    function reconcile() {
      if (!currentUser || busy) return;
      busy = true; ready = false;
      setStatus('busy', 'Checking cloud...');
      fetchCloud().then(function (res) {
        busy = false;
        if (res.error) return fail(res.error);
        var row = res.data;
        cloudVersion = row ? (row.version || 0) : null;
        var local = window.LedgerBridge.getState();
        if (!row) return pushData();
        var mine = sig(local), theirs = sig(row.data), base = getBase();
        if (mine === theirs) { setBase(mine); return synced('Synced'); }
        if (!stateHasData(local)) return loadCloud(row.data);
        if (!base && !stateHasData(row.data)) return pushData();
        if (base && base.hash === mine) return loadCloud(row.data);        // only cloud changed
        if (base && base.version === cloudVersion) return pushData();      // only this device changed
        var when = row.updated_at ? new Date(row.updated_at).toLocaleString() : 'unknown';
        if (window.confirm('This device and the cloud have different data.\nCloud saved: ' + when +
            '\n\nOK = load the cloud copy onto this device\nCancel = more choices')) return loadCloud(row.data);
        if (window.confirm('REPLACE the cloud copy with this device\'s data?\n\nOK = replace\nCancel = change nothing')) return pushData();
        setStatus('err', 'Paused - tap Sync now');
      }).catch(function (e) { busy = false; fail(e); });
    }

    // ---- Push (guarded by version; any clash goes back to reconcile) ----
    function pushData() {
      if (!currentUser || isPushing) return;
      isPushing = true;
      setStatus('busy', 'Syncing...');
      var state = window.LedgerBridge.getState();
      var row = { data: state, version: (cloudVersion || 0) + 1,
                  updated_at: new Date().toISOString(), updated_by: currentUser.id };
      var table = supabase.from('ledger_state');
      var op = cloudVersion === null
        ? table.insert(Object.assign({ id: 'main' }, row)).select()
        : table.update(row).eq('id', 'main').eq('version', cloudVersion).select();
      op.then(function (res) {
        isPushing = false;
        if (res.error && res.error.code !== '23505') return fail(res.error);
        if (!res.error && res.data && res.data.length) {
          cloudVersion = res.data[0].version;
          setBase(sig(state));
          return synced('Synced');
        }
        reconcile();
      }).catch(function (e) { isPushing = false; fail(e); });
    }

    // ---- Sync now ----
    syncNowBtn.addEventListener('click', reconcile);

    // ---- Auto-push poll ----
    setInterval(function () {
      if (!currentUser || !ready || isPushing || busy) return;
      if (sig(window.LedgerBridge.getState()) !== lastPushedHash) pushData();
    }, 3000);
  }
})();
