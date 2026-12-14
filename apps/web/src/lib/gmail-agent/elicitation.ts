// https://developers.google.com/workspace/guides/mcp-elicitation
// Only the single-choice Google Workspace approval form is supported.
const CHOICES = new Set([
  'ALLOW_ONCE', 'DENY_ONCE', 'ALLOW_TOOL_ALWAYS', 'ALLOW_RESOURCE_ALWAYS',
  'ALLOW_AUDIENCE_ALWAYS', 'ALLOW_OWNER_ALWAYS',
]);

export type GoogleApproval = {
  ok: false;
  code: 'input_required';
  requestState: string;
  form: {
    tool: string;
    message: string;
    title: string;
    choices: { value: string; label: string }[];
  };
};

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function onlyChoice(value: unknown) {
  return record(value) && Object.keys(value).length === 1 && record(value.approval_choice)
    ? value.approval_choice : null;
}

function state(value: unknown): value is string {
  // Opaque, never parse or re-serialize Google's binding.
  return typeof value === 'string' && !!value.trim() && value.length <= 16384 &&
    new TextEncoder().encode(value).length <= 16384;
}

function display(value: unknown, max: number, multiline = false): value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) return false;
  const text = multiline ? value.replace(/[\r\n\t]/g, '') : value;
  return !/[\p{Cc}\p{Bidi_Control}\p{Cs}]/u.test(text);
}

export function parseApproval(result: Record<string, unknown>, tool: string): GoogleApproval | null {
  const { requestState, inputRequests } = result;
  if (result.resultType !== 'input_required' || !state(requestState) ||
    Object.keys(result).some(k => !['resultType', 'inputRequests', 'requestState', '_meta'].includes(k))) return null;
  const request = onlyChoice(inputRequests);
  if (request?.method !== 'elicitation/create' || !record(request.params)) return null;
  const { mode, message, requestedSchema: schema } = request.params;
  if (mode !== 'form' || !display(message, 4096, true) || !record(schema) || schema.type !== 'object' ||
    !Array.isArray(schema.required) || schema.required.length !== 1 || schema.required[0] !== 'approval_choice') return null;
  const field = onlyChoice(schema.properties);
  if (field?.type !== 'string' || !display(field.title, 512)) return null;
  const { enum: values, enumNames: labels } = field;
  if (!Array.isArray(values) || !Array.isArray(labels) || values.length !== labels.length ||
    values.length > CHOICES.size || new Set(values).size !== values.length ||
    !values.includes('ALLOW_ONCE') || !values.includes('DENY_ONCE') ||
    !values.every(v => CHOICES.has(v)) || !labels.every(v => display(v, 256)) ||
    new Set(labels.map(v => v.trim())).size !== labels.length) return null;
  // Also close on an unexpected echo of the opaque state in visible fields.
  if ([message, field.title, ...labels, ...values].some(text => text.includes(requestState))) return null;
  const choices = values.map((value, i) => ({ value, label: labels[i] }));
  return { ok: false, code: 'input_required', requestState, form: { tool, message, title: field.title, choices } };
}

// The route first checks the ticket, session, plan, expiry, single use and
// membership in this particular form. Copy validated primitives before awaits.
export function resumeParams(resume: unknown) {
  if (!record(resume)) return null;
  const { requestState, choice } = resume;
  if (!state(requestState) || typeof choice !== 'string' || !CHOICES.has(choice)) return null;
  return {
    requestState,
    inputResponses: { approval_choice: { action: 'accept', content: { approval_choice: choice } } },
  };
}
