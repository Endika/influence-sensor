export interface TimeSpan {
  first: number;
  last: number;
}

export const NO_SPAN: TimeSpan = { first: 0, last: 0 };

/** Grow a span of unix seconds to include `ts`; an empty span (first = 0) adopts it. */
export function widen(span: TimeSpan, ts: number): TimeSpan {
  return {
    first: span.first === 0 ? ts : Math.min(span.first, ts),
    last: Math.max(span.last, ts),
  };
}
