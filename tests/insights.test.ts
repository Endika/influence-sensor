import { describe, expect, it } from 'vitest';
import { computeInsights, infectionBandOf, leaningOf, trendOf } from '../src/insights';
import type { Interaction, InteractionKind, NormalizedData } from '../src/schema';

const T = 1700000000; // fixed timestamp (UTC hour 22)
const mk = (account: string, n: number): Interaction[] =>
  Array.from({ length: n }, () => ({ account, kind: 'story_like' as const, timestamp: T }));

const data: NormalizedData = {
  interactions: [...mk('mutualA', 3), ...mk('creatorB', 1), ...mk('strangerC', 2)],
  follows: new Set(['mutualA', 'creatorB', 'deadD']),
  followers: new Set(['mutualA', 'fanE', 'fanF']),
  closeFriends: new Set(['mutualA', 'closeG']),
};
const ins = computeInsights(data);

describe('computeInsights', () => {
  it('computes relationship counts', () => {
    expect(ins.relationships).toEqual({
      following: 3,
      followers: 3,
      mutual: 1,
      youFollowNotBack: 2,
      followYouNotBack: 2,
    });
  });
  it('counts dead follows (followed but never engaged)', () => {
    expect(ins.deadFollowsCount).toBe(1);
    expect(ins.deadFollowsPct).toBeCloseTo(1 / 3);
  });
  it('ranks parasocial leaks (engaged, not followed)', () => {
    expect(ins.parasocial).toEqual([{ account: 'strangerC', interactions: 2 }]);
  });
  it('classifies influence direction', () => {
    expect(ins.influence.followerRatio).toBeCloseTo(1);
    expect(ins.influence.leaning).toBe('balanced');
  });
  it('measures bubble (in-group) attention share', () => {
    expect(ins.bubble.mutualAttentionShare).toBeCloseTo(3 / 6);
    expect(ins.bubble.followedAttentionShare).toBeCloseTo(4 / 6);
  });
  it('checks close-friends engagement', () => {
    expect(ins.closeFriends).toEqual({ total: 2, engaged: 1 });
  });
  it('builds a temporal histogram', () => {
    expect(ins.temporal.dated).toBe(6);
    expect(ins.temporal.byHour[ins.temporal.busiestHour]).toBe(6);
  });
  it('flags the data that is present', () => {
    expect(ins.hasFollowerData).toBe(true);
    expect(ins.hasCloseFriendsData).toBe(true);
  });
  it('buckets activity by UTC weekday', () => {
    expect(ins.byWeekday).toEqual([0, 0, 6, 0, 0, 0, 0]);
    expect(ins.temporal.byHour).toEqual(Array.from({ length: 24 }, (_, h) => (h === 22 ? 6 : 0)));
  });
});

const at = (iso: string) => Date.parse(iso) / 1000;
const on = (account: string, kind: InteractionKind, ts: number, n: number): Interaction[] =>
  Array.from({ length: n }, () => ({ account, kind, timestamp: ts }));

describe('computeInsights over time', () => {
  const spread = ['a1', 'a2', 'a3', 'a4', 'a5'].flatMap((a) =>
    on(a, 'like_post', at('2022-01-01T05:00:00Z'), 2),
  );
  const timed = computeInsights({
    interactions: [
      ...on('undated', 'watch', 0, 1),
      ...on('z', 'watch', at('2024-01-01T09:00:00Z'), 1),
      ...on('m', 'story_like', at('2023-06-01T05:00:00Z'), 9),
      ...spread,
      ...on('z', 'comment', at('2024-01-01T09:00:00Z'), 11),
    ],
    follows: new Set(),
  });

  it('ranks interaction kinds by count', () => {
    expect(timed.byKind).toEqual([
      { kind: 'comment', count: 11 },
      { kind: 'like_post', count: 10 },
      { kind: 'story_like', count: 9 },
      { kind: 'watch', count: 2 },
    ]);
  });
  it('counts activity per year in order', () => {
    expect(timed.byYear).toEqual([
      { year: 2022, count: 10 },
      { year: 2023, count: 9 },
      { year: 2024, count: 12 },
    ]);
  });
  it('keeps only years with at least 10 interactions in the concentration series', () => {
    expect(timed.concentrationByYear).toEqual([
      { year: 2022, count: 10, top3Share: 0.6 },
      { year: 2024, count: 12, top3Share: 1 },
    ]);
    expect(timed.trend).toBe('rising');
  });
  it('spans the dated interactions and ignores undated ones', () => {
    expect(timed.temporal).toMatchObject({
      dated: 31,
      firstTs: at('2022-01-01T05:00:00Z'),
      lastTs: at('2024-01-01T09:00:00Z'),
      spanDays: 730,
      busiestHour: 5,
    });
  });
  it('sees a falling trend when concentration drops', () => {
    const falling = computeInsights({
      interactions: [
        ...on('z', 'comment', at('2022-01-01T09:00:00Z'), 12),
        ...spread.map((i) => ({ ...i, timestamp: at('2024-01-01T05:00:00Z') })),
      ],
      follows: new Set(),
    });
    expect(falling.trend).toBe('falling');
  });
  it('stays flat with a single qualifying year', () => {
    expect(computeInsights({ interactions: spread, follows: new Set() }).trend).toBe('flat');
  });
  it('spans exactly zero days for a single dated interaction', () => {
    const one = computeInsights({ interactions: on('x', 'watch', 86400, 1), follows: new Set() });
    expect(one.temporal.spanDays).toBe(0);
  });
  it('copes with exports of hundreds of thousands of dated interactions', () => {
    const many = Array.from({ length: 300000 }, (_, k) => ({
      account: 'x',
      kind: 'watch' as const,
      timestamp: 1 + k,
    }));
    const big = computeInsights({ interactions: many, follows: new Set() });
    expect(big.temporal.firstTs).toBe(1);
    expect(big.temporal.lastTs).toBe(300000);
  });
});

describe('computeInsights infection', () => {
  const heavy = computeInsights({
    interactions: [
      ...Array.from({ length: 10 }, (_, k) => on(`tail${k}`, 'like_post', T, 1)).flat(),
      ...on('three', 'like_post', T, 5),
      ...on('two', 'like_post', T, 10),
      ...on('big', 'like_post', T, 20),
    ],
    follows: new Set(['big', 'two']),
  });

  it('weights concentration, top-3 and parasocial pull', () => {
    expect(heavy.infection.concentration).toBeCloseTo(42 / 45);
    expect(heavy.infection.topThree).toBeCloseTo(35 / 45);
    expect(heavy.infection.parasocialShare).toBeCloseTo(15 / 45);
    expect(heavy.infection.index).toBe(76);
    expect(heavy.infection.band).toBe('high');
  });
  it('lists parasocial accounts from most to least engaged', () => {
    expect(heavy.parasocial.map((p) => p.account).slice(0, 3)).toEqual(['three', 'tail0', 'tail1']);
  });
});

describe('classification thresholds', () => {
  it.each([
    [1.5, 'creator'],
    [1.49, 'balanced'],
    [0.67, 'consumer'],
    [0.68, 'balanced'],
  ] as const)('leans %s towards %s', (ratio, leaning) => {
    expect(leaningOf(ratio)).toBe(leaning);
  });

  it.each([
    [66, 'high'],
    [65, 'medium'],
    [33, 'medium'],
    [32, 'low'],
  ] as const)('puts an infection index of %s in the %s band', (index, band) => {
    expect(infectionBandOf(index)).toBe(band);
  });

  it.each([
    [0.55, 'flat'],
    [0.56, 'rising'],
    [0.45, 'flat'],
    [0.44, 'falling'],
  ] as const)('reads top-3 share going from 0.5 to %s as %s', (last, trend) => {
    expect(trendOf(0.5, last)).toBe(trend);
  });
});

describe('computeInsights with no relationship data', () => {
  it.each([
    ['missing', undefined],
    ['empty', new Set<string>()],
  ])('flags %s follower/close-friends data', (_label, set) => {
    const bare = computeInsights({
      interactions: mk('x', 1),
      follows: new Set(),
      followers: set,
      closeFriends: set,
    });
    expect(bare.hasFollowerData).toBe(false);
    expect(bare.hasCloseFriendsData).toBe(false);
  });

  it('reports zeros, not NaN, for an empty export', () => {
    const empty = computeInsights({ interactions: [], follows: new Set() });
    expect(empty.influence).toEqual({ followerRatio: 0, leaning: 'consumer' });
    expect(empty.deadFollowsPct).toBe(0);
    expect(empty.bubble).toEqual({ mutualAttentionShare: 0, followedAttentionShare: 0 });
    expect(empty.infection).toEqual({
      index: 0,
      band: 'low',
      concentration: 0,
      topThree: 0,
      parasocialShare: 0,
    });
    expect(empty.temporal).toEqual({
      byHour: new Array(24).fill(0),
      busiestHour: 0,
      spanDays: 0,
      dated: 0,
      firstTs: 0,
      lastTs: 0,
    });
  });
});
