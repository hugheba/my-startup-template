import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';

import RootLayout from './layout';

it('puts the page and the privacy policy link on every page', () => {
  document.documentElement.innerHTML = renderToStaticMarkup(<RootLayout>The page</RootLayout>);

  // The analytics banner moves the focus to this element.
  expect(document.getElementById('content')).toHaveTextContent('The page');
  expect(document.getElementById('content')).toHaveAttribute('tabindex', '-1');
  expect(document.querySelector('footer a')).toHaveAttribute('href', '/privacy');
});
