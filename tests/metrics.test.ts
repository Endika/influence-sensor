import { describe, expect, it } from 'vitest';
import {
  followVsEngage,
  gini,
  healthBand,
  healthScore,
  hhi,
  normalizedEntropy,
  topNShare,
} from '../src/metrics';
import type { NormalizedData } from '../src/schema';

describe('hhi', () => {
  it('is 0 when there is no attention at all', () => {
    expect(hhi([0, 0])).toBe(0);
  });
});

describe('gini', () => {
  it('does not depend on input order', () => {
    expect(gini([3, 0, 1, 0, 2])).toBeCloseTo(0.5333);
  });
  it.each([[[0, 0]]])('is 0 when there is nothing to share (%j)', (counts) => {
    expect(gini(counts)).toBe(0);
  });
});

describe('normalizedEntropy', () => {
  it('is 0 for a single account', () => {
    expect(normalizedEntropy([7])).toBe(0);
  });
  it('counts only accounts with attention', () => {
    expect(normalizedEntropy([1, 1, 0, 0])).toBeCloseTo(1);
  });
});

describe('topNShare', () => {
  it('picks the largest accounts whatever the input order', () => {
    expect(topNShare([1, 5, 3, 2, 4], 2)).toBeCloseTo(9 / 15);
  });
});

describe('healthScore', () => {
  it('is high and Healthy for a diverse, unconcentrated diet', () => {
    const counts = Array.from({ length: 20 }, () => 1); // 20 equally-weighted accounts
    const result = healthScore(counts);
    expect(result.diversity).toBeCloseTo(1);
    expect(result.score).toBeGreaterThanOrEqual(66);
    expect(result.band).toBe('Healthy');
  });
});

describe('healthBand', () => {
  it.each([
    [66, 'Healthy'],
    [33, 'Moderate'],
    [32, 'Captured'],
  ] as const)('maps a score of %i to %s', (score, band) => {
    expect(healthBand(score)).toBe(band);
  });
});

describe('followVsEngage', () => {
  it('classifies accounts by follow status and engagement', () => {
    const d: NormalizedData = {
      interactions: [
        { account: 'engaged_followed', kind: 'like_post', timestamp: 0 },
        { account: 'engaged_not_followed', kind: 'like_post', timestamp: 0 },
      ],
      follows: new Set(['engaged_followed', 'followed_ignored']),
    };
    const result = followVsEngage(d);
    expect(result.followedEngaged).toEqual(['engaged_followed']);
    expect(result.followedIgnored).toEqual(['followed_ignored']);
    expect(result.engagedNotFollowed).toEqual(['engaged_not_followed']);
  });
});
