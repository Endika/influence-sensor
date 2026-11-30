import { describe, expect, it } from 'vitest';
import type { Report } from '../../src/report-model';
import { toGraphData } from '../../src/ui/graph-data';

const report = {
  accounts: [
    { account: 'big', interactions: 3, share: 0.75, followed: true, mutual: true },
    { account: 'followedOnly', interactions: 2, share: 0.5, followed: true, mutual: false },
    { account: 'leak', interactions: 1, share: 0.25, followed: false, mutual: false },
  ],
} as Report;

describe('toGraphData', () => {
  it('puts the user at the center and one node per account', () => {
    const { nodes, links } = toGraphData(report, 20);
    expect(nodes[0]).toEqual({
      id: '__you__',
      label: 'You',
      center: true,
      radius: 40,
      category: 'you',
    });
    expect(nodes.slice(1).every((n) => !n.center)).toBe(true);
    expect(nodes).toHaveLength(4);
    expect(links).toEqual([
      { source: '__you__', target: 'big', weight: 0.75 },
      { source: '__you__', target: 'followedOnly', weight: 0.5 },
      { source: '__you__', target: 'leak', weight: 0.25 },
    ]);
  });

  it('categorizes each account node as mutual, followed or leak', () => {
    const { nodes } = toGraphData(report, 20);
    const cat = (id: string) => nodes.find((n) => n.id === id)!.category;
    expect(cat('big')).toBe('mutual');
    expect(cat('followedOnly')).toBe('followed');
    expect(cat('leak')).toBe('leak');
  });

  it('scales radii by the square root of the share relative to the largest', () => {
    const radius = (id: string) => toGraphData(report, 20).nodes.find((n) => n.id === id)!.radius;
    expect(radius('big')).toBe(40);
    expect(radius('followedOnly')).toBeCloseTo(6 + 34 * Math.sqrt(2 / 3));
    expect(radius('leak')).toBeCloseTo(6 + 34 * Math.sqrt(1 / 3));
  });

  it('gives the minimum radius when no account has any share', () => {
    const idle = {
      accounts: [{ account: 'a', interactions: 0, share: 0, followed: true, mutual: false }],
    } as Report;
    expect(toGraphData(idle, 20).nodes[1].radius).toBe(6);
  });

  it('limits to the top N accounts', () => {
    const many = {
      accounts: Array.from({ length: 50 }, (_, i) => ({
        account: `a${i}`,
        interactions: 50 - i,
        share: 0.02,
        followed: true,
      })),
    } as Report;
    expect(toGraphData(many, 20).nodes).toHaveLength(21); // 20 + center
  });
});
