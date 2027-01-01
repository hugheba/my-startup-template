import { getExampleTitle } from '../queries';

import { ExampleForm } from './example-form';

/** The server component that a page in app/ shows. It reads the data for the browser parts. */
export async function ExamplePanel() {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">{await getExampleTitle()}</h2>
      <ExampleForm />
    </section>
  );
}
