import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Budget } from '../../core/types';
import { PeriodProvider } from '../../state/period';
import { fullBudget } from '../../testing/fullBudget';
import { SavingsPage } from './SavingsPage';

const now = vi.hoisted(() => ({ budget: undefined as Budget | undefined }));
vi.mock('../../state/store', () => ({ useBudget: () => ({ budget: now.budget, update: () => {} }) }));
beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-12-24T01:00:00Z') }); });
afterEach(() => { vi.useRealTimers(); });

/** The page as it opens. (What's folded away isn't drawn until it's opened.) */
const draw = (b: Budget) => { now.budget = b; return renderToString(createElement(PeriodProvider, null, createElement(SavingsPage))); };

it('has every graph in view as it opens, with nothing to tap first', () => {
  const b = fullBudget();
  b.savings!.push({ id: 'odds', name: 'Odds and ends', accountId: 'rainy', balance: 0, asOf: '2026-12-19' });
  const graphs = [...draw(b).matchAll(/<\w+ [^>]*role="img"[^>]*>/g)].map(([tag]) => tag.match(/aria-label="([^"]*)"/)![1]);
  expect(graphs).toEqual([
    'Me 24%, Sam 19%, Not assigned 8%, Paid from the fund 12%, To go 38%', // the wedding: who's covered what
    'Venue 39%, Food and drink 35%, Attire 14%, Other 11%', // and what it goes on
    'Saved 36%, To go 64%', 'Nothing in it yet', // a goal with a target, and one with nothing at all
    'Growth 69%, Balanced 31%', expect.stringMatching(/^KiwiSaver went from \$24,000 /), // KiwiSaver's funds, then its value
    expect.stringMatching(/^Savings: \$14,200 now, /), // the projection
  ]);
});

it('says what each colour is beside its ring, and lists each category once', () => {
  const said = draw(fullBudget()).replace(/<[^>]*>/g, '|');
  for (const name of ['Me', 'Sam', 'Venue', 'Food and drink', 'Attire', 'Other']) expect(said.split(`|${name}|`), name).toHaveLength(2);
});
