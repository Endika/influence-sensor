import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
  accountOf,
  entriesToInteractions,
  extractAccountSet,
  extractFollows,
  instagramAdapter,
  usernameFromUrl,
} from '../../src/adapters/instagram';

const fixturesDir = join(__dirname, '../fixtures/instagram');
const fix = (name: string) => JSON.parse(readFileSync(join(fixturesDir, name), 'utf8'));

describe('usernameFromUrl', () => {
  it('extracts the author from a story URL', () => {
    expect(usernameFromUrl('https://www.instagram.com/stories/ruben.mnzr/123')).toBe('ruben.mnzr');
  });
  it.each(['p', 'reel', 'reels', 'tv', 'explore', 's', 'stories', 'share', 'accounts', 'REEL'])(
    'returns null for the non-profile path /%s/',
    (segment) => {
      expect(usernameFromUrl(`https://www.instagram.com/${segment}/`)).toBeNull();
    },
  );
  it.each([
    ['https://www.instagram.com/some_user/', 'some_user'],
    ['https://www.instagram.com/some_user', 'some_user'],
    ['https://www.instagram.com/some_user?hl=es', 'some_user'],
    ['https://www.instagram.com/stories/caf%C3%A9/1', 'café'],
    ['https://www.instagram.com/caf%C3%A9/', 'café'],
  ])('extracts the username from %s', (url, user) => {
    expect(usernameFromUrl(url)).toBe(user);
  });
  it('returns null for empty input', () => {
    expect(usernameFromUrl('')).toBeNull();
    expect(usernameFromUrl(null)).toBeNull();
  });
});

describe('accountOf', () => {
  it('reads the title (old likes / liked comments format)', () => {
    expect(accountOf({ title: 'wildsoulwolves' })).toBe('wildsoulwolves');
  });
  it('reads a story author from label_values', () => {
    expect(
      accountOf({
        label_values: [{ label: 'URL', href: 'https://www.instagram.com/stories/foo/' }],
      }),
    ).toBe('foo');
  });
  it('returns null for a liked post whose author the export omits', () => {
    expect(
      accountOf({ label_values: [{ label: 'URL', href: 'https://www.instagram.com/reel/X/' }] }),
    ).toBeNull();
  });
  it('reads the media owner of a comment', () => {
    expect(accountOf({ string_map_data: { 'Media Owner': { value: 'owner_x' } } })).toBe('owner_x');
  });
  const storyUrl = 'https://www.instagram.com/stories/url_user/1';
  it.each([
    ['nothing', null, null],
    ['undefined', undefined, null],
    ['an empty title and no other field', { title: '' }, null],
    ['a title that is not a string', { title: 5 }, null],
    ['a string_map_data without a media owner', { string_map_data: { Time: {} } }, null],
    ['the "Username" label', { label_values: [{ label: 'Username', value: 'plain' }] }, 'plain'],
    [
      'a label that holds no username',
      { label_values: [{ label: 'Name', value: 'Some One' }] },
      null,
    ],
    ['a labelled value without its label', { label_values: [{ value: 'plain' }] }, null],
    ['a hole in label_values', { label_values: [undefined, { href: storyUrl }] }, 'url_user'],
    ['a profile URL in value', { label_values: [{ label: 'URL', value: storyUrl }] }, 'url_user'],
    [
      'a value URL over an href',
      { label_values: [{ value: storyUrl, href: 'https://www.instagram.com/stories/other/' }] },
      'url_user',
    ],
    ['a legacy string_list_data value', { string_list_data: [{ value: 'legacy' }] }, 'legacy'],
    ['an empty string_list_data', { string_list_data: [] }, null],
  ])('resolves %s', (_label, entry, expected) => {
    expect(accountOf(entry)).toBe(expected);
  });
});

describe('timestamps', () => {
  const stampOf = (entry: object) =>
    entriesToInteractions([{ title: 'u', ...entry }], 'saved').interactions[0].timestamp;
  it.each([
    ['its own timestamp', { timestamp: 5, string_list_data: [{ timestamp: 6 }] }, 5],
    ['the first string_list_data entry', { string_list_data: [{ timestamp: 6 }] }, 6],
    ['the Time field', { string_map_data: { Time: { timestamp: 7 } } }, 7],
    ['nothing at all', {}, 0],
    ['an empty string_list_data', { string_list_data: [] }, 0],
    ['a string_map_data without Time', { string_map_data: {} }, 0],
  ])('reads %s', (_label, entry, expected) => {
    expect(stampOf(entry)).toBe(expected);
  });
});

describe('payload shape', () => {
  it.each([
    ['a bare array', [{ title: 'a' }]],
    ['an object around the array', { relationships_following: [{ title: 'a' }] }],
    ['an object with a non-array field first', { meta: 'x', items: [{ title: 'a' }] }],
  ])('finds the entries in %s', (_label, json) => {
    expect(extractAccountSet(json)).toEqual(new Set(['a']));
  });
  it.each([[null], [{}], [{ meta: 'x' }], [42]])('finds nothing in %j', (json) => {
    expect(extractAccountSet(json)).toEqual(new Set());
    expect(entriesToInteractions(json, 'saved')).toEqual({ interactions: [], unattributed: 0 });
  });
  it('skips entries whose account the export omits', () => {
    expect(extractAccountSet(fix('liked_posts.json'))).toEqual(new Set());
  });
});

describe('extractFollows', () => {
  it('reads the following list from the new-format title field', () => {
    expect(extractFollows(fix('following.json'))).toEqual(
      new Set(['acc_followed', 'acc_unengaged']),
    );
  });
  it('falls back to string_list_data value for the old format', () => {
    const oldFormat = {
      relationships_following: [
        { title: '', string_list_data: [{ value: 'legacy_user', timestamp: 1 }] },
      ],
    };
    expect(extractFollows(oldFormat)).toEqual(new Set(['legacy_user']));
  });
});

describe('entriesToInteractions', () => {
  it('attributes story likes and counts nothing as lost', () => {
    const res = entriesToInteractions(fix('story_likes.json'), 'story_like');
    expect(res.interactions.map((i) => i.account)).toEqual(['story_user', 'acc_followed']);
    expect(res.unattributed).toBe(0);
  });
  it('counts liked posts as unattributed because the author is missing', () => {
    const res = entriesToInteractions(fix('liked_posts.json'), 'like_post');
    expect(res.interactions).toHaveLength(0);
    expect(res.unattributed).toBe(2);
  });
});

async function buildZip(): Promise<JSZip> {
  const zip = new JSZip();
  const put = (path: string, file: string) =>
    zip.file(path, readFileSync(join(fixturesDir, file), 'utf8'));
  put('your_instagram_activity/likes/liked_posts.json', 'liked_posts.json');
  put('your_instagram_activity/likes/liked_comments.json', 'liked_comments.json');
  put('your_instagram_activity/story_interactions/story_likes.json', 'story_likes.json');
  put('your_instagram_activity/comments/post_comments_1.json', 'post_comments_1.json');
  put('your_instagram_activity/story_interactions/polls.json', 'polls.json');
  put('connections/followers_and_following/following.json', 'following.json');
  put('connections/followers_and_following/followers_1.json', 'followers_1.json');
  put('connections/followers_and_following/close_friends.json', 'close_friends.json');
  return zip;
}

describe('instagramAdapter.detect', () => {
  it('recognizes an Instagram export by its file layout', async () => {
    expect(instagramAdapter.detect(await buildZip())).toBe(true);
  });
  it('rejects an unrelated zip', async () => {
    const zip = new JSZip();
    zip.file('random.txt', 'hello');
    expect(instagramAdapter.detect(zip)).toBe(false);
  });
  it.each([
    ['likes/liked_posts.json', true],
    ['your_instagram_activity/x.json', true],
    ['connections/followers_and_following/x.json', true],
    ['likes/liked_posts.json.bak', false],
  ])('judges a zip holding only %s', (path, expected) => {
    const zip = new JSZip();
    zip.file(path, '[]');
    expect(instagramAdapter.detect(zip)).toBe(expected);
  });
  it('identifies itself', () => {
    expect(instagramAdapter).toMatchObject({ id: 'instagram', label: 'Instagram' });
  });
});

describe('instagramAdapter.parse section routing', () => {
  const entries = JSON.stringify([{ title: 'u', timestamp: 1 }]);
  const parsedKinds = async (path: string) => {
    const zip = new JSZip();
    zip.file(path, entries);
    return (await instagramAdapter.parse(zip)).interactions.map((i) => i.kind);
  };
  it.each([
    ['likes/liked_posts.json', 'like_post'],
    ['likes/liked_comments.json', 'like_comment'],
    ['stories/story_likes.json', 'story_like'],
    ['stories/polls.json', 'story_poll'],
    ['stories/emoji_sliders.json', 'story_slider'],
    ['stories/story_reaction_sticker_reactions.json', 'story_reaction'],
    ['stories/avatar_story_reactions.json', 'story_reaction'],
    ['saved/saved_posts.json', 'saved'],
    ['activity/comments/post_comments_1.json', 'comment'],
    ['activity/comments/reels_comments.json', 'comment'],
  ])('reads %s as %s', async (path, kind) => {
    expect(await parsedKinds(path)).toEqual([kind]);
  });
  it.each([
    'post_comments_1.json',
    'activity/comments/post_comments_1.json.bak',
    'activity/comments/other.json',
    'likes/old_liked_posts.json.txt',
  ])('skips %s', async (path) => {
    expect(await parsedKinds(path)).toEqual([]);
  });

  const followerPaths = async (path: string) => {
    const zip = new JSZip();
    zip.file(path, JSON.stringify([{ title: 'f' }]));
    return (await instagramAdapter.parse(zip)).followers;
  };
  it.each([
    ['connections/followers_1.json', true],
    ['connections/followers_12.json', true],
    ['connections/followers.json', true],
    ['followers.json', true],
    ['connections/followers_1.json.bak', false],
    ['connections/notfollowers_1.json', false],
    ['connections/followers_x.json', false],
  ])('reads followers from %s: %s', async (path, read) => {
    expect(await followerPaths(path)).toEqual(new Set(read ? ['f'] : []));
  });
});

describe('instagramAdapter.parse', () => {
  it('aggregates attributable interactions across sections and reports the rest', async () => {
    const data = await instagramAdapter.parse(await buildZip());
    // 2 story likes + 1 liked comment + 1 comment + 1 poll = 5 attributable; 2 liked posts lost.
    expect(data.interactions).toHaveLength(5);
    expect(data.unattributed).toBe(2);
    const accounts = new Set(data.interactions.map((i) => i.account));
    expect(accounts).toEqual(
      new Set(['story_user', 'acc_followed', 'comment_liker', 'comment_owner', 'poll_user']),
    );
  });

  it('parses relationships: follows, followers and close friends', async () => {
    const data = await instagramAdapter.parse(await buildZip());
    expect(data.follows).toEqual(new Set(['acc_followed', 'acc_unengaged']));
    expect(data.followers).toEqual(new Set(['follower_a', 'acc_followed']));
    expect(data.closeFriends).toEqual(new Set(['cf_user']));
  });
});

describe('instagramAdapter.parse with corrupt sections', () => {
  it('names every unreadable section and still parses the rest', async () => {
    const zip = await buildZip();
    zip.file('your_instagram_activity/story_interactions/story_likes.json', '[{"title": "cut');
    zip.file('connections/followers_and_following/followers_1.json', 'not json');
    const data = await instagramAdapter.parse(zip);
    expect(data.unreadable).toEqual([
      'your_instagram_activity/story_interactions/story_likes.json',
      'connections/followers_and_following/followers_1.json',
    ]);
    // The 2 story likes are gone; the other 3 attributable interactions remain.
    expect(data.interactions).toHaveLength(3);
    expect(data.follows).toEqual(new Set(['acc_followed', 'acc_unengaged']));
  });

  it('reports no unreadable sections for a clean export', async () => {
    const data = await instagramAdapter.parse(await buildZip());
    expect(data.unreadable).toEqual([]);
  });
});

describe('extractAccountSet', () => {
  it('reads close-friends usernames from the "Nombre de usuario" label', () => {
    expect(extractAccountSet(fix('close_friends.json'))).toEqual(new Set(['cf_user']));
  });
});
