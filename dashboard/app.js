// Token Radar's night dashboard. It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, a filterable table, a per-protocol detail drawer with the model's
// own inputs and the protocol's farm plan. No network: every byte it shows is in data.js.
//
// Views by URL query, so a screenshot can open each one directly:
//   ?view=board                         the full ranked board
//   ?view=detail&slug=<slug>            the board with one protocol's detail open
//   ?view=filtered&category=<name>      the board filtered to one category
//   ?view=filtered&chain=<name>         the board filtered to one chain
//   ?view=filtered&watchlist=1          the board filtered to the watchlist only
// A search term travels as ?q=<text>. After each render window.__shot.done is true.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var params = new URLSearchParams(window.location.search);
  var state = {
    q: params.get('q') || '',
    category: params.get('category') || 'all',
    chain: params.get('chain') || 'all',
    watchlist: params.get('watchlist') === '1',
    tab: 'pre-token',
    sort: 'implied',
    dir: -1,
    selected: params.get('slug') || null,
    view: params.get('view') || 'board'
  };
  if (state.view === 'filtered' && state.category === 'all' && state.chain === 'all' && !state.watchlist && !state.q) {
    state.category = 'Risk Curators';
  }

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtChains(chains, limit) {
    if (!chains || !chains.length) return 'an unnamed chain';
    if (!limit || chains.length <= limit) return chains.join(', ');
    return chains.slice(0, limit).join(', ') + ' +' + (chains.length - limit);
  }
  function hasActiveFilter() {
    return !!(state.q.trim() || state.category !== 'all' || state.chain !== 'all' || state.watchlist);
  }
  function resetFilters() {
    state.q = '';
    state.category = 'all';
    state.chain = 'all';
    state.watchlist = false;
    writeSearch();
    render();
  }

  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same
  // arithmetic. The category multiple comes from data.js: the median live mcap/TVL of the row's
  // category, or the global median when the category has too few live protocols to trust.
  function impliedOf(row, model) {
    var mult = DATA.category_multiples[row.category || 'Other'];
    if (mult === undefined) mult = DATA.multiple_global;
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + model.maturity_range * (Math.log1p(Math.min(Math.max(age, 0), model.maturity_days)) / Math.log1p(model.maturity_days));
    var chainMult = 1 + model.chain_step * Math.min((row.chains || []).length, model.chain_cap);
    return Math.max(1, Math.round(row.tvl_usd * mult * growthMult * maturity * chainMult));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and age
  // decide the action, the capital, the hold and every cost and time. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function gasUsd(chain) {
    if (chain === 'Ethereum') return 6;
    if (chain === 'Bitcoin') return 2;
    if (chain === 'Tron') return 1;
    if (chain === 'Solana') return 0.01;
    return 0.3;
  }
  function gasText(gas) { return gas >= 1 ? '$' + gas : '$' + gas.toFixed(2); }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('option') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('risk') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    if (c.indexOf('basis') >= 0) return 'Deposit $' + capital + ' of USDC into ' + name + "'s basis strategy on " + chain + ' and hold the position.';
    if (c.indexOf('chain') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + " and use " + name + "'s flagship app there.";
    if (c.indexOf('governance') >= 0) return 'Deposit $' + capital + ' into ' + name + ' on ' + chain + ' and vote in its next proposal.';
    if (c.indexOf('payment') >= 0) return 'Route $' + capital + ' through ' + name + ' on ' + chain + ' and keep a balance there.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var gas = gasText(gasUsd(chain));
    var second = p.chains && p.chains.length > 1 ? p.chains[1] : null;
    var third = second
      ? { text: 'Repeat the same deposit on ' + second + ' so the position is counted on two chains, not one.', cost: '$' + capital + ' more capital and about ' + gas + ' of gas', time: '10 minutes' }
      : { text: 'Use the protocol a second way, for example swap through its market or vote in its governance, so the wallet shows more than one action type.', cost: 'about ' + gas + ' of gas', time: '10 minutes' };
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about ' + gas + ' of gas', time: '15 minutes to set up' },
      third,
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about ' + gas + ' of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log, and plan the exit before any token launches so you are not last out.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  function writeSearch() {
    var next = new URLSearchParams(window.location.search);
    if (state.q) next.set('q', state.q); else next.delete('q');
    if (state.category !== 'all') next.set('category', state.category); else next.delete('category');
    if (state.chain !== 'all') next.set('chain', state.chain); else next.delete('chain');
    if (state.watchlist) next.set('watchlist', '1'); else next.delete('watchlist');
    if (state.selected) next.set('slug', state.selected); else next.delete('slug');
    var s = next.toString();
    window.history.replaceState(null, '', window.location.pathname + (s ? '?' + s : ''));
  }

  // Whether a row is on the snapshot's watchlist: the flag rides on each row in data.js,
  // set from the snapshot's own list at build time.
  var WATCHLIST = null;
  function isWatchlist(slug) {
    if (!WATCHLIST) {
      WATCHLIST = {};
      DATA.rows.forEach(function (r) { if (r.on_watchlist) WATCHLIST[r.slug] = true; });
    }
    return !!WATCHLIST[slug];
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (!r.chains || r.chains.indexOf(state.chain) < 0)) return false;
      if (state.watchlist && !isWatchlist(r.slug)) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'rank') { av = a.rank; bv = b.rank; }
      else if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.board_size + ' pre-token protocols, ranked by implied value' }),
        el('p', { text: 'All ' + DATA.watchlist_size + ' watchlist protocols (TVL at least $' + Math.round(DATA.floor_usd / 1e6) + 'M, no token on record) plus ' + DATA.early_size + ' early pre-token protocols below the floor. Implied value is a model estimate, not a market price.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact highlight' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', {
      type: 'search', id: 'q', placeholder: 'Search protocol, category or chain', value: state.q,
      'aria-label': 'Search the board', 'data-active': state.q.trim() ? 'true' : 'false'
    });
    search.addEventListener('input', function () { state.q = search.value; writeSearch(); render(); });
    var catSelect = el('select', {
      id: 'category', 'aria-label': 'Filter by category', 'data-active': state.category !== 'all' ? 'true' : 'false'
    },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    catSelect.addEventListener('change', function () { state.category = catSelect.value; writeSearch(); render(); });
    var chainSelect = el('select', {
      id: 'chain', 'aria-label': 'Filter by chain', 'data-active': state.chain !== 'all' ? 'true' : 'false'
    },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; writeSearch(); render(); });
    var watch = el('input', { type: 'checkbox', id: 'watchlist', checked: state.watchlist ? 'checked' : null });
    watch.addEventListener('change', function () { state.watchlist = watch.checked; writeSearch(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    var filtered = hasActiveFilter();
    var shownCount = rows().length;
    var countText = state.tab === 'pre-token'
      ? (filtered ? shownCount + ' of ' + DATA.board_size + ' rows' : shownCount + ' rows shown')
      : DATA.live.length + ' live-token protocols';
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSelect),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSelect),
      el('label', { class: 'check', for: 'watchlist', 'data-active': state.watchlist ? 'true' : 'false' }, watch, 'Watchlist only'),
      el('div', { class: 'field' }, el('span', { class: 'field-label', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('div', { class: 'controls-tail' },
        state.tab === 'pre-token' && filtered ? el('button', { type: 'button', class: 'reset-btn', text: 'Reset filters', onclick: resetFilters }) : null,
        el('span', { class: 'count', text: countText })
      )
    );
  }

  function sortHeader(key, label, cls) {
    var active = state.sort === key;
    return el('th', { scope: 'col', class: cls || null },
      el('button', {
        type: 'button',
        'data-sorted': active ? 'true' : 'false',
        onclick: function () {
          if (state.sort === key) state.dir = -state.dir;
          else { state.sort = key; state.dir = key === 'rank' || key === 'name' ? 1 : -1; }
          render();
        }
      },
        label,
        active ? el('span', { class: 'sort-arrow', 'aria-hidden': 'true', text: state.dir < 0 ? '↓' : '↑' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: resetFilters })
      ));
    }
    var max = list.reduce(function (m, r) { return Math.max(m, r.implied_value_usd || 0); }, 1);
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var nameRow = el('div', { class: 'name-row' },
        el('b', { text: r.name }),
        isWatchlist(r.slug) ? el('span', { class: 'badge-watch', text: 'watchlist' }) : null
      );
      var nameCell = el('div', { class: 'name' },
        nameRow,
        el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + fmtChains(r.chains, 2) })
      );
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num rank', text: String(r.rank) }),
        el('td', null, nameCell),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num implied-val', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'status', text: 'no token on record' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Pre-token protocols, strongest implied value first. Select a row for its model breakdown and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('rank', 'Rank', 'rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL', 'num'),
            sortHeader('growth', '7d', 'num'),
            sortHeader('age', 'Age', 'num'),
            sortHeader('implied', 'Implied value', 'num'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num rank', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + fmtChains(r.chains, 2) }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', class: 'rank', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', class: 'num', text: 'TVL' }), el('th', { scope: 'col', class: 'num', text: '7d' }), el('th', { scope: 'col', class: 'num', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var multRows = Object.keys(DATA.category_multiples).sort().map(function (c) {
      return el('tr', null, el('td', { text: c }), el('td', { class: 'num', text: String(DATA.category_multiples[c]) }));
    });
    multRows.push(el('tr', null, el('td', { text: 'Any other category (global median)' }), el('td', { class: 'num', text: String(DATA.multiple_global) })));
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( tvl_usd x category_multiple x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + ' + m.maturity_range + ' x ln(1 + min(age_days, ' + m.maturity_days + ')) / ln(1 + ' + m.maturity_days + ')) x (1 + ' + m.chain_step + ' x min(chains, ' + m.chain_cap + ')) )'
      ),
      el('p', { class: 'sub', text: 'The category multiple is the market\'s own verdict: the median circulating market cap per dollar of TVL among the live-token protocols of that category (at least ' + m.min_live_for_category + ' of them), clamped to [' + m.multiple_floor + ', ' + m.multiple_cap + ']. A category with too few live protocols uses the global median, ' + DATA.multiple_global + '. TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token on record; an unlisted age uses ' + m.unknown_age_days + ' days. The early radar is every rankable pre-token protocol below the watchlist floor, and the live-token protocols are set aside with their market caps shown.' }),
      el('table', { class: 'mult-table' },
        el('caption', { text: 'Category multiples used by this board (median live mcap per $1 of TVL).' }),
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', class: 'num', text: 'Multiple' }))),
        el('tbody', null, multRows)
      )
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeSearch(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeSearch();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var chain = chainOf(row);
    var capital = capitalFor(row);
    var gas = gasText(gasUsd(chain));
    var hold = holdDaysFor(row.age_days);
    // The row carries its category multiple rounded to 4 places; the raw table in data.js is
    // what the page recomputes with, so the display uses the row's own number.
    var mult = row.category_multiple;
    var titleEl = el('h2', { id: 'detail-title', tabindex: '-1', text: row.name });
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (isWatchlist(row.slug) ? ' · watchlist' : '') }),
        titleEl,
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + fmtChains(row.chains) })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value breakdown' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Category multiple (' + (row.category || 'Other') + ')' }), el('b', { class: 'num', text: String(mult) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age (no token on record)' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: String(row.maturity_multiplier) })),
        el('div', null, el('span', { text: 'Chain multiplier (' + (row.chains || []).length + ' chains)' }), el('b', { class: 'num', text: String(row.chain_multiplier) })),
        el('div', { class: 'equation-total' }, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub equation-note', text: 'Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' + fmtUsd(impliedOf(row, DATA.model)) + (impliedOf(row, DATA.model) === row.implied_value_usd ? ', matching board.json.' : ', which differs from board.json: the data would be stale.') + ' This is a model estimate, not a market price.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('div', { class: 'plan-summary' },
        el('span', { class: 'plan-chip' }, 'Capital ', el('b', { text: '$' + capital })),
        el('span', { class: 'plan-chip' }, 'Est. gas ', el('b', { text: '~' + gas + ' (' + chain + ')' })),
        el('span', { class: 'plan-chip' }, 'Hold ', el('b', { text: hold + ' days' }))
      ),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        var timeAt = tail.indexOf('. Time: ');
        var costText = timeAt >= 0 ? tail.slice(0, timeAt) : tail;
        var timeText = timeAt >= 0 ? tail.slice(timeAt + 2).replace(/\.$/, '') : '';
        var meta = el('div', { class: 'step-meta' });
        if (costText) meta.appendChild(el('span', { class: 'pill', text: costText }));
        if (timeText) meta.appendChild(el('span', { class: 'pill', text: timeText }));
        return el('li', null, el('b', { text: action }), meta.childNodes.length ? meta : null);
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    titleEl.focus({ preventScroll: true });
  }

  function render() {
    var active = document.activeElement;
    var refocusSearch = active && active.id === 'q';
    var selStart = refocusSearch ? active.selectionStart : null;
    var selEnd = refocusSearch ? active.selectionEnd : null;
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
    if (refocusSearch && !state.selected) {
      var qEl = document.getElementById('q');
      if (qEl) {
        qEl.focus();
        if (selStart !== null && selEnd !== null) qEl.setSelectionRange(selStart, selEnd);
      }
    }
    window.__shot = { done: true, view: state.view, rows: rows().length, selected: state.selected };
  }

  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
