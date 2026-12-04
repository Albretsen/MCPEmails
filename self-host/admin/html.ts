// Minimal HTML templating that escapes by default.
//
// Every value interpolated into an `html` template is escaped unless it is
// itself an `Html` (the result of another `html` template or of `raw`), so a
// view cannot inject markup from data by accident. Arrays are joined, and
// null, undefined and false render as nothing, which keeps conditionals short.

export class Html {
  constructor(readonly value: string) {}
  toString(): string {
    return this.value;
  }
}

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ENTITIES[c]);
}

function render(value: unknown): string {
  if (value instanceof Html) return value.value;
  if (Array.isArray(value)) return value.map(render).join("");
  if (value === null || value === undefined || value === false) return "";
  return escapeHtml(value);
}

export function html(strings: TemplateStringsArray, ...values: unknown[]): Html {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return new Html(out);
}

/** Trusted markup, inserted as is. Only for constants that never contain user data. */
export function raw(markup: string): Html {
  return new Html(markup);
}
