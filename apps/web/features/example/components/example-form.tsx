'use client';

import { useActionState, useId } from 'react';

import { Button } from '@/components/ui/button';

import { submitExample } from '../actions';
import { MAX_TEXT_LENGTH } from '../validation';

export function ExampleForm() {
  const [state, action, pending] = useActionState(submitExample, {});
  const id = useId();

  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <label htmlFor={id}>Text</label>
      <input
        id={id}
        name="text"
        required
        maxLength={MAX_TEXT_LENGTH}
        className="rounded-md border px-3 py-2"
      />
      <Button type="submit" disabled={pending}>
        Send
      </Button>
      {/* The answer repeats the typed text, so session recordings leave it out. */}
      <p role="status" className="ph-no-capture">
        {state.error ?? state.message}
      </p>
    </form>
  );
}
