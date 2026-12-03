// ---------------------------------------------------------------------------
// A start line for every tools/call.
//
// The `[mcp-server] tools/call` line is written when a call FINISHES. When an
// edge worker is killed for CPU (the budget is per worker, summed over every
// request it serves), the call that pushed it over never finishes, so it never
// logs, and the logs of a killed worker show every call except the one that
// matters. Found on 2026-12-03: about 60 kills a day had no visible culprit.
//
// So each call also logs when it starts, with a sequence number that is unique
// within the worker (its execution_id) and repeated on the finish line. A start
// with no matching finish in a CPU-killed worker is a call that was in flight
// when the worker died.
// ---------------------------------------------------------------------------

let nextSeq = 1;

/** The next call's sequence number within this worker. */
export function nextCallSeq(): number {
  return nextSeq++;
}

/** Fields of the `[mcp-server] tools/call: start` line. No arguments, ever. */
export function callStartFields(input: {
  seq: number;
  keyId: string;
  toolName: string;
  dispatchName: string;
}): Record<string, unknown> {
  return {
    call_seq: input.seq,
    key_id: input.keyId,
    tool_name: input.toolName,
    dispatch_name: input.dispatchName,
  };
}
