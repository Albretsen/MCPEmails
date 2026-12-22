// Copy for /impressum, the provider identification German readers expect
// (Angaben gemäß § 5 DDG). German only: the page exists for the de locale.
//
// Kept next to the page rather than in messages/: a messages/ namespace is
// serialised into every marketing page, and this copy is only read here.
//
// The facts are tokens, filled by the page from the legal constants, so they
// cannot drift from the terms and the DPA:
//   {entity}     legal name of the company
//   {owner}      the person who represents it
//   {orgNumber}  Norwegian organisation number
//   {register}   name of the register the company is entered in
//   {address}    postal address
//   {email}      contact address
//
// Deliberately left out, do not add without a confirmed fact:
// - a VAT ID (Umsatzsteuer-Identifikationsnummer): none is confirmed.
// - a statement on consumer dispute resolution (§ 36 VSBG): the German terms
//   (messages/de/terms.json, section 9) do not say whether the company takes
//   part in a procedure before a consumer arbitration board.
// - the EU online dispute resolution platform: it has been shut down.
//
// Each section is { id, h, lines }. A line is plain text with tokens; the
// page links {email} and the contact form path itself.

export const IMPRESSUM_COPY = {
  de: {
    meta: {
      title: 'Impressum',
      description:
        'Impressum von MCPEmails: Anbieter, Vertretung, Registereintrag und Kontakt. Angaben gemäß § 5 DDG.',
    },
    eyebrow: 'Rechtliches',
    title: 'Impressum',
    lead: 'Angaben gemäß § 5 DDG',
    sections: [
      {
        id: 'provider',
        h: 'Anbieter',
        lines: [
          '{entity}',
          'Norwegische Gesellschaft mit beschränkter Haftung (aksjeselskap)',
          '{address}',
          'MCPEmails ist ein Dienst der {entity}.',
        ],
      },
      {
        id: 'representative',
        h: 'Vertreten durch',
        lines: ['{owner}'],
      },
      {
        id: 'register',
        h: 'Registereintrag',
        lines: ['Register: {register}', 'Organisationsnummer: {orgNumber}'],
      },
      {
        id: 'contact',
        h: 'Kontakt',
        lines: ['E-Mail: {email}', 'Kontaktformular: mcpemails.com/de/help'],
      },
      {
        id: 'responsible',
        h: 'Verantwortlich für den Inhalt gemäß § 18 Abs. 2 MStV',
        lines: ['{owner}', '{address}'],
      },
    ],
  },
};

/** Fill {entity} {owner} {orgNumber} {register} {address} {email} as plain text. */
export function fillImpressumText(text, values) {
  return text.replace(/\{(\w+)\}/g, (m, k) => (k in values ? values[k] : m));
}
