/* The Claude Code hooks in .claude/settings.json: `pnpm verify` runs before the agent finishes.
 *
 * SessionStart notes how the files are. Stop runs the checks if the files are different now, and
 * a failure sends the agent back one time. The agent cannot always correct a problem of the
 * computer, for example missing packages, so that sends it back one time in a session.
 * https://code.claude.com/docs/en/hooks#stop */
import { json } from 'node:stream/consumers';

import { filesHash, notReady, readNote, verify, writeNote } from './verify.mjs';

// Claude Code cuts a text of more than 10,000 characters to a short preview.
const MAX_OUTPUT = 8_000;
// Claude Code stops a hook after 10 minutes, and then nobody sees the failures.
const TOTAL = 9 * 60_000;

const input = await json(process.stdin);
const session = `session-${input.session_id.replace(/[^\w-]/g, '')}`;

if (input.hook_event_name === 'SessionStart') {
  // Also after a resume or a compaction, and then the first note must stay.
  if (!readNote(session)) writeNote(session, filesHash());
} else if (!isHelperBusy()) {
  const hash = filesHash();
  const problem = notReady() ?? '';
  // All problems that the agent heard of. When the checks can start again, each one counts as new.
  if (!problem) writeNote(`${session}-told`, '');
  // The files and the reason why the checks cannot start, so a repaired installation counts as new.
  const state = `${hash} ${problem}`;
  const isKnown =
    [readNote(session), readNote('pass')].includes(hash) || readNote(`${session}-seen`) === state;
  if (!isKnown) {
    // After `stop_hook_active`, the agent already continued because of this hook. A second block
    // could go on without end.
    const told = readNote(`${session}-told`) ?? '';
    const mayStop = input.stop_hook_active || (problem !== '' && told.includes(problem));
    if (problem) writeNote(`${session}-told`, `${told}${problem}\n`);
    const { ok, text } = await verify({ maxOutput: MAX_OUTPUT, total: TOTAL });
    if (!ok) console.log(JSON.stringify(mayStop ? tellPerson(text) : sendBack(text, problem)));
    // A person sees this failure now, so a question after it does not start the checks again.
    if (!ok && mayStop) writeNote(`${session}-seen`, state);
  }
}

/** A subagent that still works can have files that are half ready. Stop comes again after it. */
function isHelperBusy() {
  return input.background_tasks?.some(({ type }) => ['subagent', 'workflow'].includes(type));
}

function tellPerson(text) {
  return { systemMessage: `The checks did not pass, and the agent stopped.\n${text}` };
}

function sendBack(text, problem) {
  const next = problem
    ? 'Correct this. If you cannot, say so and finish.'
    : 'Correct the cause, then finish.';
  return { decision: 'block', reason: `${text}\n\n${next}` };
}
