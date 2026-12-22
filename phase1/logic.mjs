// LiveEdge Phase 1 — transparent, independently testable calculation engine.
export const TEAM_LINES = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5];
export const FT_LINES = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5];

export const DEFAULT_SETTINGS = {
  maxOdds: { '0.5': 1.6, '1.5': 1.99, '2.5': 2.5, '3.5': 3.8, '4.5': 5.5, '5.5': 7.0 },
  teamTotalsBasis: 'second-half',
  minSoT: 4,
  minCushion: 1,
  minOdds: 1.4,
  stake: 1,
};

// Strict numeric parsing: rejects partial strings such as "1.8abc", NaN and Infinity.
export const num = (value) => {
  if (value === '' || value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = typeof value === 'number' ? value : Number(String(value).trim().replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
};

const validScore = (value) => {
  const n = num(value);
  return n !== null && Number.isInteger(n) && n >= 0 ? n : null;
};
const validOdds = (value) => {
  const n = num(value);
  return n !== null && n > 1 ? n : null;
};
const lineForGoals = (goals) => goals >= 1 && Number.isInteger(goals) ? goals - 0.5 : null;

/**
 * Resolve one team's Team Totals market into additional second-half goals.
 * Whole-match line L means at least floor(L)+1 total team goals; subtract HT
 * goals first, then use the threshold belonging to the equivalent remaining
 * goals line. Second-half lines already mean additional goals and are direct.
 */
export function teamProjection(odds = {}, maxOdds = DEFAULT_SETTINGS.maxOdds, htGoals = 0, basis = 'second-half') {
  const ht = validScore(htGoals);
  if (ht === null || !['second-half', 'full-match'].includes(basis)) {
    return { line: null, sourceLine: null, equivalentLine: null, added: 0, odds: null, reason: 'Invalid score or market basis.' };
  }

  let best = null;
  for (const sourceLine of TEAM_LINES) {
    const price = validOdds(odds?.[sourceLine]);
    if (price === null) continue;

    const requiredGoals = Math.floor(sourceLine) + 1;
    const added = basis === 'full-match' ? requiredGoals - ht : requiredGoals;
    if (added <= 0) continue;

    const equivalentLine = lineForGoals(added);
    if (equivalentLine === null || !TEAM_LINES.includes(equivalentLine)) continue;
    const threshold = validOdds(maxOdds?.[equivalentLine]);
    if (threshold === null || price > threshold) continue;

    if (best === null || added > best.added) {
      best = { line: sourceLine, sourceLine, equivalentLine, added, odds: price, threshold, basis };
    }
  }

  return best || {
    line: null, sourceLine: null, equivalentLine: null, added: 0, odds: null, basis,
    reason: 'No valid Team Totals price met the threshold for its equivalent additional-goals line.',
  };
}

export function analyse(form, settings = DEFAULT_SETTINGS) {
  const htH = validScore(form?.htH);
  const htA = validScore(form?.htA);
  if (htH === null || htA === null) return null;

  const basis = settings?.teamTotalsBasis;
  if (!['second-half', 'full-match'].includes(basis)) return null;

  const home = teamProjection(form.homeOdds, settings.maxOdds, htH, basis);
  const away = teamProjection(form.awayOdds, settings.maxOdds, htA, basis);
  const projH = htH + home.added;
  const projA = htA + away.added;
  const htTotal = htH + htA;
  const projAdded = home.added + away.added;
  const minCushion = num(settings.minCushion);
  const minOdds = validOdds(settings.minOdds);

  const lines = FT_LINES.map((line) => {
    const needTotal = Math.floor(line) + 1;
    const remaining = Math.max(0, needTotal - htTotal);
    const cushion = projAdded - remaining;
    const row = form.ft?.[line] || {};
    const over = validOdds(row.over);
    const under = validOdds(row.under);
    let pOver = null;
    let margin = null;
    if (over !== null && under !== null) {
      const io = 1 / over;
      const iu = 1 / under;
      margin = io + iu - 1;
      pOver = io / (io + iu);
    } else if (over !== null) {
      pOver = 1 / over;
    }
    let status = 'reach';
    if (remaining === 0) status = 'won';
    else if (minCushion !== null && cushion >= minCushion) status = 'fit';
    else if (cushion >= 0) status = 'thin';
    return { line, remaining, cushion, over, under, pOver, margin, status };
  });

  // Missing/invalid FT Over prices must never become suggested selections.
  const pool = lines.filter((item) =>
    item.status === 'fit' && item.over !== null && minOdds !== null && item.over >= minOdds
  );
  const suggestion = pool.length ? pool[0].line : null;

  return {
    htH, htA, home, away, projH, projA, htTotal, projAdded, lines, suggestion,
    signal: home.added > 0 || away.added > 0,
  };
}

export function liveCheck(form, settings) {
  const sh = num(form.sotH);
  const sa = num(form.sotA);
  const reds = (num(form.redH) || 0) + (num(form.redA) || 0);
  const sot = (sh || 0) + (sa || 0);
  if (reds > 0) return { key: 'caution', sot, text: 'Red card shown. Review the changed match situation before betting.' };
  if (sh === null && sa === null) return { key: 'none', sot, text: 'Enter first-half shots on target to confirm.' };
  if (sot >= settings.minSoT) return { key: 'ok', sot, text: `${sot} shots on target meets your minimum of ${settings.minSoT}.` };
  return { key: 'weak', sot, text: `${sot} shots on target is below your minimum of ${settings.minSoT}. Play does not back the odds.` };
}

export function stats(log) {
  const settled = log.filter((b) => b.result === 'win' || b.result === 'loss');
  const wins = settled.filter((b) => b.result === 'win').length;
  const staked = settled.reduce((a, b) => a + b.stake, 0);
  const profit = settled.reduce((a, b) => a + (b.result === 'win' ? b.stake * (b.odds - 1) : -b.stake), 0);
  const avgOdds = settled.length ? settled.reduce((a, b) => a + b.odds, 0) / settled.length : null;
  return {
    total: log.length, settled: settled.length,
    pending: log.filter((b) => b.result === 'pending').length,
    wins, losses: settled.length - wins,
    winRate: settled.length ? wins / settled.length : null,
    staked, profit, roi: staked ? profit / staked : null,
    avgOdds, breakEven: avgOdds ? 1 / avgOdds : null,
  };
}

export function toCsv(log) {
  const cols = ['date', 'home', 'away', 'htH', 'htA', 'addedH', 'addedA', 'projH', 'projA', 'sot', 'live', 'line', 'odds', 'stake', 'finalH', 'finalA', 'result'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [cols.join(','), ...log.map((b) => cols.map((c) => q(b[c])).join(','))].join('\n');
}
