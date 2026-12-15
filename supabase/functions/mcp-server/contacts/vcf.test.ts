import {
  assertEquals,
  assertThrows,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { readDirectory } from "./providers.ts";
import {
  MAX_VCF_BYTES,
  MAX_VCF_ROWS,
  parseVcf,
  validateSnapshot,
} from "./vcf.ts";

const card = (body: string, version = "4.0") =>
  "BEGIN:VCARD\r\nVERSION:" + version + "\r\n" + body + "\r\nEND:VCARD\r\n";
const email = "alice@example.invalid";

Deno.test("vCard imports grouped, folded and escaped fields, retaining only names and email", async () => {
  const text = "\uFEFF" +
    card(
      'FN:Ola\\, Nord\r\n mann\r\nitem1.EMAIL;TYPE="work:main":alice@exa\r\n mple.invalid\r\nEMAIL;TYPE=home:other@example.invalid\r\nPHOTO;VALUE=uri:https://example.invalid/private\r\nNOTE:private',
      "3.0",
    ) +
    card("FN:Zoë\nEMAIL:mailto:zoe@example.invalid") + card("FN:No address");
  const cards = parseVcf(text);
  assertEquals(cards, [{ name: "Ola, Nordmann", email }, {
    name: "Ola, Nordmann",
    email: "other@example.invalid",
  }, { name: "Zoë", email: "zoe@example.invalid" }]);
  const never = () => {
    throw new Error("Unexpected external call");
  };
  assertEquals(await readDirectory("vcf", { cards }, never, never), {
    rows: cards,
    partial: false,
  });
});

Deno.test("vCard rejects incomplete, encoded, invalid and oversized imports without truncation", () => {
  const row = "EMAIL:" + email;
  for (
    const text of [
      "",
      card("FN:No email"),
      card(row, "2.1"),
      card(row) + "BEGIN:VCARD",
      card(card(row)),
      card("FN:One\nFN:Two\n" + row),
      card("FN;ENCODING=QUOTED-PRINTABLE:a\n" + row),
      card(row + "\nEMAIL:bad"),
      card(row + "\nEMAIL:alice@example.invalid,other@example.invalid"),
      card(row + "\nNOTE:" + "ü".repeat(MAX_VCF_BYTES / 2)),
      card(row).repeat(MAX_VCF_ROWS + 1),
      card("FN:" + "A".repeat(201) + "\n" + row),
      card(row + "\0"),
    ]
  ) assertThrows(() => parseVcf(text));
  assertEquals(parseVcf(card(row).repeat(MAX_VCF_ROWS)).length, MAX_VCF_ROWS);
  assertThrows(() => validateSnapshot([{ name: "a\nb", email }]));
});
