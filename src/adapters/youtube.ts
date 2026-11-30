import type JSZip from 'jszip';
import type { Interaction, NormalizedData } from '../schema';
import { parseCsvRow } from './csv';
import { readJson, readText } from './zip-read';

/**
 * YouTube (Google Takeout). Folder and file names are localized to the account's
 * language, so everything is located by STRUCTURE, never by path. Watch history
 * attributes a channel per video (`subtitles[0]`), and subscriptions are the follows;
 * comments / liked videos carry only a video id, so they are not attributable here.
 */

interface WatchEntry {
  header?: string;
  titleUrl?: string;
  subtitles?: Array<{ name?: string; url?: string }>;
  time?: string;
}

/** Extract a channel id (UC…) from a /channel/ URL. */
function channelId(url: string | undefined): string | null {
  const m = url?.match(/\/channel\/(UC[\w-]+)/);
  return m ? m[1] : null;
}

/**
 * How many entries attribute a channel (`subtitles[].url` → /channel/). Search history
 * and watch history both carry `header` + `watch?v=` titleUrls, so channel attribution
 * is what tells them apart — only the watch history has it in bulk.
 */
function channelAttributedCount(json: unknown): number {
  if (!Array.isArray(json)) return 0;
  const isAttributed = (e: WatchEntry | null) => channelId(e?.subtitles?.[0]?.url) !== null;
  return json.filter(isAttributed).length;
}

const YOUTUBE_FOLDER = /(^|\/)YouTube[^/]*\//i;
const isYouTubePath = (p: string) => YOUTUBE_FOLDER.test(p) || /\/Takeout\//i.test(p);

/**
 * Find the watch-history JSON by content, not by its (localized) name: among all
 * YouTube JSON arrays, pick the one with the most channel-attributed entries.
 */
async function findWatchHistory(
  zip: JSZip,
  unreadable: string[],
): Promise<Array<WatchEntry | null> | null> {
  let best: Array<WatchEntry | null> | null = null;
  let bestScore = 0;
  for (const path of Object.keys(zip.files)) {
    if (!path.toLowerCase().endsWith('.json') || !isYouTubePath(path)) continue;
    const json = await readJson(zip, path, unreadable);
    const score = channelAttributedCount(json);
    if (score > bestScore) {
      bestScore = score;
      best = json as Array<WatchEntry | null>;
    }
  }
  return best;
}

/** Find the subscriptions CSV by structure: a row whose 2nd column is a /channel/ URL. */
async function findSubscriptions(
  zip: JSZip,
  unreadable: string[],
): Promise<Array<[string, string]>> {
  for (const path of Object.keys(zip.files)) {
    if (!path.toLowerCase().endsWith('.csv') || !isYouTubePath(path)) continue;
    const text = await readText(zip, path, unreadable);
    if (text === null) continue;
    const subscriptions = text
      .split(/\r?\n/)
      .map(parseCsvRow)
      .flatMap((r): Array<[string, string]> => {
        const id = channelId(r[1]);
        return id ? [[id, (r[2] ?? '').trim()]] : [];
      });
    if (subscriptions.length > 0) return subscriptions;
  }
  return [];
}

export const youtubeAdapter = {
  id: 'youtube',
  label: 'YouTube',

  // A YouTube Takeout always has a "YouTube …" folder (localized suffix, stable prefix).
  detect(zip: JSZip): boolean {
    return Object.keys(zip.files).some((p) => YOUTUBE_FOLDER.test(p));
  },

  async parse(zip: JSZip): Promise<NormalizedData> {
    const unreadable: string[] = [];
    const history = (await findWatchHistory(zip, unreadable)) ?? [];

    const interactions: Interaction[] = [];
    let unattributed = 0;
    const idToName = new Map<string, string>();

    for (const entry of history) {
      const { subtitles, time }: WatchEntry = entry ?? {};
      const sub = subtitles?.[0];
      if (!sub?.name) {
        unattributed++;
        continue;
      }
      const account = sub.name;
      const id = channelId(sub.url);
      if (id && !idToName.has(id)) idToName.set(id, account);
      const ts = time ? Math.floor(Date.parse(time) / 1000) : 0;
      interactions.push({ account, kind: 'watch', timestamp: Number.isNaN(ts) ? 0 : ts });
    }

    // Subscriptions → follows, reconciled to the watch-history name when the id is known
    // (survives channel renames so follow-vs-engage stays accurate).
    const follows = new Set<string>();
    for (const [id, title] of await findSubscriptions(zip, unreadable)) {
      follows.add(idToName.get(id) ?? title);
    }

    return { interactions, follows, unattributed, unreadable };
  },
};
