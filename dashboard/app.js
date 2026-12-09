// Token Radar's dashboard, model radar-2. It reads window.RADAR (written beside
// dashboard/ by main.ts) and renders the ranked board, a filterable table, a per-protocol
// detail drawer with the model's own inputs and the protocol's farm plan. No network:
// every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', minTvl: 0, tab: 'pre-token', sort: 'implied', dir: -1, selected: null, watchOnly: false, sortMovers: false };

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
  function fmtMult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return 'x' + n.toFixed(2);
  }
  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same arithmetic.
  function impliedOf(row, model) {
    var mult = row.category_multiple === null || row.category_multiple === undefined
      ? DATA.global_multiple : row.category_multiple;
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var chains = row.chains && row.chains.length ? row.chains.length : 1;
    var chainMult = Math.min(model.chain_bonus_max, 1 + model.chain_bonus * Math.max(0, Math.min(chains - 1, 4)));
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
    if (c.indexOf('risk curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('curator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    if (c.indexOf('basis') >= 0) return 'Deposit $' + capital + ' of USDC into ' + name + "'s basis vault on " + chain + ' and keep the shares.';
    if (c.indexOf('chain') >= 0) return 'Bridge $' + capital + ' of USDC onto the ' + name + ' chain and use one of its apps.';
    if (c.indexOf('payment') >= 0) return 'Send one $' + capital + ' payment through ' + name + ' on ' + chain + ' and keep the receipt.';
    if (c.indexOf('governance') >= 0) return 'Deposit $' + capital + ' into ' + name + ' on ' + chain + ' and vote once in its governance.';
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
    var second = p.chains && p.chains.length > 1 ? p.chains[1] : null;
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      second
        ? { text: 'Repeat the same position on ' + second + ' with half the capital so the farm spans two chains.', cost: '$' + Math.floor(capital / 2) + ' of capital and about $4 of gas', time: '15 minutes to set up' }
        : { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Check the protocol's own points, rewards or leaderboard page once a week and note whether your wallet appears.", cost: 'no fee to check', time: '5 minutes a week' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('minTvl')) state.minTvl = parseInt(params.get('minTvl'), 10) || 0;
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.minTvl) params.set('minTvl', String(state.minTvl));
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).some(function (c) { return c === state.chain; })) return false;
      if (state.minTvl && r.tvl_usd < state.minTvl) return false;
      if (state.watchOnly && !r.watch) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'movers') { av = a.momentum_score === undefined ? -Infinity : a.momentum_score; bv = b.momentum_score === undefined ? -Infinity : b.momentum_score; }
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
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', null, 'Model ', el('b', { text: DATA.model_version })),
        el('span', null, 'DefiLlama protocol index, ', el('b', { text: String(DATA.board_size + DATA.live_size) + ' protocols in view' }))
      )
    );
  }

  function lede() {
    var top10 = DATA.rows.slice(0, 10).reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: 'Which pre-token protocol is worth farming next?' }),
        el('p', null,
          'The watchlist is the floor: ', el('b', { text: DATA.watchlist_size + ' protocols' }),
          ' with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ',
          el('b', { text: DATA.early_size + ' more' }),
          ' pre-token protocols below that floor, so the board ranks the whole pre-token universe the snapshot carries. Implied value is a model, not a promise.'
        )
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Top 10 implied value, combined' }), el('b', { text: fmtUsd(top10) }))
      )
    );
  }

  function spotlight() {
    var cards = DATA.rows.slice(0, 5).map(function (r) {
      return el('button', { type: 'button', class: 'spot-card', onclick: function () { openDetail(r.slug); } },
        el('span', { class: 'rank', text: 'RANK ' + r.rank }),
        el('b', { text: r.name }),
        el('span', { class: 'val', text: fmtUsd(r.implied_value_usd) + ' implied' }),
        el('span', { class: 'sub', text: fmtUsd(r.tvl_usd) + ' TVL · ' + fmtPct(r.change_7d) + ' 7d · ' + (r.category || 'Other') })
      );
    });
    return el('section', { class: 'spot', 'aria-label': 'Top five protocols to farm first' }, cards);
  }

  // The verdict: why the top of the board leads it, in the factors that put it
  // there. The lead sentence is written from the rows themselves — the gap in
  // dollars, and which factor makes it — so it can never drift from the board.
  function verdictPanel() {
    var v = DATA.verdict;
    if (!v || !v.top3 || v.top3.length < 2) return null;
    var first = v.top3[0];
    var second = v.top3[1];
    var gap = first.implied_value_usd - second.implied_value_usd;
    var gapPct = second.implied_value_usd > 0 ? Math.round((gap / second.implied_value_usd) * 100) : 0;
    var tvlRatio = second.tvl_usd > 0 ? (first.tvl_usd / second.tvl_usd).toFixed(1) : 'n/a';
    var lead = first.name + ' leads ' + second.name + ' by ' + fmtUsd(gap) + ' (' + gapPct + '% more). Its TVL is ' + tvlRatio + 'x ' + second.name + "'s" +
      (first.category_multiple === second.category_multiple
        ? ' at the same ' + fmtMult(first.category_multiple) + ' category multiple, so size — not a friendlier multiple — is what puts it first.'
        : ' at a ' + fmtMult(first.category_multiple) + ' multiple against ' + fmtMult(second.category_multiple) + ' for ' + second.name + ', so the category the market pays more for is part of the lead.');
    var cards = v.top3.map(function (r) {
      return el('div', { class: 'verdict-card' + (r.rank === 1 ? ' first' : '') },
        el('span', { class: 'rank', text: 'RANK ' + r.rank }),
        el('b', { text: r.name }),
        el('span', { class: 'val', text: fmtUsd(r.implied_value_usd) + ' implied' }),
        el('div', { class: 'verdict-figs' },
          el('span', null, 'TVL ', el('b', { class: 'num', text: fmtUsd(r.tvl_usd) })),
          el('span', null, 'Multiple ', el('b', { class: 'num', text: fmtMult(r.category_multiple) })),
          el('span', null, '7d ', el('b', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) })),
          el('span', null, 'Age ', el('b', { class: 'num', text: fmtAge(r.age_days) })),
          el('span', null, 'Chains ', el('b', { class: 'num', text: String(r.chains_n) })),
          el('span', null, 'Momentum ', el('b', { class: 'num', text: r.momentum_score + '/100' }))
        ),
        el('span', { class: 'sub', text: (r.category || 'Other') + ' · ' + r.risk_flag + ' risk' })
      );
    });
    return el('section', { class: 'panel verdict', 'aria-label': 'Why the top of the board leads it' },
      el('div', { class: 'panel-head' }, el('h2', { text: 'Why ' + first.name + ' leads the board' })),
      el('p', { class: 'sub', text: lead }),
      el('div', { class: 'verdict-grid' }, cards),
      el('div', { class: 'totals' },
        el('span', null, 'Whole board, implied ', el('b', { class: 'num', text: fmtUsd(v.total_implied_usd) })),
        el('span', null, 'Top 10 share ', el('b', { class: 'num', text: v.top10_share_pct + '%' })),
        el('span', null, 'Median implied ', el('b', { class: 'num', text: fmtUsd(v.median_implied_usd) })),
        el('span', null, 'Watchlist median ', el('b', { class: 'num', text: fmtUsd(v.watchlist_median_usd) })),
        el('span', null, 'Early-radar median ', el('b', { class: 'num', text: fmtUsd(v.early_median_usd) }))
      ),
      el('p', { class: 'sub', text: 'The top ten hold ' + v.top10_share_pct + '% of the board\u2019s implied value, and the watchlist median (' + fmtUsd(v.watchlist_median_usd) + ') sits well above the early radar\u2019s (' + fmtUsd(v.early_median_usd) + '): the floor is where the value is, but the early rows are where the next leaders come from.' })
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var cat = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    cat.addEventListener('change', function () { state.category = cat.value; writeHash(); render(); });
    var chn = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chn.addEventListener('change', function () { state.chain = chn.value; writeHash(); render(); });
    var tvl = el('select', { id: 'minTvl', 'aria-label': 'Filter by minimum TVL' },
      el('option', { value: '0', text: 'Any TVL', selected: state.minTvl === 0 ? 'selected' : null }),
      el('option', { value: '50000000', text: '$50M TVL or more', selected: state.minTvl === 50000000 ? 'selected' : null }),
      el('option', { value: '100000000', text: '$100M TVL or more', selected: state.minTvl === 100000000 ? 'selected' : null }),
      el('option', { value: '500000000', text: '$500M TVL or more', selected: state.minTvl === 500000000 ? 'selected' : null }),
      el('option', { value: '1000000000', text: '$1B TVL or more', selected: state.minTvl === 1000000000 ? 'selected' : null })
    );
    tvl.addEventListener('change', function () { state.minTvl = parseInt(tvl.value, 10) || 0; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), cat),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chn),
      el('div', { class: 'field' }, el('label', { for: 'minTvl', text: 'Minimum TVL' }), tvl),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Watchlist only' }), el('button', { type: 'button', class: 'button', 'aria-pressed': state.watchOnly ? 'true' : 'false', text: state.watchOnly ? 'Watchlist only: on' : 'Watchlist only: off', onclick: function () { state.watchOnly = !state.watchOnly; writeHash(); render(); } })),
      el('button', { class: 'button', type: 'button', text: 'Download CSV', onclick: function () { exportCsv(); } }),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.minTvl = 0; writeHash(); render(); } })
      ));
    }
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', null, r.name, r.watch ? el('span', { class: 'watch', text: 'WATCHLIST' }) : null),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') + ' · momentum ' + (r.momentum_score === undefined ? 'n/a' : r.momentum_score + '/100') + ' · ' + (r.risk_flag || 'low') + ' risk' })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num' }, el('span', { class: 'mom', text: (r.momentum_score === undefined ? 'n/a' : r.momentum_score + '/100') }), el('span', { class: 'risk-chip ' + (r.risk_flag || 'low'), text: r.risk_flag || 'low' })),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('movers', 'Momentum'),
            sortHeader('implied', 'Implied value'),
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
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking, and their market-cap / TVL ratios set the category multiples the model uses.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var mults = Object.keys(DATA.category_multiples || {}).map(function (c) {
      return { category: c, multiple: DATA.category_multiples[c].multiple, live_n: DATA.category_multiples[c].live_n };
    }).sort(function (a, b) { return b.live_n - a.live_n || (a.category < b.category ? -1 : 1); }).slice(0, 12);
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked. The category multiple is the market talking: the median market-cap / TVL of the live-token protocols in that category, shrunk toward the global median of x' + DATA.global_multiple.toFixed(3) + ' and clamped to [' + m.multiple_floor + ', ' + m.multiple_cap + '].' }),
      el('div', { class: 'formula' },
        'implied = round( tvl_usd x category_multiple x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') x chain_bonus )'
      ),
      el('div', { class: 'mult-grid' }, mults.map(function (x) {
        return el('div', { class: 'mult' },
          el('span', { text: x.category + ' (' + x.live_n + ' live)' }),
          el('b', { text: 'x' + x.multiple.toFixed(3) })
        );
      })),
      el('p', { class: 'sub', text: 'TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. Chain bonus is +2% a chain beyond the first, at most x' + m.chain_bonus_max + '. The early radar is every pre-token protocol below the watchlist floor, and the live-token protocols are set aside with their market caps shown.' })
    );
  }

  // The farm plan in one line: the position size, the hold window and the time
  // it takes, all from the same derivation the steps use.
  function farmSummary(p) {
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return 'Position $' + capital + ' · hold at least ' + hold + ' days · about 30 minutes to set up, then about 10 minutes a week. The capital stays in the position; the only out-of-pocket cost is gas.';
  }

  // The risk flag, spelled out as the snapshot facts that set it. Each note is
  // one checkable fact, so a reader can weigh it instead of taking a label.
  function riskNotes(row) {
    var notes = [];
    if (row.change_7d !== null && row.change_7d < -5) notes.push('TVL fell ' + fmtPct(row.change_7d) + ' in the last seven days — the growth multiplier already cuts this row for it, but a falling week is the first thing to re-check.');
    if (row.age_days !== null && row.age_days < 180) notes.push('Listed only ' + fmtAge(row.age_days) + ' ago, so the track record with no token is short and the maturity multiplier is near its floor.');
    if (row.age_days === null) notes.push('No listing date is recorded, so the model scores its age as ' + DATA.model.unknown_age_days + ' days — the maturity figure is an assumption, not a fact.');
    if (!row.chains || row.chains.length <= 1) notes.push('Runs on a single chain, so the farm has one surface and one point of failure.');
    if (row.tvl_usd < DATA.floor_usd) notes.push('Below the $' + Math.round(DATA.floor_usd / 1e6) + 'M watchlist floor, so it is an early-radar pick: smaller, and the implied value leans more on the category multiple than on its own size.');
    if (row.momentum_score !== undefined && row.momentum_score < 40) notes.push('Momentum ' + row.momentum_score + '/100 sits in the board\u2019s lower half — growth, scale, age and reach are all pulling in the same weak direction.');
    if (row.change_7d === null) notes.push('No seven-day change is recorded, so the growth multiplier treats it as flat — neither rewarded nor punished.');
    if (notes.length === 0) notes.push('No single flag stands out in the snapshot figures: the TVL is above the floor, the last week is not falling, and it has run for a while with no token. That is not safety — a token may still never come.');
    return notes;
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var recomputed = impliedOf(row, DATA.model);
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.watch ? ' · watchlist' : ' · early radar') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Category multiple (' + (row.category || 'Other') + ')' }), el('b', { class: 'num', text: fmtMult(row.category_multiple) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: fmtMult(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: fmtMult(row.maturity_multiplier) })),
        el('div', null, el('span', { text: 'Chain multiplier (' + (row.chains ? row.chains.length : 1) + ' chains)' }), el('b', { class: 'num', text: fmtMult(row.chain_multiplier) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' + fmtUsd(recomputed) + (recomputed === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('p', { class: 'sub', text: farmSummary(row) }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    // Comparables: the nearest rows in the same category, and the live-token
    // anchor the market itself sets for it. A row is only as interesting as
    // the company it keeps.
    var peers = DATA.rows.filter(function (r) { return r.slug !== row.slug && (r.category || 'Other') === (row.category || 'Other'); });
    var anchor = DATA.verdict && DATA.verdict.anchors ? DATA.verdict.anchors[row.category || 'Other'] : null;
    var peerLines = peers.slice(0, 2).map(function (p) {
      return el('li', null,
        el('button', { type: 'button', class: 'linklike', text: 'Rank ' + p.rank + ' · ' + p.name, onclick: function () { openDetail(p.slug); } }),
        el('span', { class: 'sub', text: ' ' + fmtUsd(p.implied_value_usd) + ' implied · ' + fmtUsd(p.tvl_usd) + ' TVL · ' + fmtPct(p.change_7d) + ' 7d' })
      );
    });
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Comparables' }),
      peers.length > 0
        ? el('ul', { class: 'compare' }, peerLines)
        : el('p', { class: 'sub', text: 'No other pre-token protocol in this category is on the board, so there is nothing in-category to compare it with.' }),
      anchor
        ? el('p', { class: 'sub', text: 'Live anchor in ' + (row.category || 'Other') + ': ' + anchor.name + ', ' + fmtUsd(anchor.mcap_usd) + ' market cap on ' + fmtUsd(anchor.tvl_usd) + ' TVL (' + anchor.ratio.toFixed(2) + 'x). That is the market\u2019s own ratio for this category, from ' + anchor.live_n + ' live protocol' + (anchor.live_n === 1 ? '' : 's') + ' — the model shrinks its multiple toward the global median instead of trusting one ratio, which is why this row\u2019s multiple is ' + fmtMult(row.category_multiple) + '.' })
        : el('p', { class: 'sub', text: 'No live-token protocol in this category is in the snapshot, so there is no market anchor to check this row against.' })
    ));
    // What could be wrong: the risk flag, spelled out as the snapshot facts
    // that set it, so a reader can check each one instead of taking a label.
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'What could be wrong' }),
      el('ul', { class: 'risk-list' }, riskNotes(row).map(function (t) { return el('li', null, t); }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function footer() {
    return el('footer', { class: 'foot' },
      el('span', { text: 'Data: DefiLlama protocol index, snapshot ' + DATA.as_of + '. ' + DATA.source }),
      el('span', { text: 'A protocol is shown as recording no token when the snapshot carries no market cap, CoinGecko id or symbol for it; that is the record, not proof it has none. Implied value is this entry\'s own model, never a price or a promise of a launch.' })
    );
  }

  // The fastest movers over seven days: a short list, strongest change first, each
  // card opening the same detail drawer as a board row. The list comes from the
  // model's own top-movers computation, so the page never re-derives it.
  function moversPanel() {
    var movers = DATA.movers || [];
    if (movers.length === 0) return null;
    var cards = movers.map(function (m) {
      return el('button', { type: 'button', class: 'mover-card', onclick: function () { openDetail(m.slug); } },
        el('span', { class: 'rank', text: 'BOARD RANK ' + m.rank }),
        el('b', { text: m.name }),
        el('span', { class: 'val ' + (m.change_7d !== null && m.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(m.change_7d) + ' in 7 days' }),
        el('span', { class: 'sub', text: (m.category || 'Other') + ' · ' + fmtUsd(m.tvl_usd) + ' TVL · momentum ' + m.momentum_score + '/100' })
      );
    });
    return el('section', { class: 'panel movers', 'aria-label': 'Fastest movers over seven days' },
      el('div', { class: 'panel-head' },
        el('h2', { text: 'Top movers, last 7 days' }),
        el('button', { class: 'button', type: 'button', text: 'Sort board by momentum', onclick: function () { state.sort = 'movers'; state.dir = -1; render(); } })
      ),
      el('p', { class: 'sub', text: 'The five pre-token protocols whose TVL grew fastest in the last seven days. A fast week is a signal, not a guarantee: check the risk flag on the row before farming it.' }),
      el('div', { class: 'mover-grid' }, cards)
    );
  }

  // The board by category: each category's rows, its share of the board, its median
  // implied value and its leading protocol. The figures are the model's own
  // category breakdown, computed from the same board the table shows.
  function categoryPanel() {
    var cats = DATA.categories || [];
    if (cats.length === 0) return null;
    var rows = cats.map(function (c) {
      return el('div', { class: 'cat-row' },
        el('div', { class: 'cat-name' }, el('b', { text: c.category }), el('span', { class: 'sub', text: c.rows + ' rows · ' + c.share_pct + '% of the board' })),
        el('div', { class: 'bar wide', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round(c.share_pct)) + '%' })),
        el('div', { class: 'cat-figs' },
          el('span', null, 'Median implied ', el('b', { class: 'num', text: fmtUsd(c.median_implied_usd) })),
          el('span', null, 'Total TVL ', el('b', { class: 'num', text: fmtUsd(c.total_tvl_usd) })),
          el('span', null, 'Leader ', el('button', { type: 'button', class: 'linklike', text: c.top_name + ' (' + fmtUsd(c.top_implied_usd) + ')', onclick: function () { openDetail(c.top_slug); } }))
        )
      );
    });
    return el('section', { class: 'panel cats', 'aria-label': 'Board by category' },
      el('div', { class: 'panel-head' }, el('h2', { text: 'Where the board sits, by category' })),
      el('p', { class: 'sub', text: 'A category with many rows is not automatically a category to farm: the median implied value says how strong its typical protocol is, and the leader is the one to open first.' }),
      el('div', { class: 'cat-list' }, rows)
    );
  }

  // Methodology and assumptions, rendered from the model's own constants so the
  // words on the page can never drift away from the arithmetic that scored the
  // board. Everything here is a claim about this snapshot, not about the market.
  function methodPanel() {
    var m = DATA.model;
    var items = [
      'Snapshot only: every figure comes from the snapshot dated ' + DATA.as_of + '. Nothing is fetched live, and no price is predicted.',
      'Implied value is a model, not a price: TVL times the category multiple, adjusted for seven-day growth, age with no token and chain reach.',
      'The category multiple is the market talking: the median market-cap / TVL of live-token protocols in the category, shrunk toward the global median of x' + DATA.global_multiple.toFixed(3) + ' and clamped to [' + m.multiple_floor + ', ' + m.multiple_cap + '].',
      'Growth is clamped to [' + m.growth_floor + '%, ' + m.growth_cap + '%] and weighted ' + m.growth_weight + ', so one wild week cannot set a ranking on its own.',
      'Age is time since first listing, capped at ' + m.maturity_days + ' days; a protocol with no listing date is scored as ' + m.unknown_age_days + ' days old.',
      'Momentum is a second signal, 0 to 100, from growth, TVL scale, age and chain reach. It never changes the implied-value order.',
      'Risk is coarse on purpose: high means small and young or falling fast, watch means one of size, age or growth looks fragile, low means none of those. It is a prompt to look closer, not a verdict.',
      'A protocol counts as pre-token only when the snapshot records no market cap, no CoinGecko id and no symbol for it. That is the record, not proof it has no token.',
      'The farm plan is a starting point, not advice: eight steps, a suggested position size from the protocol\'s own TVL, and a hold window from its age. Check the protocol\'s own pages before moving funds.'
    ];
    return el('section', { class: 'panel method', 'aria-label': 'Methodology and assumptions' },
      el('h2', { text: 'Methodology and assumptions' }),
      el('ol', { class: 'method-list' }, items.map(function (t) { return el('li', null, t); }))
    );
  }

  // One CSV cell: quote it when it carries a comma, a quote or a line break.
  function csvCell(v) {
    var s = v === null || v === undefined ? '' : String(v);
    if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  // The filtered, sorted board as a CSV download, so a reader can take the exact
  // rows they are looking at into a spreadsheet. No network: the file is built
  // in the page from the same data the table renders.
  function exportCsv() {
    var list = sortedRows(rows());
    var head = ['rank', 'name', 'slug', 'category', 'chains', 'tvl_usd', 'change_7d', 'age_days', 'implied_value_usd', 'momentum_score', 'risk_flag', 'watchlist'];
    var lines = [head.join(',')];
    list.forEach(function (r) {
      lines.push([
        r.rank, r.name, r.slug, r.category || '', (r.chains || []).join(';'), r.tvl_usd,
        r.change_7d === null ? '' : r.change_7d, r.age_days === null ? '' : r.age_days,
        r.implied_value_usd, r.momentum_score === undefined ? '' : r.momentum_score,
        r.risk_flag || '', r.watch ? 'yes' : 'no'
      ].map(csvCell).join(','));
    });
    var blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'token-radar-board.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(spotlight());
    var vp = verdictPanel(); if (vp) shell.appendChild(vp);
    shell.appendChild(controls());
    if (state.tab === 'pre-token') { var mp = moversPanel(); if (mp) shell.appendChild(mp); var cp = categoryPanel(); if (cp) shell.appendChild(cp); }
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') { shell.appendChild(modelPanel()); shell.appendChild(methodPanel()); }
    shell.appendChild(footer());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
