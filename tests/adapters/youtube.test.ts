import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import { youtubeAdapter } from '../../src/adapters/youtube';

interface WatchEntry {
  header: string;
  title: string;
  titleUrl: string;
  time: string;
  subtitles?: Array<{ name: string; url: string }>;
}

// A watched entry: the channel lives in subtitles[0] (name + /channel/ URL).
function watched(
  title: string,
  videoId: string,
  channel?: { name: string; id: string },
): WatchEntry {
  const e: WatchEntry = {
    header: 'YouTube',
    title: `Has visto ${title}`,
    titleUrl: `https://www.youtube.com/watch?v=${videoId}`,
    time: '2026-05-31T16:42:57.328Z',
  };
  if (channel)
    e.subtitles = [{ name: channel.name, url: `https://www.youtube.com/channel/${channel.id}` }];
  return e;
}

const CANAL_A = { name: 'Canal A', id: 'UCaaa-1' };
const CANAL_B = { name: 'Canal B', id: 'UCaaa_2' };

const history = [
  watched('vid uno', 'v1', CANAL_A),
  watched('vid dos', 'v2', CANAL_A),
  watched('vid tres', 'v3', CANAL_B),
  watched('un anuncio', 'v4'), // no subtitles → unattributed
];

// Spanish-localized headers; the channel the user renamed (UCaaa-1) keeps a new title here.
const subscriptionsCsv =
  'ID del canal,URL del canal,Título del canal\n' +
  'UCaaa-1,http://www.youtube.com/channel/UCaaa-1,Canal A Renombrado\n' +
  'UCaaa_2,http://www.youtube.com/channel/UCaaa_2,Canal B\n' +
  '\n' +
  'not,a subscription\r\n' +
  'UCCCC,http://www.youtube.com/channel/UCCCC,"Canal, con coma"\n';

// Search history looks almost identical (header + watch?v= titleUrl) but carries no
// channel subtitles. It must NOT be mistaken for the watch history.
const searchHistory = [
  {
    header: 'YouTube',
    title: 'Has buscado gatos',
    titleUrl: 'https://www.youtube.com/results?search_query=gatos',
    time: '2026-05-30T10:00:00Z',
  },
  {
    header: 'YouTube',
    title: 'Has visto un vídeo buscado',
    titleUrl: 'https://www.youtube.com/watch?v=zzz',
    time: '2026-05-30T10:01:00Z',
  },
];

// Spanish folder/file names — proves we never hardcode localized paths. Search history
// is inserted FIRST so a naive "first matching JSON" would grab the wrong file.
function spanishZip(): JSZip {
  const zip = new JSZip();
  const base = 'Takeout/YouTube y YouTube Music';
  zip.file(`${base}/historial/historial-de-búsqueda.json`, JSON.stringify(searchHistory));
  zip.file(`${base}/historial/historial-de-reproducciones.json`, JSON.stringify(history));
  zip.file(`${base}/suscripciones/suscripciones.csv`, subscriptionsCsv);
  return zip;
}

// English folder/file names — same export, different locale.
function englishZip(): JSZip {
  const zip = new JSZip();
  const base = 'Takeout/YouTube and YouTube Music';
  zip.file(`${base}/history/search-history.json`, JSON.stringify(searchHistory));
  zip.file(`${base}/history/watch-history.json`, JSON.stringify(history));
  zip.file(`${base}/subscriptions/subscriptions.csv`, subscriptionsCsv);
  return zip;
}

describe('youtube adapter', () => {
  it('detects a YouTube Takeout by structure, not by path', async () => {
    expect(youtubeAdapter.detect(spanishZip())).toBe(true);
    expect(youtubeAdapter.detect(englishZip())).toBe(true);
    const other = new JSZip();
    other.file('whatever.json', '{}');
    expect(youtubeAdapter.detect(other)).toBe(false);
  });

  it('turns watch history into channel-attributed interactions', async () => {
    const data = await youtubeAdapter.parse(spanishZip());
    expect(data.interactions).toHaveLength(3);
    expect(data.interactions.every((i) => i.kind === 'watch')).toBe(true);
    const byAccount = data.interactions.reduce<Record<string, number>>((m, i) => {
      m[i.account] = (m[i.account] ?? 0) + 1;
      return m;
    }, {});
    expect(byAccount).toEqual({ 'Canal A': 2, 'Canal B': 1 });
    expect(data.interactions[0].timestamp).toBe(
      Math.floor(Date.parse('2026-05-31T16:42:57.328Z') / 1000),
    );
  });

  it('counts entries without a channel as unattributed', async () => {
    const data = await youtubeAdapter.parse(spanishZip());
    expect(data.unattributed).toBe(1);
  });

  it('reads subscriptions as follows, reconciling renamed channels by ID', async () => {
    const data = await youtubeAdapter.parse(spanishZip());
    // UCaaa-1 reconciled to its watch-history name (not the renamed title), UCaaa_2 by title,
    // UCCCC (quoted comma) by title. No followers list in Takeout.
    expect(data.follows).toEqual(new Set(['Canal A', 'Canal B', 'Canal, con coma']));
    expect(data.followers).toBeUndefined();
  });

  it('is locale-independent (English paths parse identically)', async () => {
    const es = await youtubeAdapter.parse(spanishZip());
    const en = await youtubeAdapter.parse(englishZip());
    expect(en.interactions).toHaveLength(es.interactions.length);
    expect(en.follows).toEqual(es.follows);
    expect(en.unattributed).toBe(es.unattributed);
  });

  it('names a corrupt JSON file instead of silently losing the watch history', async () => {
    const zip = spanishZip();
    const path = 'Takeout/YouTube y YouTube Music/historial/historial-de-reproducciones.json';
    zip.file(path, '[{"header": "YouTube", "subti');
    const data = await youtubeAdapter.parse(zip);
    expect(data.unreadable).toEqual([path]);
    expect(data.interactions).toHaveLength(0);
  });

  it('reports no unreadable files for a clean Takeout', async () => {
    const data = await youtubeAdapter.parse(spanishZip());
    expect(data.unreadable).toEqual([]);
  });

  it('identifies itself', () => {
    expect(youtubeAdapter).toMatchObject({ id: 'youtube', label: 'YouTube' });
  });

  it.each([
    ['YouTube/x.json', true],
    ['Takeout/YouTube y YouTube Music/x.json', true],
    ['MyYouTube/x.json', false],
    ['Takeout/Drive/x.json', false],
  ])('detects a zip holding only %s: %s', (path, expected) => {
    const zip = new JSZip();
    zip.file(path, '[]');
    expect(youtubeAdapter.detect(zip)).toBe(expected);
  });
});

describe('youtube adapter file discovery', () => {
  const yt = 'Takeout/YouTube/';
  const one = (name: string, channel: string) => [
    { header: 'YouTube', subtitles: [{ name, url: `https://www.youtube.com/channel/${channel}` }] },
  ];
  const accountsOf = async (files: Record<string, string>) => {
    const zip = new JSZip();
    for (const [path, text] of Object.entries(files)) zip.file(path, text);
    const data = await youtubeAdapter.parse(zip);
    return [data.interactions.map((i) => i.account), [...data.follows]];
  };
  const csv = 'h1,h2,h3\nUCx,http://www.youtube.com/channel/UCx,  Sub X \n';

  it.each([
    [
      'a JSON outside any YouTube or Takeout folder',
      { 'Other/watch.json': JSON.stringify(one('A', 'UCa')) },
      [],
    ],
    [
      'a watch history under Takeout without a YouTube folder',
      { 'Zip/Takeout/Other/w.json': JSON.stringify(one('A', 'UCa')) },
      ['A'],
    ],
    ['a root YouTube folder', { 'YouTube/w.JSON': JSON.stringify(one('A', 'UCa')) }, ['A']],
    ['a JSON array without any channel', { [`${yt}search.json`]: '[{"header":"YouTube"}]' }, []],
    ['a non-array JSON', { [`${yt}x.json`]: '{"a":1}' }, []],
    [
      'entries that are null, bare or without a channel',
      { [`${yt}w.json`]: JSON.stringify([null, 5, {}, { subtitles: [] }, ...one('A', 'UCa')]) },
      ['A'],
    ],
    [
      'the first file when two tie',
      {
        [`${yt}1.json`]: JSON.stringify(one('First', 'UCf')),
        [`${yt}2.json`]: JSON.stringify(one('Second', 'UCs')),
      },
      ['First'],
    ],
    [
      'the file with the most channels',
      {
        [`${yt}1.json`]: JSON.stringify([...one('Few', 'UCf'), {}, {}, {}]),
        [`${yt}2.json`]: JSON.stringify([...one('Many', 'UCm'), ...one('Many', 'UCm')]),
      },
      ['Many', 'Many'],
    ],
  ])('picks the watch history from %s', async (_label, files, expected) => {
    expect((await accountsOf(files))[0]).toEqual(expected);
  });

  it.each([
    ['a CSV outside any YouTube folder', { 'Other/subs.csv': csv }, []],
    ['a non-CSV file in the YouTube folder', { [`${yt}subs.txt`]: csv }, []],
    ['an upper-case extension', { [`${yt}subs.CSV`]: csv }, ['Sub X']],
    ['a Takeout folder without a YouTube one', { 'Zip/Takeout/Other/subs.csv': csv }, ['Sub X']],
    ['a CSV without any channel URL', { [`${yt}other.csv`]: 'a,b\nc,d\n' }, []],
    [
      'the first CSV that holds channels',
      { [`${yt}a.csv`]: 'a,b\nc,d\n', [`${yt}b.csv`]: csv },
      ['Sub X'],
    ],
    [
      'a subscription without a title',
      { [`${yt}s.csv`]: 'h,u\nUCy,http://www.youtube.com/channel/UCy\n' },
      [''],
    ],
  ])('reads subscriptions from %s', async (_label, files, expected) => {
    expect((await accountsOf(files))[1]).toEqual(expected);
  });

  it('keeps the first name a channel was watched under', async () => {
    const history = [...one('Old name', 'UCx'), ...one('New name', 'UCx')];
    const result = await accountsOf({
      [`${yt}w.json`]: JSON.stringify(history),
      [`${yt}s.csv`]: csv,
    });
    expect(result[1]).toEqual(['Old name']);
  });

  it('keeps interactions whose channel has no URL', async () => {
    const history = [...one('A', 'UCa'), { subtitles: [{ name: 'No URL' }] }];
    expect((await accountsOf({ [`${yt}w.json`]: JSON.stringify(history) }))[0]).toEqual([
      'A',
      'No URL',
    ]);
  });

  it('has no history and no follows when the Takeout holds neither', async () => {
    const zip = new JSZip().file(`${yt}notes.txt`, 'x');
    expect(await youtubeAdapter.parse(zip)).toEqual({
      interactions: [],
      follows: new Set(),
      unattributed: 0,
      unreadable: [],
    });
  });

  it('names an unreadable subscriptions file and carries on', async () => {
    const zip = new JSZip();
    zip.file(`${yt}s.csv`, csv);
    vi.spyOn(zip.files[`${yt}s.csv`], 'async').mockRejectedValue(new Error('corrupt'));
    const data = await youtubeAdapter.parse(zip);
    expect(data.unreadable).toEqual([`${yt}s.csv`]);
    expect(data.follows).toEqual(new Set());
  });
});
