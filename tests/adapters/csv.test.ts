import { describe, expect, it } from 'vitest';
import { parseCsvRow } from '../../src/adapters/csv';

describe('parseCsvRow', () => {
  it.each([
    ['a,b,c', ['a', 'b', 'c']],
    ['', ['']],
    ['a,,c', ['a', '', 'c']],
    ['"a,b",c', ['a,b', 'c']],
    ['"a",b', ['a', 'b']],
    ['"he said ""hi""",x', ['he said "hi"', 'x']],
    ['a,"b', ['a', 'b']],
  ])('splits %j', (line, fields) => {
    expect(parseCsvRow(line)).toEqual(fields);
  });
});
