import assert from 'node:assert/strict';
import test from 'node:test';
import type { InvoiceCandidate } from './engine.ts';
import { canRetryOcr, parseOcr } from './ocr-fields.ts';

const scan: InvoiceCandidate = {
  messageId: 'a', attachmentId: 'b', filename: 'page.png', contentType: 'image/png', hash: 'hash',
  sender: 'billing@example.test', supplier: 'Supplier', date: '2026-12-11', kind: 'unknown',
  number: null, amount: null, currency: null, issueDate: null, confident: false, reason: 'image',
};

const samples = [
  ['en', 'Invoice # A-231\nIssue date 2026-12-11\nBill to Demo AS\nTotal due USD 144.00', '2026-12-11', '144.00', 'USD'],
  ['nb', 'Fakturanr. A-231\nFakturadato 11.12.2026\nÅ betale 1 440,00 NOK', '11.12.2026', '1 440,00', 'NOK'],
  ['es', 'Factura n.º A-231\nFecha de emisión: 11/12/2026\nImporte total 1.440,00 €', '11/12/2026', '1.440,00', 'EUR'],
  ['fr', 'N° de facture A-231\nDate d’émission 11/12/2026\nMontant TTC 1 440,00 EUR', '11/12/2026', '1 440,00', 'EUR'],
  ['zh', '发 票 号 码：Ａ－２３１\n开 票 日 期 2026年12月11日\n价 税 合 计（小写） CNY 936.00', '2026年12月11日', '936.00', 'CNY'],
  ['de', 'Rechnungsnummer A-231\nRechnungsdatum 11.12.2026\nGesamtbetrag EUR 168,00', '11.12.2026', '168,00', 'EUR'],
  ['pt', 'Nota fiscal\nNúmero da nota fiscal A-231\nData de emissão 11/12/2026\nValor total R$ 828,00', '11/12/2026', '828,00', 'BRL'],
  ['ja', '請求 書 番号 A-231\n発行 日 2026/12/11\nご請求金額 21,600円', '2026/12/11', '21,600', 'JPY'],
  ['it', 'Fattura n. A-231\nData fattura 11/12/2026\nTotale documento EUR 156,00', '11/12/2026', '156,00', 'EUR'],
  ['ko', '세금 계산서\n승인 번호 A-231\n작성 일자 2026년 12월 11일\n합계 금액 ₩180,000', '2026년12월11일', '180,000', 'KRW'],
];
for (const [locale, text, issueDate, amount, currency] of samples) {
  test(`OCR fields in ${locale} retain provenance and require review`, () => {
    assert.deepEqual(parseOcr(scan, 'Demo AS', text), {
      ...scan, kind: 'invoice', number: 'A-231', issueDate, amount, currency, confident: false, reason: 'ocr_review',
    });
  });
}

test('Korean tax invoice with unreadable title needs multiple independent labels', () => {
  const labels = '승인번호 12345\n작성일자 2026-12-11\n합계금액 KRW 180,000';
  assert.equal(parseOcr(scan, '', labels), null);
  const result = parseOcr(scan, '', labels + '\n공급받는자 Demo AS');
  assert.equal(result?.kind, 'invoice');
  assert.equal(result?.number, '12345');
  assert.equal(result?.confident, false);
});

test('no guessing when ambiguous, malformed, or conflicting', () => {
  for (const amount of ['$12.00', '¥1200', '750 kr', 'USD 13.45 EUR', 'EUR 12.3.45', 'USD 11.00\nTotal USD 12.00']) {
    const result = parseOcr(scan, '', 'Invoice\nTotal ' + amount);
    assert.equal(result?.currency, null, amount);
    assert.equal(result?.amount, null, amount);
  }
  const conflict = parseOcr(scan, '', 'Factura nº 123\nFactura nº 124\nFecha de factura 11/12/2026\nFecha de factura 12/12/2026');
  assert.equal(conflict?.number, null);
  assert.equal(conflict?.issueDate, null);
  assert.equal(parseOcr(scan, '', 'Invoice\nDue date 2026-01-01\nSubtotal USD 25.00')?.issueDate, null);
  assert.equal(parseOcr(scan, '', 'Invoice\nInvoice date 2026-02-29')?.issueDate, null);
  assert.equal(parseOcr(scan, '', 'Receipt\nDate February 29, 2024')?.issueDate, 'February 29, 2024');
});

test('preserves exclusions and review-only fallback', () => {
  for (const text of ['Meeting notes', 'Invoice reminder', 'Receipt\nPassport', 'Pro forma factura', '发 票\n报 价 单', 'Kontoauszug Rechnung']) {
    assert.equal(parseOcr(scan, '', text), null);
  }
  assert.equal(parseOcr({ ...scan, filename: 'logo.png' }, '', 'Invoice'), null);
  assert.equal(parseOcr(scan, '', ''), null);
  assert.equal(parseOcr({ ...scan, kind: 'invoice', confident: true }, '', '')?.confident, false);
  assert.equal(parseOcr(scan, '', 'Factura rectificativa nº 123')?.kind, 'credit');
  assert.equal(parseOcr(scan, '', '領収書番号 123')?.kind, 'receipt');
});

test('accepts common accent substitutions on date labels, never substitutes numbers', () => {
  for (const label of ['Data de emissáo', 'Data de emissãò', 'Fecha de emisiòn']) {
    assert.equal(parseOcr(scan, '', 'Fatura\n' + label + ' 11/12/2026')?.issueDate, '11/12/2026');
    assert.equal(parseOcr(scan, '', 'Fatura\n' + label + ' 11/12/2O26')?.issueDate, null);
  }
});

test('validates localized month names without reformatting issue dates', () => {
  for (const date of ['11. desember 2026', '11 de diciembre de 2026', '11 décembre 2026', '11. Dezember 2026', '11 de dezembro de 2026', '11 dicembre 2026']) {
    assert.equal(parseOcr(scan, '', 'Invoice\nDate ' + date)?.issueDate, date);
  }
  assert.equal(parseOcr(scan, '', 'Factura\nFecha de factura 30 de febrero de 2026')?.issueDate, null);
});

test('allow script retry on an unreadable title while retaining privacy exclusions', () => {
  assert.equal(canRetryOcr(scan, '공급받는자 Demo AS'), true);
  assert.equal(canRetryOcr(scan, '급여명세서 공급받는자 Demo AS'), false);
  assert.equal(canRetryOcr(scan, 'Confidential 급여'), false);
});

test('payment advice and reminders cannot be mistaken for a scanned invoice', () => {
  for (const title of ['Rappel facture impayée', 'Invoice\nPayment advice', 'Remittance advice']) {
    assert.equal(parseOcr({ ...scan, kind: 'invoice' }, '', title), null);
  }
});

test('OCR rejects totals with extra digits and reconciles multiple tax lines', () => {
  const summary = 'Facture\nTotal HT 100,00 EUR\nTVA 20 % 10,00 EUR\nTVA 10 % 5,00 EUR\nTotal TTC 115,00 EUR';
  assert.equal(parseOcr(scan, '', summary)?.amount, '115,00');
  assert.equal(parseOcr(scan, '', summary.replace('115,00', '1115,00'))?.amount, null);
  assert.equal(parseOcr(scan, '', summary.replace('115,00', 'noise\nTotal TTC 1115,00'))?.amount, null);
});

test('OCR aligns adjacent localized headers without copying the due date', () => {
  const result = parseOcr(scan, '', 'Factura\nNúmero de factura Fecha de factura Fecha de vencimiento\nEX-499 15/11/2026 15/12/2026\nTotal a pagar 89,99 EUR');
  assert.equal(result?.number, 'EX-499');
  assert.equal(result?.issueDate, '15/11/2026');
  assert.equal(result?.amount, '89,99');
  assert.equal(result?.confident, false);
});

test('OCR checks the printed rate even when net plus tax equals the corrupted total', () => {
  const lines = 'FA C TU RE\nFacture n°: 91:32 576\nTotal HT 800,00 €\nTVA 20 % 40,00 €\nTotal TTC 840,00 €';
  const result = parseOcr(scan, '', lines);
  assert.equal(result?.number, null);
  assert.equal(result?.amount, null);
  assert.equal(parseOcr(scan, '', 'FA T T U RA\nTotale da pagare 20,00 EUR')?.kind, 'invoice');
  assert.equal(parseOcr(scan, '', lines.replace('20 %', '5 %'))?.amount, '840,00');
});
