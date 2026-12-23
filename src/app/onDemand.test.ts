import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { onDemand } from './onDemand';

it('a page loaded later: nothing until its code is here, then drawn at once; downloaded once, and asked for again after a failure', async () => {
  const Hello = ({ name }: { name: string }) => createElement('b', null, `Hello ${name}`);
  const download = vi.fn<() => Promise<typeof Hello>>().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(Hello);
  const Page = onDemand(download);
  const shown = () => renderToString(createElement(Page, { name: 'Kiri' }));
  await expect(Page.load()).rejects.toThrow('Failed to fetch');
  expect(shown()).toBe('');
  await Page.load();
  expect(shown()).toBe('<b>Hello Kiri</b>');
  await Page.load();
  expect(download).toHaveBeenCalledTimes(2);
});
