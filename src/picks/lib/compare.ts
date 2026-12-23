import { summarize, type Picks } from './bracket';

export interface ComparisonRow {
  label: string;
  mine: readonly string[];
  theirs: readonly string[];
  /** Teams both picked for this line. */
  shared: readonly string[];
}

/** Two finished runs line by line, headline first. */
export function comparePicks(mine: Picks, theirs: Picks): ComparisonRow[] {
  const a = summarize(mine);
  const b = summarize(theirs);
  if (!a || !b) return [];
  const row = (label: string, left: readonly string[], right: readonly string[]): ComparisonRow => {
    const shared = left.filter((code) => right.includes(code));
    // Shared teams first and in the same order, so agreement reads straight across.
    const sort = (list: readonly string[]) => [...shared, ...list.filter((c) => !shared.includes(c))];
    return { label, mine: sort(left), theirs: sort(right), shared };
  };
  return [
    row('Gold', [a.champion], [b.champion]),
    row('Silver', [a.silver], [b.silver]),
    row('Bronze', [a.bronze], [b.bronze]),
    row('Semifinals', a.semifinalists, b.semifinalists),
    row('Quarterfinals', a.quarterfinalists, b.quarterfinalists),
    row('Relegated', [a.relegated], [b.relegated]),
  ];
}
