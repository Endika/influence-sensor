import type JSZip from 'jszip';

/** Read a file's text, recording its path in `unreadable` when it is corrupt. */
export async function readText(
  zip: JSZip,
  path: string,
  unreadable: string[],
): Promise<string | null> {
  try {
    return await zip.files[path].async('string');
  } catch {
    unreadable.push(path);
    return null;
  }
}

/** Parse a JSON file, recording its path in `unreadable` when it is corrupt. */
export async function readJson(zip: JSZip, path: string, unreadable: string[]): Promise<unknown> {
  try {
    return JSON.parse(await zip.files[path].async('string'));
  } catch {
    unreadable.push(path);
    return null;
  }
}
