/** The most answers kept before starting again, so an app left open for weeks doesn't fill up with them. */
const MOST = 20_000;

/**
 * `work`, asked once for each text: later calls get the answer it gave. For small jobs on the same dates, names and
 * bank descriptions, which one change to the budget repeats thousands of times. Only for an answer that depends on
 * nothing but the text (never on the budget, or today).
 */
export function remember<T>(work: (text: string) => T): (text: string) => T {
  const known = new Map<string, T>();
  return (text) => {
    const had = known.get(text);
    if (had !== undefined || known.has(text)) return had as T;
    if (known.size >= MOST) known.clear();
    const answer = work(text);
    known.set(text, answer);
    return answer;
  };
}
