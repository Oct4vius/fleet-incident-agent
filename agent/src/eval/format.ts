// How eval numbers are written in reports and CLI output.

/** A rate as a whole percentage, e.g. "67%"; "n/a" when nothing applied. */
export const pct = (rate: number | null) => (rate === null ? "n/a" : `${Math.round(rate * 100)}%`);

/** A Brier score with three decimals; "n/a" when there were no diagnoses. */
export const brier = (score: number | null) => (score === null ? "n/a" : score.toFixed(3));
