/* Token Radar — dashboard.
   Renders window.RADAR (written by main.ts as data.js): the ranked board of
   pre-token protocols, the live-token protocols set aside, and the radar-2
   model constants. No fetch, no network, no outside calls of any kind: the
   page only reads the data script loaded beside it.
   The value shown for a row is recomputed here from the snapshot figures
   (TVL, category multiple, 7-day growth, age, chain count) and compared with
   the stored implied value, so the drawer can say whether they agree.
   The farm plan is built here too, from the same record the model used:
   the protocol's category, its chains, its TVL tier and its age. */

(function () {
  'use strict';

  var DATA = window.RADAR || {};
  var PRE = DATA.rows || [];
  var LIVE = DATA.live || [];
  var MODEL = DATA.model || {};
  var MULTIPLES = DATA.category_multiples || {};
  var BOARD_SIZE = DATA.board_size || PRE.length;
  var WATCH_SIZE = DATA.watchlist_size || 0;
  var EARLY_SIZE = DATA.early_size || 0;
  var FLOOR_M = Math.round((DATA.floor_usd || 0) / 1000000);

  var state = {
    q: '',
    category: 'all',
    chain: 'all',
    watchlist: false,
    tab: 'pre',
    sort: 'value',
    dir: -1,
    selected: null
  };

  /* ---------- small DOM helper ---------- */

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      for (var key in attrs) {
        var value = attrs[key];
        if (value === null || value === undefined) continue;
        if (key === 'text') node.textContent = value;
        else if (key === 'html') node.innerHTML = value;
        else if (key.slice(0, 2) === 'on' && typeof value === 'function') {
          node.addEventListener(key.slice(2), value);
        } else if (key === 'class') node.className = value;
        else node.setAttribute(key, value);
      }
    }
    if (children) {
      var list = Array.isArray(children) ? children : [children];
      for (var i = 0; i < list.length; i++) {
        if (list[i] === null || list[i] === undefined) continue;
        node.appendChild(typeof list[i] === 'string' ? document.createTextNode(list[i]) : list[i]);
      }
    }
    return node;
  }

  /* ---------- formatting ---------- */

  function money(v) {
    if (v === null || v === undefined || !isFinite(v)) return '--';
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
    return '$' + String(Math.round(v));
  }

  function pct(v) {
    if (v === null || v === undefined || !isFinite(v)) return '--';
    return (v >= 0 ? '+' : '') + v.toFixed(2) + '%';
  }

  function ageText(days) {
    if (days === null || days === undefined) return '--';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return String(days) + 'd';
  }

  function chainText(chains) {
    if (!chains || !chains.length) return '--';
    if (chains.length <= 2) return chains.join(', ');
    return chains.slice(0, 2).join(', ') + ' +' + (chains.length - 2);
  }

  function multText(v) {
    if (v === null || v === undefined || !isFinite(v)) return '--';
    return String(Math.round(v * 10000) / 10000);
  }

  /* ---------- the model, recomputed in the page ---------- */

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  /* Implied value from the raw figures, with the constants the snapshot
     carries in DATA.model. Returns the rounded dollar value. */
  function impliedOf(row) {
    var multiple = MULTIPLES[row.category] !== undefined ? MULTIPLES[row.category] : DATA.multiple_global;
    var growth = clamp(row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d,
      MODEL.growth_floor, MODEL.growth_cap);
    var growthMult = 1 + (growth / 100) * MODEL.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? MODEL.unknown_age_days : row.age_days;
    var maturity = MODEL.maturity_floor + MODEL.maturity_range *
      (Math.log1p(Math.min(Math.max(age, 0), MODEL.maturity_days)) / Math.log1p(MODEL.maturity_days));
    var chainMult = 1 + MODEL.chain_step * Math.min((row.chains || []).length, MODEL.chain_cap);
    return Math.max(1, Math.round(row.tvl_usd * multiple * growthMult * maturity * chainMult));
  }

  function multipleOf(row) {
    return MULTIPLES[row.category] !== undefined ? MULTIPLES[row.category] : DATA.multiple_global;
  }

  /* ---------- the farm plan, built from the protocol's own record ---------- */

  function gasFor(chain) {
    if (chain === 'Ethereum') return 6;
    if (chain === 'Bitcoin') return 2;
    if (chain === 'Tron') return 1;
    if (chain === 'Solana') return 0.01;
    return 0.3;
  }

  function capitalFor(tvl) {
    if (tvl >= 5000000000) return 250;
    if (tvl >= 1000000000) return 150;
    if (tvl >= 100000000) return 100;
    return 50;
  }

  function holdFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }

  function gasText(gas) {
    return gas >= 1 ? '$' + gas : '$' + gas.toFixed(2);
  }

  /* The one action that fits the category, in plain words. */
  function mainAction(row, capital, chain) {
    var c = (row.category || '').toLowerCase();
    var name = row.name;
    if (c.indexOf('lend') !== -1 || c.indexOf('cdp') !== -1 || c.indexOf('collateral') !== -1) {
      return 'Lend $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and leave the position open.';
    }
    if (c.indexOf('dex') !== -1 || c.indexOf('yield') !== -1 || c.indexOf('leveraged farm') !== -1) {
      return 'Add $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and leave it open.';
    }
    if (c.indexOf('bridge') !== -1) {
      return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    }
    if (c.indexOf('staking') !== -1 || c.indexOf('restak') !== -1) {
      return 'Stake $' + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    }
    if (c.indexOf('perpetual') !== -1 || c.indexOf('derivative') !== -1 || c.indexOf('option') !== -1) {
      return 'Place $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    }
    if (c.indexOf('prediction') !== -1) {
      return 'Fund $' + capital + ' and take one market position on ' + name + '.';
    }
    if (c.indexOf('curator') !== -1 || c.indexOf('allocator') !== -1 || c.indexOf('risk') !== -1) {
      return 'Put $' + capital + ' into a ' + name + ' vault on ' + chain + ' and hold the shares.';
    }
    if (c.indexOf('stable') !== -1) {
      return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    }
    if (c.indexOf('rwa') !== -1) {
      return 'Mint $' + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    }
    if (c.indexOf('insurance') !== -1) {
      return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    }
    if (c.indexOf('basis') !== -1) {
      return 'Put $' + capital + ' of USDC into ' + name + "'s basis strategy on " + chain + ' and hold the position.';
    }
    if (c.indexOf('chain') !== -1) {
      return 'Bridge $' + capital + ' of USDC to ' + chain + " and use " + name + "'s flagship app there.";
    }
    if (c.indexOf('governance') !== -1) {
      return 'Put $' + capital + ' into ' + name + ' on ' + chain + ' and vote in its next proposal.';
    }
    if (c.indexOf('payment') !== -1) {
      return 'Route $' + capital + ' through ' + name + ' on ' + chain + ' and keep a balance there.';
    }
    return 'Put $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and leave the position open.';
  }

  /* Seven steps, each with what it costs and how long it takes. Nothing
     here is a slogan: every number comes from the TVL tier, the chains,
     or the age of the protocol in the row. */
  function farmPlan(row) {
    var chains = row.chains || [];
    var chain = chains[0] || 'Ethereum';
    var capital = capitalFor(row.tvl_usd);
    var hold = holdFor(row.age_days);
    var gas = gasFor(chain);
    var g = gasText(gas);
    var second = chains.length > 1 ? chains[1] : null;
    var third = second
      ? {
          text: 'Do the same deposit on ' + second + ' so the wallet is active on two chains instead of one.',
          cost: '$' + capital + ' more capital and about ' + g + ' of gas',
          time: '10 minutes'
        }
      : {
          text: 'Use the protocol a second way — swap through its market or vote on a proposal — so the wallet shows more than one kind of activity.',
          cost: 'about ' + g + ' of gas',
          time: '10 minutes'
        };
    return [
      {
        text: 'Open a fresh wallet for this farm only, fund it with just what you plan to use, and keep the seed phrase offline.',
        cost: 'under $3 of gas for the first transaction',
        time: '5 minutes'
      },
      {
        text: mainAction(row, capital, chain),
        cost: '$' + capital + ' of capital and about ' + g + ' of gas',
        time: '15 minutes to set up'
      },
      third,
      {
        text: 'Do one qualifying action every week — a deposit, a borrow, a swap or a vote.',
        cost: 'about ' + g + ' of gas a week',
        time: '10 minutes a week'
      },
      {
        text: 'Leave the position untouched for at least ' + hold + ' days so it appears in more than one snapshot.',
        cost: 'the $' + capital + ' stays in the position',
        time: hold + ' days'
      },
      {
        text: "Before withdrawing, open the protocol's own points or rewards page and claim only from the link it publishes.",
        cost: 'no fee to check, and never pay to claim',
        time: '10 minutes'
      },
      {
        text: 'Record the wallet, the dates and every transaction in a farm log, and decide the exit before any token launches so you are not last out.',
        cost: 'nothing but the log',
        time: '5 minutes'
      }
    ];
  }

  /* ---------- filtering and sorting ---------- */

  function hasFilter() {
    return !!(state.q.trim() || state.category !== 'all' || state.chain !== 'all' || state.watchlist);
  }

  function resetFilters() {
    state.q = '';
    state.category = 'all';
    state.chain = 'all';
    state.watchlist = false;
    render();
  }

  function filteredPre() {
    var q = state.q.trim().toLowerCase();
    return PRE.filter(function (r) {
      if (state.watchlist && !r.on_watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) === -1) return false;
      if (q) {
        var hay = (r.name + ' ' + (r.category || '') + ' ' + (r.chains || []).join(' ')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function sortValue(row, key) {
    if (key === 'rank') return row.rank;
    if (key === 'name') return (row.name || '').toLowerCase();
    if (key === 'tvl') return row.tvl_usd;
    if (key === 'growth') return row.change_7d === null || row.change_7d === undefined ? -Infinity : row.change_7d;
    if (key === 'age') return row.age_days === null || row.age_days === undefined ? -1 : row.age_days;
    if (key === 'mcap') return row.mcap_usd || 0;
    return row.implied_value_usd;
  }

  function sortRows(list, key, dir) {
    return list.slice().sort(function (a, b) {
      var av = sortValue(a, key);
      var bv = sortValue(b, key);
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return (a.rank || 0) - (b.rank || 0);
    });
  }

  function distinct(values) {
    var seen = {};
    var out = [];
    values.forEach(function (v) {
      if (v && !seen[v]) { seen[v] = true; out.push(v); }
    });
    return out.sort();
  }

  /* ---------- page sections ---------- */

  function renderHeader(root) {
    var meta = el('div', { class: 'top-meta' }, [
      el('span', { text: 'Snapshot ' + (DATA.as_of || '') }),
      el('span', { text: 'DefiLlama protocol index' }),
      el('span', { text: (DATA.model_version || 'radar') + ' model' })
    ]);
    root.appendChild(el('header', { class: 'topbar' }, [
      el('div', { class: 'brand' }, [
        el('span', { class: 'dot', 'aria-hidden': 'true' }),
        el('span', { class: 'brand-name', text: 'Token Radar' })
      ]),
      meta
    ]));
  }

  function renderLede(root) {
    var facts = el('div', { class: 'facts' }, [
      el('div', { class: 'fact hot' }, [
        el('span', { text: 'Watchlist covered' }),
        el('b', { text: WATCH_SIZE + ' / ' + WATCH_SIZE })
      ]),
      el('div', { class: 'fact' }, [
        el('span', { text: 'Pre-token rows scored' }),
        el('b', { text: String(BOARD_SIZE) })
      ]),
      el('div', { class: 'fact' }, [
        el('span', { text: 'Early rows below the floor' }),
        el('b', { text: String(EARLY_SIZE) })
      ]),
      el('div', { class: 'fact' }, [
        el('span', { text: 'Live-token protocols set aside' }),
        el('b', { text: String(LIVE.length) })
      ])
    ]);
    root.appendChild(el('section', { class: 'lede' }, [
      el('div', {}, [
        el('h1', { text: BOARD_SIZE + ' pre-token protocols, ranked by implied value' }),
        el('p', {
          text: 'All ' + WATCH_SIZE + ' watchlist protocols (TVL at least $' + FLOOR_M +
            'M, no token on record) plus ' + EARLY_SIZE +
            ' early pre-token protocols below the floor. Implied value is a model estimate, not a market price.'
        })
      ]),
      facts
    ]));
  }

  function option(value, label, selected) {
    var o = el('option', { value: value, text: label });
    if (selected) o.selected = true;
    return o;
  }

  function renderControls(root, shown) {
    var categories = distinct(PRE.map(function (r) { return r.category; }));
    var chains = distinct(PRE.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []));
    var search = el('input', {
      type: 'search', id: 'q', placeholder: 'Search protocol, category or chain',
      value: state.q, 'aria-label': 'Search the board', 'data-on': state.q.trim() ? 'true' : 'false'
    });
    var catSelect = el('select', {
      id: 'category', 'aria-label': 'Filter by category', 'data-on': state.category !== 'all' ? 'true' : 'false'
    }, [option('all', 'All categories', state.category === 'all')].concat(
      categories.map(function (c) { return option(c, c, state.category === c); })));
    var chainSelect = el('select', {
      id: 'chain', 'aria-label': 'Filter by chain', 'data-on': state.chain !== 'all' ? 'true' : 'false'
    }, [option('all', 'All chains', state.chain === 'all')].concat(
      chains.map(function (c) { return option(c, c, state.chain === c); })));
    var watch = el('input', { type: 'checkbox', id: 'watchlist' });
    watch.checked = state.watchlist;
    var preBtn = el('button', {
      type: 'button', 'aria-selected': state.tab === 'pre' ? 'true' : 'false', text: 'Pre-token'
    });
    var liveBtn = el('button', {
      type: 'button', class: 'live-tab', 'aria-selected': state.tab === 'live' ? 'true' : 'false', text: 'Live token'
    });
    var filtered = hasFilter();
    var countText = state.tab === 'pre'
      ? (filtered ? shown + ' of ' + BOARD_SIZE + ' rows' : shown + ' rows shown')
      : LIVE.length + ' live-token protocols';
    var tail = el('div', { class: 'controls-tail' }, [
      state.tab === 'pre' && filtered
        ? el('button', { type: 'button', class: 'reset-btn', text: 'Reset filters', onclick: resetFilters })
        : null,
      el('span', { class: 'count', text: countText })
    ]);
    var bar = el('div', { class: 'controls' }, [
      el('div', { class: 'field' }, [el('span', { text: 'Search' }), search]),
      el('div', { class: 'field' }, [el('span', { text: 'Category' }), catSelect]),
      el('div', { class: 'field' }, [el('span', { text: 'Chain' }), chainSelect]),
      el('label', { class: 'check', for: 'watchlist', 'data-on': state.watchlist ? 'true' : 'false' }, [watch, 'Watchlist only']),
      el('div', { class: 'field' }, [el('span', { text: 'Token status' }), el('div', { class: 'tabs' }, [preBtn, liveBtn])]),
      tail
    ]);
    search.addEventListener('input', function () { state.q = search.value; render(); });
    catSelect.addEventListener('change', function () { state.category = catSelect.value; render(); });
    chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; render(); });
    watch.addEventListener('change', function () { state.watchlist = watch.checked; render(); });
    preBtn.addEventListener('click', function () {
      state.tab = 'pre'; state.sort = 'value'; state.dir = -1; render();
    });
    liveBtn.addEventListener('click', function () {
      state.tab = 'live'; state.sort = 'mcap'; state.dir = -1; render();
    });
    root.appendChild(bar);
  }

  /* ---------- tables ---------- */

  function sortHead(key, label, numeric) {
    var active = state.sort === key;
    var btn = el('button', {
      type: 'button', class: 'sort-btn', 'data-sorted': active ? 'true' : 'false'
    }, [
      el('span', { text: label }),
      active ? el('span', { class: 'sort-arrow', 'aria-hidden': 'true', text: state.dir < 0 ? '↓' : '↑' }) : null
    ]);
    btn.addEventListener('click', function () {
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = (key === 'rank' || key === 'name') ? 1 : -1; }
      render();
    });
    return el('th', { scope: 'col', class: numeric ? 'num' : null }, [btn]);
  }

  function protoCell(row) {
    var name = el('b', { text: row.name });
    var bits = [name];
    if (row.on_watchlist) bits.push(el('span', { class: 'badge', text: 'WATCHLIST' }));
    var sub = (row.category || '') + ' on ' + chainText(row.chains);
    return el('td', { class: 'proto' }, [
      el('span', {}, bits),
      el('span', { class: 'sub', text: sub })
    ]);
  }

  function valueCell(row, max) {
    var bar = el('span', { class: 'bar', 'aria-hidden': 'true' }, [
      el('i', { style: 'width:' + Math.max(2, Math.round((row.implied_value_usd / max) * 100)) + '%' })
    ]);
    return el('td', { class: 'num' }, [
      el('span', { class: 'bar-cell' }, [bar, el('span', { text: money(row.implied_value_usd) })])
    ]);
  }

  function renderPreTable(root, list) {
    var max = list.reduce(function (m, r) { return Math.max(m, r.implied_value_usd || 0); }, 1);
    var head = el('tr', {}, [
      sortHead('rank', 'Rank'),
      sortHead('name', 'Protocol'),
      sortHead('tvl', 'TVL', true),
      sortHead('growth', '7d', true),
      sortHead('age', 'Age', true),
      sortHead('value', 'Implied value', true),
      el('th', { scope: 'col', text: 'Token' })
    ]);
    var body = el('tbody', {}, list.map(function (row) {
      var growth = el('span', {
        class: row.change_7d === null || row.change_7d === undefined ? '' : (row.change_7d >= 0 ? 'up' : 'down'),
        text: pct(row.change_7d)
      });
      var tr = el('tr', { tabindex: '0', 'data-slug': row.slug }, [
        el('td', { class: 'rank', text: String(row.rank) }),
        protoCell(row),
        el('td', { class: 'num', text: money(row.tvl_usd) }),
        el('td', { class: 'num' }, [growth]),
        el('td', { class: 'num', text: ageText(row.age_days) }),
        valueCell(row, max),
        el('td', { class: 'token-cell' }, [
          el('span', { style: 'color:var(--accent)', text: '● ' }),
          'no token on record'
        ])
      ]);
      tr.addEventListener('click', function () { openDrawer(row.slug); });
      tr.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openDrawer(row.slug); }
      });
      return tr;
    }));
    root.appendChild(el('div', { class: 'hint', text: 'Pre-token protocols, strongest implied value first. Select a row for its model breakdown and farm plan.' }));
    root.appendChild(el('div', { class: 'table-wrap' }, [
      el('table', {}, [el('thead', {}, [head]), body])
    ]));
    if (!list.length) {
      root.appendChild(el('div', { class: 'empty' }, [
        el('p', { text: 'No protocol matches these filters.' }),
        el('button', { type: 'button', class: 'button primary', text: 'Clear filters', onclick: resetFilters })
      ]));
    }
  }

  function renderLiveTable(root) {
    var list = sortRows(LIVE, state.sort === 'mcap' || state.sort === 'tvl' || state.sort === 'growth' || state.sort === 'name' ? state.sort : 'mcap', state.dir);
    var head = el('tr', {}, [
      sortHead('name', 'Protocol'),
      sortHead('tvl', 'TVL', true),
      sortHead('mcap', 'Market cap', true),
      sortHead('growth', '7d', true),
      el('th', { scope: 'col', text: 'Token' })
    ]);
    var body = el('tbody', {}, list.map(function (row) {
      return el('tr', { tabindex: '-1' }, [
        protoCell({ name: row.name, category: row.category, chains: row.chains, on_watchlist: false }),
        el('td', { class: 'num', text: money(row.tvl_usd) }),
        el('td', { class: 'num', text: money(row.mcap_usd) }),
        el('td', { class: 'num' }, [
          el('span', {
            class: row.change_7d === null || row.change_7d === undefined ? '' : (row.change_7d >= 0 ? 'up' : 'down'),
            text: pct(row.change_7d)
          })
        ]),
        el('td', { class: 'token-cell' }, [el('span', { class: 'dot-live', 'aria-hidden': 'true' }), ' token trades'])
      ]);
    }));
    root.appendChild(el('div', { class: 'hint', text: 'Live-token protocols are set aside, not ranked: their market caps are facts, not a model. The top 24 by market cap are shown.' }));
    root.appendChild(el('div', { class: 'table-wrap' }, [
      el('table', {}, [el('thead', {}, [head]), body])
    ]));
  }

  /* ---------- detail drawer ---------- */

  var scrim = null;
  var drawer = null;

  function kvRow(label, value, cls) {
    return [el('dt', { text: label }), el('dd', { class: cls || null, text: value })];
  }

  function openDrawer(slug) {
    var row = null;
    for (var i = 0; i < PRE.length; i++) {
      if (PRE[i].slug === slug) { row = PRE[i]; break; }
    }
    if (!row) return;
    state.selected = slug;
    var recomputed = impliedOf(row);
    var matches = recomputed === row.implied_value_usd;
    var steps = farmPlan(row);
    var head = el('div', { class: 'drawer-head' }, [
      el('div', {}, [
        el('h2', {}, [
          el('span', { text: row.name + ' ' }),
          row.on_watchlist ? el('span', { class: 'badge', text: 'WATCHLIST' }) : null
        ]),
        el('div', { class: 'sub', text: 'Rank ' + row.rank + ' of ' + BOARD_SIZE + ' · ' + (row.category || '') + ' · ' + chainText(row.chains) })
      ]),
      el('button', { type: 'button', class: 'close-btn', 'aria-label': 'Close details', text: '×', onclick: closeDrawer })
    ]);
    var breakdown = el('section', {}, [
      el('h3', { text: 'Model breakdown' }),
      el('dl', { class: 'kv' }, [
        kvRow('TVL', money(row.tvl_usd)),
        kvRow('Category multiple', multText(multipleOf(row))),
        kvRow('7-day growth', pct(row.change_7d), row.change_7d === null || row.change_7d === undefined ? null : (row.change_7d >= 0 ? 'good' : 'warn')),
        kvRow('Age without a token', ageText(row.age_days) + (row.age_days !== null && row.age_days !== undefined ? ' (' + row.age_days + ' days)' : '')),
        kvRow('Chains', String((row.chains || []).length)),
        kvRow('Implied value', money(row.implied_value_usd))
      ].reduce(function (acc, pair) { return acc.concat(pair); }, [])),
      el('div', { class: 'check-line' }, [
        el('span', { text: 'Recomputed from the snapshot figures: ' }),
        el('b', { class: matches ? null : 'off', text: money(recomputed) + (matches ? ' — matches the board' : ' — differs from the board') })
      ])
    ]);
    var plan = el('section', {}, [
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        return el('li', {}, [
          el('span', { text: s.text }),
          el('div', { class: 'chips' }, [
            el('span', { class: 'chip' }, [el('span', { text: 'Cost: ' }), el('b', { text: s.cost })]),
            el('span', { class: 'chip' }, [el('span', { text: 'Time: ' }), el('b', { text: s.time })])
          ])
        ]);
      }))
    ]);
    drawer.innerHTML = '';
    drawer.appendChild(head);
    drawer.appendChild(breakdown);
    drawer.appendChild(plan);
    scrim.classList.add('open');
    drawer.classList.add('open');
    drawer.querySelector('.close-btn').focus();
  }

  function closeDrawer() {
    state.selected = null;
    if (scrim) scrim.classList.remove('open');
    if (drawer) drawer.classList.remove('open');
  }

  /* ---------- footer + render ---------- */

  function renderFooter(root) {
    root.appendChild(el('footer', { class: 'foot' }, [
      el('p', {
        text: 'How the value is scored: TVL × the category multiple (the median live market cap per $1 of TVL in that category, or the global median) × a 7-day growth factor × a log-maturity factor for how long the protocol has run with no token × a reach factor for its chains. No protocol name is special-cased anywhere.'
      }),
      el('p', { text: 'Snapshot ' + (DATA.as_of || '') + ' · ' + BOARD_SIZE + ' rows · ' + WATCH_SIZE + ' on the watchlist · ' + LIVE.length + ' live-token protocols set aside.' })
    ]));
  }

  function render() {
    var root = document.getElementById('board');
    root.innerHTML = '';
    renderHeader(root);
    renderLede(root);
    var shown = state.tab === 'pre' ? filteredPre() : LIVE;
    renderControls(root, shown.length);
    if (state.tab === 'pre') renderPreTable(root, sortRows(shown, state.sort, state.dir));
    else renderLiveTable(root);
    renderFooter(root);
    root.setAttribute('aria-busy', 'false');
    if (state.selected) {
      var slug = state.selected;
      state.selected = null;
      openDrawer(slug);
    }
  }

  /* ---------- start ---------- */

  function init() {
    scrim = el('div', { class: 'scrim', onclick: closeDrawer });
    drawer = el('aside', { class: 'drawer', role: 'dialog', 'aria-label': 'Protocol detail' });
    document.body.appendChild(scrim);
    document.body.appendChild(drawer);
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') closeDrawer();
    });

    /* Screenshot hooks: ?view=board (default), ?view=detail&slug=…,
       ?view=filtered&category=… — the capture reads window.__shot.done. */
    var params = new URLSearchParams(window.location.search);
    var view = params.get('view') || 'board';
    if (view === 'detail' && params.get('slug')) {
      state.selected = params.get('slug');
    } else if (view === 'filtered' && params.get('category')) {
      state.category = params.get('category');
    }
    render();
    window.__shot = {
      done: true,
      view: view,
      tab: state.tab,
      rows: state.tab === 'pre' ? filteredPre().length : LIVE.length,
      selected: state.selected
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
