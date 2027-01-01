'use server';

import { type ExampleState, validateExample } from './validation';

/** Anyone can call a server action, also without our page. Check the sign-in and the permissions
 *  here before you read or change data. */
export async function submitExample(
  _previous: ExampleState,
  form: FormData,
): Promise<ExampleState> {
  const result = validateExample(form);
  if ('error' in result) return result;
  return { message: `Received: ${result.text}` };
}
