// The token radar's model, version radar-2: one snapshot of the protocol universe in,
// one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling)
// and every other rankable pre-token protocol the snapshot carries: the early radar is
// the whole pre-token universe below the floor, not a capped sample. A protocol is
// pre-token when its index entry records no token (no market cap, no CoinGecko id, no
// symbol); the snapshot's live-token protocols are kept apart and shown as the market's
// own values, never mixed into the ranked board.
//
// Implied value follows only from the snapshot's own figures, through four factors:
//
//   category multiple = the market's own FDV/TVL for the protocol's category:
//                       the median market-cap / TVL of the live-token protocols in
//                       that category, shrunk toward the global live median (0.241)
//                       and clamped to [0.10, 0.60]. Categories with fewer than five
//                       live protocols borrow more of the global median, so a single
//                       outlier (one live protocol at 400x TVL) cannot set a multiple.
//   base              = tvl_usd x category multiple
//   growth            = clamp(change_7d, -50, 100) per cent
//   growthMult        = 1 + (growth / 100) x 0.6
//   maturity          = 0.70 + min(age_days, 1095) / 1095 x 0.30
//                       (age_days unknown: 365; age is the time since the protocol was
//                       first listed, the best record of how long it has run with no
//                       token)
//   chains            = 1 + 0.02 x min(chains - 1, 4), at most 1.08: a protocol live
//                       on several chains has more surfaces a launch can reach
//   implied           = max(1, round(base x growthMult x maturity x chains))
//
// The constants are stated in the dashboard and the model sandbox may change them. No
// protocol name is ever special-cased: the same function scores every row, and the
// category multiples are recomputed from the snapshot on every run, so a future
// snapshot with different live-token medians scores differently without a code change.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  base_multiple_global: number;
  multiple_floor: number;
  multiple_cap: number;
  min_live_for_category: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_bonus: number;
  chain_bonus_max: number;
}

export const MODEL: ModelConstants = {
  base_multiple_global: 0.241,
  multiple_floor: 0.1,
  multiple_cap: 0.6,
  min_live_for_category: 5,
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 100,
  maturity_floor: 0.7,
  maturity_range: 0.3,
  maturity_days: 1095,
  unknown_age_days: 365,
  chain_bonus: 0.02,
  chain_bonus_max: 1.08,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  momentum_score: number;
  risk_flag: 'low' | 'watch' | 'high';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    category_live_n: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    momentum_score: number;
    risk_flag: 'low' | 'watch' | 'high';
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  category_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  momentum_score: number;
  risk_flag: 'low' | 'watch' | 'high';
  watch: boolean;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  category_multiples: Record<string, { multiple: number; live_n: number }>;
  global_multiple: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  categories: CategoryBreakdown[];
  movers: TopMover[];
  verdict: Verdict;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * The category multiples, computed from the snapshot's own live-token protocols: for
 * each category, the median market-cap / TVL of its live protocols, shrunk toward the
 * global live median and clamped. Categories with few live protocols borrow most of
 * the global median; a category with no live protocol at all uses the global median.
 */
export function categoryMultiples(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { multiples: Record<string, { multiple: number; live_n: number }>; global: number } {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.gecko_id === null || p.symbol === null) continue;
    if (p.category === 'CEX' || p.tvl_usd <= 0 || p.mcap_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    all.push(ratio);
    const list = byCategory.get(p.category) ?? [];
    list.push(ratio);
    byCategory.set(p.category, list);
  }
  const global = all.length > 0 ? median(all) : model.base_multiple_global;
  const multiples: Record<string, { multiple: number; live_n: number }> = {};
  for (const [category, ratios] of byCategory) {
    const catMedian = median(ratios);
    // Shrinkage: with at least min_live_for_category live protocols the category's
    // own median carries half the weight; with fewer, it carries a quarter or less.
    const weight = ratios.length >= model.min_live_for_category ? 0.5 : ratios.length >= 2 ? 0.25 : 0;
    const shrunk = weight * catMedian + (1 - weight) * global;
    multiples[category] = {
      multiple: Math.min(model.multiple_cap, Math.max(model.multiple_floor, shrunk)),
      live_n: ratios.length,
    };
  }
  return { multiples, global };
}

/** The multiple one protocol's category gets, from the computed table. */
function multipleFor(
  category: string | null,
  multiples: Record<string, { multiple: number; live_n: number }>,
  global: number,
): { multiple: number; live_n: number } {
  if (category !== null && multiples[category] !== undefined) return multiples[category]!;
  return { multiple: global, live_n: 0 };
}

/** The four multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  multiples: Record<string, { multiple: number; live_n: number }>,
  global: number,
): {
  implied: number;
  categoryMultiple: number;
  categoryLiveN: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  chainMult: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const { multiple, live_n } = multipleFor(protocol.category, multiples, global);
  // The multiple is rounded to four decimals before it is used, so the dashboard's
  // recompute from the board's own figures lands on the same implied value.
  const multiple4 = round4(multiple);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const chainMult = Math.min(model.chain_bonus_max, 1 + model.chain_bonus * Math.max(0, Math.min(protocol.chains.length - 1, 4)));
  const base = protocol.tvl_usd * multiple4;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * chainMult));
  return { implied, categoryMultiple: multiple4, categoryLiveN: live_n, growthPct, growthMult, maturityMult, chainMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const { multiples, global } = categoryMultiples(snapshot, model);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but the
  // board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every rankable pre-token protocol below the watchlist floor, not a
  // capped sample. A chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model, multiples, global);
    const signal = momentumSignal(p, v.age);
    return { p, ...v, signal };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    momentum_score: s.signal.score,
    risk_flag: s.signal.risk,
    model: {
      category_multiple: round4(s.categoryMultiple),
      category_live_n: s.categoryLiveN,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      chain_multiplier: round4(s.chainMult),
      momentum_score: s.signal.score,
      risk_flag: s.signal.risk,
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** A second chain to spread the farm across, when the protocol runs on more than one. */
function secondChainOf(p: SnapshotProtocol): string | null {
  return p.chains.length > 1 ? p.chains[1]! : null;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('risk curator') || c.includes('allocator') || c.includes('curator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('basis')) return `Deposit $${capital} of USDC into ${name}'s basis vault on ${chain} and keep the shares.`;
  if (c.includes('chain')) return `Bridge $${capital} of USDC onto the ${name} chain and use one of its apps.`;
  if (c.includes('payment')) return `Send one $${capital} payment through ${name} on ${chain} and keep the receipt.`;
  if (c.includes('governance')) return `Deposit $${capital} into ${name} on ${chain} and vote once in its governance.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm plan: eight steps, each an action with a cost and a time. The plan is derived from
 * the protocol's own record (category, chains, TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const second = secondChainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: second
        ? `Repeat the same position on ${second} with half the capital so the farm spans two chains.`
        : `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`,
      cost: second ? `$${Math.floor(capital / 2)} of capital and about $4 of gas` : 'about $2 of gas a week',
      time: second ? '15 minutes to set up' : '10 minutes a week',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Check the protocol's own points, rewards or leaderboard page once a week and note whether your wallet appears.`,
      cost: 'no fee to check',
      time: '5 minutes a week',
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow, watch: boolean): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    category_multiple: row.model.category_multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_multiplier: row.model.chain_multiplier,
    momentum_score: row.momentum_score,
    risk_flag: row.risk_flag,
    watch,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const { multiples, global } = categoryMultiples(snapshot, model);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    category_multiples: multiples,
    global_multiple: global,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map((r) => radarRow(r, snapshot.watchlist.includes(r.slug))),
    categories: categoryBreakdown(board),
    movers: topMovers(board, 5),
    verdict: buildVerdict(board, snapshot),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

/** The second scoring signal: a 0..100 momentum score and a risk flag for one protocol. */
export interface MomentumSignal {
  score: number;
  risk: 'low' | 'watch' | 'high';
}

/** Growth's share of the momentum score: 0 at -50% in seven days, 40 at +100%. */
function growthPoints(change7d: number | null): number {
  const g = change7d === null || !Number.isFinite(change7d) ? 0 : Math.min(100, Math.max(-50, change7d));
  return ((g + 50) / 150) * 40;
}

/** Scale's share of the momentum score: bigger TVL is steadier, so it earns more points. */
function scalePoints(tvlUsd: number): number {
  if (tvlUsd >= 1_000_000_000) return 25;
  if (tvlUsd >= 100_000_000) return 20;
  if (tvlUsd >= 10_000_000) return 14;
  return 8;
}

/** Age's share of the momentum score: surviving longer with no token earns more points. */
function agePoints(age: number | null): number {
  if (age === null) return 10;
  if (age >= 730) return 15;
  if (age >= 365) return 12;
  if (age >= 180) return 8;
  return 5;
}

/** Reach's share of the momentum score: three points per extra chain, up to nine. */
function reachPoints(chainCount: number): number {
  return Math.min(9, Math.max(0, chainCount - 1) * 3);
}

/**
 * The momentum score and risk flag for one protocol. The score is a second signal
 * beside implied value: it rewards recent growth, scale, age and multi-chain reach,
 * and it never moves the implied-value ranking itself. The flag is deliberately
 * coarse — low, watch, high — so a reader treats it as a prompt to look closer,
 * not as a verdict. A protocol is high risk only when it is small and young or
 * falling fast; a protocol is on watch when any one of size, age or growth looks
 * fragile; everything else is low.
 */
export function momentumSignal(protocol: SnapshotProtocol, age: number | null): MomentumSignal {
  const score = Math.round(
    Math.min(100, growthPoints(protocol.change_7d) + scalePoints(protocol.tvl_usd) + agePoints(age) + reachPoints(protocol.chains.length)),
  );
  const growth = protocol.change_7d === null || !Number.isFinite(protocol.change_7d) ? 0 : protocol.change_7d;
  let risk: 'low' | 'watch' | 'high' = 'low';
  if (protocol.tvl_usd < 10_000_000 && (growth < -10 || (age !== null && age < 90))) risk = 'high';
  else if (growth < -20 || (age !== null && age < 180) || protocol.tvl_usd < 50_000_000) risk = 'watch';
  return { score, risk };
}

/** One category's share of the board: how many rows, how much value, who leads it. */
export interface CategoryBreakdown {
  category: string;
  rows: number;
  share_pct: number;
  median_implied_usd: number;
  total_tvl_usd: number;
  top_slug: string;
  top_name: string;
  top_implied_usd: number;
}

/** One of the board's fastest seven-day movers. */
export interface TopMover {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  change_7d: number | null;
  tvl_usd: number;
  implied_value_usd: number;
  momentum_score: number;
}

/** The median of a list of implied values, or zero when the list is empty. */
function medianImplied(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

/**
 * The board broken down by category, largest share first. Every figure is computed
 * from the board itself, so the panel the dashboard renders always matches the
 * rows the model scored: the share is the category's rows over the whole board,
 * the median is the category's middle implied value, and the leader is the
 * category's highest-ranked row.
 */
export function categoryBreakdown(board: BoardRow[]): CategoryBreakdown[] {
  const groups = new Map<string, BoardRow[]>();
  for (const row of board) {
    const key = row.category ?? 'Other';
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const out: CategoryBreakdown[] = [];
  for (const [category, rows] of groups) {
    const leader = rows[0]!;
    out.push({
      category,
      rows: rows.length,
      share_pct: Math.round((rows.length / Math.max(1, board.length)) * 1000) / 10,
      median_implied_usd: medianImplied(rows.map((r) => r.implied_value_usd)),
      total_tvl_usd: rows.reduce((s, r) => s + r.tvl_usd, 0),
      top_slug: leader.slug,
      top_name: leader.name,
      top_implied_usd: leader.implied_value_usd,
    });
  }
  return out.sort((a, b) => b.rows - a.rows || b.median_implied_usd - a.median_implied_usd);
}

/**
 * The board's fastest movers over seven days, strongest change first. Rows with no
 * recorded change sit at the back, never at the front, and the list is capped so
 * the dashboard's movers panel stays a short list, not a second board.
 */
export function topMovers(board: BoardRow[], count: number): TopMover[] {
  return [...board]
    .sort((a, b) => (b.change_7d ?? -Infinity) - (a.change_7d ?? -Infinity) || b.implied_value_usd - a.implied_value_usd)
    .slice(0, Math.max(1, count))
    .map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      change_7d: r.change_7d,
      tvl_usd: r.tvl_usd,
      implied_value_usd: r.implied_value_usd,
      momentum_score: r.momentum_score,
    }));
}

/** One of the top three rows, with every factor that put it there. */
export interface VerdictRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  chains_n: number;
  category_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  implied_value_usd: number;
  momentum_score: number;
  risk_flag: 'low' | 'watch' | 'high';
}

/** The market's own anchor for a category: its largest live-token protocol by market cap. */
export interface LiveAnchor {
  name: string;
  mcap_usd: number;
  tvl_usd: number;
  ratio: number;
  live_n: number;
}

/**
 * The verdict's numbers: what the whole board is worth, how much of it the top ten
 * hold, and the market anchor behind each category. The anchors are the live-token
 * protocols' own figures, never the model's: a category with one live protocol
 * gives a noisy anchor, which is exactly why the model shrinks its multiple
 * toward the global median instead of trusting that one ratio.
 */
export interface Verdict {
  total_implied_usd: number;
  top10_share_pct: number;
  median_implied_usd: number;
  watchlist_median_usd: number;
  early_median_usd: number;
  top3: VerdictRow[];
  anchors: Record<string, LiveAnchor>;
}

/** The board's verdict, computed from the board and the snapshot's live protocols. */
export function buildVerdict(board: BoardRow[], snapshot: Snapshot): Verdict {
  const total = board.reduce((s, r) => s + r.implied_value_usd, 0);
  const top10 = board.slice(0, 10).reduce((s, r) => s + r.implied_value_usd, 0);
  const watch = board.filter((r) => snapshot.watchlist.includes(r.slug));
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug));
  // The largest live-token protocol in each category, by market cap, with the count
  // of live protocols behind it: the anchor is only as solid as that count.
  const best = new Map<string, SnapshotProtocol>();
  const counts = new Map<string, number>();
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.gecko_id === null || p.symbol === null) continue;
    if (p.category === 'CEX' || p.tvl_usd <= 0 || p.mcap_usd <= 0) continue;
    const key = p.category ?? 'Other';
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const cur = best.get(key);
    if (cur === undefined || (p.mcap_usd ?? 0) > (cur.mcap_usd ?? 0)) best.set(key, p);
  }
  const anchors: Record<string, LiveAnchor> = {};
  for (const [key, p] of best) {
    anchors[key] = {
      name: p.name,
      mcap_usd: p.mcap_usd ?? 0,
      tvl_usd: p.tvl_usd,
      ratio: Math.round((p.mcap_usd! / p.tvl_usd) * 1000) / 1000,
      live_n: counts.get(key) ?? 0,
    };
  }
  return {
    total_implied_usd: total,
    top10_share_pct: total > 0 ? Math.round((top10 / total) * 1000) / 10 : 0,
    median_implied_usd: medianImplied(board.map((r) => r.implied_value_usd)),
    watchlist_median_usd: medianImplied(watch.map((r) => r.implied_value_usd)),
    early_median_usd: medianImplied(early.map((r) => r.implied_value_usd)),
    top3: board.slice(0, 3).map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      age_days: r.age_days,
      chains_n: r.chains.length,
      category_multiple: r.model.category_multiple,
      growth_multiplier: r.model.growth_multiplier,
      maturity_multiplier: r.model.maturity_multiplier,
      chain_multiplier: r.model.chain_multiplier,
      implied_value_usd: r.implied_value_usd,
      momentum_score: r.momentum_score,
      risk_flag: r.risk_flag,
    })),
    anchors,
  };
}
