export const MAX_TEXT_LENGTH = 100;

/** What the server action answers. */
export interface ExampleState {
  message?: string;
  error?: string;
}

/** The form can hold anything: a server action gets requests that did not come from our page. */
export function validateExample(form: FormData): { text: string } | { error: string } {
  const value = form.get('text');
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return { error: 'Enter a text.' };
  if (text.length > MAX_TEXT_LENGTH) {
    return { error: `Use ${MAX_TEXT_LENGTH} characters or fewer.` };
  }
  return { text };
}
