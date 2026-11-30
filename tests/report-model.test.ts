import { describe, expect, it } from 'vitest';
import { analyze } from '../src/report-model';
import type { NormalizedData } from '../src/schema';

function build(): NormalizedData {
  return {
    interactions: [
      { account: 'small', kind: 'like_post', timestamp: 13 },
      { account: 'big', kind: 'like_post', timestamp: 10 },
      { account: 'big', kind: 'like_post', timestamp: 11 },
      { account: 'big', kind: 'comment', timestamp: 12 },
    ],
    follows: new Set(['big', 'never_engaged']),
    followers: new Set(['big', 'small']),
  };
}

describe('analyze', () => {
  it('never reports a mutual follow without a follower list', () => {
    expect(analyze({ ...build(), followers: undefined }).accounts.map((a) => a.mutual)).toEqual([
      false,
      false,
    ]);
  });

  it('passes through what the export could not attribute or read', () => {
    const r = analyze({ ...build(), unattributed: 5, unreadable: ['a.json'] });
    expect(r.unattributed).toBe(5);
    expect(r.unreadable).toEqual(['a.json']);
    expect(analyze(build())).toMatchObject({ unattributed: 0, unreadable: [] });
  });

  it('assembles a complete report', () => {
    const r = analyze(build());
    expect(r.totalInteractions).toBe(4);
    expect(r.totalFollows).toBe(2);
    expect(r.uniqueAccountsEngaged).toBe(2);
    expect(r.accounts[0]).toEqual({
      account: 'big',
      interactions: 3,
      share: 0.75,
      followed: true,
      mutual: true,
    });
    expect(r.accounts[1]).toEqual({
      account: 'small',
      interactions: 1,
      share: 0.25,
      followed: false,
      mutual: false,
    });
    expect(r.health).toMatchObject({ score: 41, band: 'Moderate' });
    expect(r.hhi).toBeCloseTo(0.625);
    expect(r.gini).toBeCloseTo(0.25);
    expect(r.entropy).toBeCloseTo(0.8113);
    expect(r.topTenShare).toBe(1);
    expect(r.followVsEngage).toEqual({
      followedIgnored: 1,
      followedEngaged: 1,
      engagedNotFollowed: 1,
    });
  });
});
