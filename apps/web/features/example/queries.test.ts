import { expect, it } from 'vitest';

import { getExampleTitle } from './queries';

it('gives the title', async () => {
  expect(await getExampleTitle()).toBe('Example');
});
