import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { detectTikTok, parseTikTok } from '../../src/adapters/tiktok';

const sample = {
  'Profile And Settings': {
    Following: { Following: [{ Date: '2026-01-01 10:00:00', UserName: 'a' }, { UserName: 'b' }] },
    Follower: { FansList: [{ UserName: 'a' }, { UserName: 'c' }, {}, null] },
    'Block List': { BlockList: [{ UserName: 'x' }] },
  },
  'Likes and Favorites': {
    'Like List': {
      ItemFavoriteList: [
        { date: '2025-05-20 17:46:57', link: 'https://www.tiktokv.com/share/video/1/' },
      ],
    },
    'Favorite Videos': { FavoriteVideoList: [{ Date: '2024-12-31 23:59:59' }] },
  },
  Comment: { Comments: { CommentsList: [{ date: '2025-05-21 10:00:00', comment: 'hi' }] } },
  'Your Activity': { 'Watch History': { VideoList: [{ Date: '2025-05-19 12:00:00', Link: 'x' }] } },
};

async function zipOf(obj: unknown): Promise<JSZip> {
  const zip = new JSZip();
  zip.file('user_data_tiktok.json', JSON.stringify(obj));
  return zip;
}

describe('tiktok adapter', () => {
  it.each([
    ['user_data_tiktok.json', true],
    ['export/user_data_tiktok.json', true],
    ['user_data_tiktok.json.bak', false],
    ['whatever.json', false],
  ])('judges a zip holding only %s', async (path, expected) => {
    const zip = new JSZip();
    zip.file(path, '{}');
    expect(detectTikTok(zip)).toBe(expected);
  });

  it('parses relationships and activity volume', async () => {
    const s = await parseTikTok(await zipOf(sample));
    expect(s.following).toEqual(new Set(['a', 'b']));
    expect(s.followers).toEqual(new Set(['a', 'c']));
    expect(s.mutual).toBe(1);
    expect(s.blocked).toEqual(new Set(['x']));
    expect(s.hidden).toEqual({ watched: 1, likes: 1, comments: 1, favorites: 1 });
    expect(s.activity.total).toBe(4);
    expect(s.activity.byYear).toEqual([
      { year: 2024, count: 1 },
      { year: 2025, count: 3 },
    ]);
  });

  it('buckets activity by UTC weekday and hour and spans it', async () => {
    const { activity } = await parseTikTok(await zipOf(sample));
    const at = (slots: Record<number, number>, size: number) =>
      Array.from({ length: size }, (_, i) => slots[i] ?? 0);
    expect(activity.byWeekday).toEqual(at({ 1: 1, 2: 2, 3: 1 }, 7));
    expect(activity.byHour).toEqual(at({ 12: 1, 17: 1, 10: 1, 23: 1 }, 24));
    expect(activity.firstTs).toBe(Date.parse('2024-12-31T23:59:59Z') / 1000);
    expect(activity.lastTs).toBe(Date.parse('2025-05-21T10:00:00Z') / 1000);
  });

  it.each([
    ['an empty file', {}],
    ['sections set to null', { 'Profile And Settings': null, Comment: { Comments: null } }],
    ['sections of the wrong type', { 'Your Activity': { 'Watch History': { VideoList: 'x' } } }],
    [
      'entries without a usable date',
      { Comment: { Comments: { CommentsList: [null, {}, { date: 5 }, { date: 'garbage' }] } } },
    ],
  ])('copes with %s', async (_label, json) => {
    const s = await parseTikTok(await zipOf(json));
    expect(s.following).toEqual(new Set());
    expect(s.activity.total).toBe(0);
    expect(s.activity.byYear).toEqual([]);
    expect(s.activity.firstTs).toBe(0);
  });

  it('summarises an archive without the export file as empty', async () => {
    expect((await parseTikTok(new JSZip())).hidden).toEqual({
      watched: 0,
      likes: 0,
      comments: 0,
      favorites: 0,
    });
  });
});
