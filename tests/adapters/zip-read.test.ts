import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import { readJson, readText } from '../../src/adapters/zip-read';

const zipWith = (text: string) => new JSZip().file('a.json', text);

describe('zip-read', () => {
  it('reads text and parsed JSON without flagging anything', async () => {
    const unreadable: string[] = [];
    expect(await readText(zipWith('{"a":1}'), 'a.json', unreadable)).toBe('{"a":1}');
    expect(await readJson(zipWith('{"a":1}'), 'a.json', unreadable)).toEqual({ a: 1 });
    expect(unreadable).toEqual([]);
  });

  it.each([
    ['text that cannot be read', readText],
    ['JSON that cannot be read', readJson],
  ])('flags %s', async (_label, read) => {
    const zip = zipWith('{}');
    vi.spyOn(zip.files['a.json'], 'async').mockRejectedValue(new Error('corrupt'));
    const unreadable: string[] = [];
    expect(await read(zip, 'a.json', unreadable)).toBeNull();
    expect(unreadable).toEqual(['a.json']);
  });

  it('flags JSON that cannot be parsed', async () => {
    const unreadable: string[] = [];
    expect(await readJson(zipWith('{"a'), 'a.json', unreadable)).toBeNull();
    expect(unreadable).toEqual(['a.json']);
  });
});
