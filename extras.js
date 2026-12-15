// extras.js — modules missing from the live app. Data lives in appConfig.extras,
// so it is saved, synced and JSON-exported along with everything else.
(function () {
  var MODS = {
    udharo:   { ico:'📒', title:'Udharo', sub:'Customer credit', who:'Customer', types:['Credit given','Payment received'] },
    supplier: { ico:'🏭', title:'Suppliers', sub:'What you owe', who:'Supplier', types:['Purchase','Payment made'] },
    cash:     { ico:'💵', title:'Cash Book', sub:'Daily cash', who:'Details', types:['Cash in','Cash out'] },
    items:    { ico:'🍬', title:'Item Sales', sub:'By item', who:'Item', qty:true },
    attend:   { ico:'🗓', title:'Attendance', sub:'Staff register' },
    assets:   { ico:'🏗', title:'Assets', sub:'Equipment bought', who:'Asset' },
    goals:    { ico:'🎯', title:'Goals', sub:'Upgrade targets', who:'Goal', goal:true },
    memo:     { ico:'📝', title:'Memo', sub:'Notes' }
  };
  var NOTES = [1000,500,100,50,20,10,5,2,1];
  var baseRender = window.render;

  function store() { return appConfig.extras || (appConfig.extras = {}); }
  function list(k) { return store()[k] || (store()[k] = []); }
  function commit() { saveAppConfig(); render(); }
  function val(id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; }
  function money(n) { return 'Rs ' + Math.round(n * 100) / 100; }
  function input(id, label, type, extra) {
    return '<label style="display:block;margin:6px 0">' + label + '<input id="' + id + '" type="' + (type || 'text') + '" ' + (extra || '') + ' style="width:100%;padding:9px;box-sizing:border-box"></label>';
  }
  function select(id, opts) {
    return '<select id="' + id + '" style="width:100%;padding:9px;margin:6px 0">' + opts.map(function (o) { return '<option>' + esc(o) + '</option>'; }).join('') + '</select>';
  }
  function card(title, body) { return '<div class="sec-hd">' + title + '</div><div style="padding:0 12px">' + body + '</div>'; }
  function button(label, call) { return '<button class="btn btn-primary" style="margin:6px 0" onclick="' + call + '">' + label + '</button>'; }
  function dateInput() { return input('x-date', 'Date (BS)', 'text', 'readonly placeholder="Tap to pick" onclick="showBSPicker(\'x-date\')"'); }

  function page(k) {
    var m = MODS[k];
    if (k === 'memo') return card('📝 Memo', '<textarea id="x-memo" rows="14" style="width:100%" onchange="Extras.memo(this.value)">' + esc(store().memo || '') + '</textarea>');
    if (k === 'attend') return attendance();
    var rows = list(k), totals = {}, html = '';
    var form = m.goal
      ? input('x-who', m.who) + input('x-amt', 'Target (Rs)', 'number') + input('x-saved', 'Saved so far (Rs)', 'number')
      : dateInput() + input('x-who', m.who) + (m.types ? select('x-type', m.types) : '') +
        (m.qty ? input('x-qty', 'Quantity (kg / pcs)', 'number') : '') + input('x-amt', m.qty ? 'Rate (Rs)' : 'Amount (Rs)', 'number');
    html += card(m.ico + ' Add — ' + m.title, form + button('Save', "Extras.add('" + k + "')"));
    rows.forEach(function (r) {
      var key = k === 'cash' ? 'Cash in hand' : r.who;
      if (k === 'udharo' || k === 'supplier' || k === 'cash' || k === 'items')
        totals[key] = (totals[key] || 0) + (m.types && r.type === m.types[1] ? -1 : 1) * r.amt * (m.qty ? r.qty : 1);
    });
    var names = Object.keys(totals);
    if (names.length) html += card('Totals', names.map(function (n) { return '<p>' + esc(n) + ': <b>' + money(totals[n]) + '</b></p>'; }).join(''));
    if (k === 'cash') html += card('Note counter', NOTES.map(function (n) {
      return input('x-n' + n, 'Rs ' + n + ' ×', 'number', 'min="0" oninput="Extras.count()"');
    }).join('') + '<p><b id="x-count">Rs 0</b></p>');
    html += card('Records (' + rows.length + ')', rows.map(function (r, i) {
      var detail = m.goal ? money(r.saved) + ' of ' + money(r.amt) + ' (' + Math.min(100, Math.round(r.saved / r.amt * 100)) + '%)'
        : (m.qty ? r.qty + ' × ' + money(r.amt) : money(r.amt)) + (r.type ? ' · ' + esc(r.type) : '') + ' · ' + esc(r.date);
      return '<p><b>' + esc(r.who) + '</b><br>' + detail + ' <button onclick="Extras.del(\'' + k + '\',' + i + ')">✕</button></p>';
    }).reverse().join('') || '<p>Nothing yet.</p>');
    return html;
  }

  function attendance() {
    var staff = ((currentData && currentData.employees) || []).map(function (e) { return e.name; });
    if (!staff.length) return card('🗓 Attendance', '<p>Add employees under Staff first.</p>');
    var month = {};
    list('attend').forEach(function (r) {
      var key = r.who + ' — ' + r.date.slice(0, 7);
      var c = month[key] || (month[key] = { Present: 0, Absent: 0, 'Half day': 0, Leave: 0 });
      c[r.type]++;
    });
    return card('🗓 Mark attendance', dateInput() + select('x-who', staff) + select('x-type', ['Present', 'Absent', 'Half day', 'Leave']) + button('Save', 'Extras.mark()')) +
      card('Monthly count', Object.keys(month).sort().reverse().map(function (key) {
        var c = month[key];
        return '<p><b>' + esc(key) + '</b><br>' + Object.keys(c).map(function (t) { return t + ' ' + c[t]; }).join(' · ') + '</p>';
      }).join('') || '<p>Nothing yet.</p>');
  }

  window.Extras = {
    add: function (k) {
      var m = MODS[k], r = { who: val('x-who'), amt: Number(val('x-amt')), date: val('x-date'), type: val('x-type'), qty: Number(val('x-qty')), saved: Number(val('x-saved')) };
      if (!r.who || !(r.amt > 0) || (!m.goal && !r.date) || (m.qty && !(r.qty > 0))) return showToast('Fill in all fields');
      list(k).push(r); commit();
    },
    del: function (k, i) { if (confirm('Delete this record?')) { list(k).splice(i, 1); commit(); } },
    mark: function () {
      var r = { date: val('x-date'), who: val('x-who'), type: val('x-type') };
      if (!r.date) return showToast('Pick a date');
      store().attend = list('attend').filter(function (a) { return a.date !== r.date || a.who !== r.who; });
      store().attend.push(r); commit(); showToast('Saved');
    },
    memo: function (text) { store().memo = text; saveAppConfig(); },
    count: function () {
      document.getElementById('x-count').textContent = money(NOTES.reduce(function (s, n) { return s + n * Number(val('x-n' + n)); }, 0));
    }
  };

  window.render = function () {
    var el = document.getElementById('main-scroll');
    if (currentPage.indexOf('x:') === 0) {
      destroyCharts();
      el.innerHTML = '<div class="page-enter">' + page(currentPage.slice(2)) + '</div>';
      return;
    }
    baseRender();
    if (currentPage === 'more') el.firstElementChild.insertAdjacentHTML('afterbegin',
      '<div class="sec-hd">Daily Books</div><div class="more-grid">' + Object.keys(MODS).map(function (k) {
        var m = MODS[k];
        return '<div class="more-card" onclick="goTo(\'x:' + k + '\')"><span class="mc-ico">' + m.ico + '</span><div class="mc-lbl">' + m.title + '</div><div class="mc-sub">' + m.sub + '</div></div>';
      }).join('') + '</div>');
  };
})();
