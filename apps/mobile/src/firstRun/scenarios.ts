export const scenarios = [
  { id: 'reply', title: 'Reply for me', hint: 'Approve or reject a request', question: 'Tell Maya that Friday at 10 works for me.' },
  { id: 'summary', title: 'Tidy my inbox', hint: 'Spot what can wait', question: 'What needs me today? What could I archive?' },
  { id: 'invoice', title: 'Find an invoice', hint: 'Open an example PDF', question: 'Find my latest invoice from Adobe.' },
  { id: 'followup', title: 'Who needs a reply?', hint: 'Find overdue replies', question: 'Who’s waiting for a reply?' },
] as const;

export type Scenario = typeof scenarios[number];

// One static ASCII page. No user input, executable content, remote assets or links.
export function invoicePdf() {
  const page = [
    '0.09 0.24 0.76 rg 0 468 396 92 re f',
    '1 1 1 rg BT /F 12 Tf 28 526 Td (SAMPLE   /   DECEMBER 2026) Tj ET',
    'BT /B 26 Tf 28 490 Td (Adobe invoice) Tj ET',
    '0.05 0.13 0.26 rg BT /B 13 Tf 28 422 Td (Invoice #DEMO-1212) Tj ET',
    'BT /F 13 Tf 28 398 Td (December 12, 2026) Tj ET',
    '0.9 0.94 1 rg 24 288 348 68 re f',
    '0.05 0.13 0.26 rg BT /F 14 Tf 36 317 Td (Creative Cloud subscription) Tj ET',
    'BT /B 14 Tf 300 317 Td ($59.99) Tj ET',
    'BT /B 22 Tf 28 231 Td (Total paid   $59.99) Tj ET',
    '0.02 0.4 0.31 rg BT /B 14 Tf 28 202 Td (Paid in full) Tj ET',
    '0.25 0.33 0.46 rg BT /F 12 Tf 28 46 Td (MCPEmails demo. Fictional invoice, no payment due.) Tj ET',
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 396 560] /Resources << /Font << /F 4 0 R /B 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    '<< /Length ' + page.length + ' >>\nstream\n' + page + '\nendstream',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((obj, index) => {
    const offset = String(pdf.length).padStart(10, '0');
    pdf += (index + 1) + ' 0 obj\n' + obj + '\nendobj\n';
    return offset + ' 00000 n \n';
  });
  return pdf + 'xref\n0 7\n0000000000 65535 f \n' + offsets.join('') +
    'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n' + pdf.length + '\n%%EOF\n';
}
