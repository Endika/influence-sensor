import { describe, expect, it } from 'vitest';
import { parseCsvRow } from '../../src/adapters/csv';

describe('parseCsvRow', () => {
  it.each([['"he said ""hi""",x', ['he said "hi"', 'x']]])('splits %j', (line, fields) => {
    expect(parseCsvRow(line)).toEqual(fields);
  });
});
