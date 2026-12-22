import assert from 'node:assert/strict';
import { analyse, teamProjection, DEFAULT_SETTINGS } from './logic.mjs';

const settings = { ...DEFAULT_SETTINGS, maxOdds: { ...DEFAULT_SETTINGS.maxOdds } };
const p = (odds, ht, basis) => teamProjection(odds, settings.maxOdds, ht, basis);

// Second-half lines are direct additional-goals lines.
assert.equal(p({ '1.5': 1.90 }, 1, 'second-half').added, 2);
assert.equal(p({ '1.5': 1.90 }, 1, 'second-half').equivalentLine, 1.5);

// Whole-match conversion subtracts the team's own HT score.
assert.equal(p({ '2.5': 1.99 }, 1, 'full-match').added, 2);
assert.equal(p({ '2.5': 1.99 }, 1, 'full-match').equivalentLine, 1.5);

// A whole-match line already achieved at HT is not a future-goal signal.
assert.equal(p({ '0.5': 1.20, '1.5': 1.50 }, 2, 'full-match').added, 0);

// Regression case: both O1.5 prices map to remaining O0.5 and fail 1.60.
const regression = analyse({
  htH: '1', htA: '1',
  homeOdds: { '1.5': '1.78', '2.5': '4.93' },
  awayOdds: { '1.5': '1.68', '2.5': '4.47' }, ft: {},
}, { ...settings, teamTotalsBasis: 'full-match' });
assert.equal(regression.home.added, 0);
assert.equal(regression.away.added, 0);
assert.equal(regression.signal, false);

// Sides are independent; one team's odds cannot create a signal for the other.
const independent = analyse({
  htH: '0', htA: '2',
  homeOdds: { '0.5': '1.50' }, awayOdds: { '0.5': '1.70' }, ft: {},
}, { ...settings, teamTotalsBasis: 'second-half' });
assert.equal(independent.home.added, 1);
assert.equal(independent.away.added, 0);
assert.equal(independent.projH, 1);
assert.equal(independent.projA, 2);

// Empty, zero, invalid and unavailable prices never qualify.
for (const bad of ['', '0', '1', 'NaN', '1.50oops', '-2', 'Infinity']) {
  assert.equal(p({ '0.5': bad }, 0, 'second-half').added, 0, `bad odds: ${bad}`);
}
assert.equal(p({ '0.5': '1.50' }, -1, 'second-half').added, 0);

// The mapped remaining-goals line's threshold is applied.
assert.equal(p({ '2.5': '2.00' }, 1, 'full-match').added, 0);
assert.equal(p({ '2.5': '1.99' }, 1, 'full-match').added, 2);

// Invalid half-time scores are rejected.
for (const score of ['', '-1', '1.5', '2abc', 'Infinity']) {
  assert.equal(analyse({ htH: score, htA: '0' }, settings), null);
}

// An FT Over line without a valid price cannot become a suggestion.
const noPrice = analyse({
  htH: '0', htA: '0',
  homeOdds: { '1.5': '1.90' }, awayOdds: {},
  ft: { '1.5': { over: '' } },
}, { ...settings, teamTotalsBasis: 'second-half', minCushion: 1 });
assert.equal(noPrice.suggestion, null);

console.log('Phase 1 calculation tests passed.');
