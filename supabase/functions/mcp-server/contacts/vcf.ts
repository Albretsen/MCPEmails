// Shared by the dashboard import and edge reader. Keep this module independent
// of either runtime and persist only the two fields shown in search results.
export const MAX_VCF_BYTES = 512 * 1024;
export const MAX_VCF_ROWS = 1000;
type Card = { name: string; email: string };

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error("Invalid or unsupported vCard address book.");
}

export function validateSnapshot(rows: Card[]): Card[] {
  check(Array.isArray(rows) && rows.length > 0 && rows.length <= MAX_VCF_ROWS);
  return rows.map(({ name, email }) => {
    check(
      typeof name === "string" && name.length <= 200 &&
        !/\p{Cc}/u.test(name),
    );
    check(
      typeof email === "string" && email.length <= 254 &&
        /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email),
    );
    return { name, email };
  });
}

// vCard 3.0/4.0 UTF-8 text. Ignore photos, notes and unknown properties.
// Never dereference URIs or decode embedded payloads. Reject ambiguous or
// unsupported address data instead of silently creating a truncated book.
export function parseVcf(text: string): Card[] {
  check(
    typeof text === "string" && text.length <= MAX_VCF_BYTES &&
      new TextEncoder().encode(text).length <= MAX_VCF_BYTES &&
      !text.includes("\0"),
  );
  const rows: Card[] = [];
  let card: { name?: string; emails: string[]; version?: string } | undefined;
  const unfolded = text.replace(/^\uFEFF/, "").replace(/\r\n?|\n/g, "\n")
    .replace(/\n[ \t]/g, "");
  for (const line of unfolded.split("\n")) {
    if (!line.trim()) continue;
    if (/^BEGIN:VCARD$/i.test(line)) {
      check(!card);
      card = { emails: [] };
      continue;
    }
    check(card);
    if (/^END:VCARD$/i.test(line)) {
      check(card.version);
      for (const email of card.emails) {
        rows.push({ name: card.name ?? "", email });
        check(rows.length <= MAX_VCF_ROWS);
      }
      card = undefined;
      continue;
    }
    const field = /^(?:[a-z0-9-]+\.)?([a-z0-9-]+)(?=;|:)/i.exec(line);
    check(field);
    const key = field[1].toUpperCase();
    check(key !== "BEGIN" && key !== "END");
    if (key !== "EMAIL" && key !== "FN" && key !== "VERSION") continue;
    let quoted = false;
    let i = field[0].length;
    for (; i < line.length; i++) {
      if (line[i] === '"') quoted = !quoted;
      else if (!quoted && line[i] === ":") break;
    }
    check(i < line.length && !/;ENCODING=/i.test(line.slice(0, i)));
    const value = line.slice(i + 1).trim();
    if (key === "VERSION") {
      check(!card.version && (value === "3.0" || value === "4.0"));
      card.version = value;
    } else if (key === "EMAIL") {
      check(card.emails.length < MAX_VCF_ROWS);
      card.emails.push(value.replace(/^mailto:/i, ""));
    } else {
      check(card.name === undefined);
      card.name = value.replace(
        /\\([nN,;\\])/g,
        (_, char) => /[nN]/.test(char) ? " " : char,
      );
      check(card.name.length <= 200);
    }
  }
  check(!card);
  return validateSnapshot(rows);
}
