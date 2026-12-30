/* The Claude Code hooks in .claude/settings.json: `pnpm verify` runs before the agent finishes.
 *
 * SessionStart notes how the files are. Stop runs the checks if the files are different now, and
 * a failure sends the agent back one time. https://code.claude.com/docs/en/hooks#stop */
import { json } from 'node:stream/consumers';

import { filesHash, readNote, verify, writeNote } from './verify.mjs';

// Claude Code cuts a longer text to a preview of 2,000 characters.
const MAX_TEXT = 9_000;

const input = await json(process.stdin);
const session = `session-${input.session_id.replace(/[^\w-]/g, '')}`;

if (input.hook_event_name === 'SessionStart') {
  // Also after a resume or a compaction, and then the first note must stay.
  if (!readNote(session)) writeNote(session, filesHash());
} else if (!isHelperBusy() && ![readNote(session), readNote('pass')].includes(filesHash())) {
  const { ok, text } = await verify();
  if (!ok) console.log(JSON.stringify(answer(text)));
}

/** A subagent that still works can have files that are half ready. Stop comes again after it. */
function isHelperBusy() {
  return input.background_tasks?.some(({ type }) => ['subagent', 'workflow'].includes(type));
}

function answer(text) {
  const short =
    text.length > MAX_TEXT
      ? `${text.slice(0, MAX_TEXT)}\n… The text is cut. Run \`pnpm verify\` to see all of it.`
      : text;
  // The agent already continued because of this hook. A second block could go on without end.
  if (input.stop_hook_active) {
    return { systemMessage: `The checks still fail, and the agent stopped.\n${short}` };
  }
  return { decision: 'block', reason: `${short}\n\nCorrect the cause, then finish.` };
}
