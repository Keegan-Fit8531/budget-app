import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Disclosure, Section } from './components';
import { DetailTabs } from './DetailParts';
import { Fresh, left, Place, placed, useKept } from './kept';
import { ListLine, ListRest } from './List';

/** A card with a Details button, and how to tap it. */
const tap: Record<string, (open: boolean) => void> = {};
function Card({ id, name = 'open' }: { id: string; name?: string }) {
  const [open, setOpen] = useKept(name, false);
  tap[id] = setOpen;
  return `${id} ${open ? 'open' : 'closed'}. `;
}
/** A page drawn from nothing, as it is each time you come to it. */
const page = (name: string, ...cards: string[]) => renderToString(createElement(Place, { name }, placed(cards.map((id) => createElement(Card, { key: id, id }))))).replace(/<!-- -->/g, '');

it('shows a page as you left it, each card and each page on its own', () => {
  expect(page('accounts', 'rent', 'food')).toBe('rent closed. food closed. ');
  tap.rent(true);
  expect(page('accounts', 'food', 'rent')).toBe('food closed. rent open. ');
  expect(page('debts', 'rent')).toBe('rent closed. ');
  tap.rent(true);
  expect(page('accounts', 'rent')).toBe('rent open. ');
  tap.rent(false);
  expect(page('accounts', 'rent')).toBe('rent closed. ');
});

it('counts both of two changes made before the page is drawn again', () => {
  let add: (id: string) => void = () => {};
  function List() {
    const [open, setOpen] = useKept<string[]>('open', []);
    add = (id) => setOpen((was) => [...was, id]);
    return open.join(' and ');
  }
  const draw = () => renderToString(createElement(Place, { name: 'debts' }, createElement(List)));
  draw();
  add('card');
  add('loan');
  expect(draw()).toBe('card and loan');
});

it('keeps nothing from a pop-up, or under no name', () => {
  const kept = left.size;
  const popUp = () => renderToString(createElement(Place, { name: 'accounts' }, createElement(Fresh, null, createElement(Place, { name: 'edit' }, createElement(Card, { id: 'cost' })))));
  expect(popUp()).toBe('cost closed. ');
  tap.cost(true);
  expect(popUp()).toBe('cost closed. ');
  const nameless = () => renderToString(createElement(Card, { id: 'row', name: '' }));
  nameless();
  tap.row(true);
  expect(nameless()).toBe('row closed. ');
  expect(left.size).toBe(kept);
});

it('keeps what opens in the shared pieces too: Section, Disclosure, a list’s row and its finished ones, a card’s tabs', () => {
  const words = () => 'inside';
  const card = () => renderToString(createElement(Place, { name: 'savings' },
    createElement(Section, { title: 'Costs', children: words() }), createElement(Disclosure, { title: 'Who', children: words() }),
    createElement(ListRest, { title: 'Finished', children: words() }), createElement(ListLine, { id: 'cake', name: 'Cake', more: words }),
    createElement(DetailTabs, { name: 'Wedding', tabs: [{ id: 'a', label: 'A', content: 'first' }, { id: 'b', label: 'B', content: 'second' }] })));
  expect(card()).not.toMatch(/aria-expanded="true"|second/);
  for (const [name, value] of Object.entries({ Costs: true, Who: true, Finished: true, 'row cake': true, tab: 'b' })) left.set(`/savings/${name}`, value);
  expect(card().match(/aria-expanded="true"/g)).toHaveLength(4);
  expect(card()).toContain('second');
});
