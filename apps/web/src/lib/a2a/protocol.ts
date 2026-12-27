// A2A v1.0.1, §§3.1, 3.6, 5.4 and 9. Only the authorization service
// resolves the message, mailbox and actor. No incoming metadata is forwarded.
import { readBodyWithLimit } from '../support/read-body.ts';

export type AgentOperation =
  | { kind: 'send'; text: string; messageId: string; taskId?: string; contextId?: string; returnImmediately?: boolean }
  | { kind: 'get' | 'cancel'; id: string }
  | { kind: 'list'; contextId?: string };
export type AgentReceipt = {
  id: string;
  state: 'ready' | 'working' | 'completed' | 'canceled' | 'failed' | 'uncertain';
  updatedAt: string;
};
export type AgentOutcome =
  | { ok: true; task: AgentReceipt }
  | { ok: false; error: 'unauthorized' | 'not_found' | 'conflict' | 'not_cancelable' | 'unavailable' | 'rate_limited' };

type Fields = Record<string, unknown>;
type RequestId = string | number | null;
type Failure = readonly [code: number, message: string, httpStatus?: number];
const failures = {
  unauthorized: [-32040, 'A valid draft handoff bearer token is required.', 401],
  not_found: [-32001, 'Task not found.'],
  not_cancelable: [-32002, 'Task cannot be canceled.'],
  conflict: [-32010, 'The draft permission is already in use. Check task status before continuing.'],
  unavailable: [-32603, 'Service unavailable. Check task status before retrying.', 503],
  rate_limited: [-32029, 'Too many requests.', 429],
  invalid: [-32602, 'Invalid parameters.'],
  push: [-32003, 'Push notifications are not supported.'],
  content: [-32005, 'Provide one plain text part with the reply.'],
} as const satisfies Record<string, Failure>;

function rpc(id: RequestId, body: Fields, status = 200) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store', 'A2A-Version': '1.0' });
  if (status === 401) headers.set('WWW-Authenticate', 'Bearer realm="MCPEmails draft handoff"');
  return Response.json({ jsonrpc: '2.0', id, ...body }, { status, headers });
}

function error(id: RequestId, [code, message, status]: Failure) {
  return rpc(id, { error: { code, message } }, status);
}

function object(value: unknown): value is Fields {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function only(value: Fields, ...keys: string[]) {
  return Object.keys(value).every(key => keys.includes(key));
}

function identifier(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 256 && !!value.trim();
}

function validHistory(value: unknown) {
  return value === undefined || (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 2147483647);
}

function send(params: Fields): AgentOperation | Failure {
  const { message, configuration = {} } = params;
  if (!only(params, 'message', 'configuration', 'metadata') || !object(message) || !object(configuration)) {
    return failures.invalid;
  }
  if ('taskPushNotificationConfig' in configuration) return failures.push;
  const { acceptedOutputModes, returnImmediately, historyLength } = configuration;
  if (!only(configuration, 'acceptedOutputModes', 'returnImmediately', 'historyLength') ||
      !validHistory(historyLength) || (returnImmediately !== undefined && typeof returnImmediately !== 'boolean')) {
    return failures.invalid;
  }
  if (acceptedOutputModes !== undefined) {
    if (!Array.isArray(acceptedOutputModes) || !acceptedOutputModes.every(m => typeof m === 'string')) return failures.invalid;
    if (acceptedOutputModes.length && !acceptedOutputModes.some(m => ['text/plain', 'text/*', '*/*'].includes(m))) {
      return [-32005, 'Only text/plain receipts are available.'];
    }
  }
  const { messageId, taskId, contextId, parts, metadata, referenceTaskIds, extensions } = message;
  if (!only(message, 'messageId', 'role', 'parts', 'metadata', 'extensions', 'referenceTaskIds', 'taskId', 'contextId') ||
      message.role !== 'ROLE_USER' || !identifier(messageId) ||
      (taskId !== undefined && !identifier(taskId)) || (contextId !== undefined && !identifier(contextId)) ||
      (metadata !== undefined && !object(metadata)) ||
      (referenceTaskIds !== undefined && (!Array.isArray(referenceTaskIds) || referenceTaskIds.length)) ||
      (extensions !== undefined && (!Array.isArray(extensions) || !extensions.every(identifier)))) {
    return failures.invalid;
  }
  if (!Array.isArray(parts) || parts.length !== 1 || !object(parts[0])) return failures.content;
  const part: Fields = parts[0];
  if (!only(part, 'text', 'mediaType', 'metadata') || (part.mediaType !== undefined && part.mediaType !== 'text/plain') ||
      (part.metadata !== undefined && !object(part.metadata)) || typeof part.text !== 'string') return failures.content;
  // Exclude control characters except line breaks and tabs. Reject unpaired surrogates
  // rather than silently changing the proposed reply when the provider encodes it.
  if (!part.text.trim() || part.text.length > 8000 || /[^\P{Cc}\t\r\n]|\p{Cs}/u.test(part.text)) {
    return [-32602, 'A nonempty plain text reply of at most 8000 characters is required.'];
  }
  return { kind: 'send', text: part.text, messageId, taskId, contextId, returnImmediately };
}

const states = [
  'TASK_STATE_UNSPECIFIED', 'TASK_STATE_SUBMITTED', 'TASK_STATE_WORKING', 'TASK_STATE_COMPLETED',
  'TASK_STATE_FAILED', 'TASK_STATE_CANCELED', 'TASK_STATE_INPUT_REQUIRED', 'TASK_STATE_REJECTED', 'TASK_STATE_AUTH_REQUIRED',
];

function operation(method: string, params: Fields): AgentOperation | Failure {
  if (params.metadata !== undefined && !object(params.metadata)) return failures.invalid;
  switch (method) {
    case 'SendMessage':
      return send(params);
    case 'GetTask':
      return only(params, 'id', 'historyLength') && identifier(params.id) && validHistory(params.historyLength)
        ? { kind: 'get', id: params.id } : failures.invalid;
    case 'CancelTask':
      return only(params, 'id', 'metadata') && identifier(params.id)
        ? { kind: 'cancel', id: params.id } : failures.invalid;
    case 'ListTasks': {
      const { contextId, status, statusTimestampAfter, pageSize, pageToken, historyLength, includeArtifacts } = params;
      // One grant can have at most one task, so there is never a second page.
      if (!only(params, 'contextId', 'status', 'statusTimestampAfter', 'pageSize', 'pageToken', 'historyLength', 'includeArtifacts') ||
          (contextId !== undefined && !identifier(contextId)) || !validHistory(historyLength) ||
          (status !== undefined && (typeof status !== 'string' || !states.includes(status))) ||
          (statusTimestampAfter !== undefined && (typeof statusTimestampAfter !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}T/.test(statusTimestampAfter) || !Number.isFinite(Date.parse(statusTimestampAfter)))) ||
          (pageSize !== undefined && (typeof pageSize !== 'number' || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100)) ||
          (includeArtifacts !== undefined && typeof includeArtifacts !== 'boolean') ||
          (pageToken !== undefined && pageToken !== '')) return failures.invalid;
      return { kind: 'list', contextId };
    }
    case 'CreateTaskPushNotificationConfig':
    case 'GetTaskPushNotificationConfig':
    case 'ListTaskPushNotificationConfigs':
    case 'DeleteTaskPushNotificationConfig':
      return failures.push;
    case 'GetExtendedAgentCard':
      return [-32007, 'No extended agent card configured.'];
    case 'SendStreamingMessage':
    case 'SubscribeToTask':
      return [-32004, 'Streaming is not supported.'];
    default:
      return [-32601, 'Method not found.'];
  }
}

const receipts = {
  working: ['TASK_STATE_WORKING', 'Checking the reply draft. Nothing sent.'],
  completed: ['TASK_STATE_COMPLETED', 'Draft saved. Nothing sent.'],
  canceled: ['TASK_STATE_CANCELED', 'Task canceled. Nothing sent.'],
  failed: ['TASK_STATE_FAILED', 'The draft could not be saved. Nothing sent.'],
  uncertain: ['TASK_STATE_FAILED', 'Draft placement is uncertain. Check the mailbox before retrying. Nothing sent.'],
} as const;

function result(id: RequestId, op: AgentOperation, params: Fields, receipt: AgentReceipt) {
  // A simultaneous retry of a synchronous call must not report unfinished
  // work as its final result. GetTask remains available for polling.
  if (op.kind === 'send' && !op.returnImmediately && receipt.state === 'working') {
    return error(id, failures.conflict);
  }
  // Never echo a user message, mailbox address, draft ID or provider error.
  const summary = receipt.state === 'ready' ? null : receipts[receipt.state];
  const task = summary && {
    id: receipt.id,
    contextId: receipt.id,
    status: {
      state: summary[0],
      timestamp: new Date(receipt.updatedAt).toISOString(),
      message: {
        messageId: `${receipt.id}-${receipt.state}`,
        taskId: receipt.id,
        contextId: receipt.id,
        role: 'ROLE_AGENT',
        parts: [{ text: summary[1] }],
      },
    },
    ...(op.kind === 'list' && !params.includeArtifacts ? {} : {
      artifacts: receipt.state === 'completed'
        ? [{ artifactId: receipt.id, name: 'Draft receipt', parts: [{ text: summary[1] }] }]
        : [],
    }),
  };
  if (op.kind === 'list') {
    const matches = task && (!op.contextId || op.contextId === task.contextId) &&
      (!params.status || params.status === 'TASK_STATE_UNSPECIFIED' || params.status === task.status.state) &&
      (typeof params.statusTimestampAfter !== 'string' || Date.parse(receipt.updatedAt) >= Date.parse(params.statusTimestampAfter));
    const tasks = matches ? [task] : [];
    return rpc(id, { result: { tasks, nextPageToken: '', pageSize: params.pageSize ?? 50, totalSize: tasks.length } });
  }
  if (!task) return error(id, failures.not_found);
  return rpc(id, { result: op.kind === 'send' ? { task } : task });
}

export async function handleAgentRequest(
  request: Request,
  run: (token: string, op: AgentOperation) => Promise<AgentOutcome>,
) {
  const credential = /^Bearer +([^ ]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!credential || !/^a2a_[0-9a-f]{64}$/.test(credential)) return error(null, failures.unauthorized);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return error(null, [-32600, 'Expected application/json.', 415]);
  }
  const body = await readBodyWithLimit(request, 64 * 1024);
  if (!body.ok) return body.reason === 'too_large'
    ? error(null, [-32600, 'Request too large.', 413])
    : error(null, [-32700, 'Unreadable JSON payload.', 400]);
  let input: unknown;
  try {
    input = JSON.parse(body.text);
  } catch {
    return error(null, [-32700, 'Invalid JSON payload.']);
  }
  // Do not accept notifications or batches for a side-effecting handoff.
  if (!object(input) || input.jsonrpc !== '2.0' || typeof input.method !== 'string' ||
      !only(input, 'jsonrpc', 'method', 'id', 'params') ||
      !(identifier(input.id) || (typeof input.id === 'number' && Number.isSafeInteger(input.id)))) {
    return error(null, [-32600, 'Request payload validation error.']);
  }
  const id = input.id;
  // A missing version means 0.3. Ignore numeric patch versions per §3.6.
  const versions = new URL(request.url).searchParams.getAll('A2A-Version');
  const header = request.headers.get('A2A-Version');
  if (header !== null) versions.push(header);
  if (!versions.length || !versions.every(version => /^1\.0(?:\.\d+)?$/.test(version))) {
    return error(id, [-32009, 'Use A2A-Version: 1.0.']);
  }
  const params = input.params === undefined ? {} : input.params;
  if (!object(params)) return error(id, failures.invalid);
  const op = operation(input.method, params);
  if (!('kind' in op)) return error(id, op);
  try {
    const outcome = await run(credential, op);
    return outcome.ok ? result(id, op, params, outcome.task) : error(id, failures[outcome.error]);
  } catch {
    return error(id, failures.unavailable);
  }
}
