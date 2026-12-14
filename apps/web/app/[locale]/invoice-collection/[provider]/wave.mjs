const wave = {
  meta: {
    title: 'How to forward email receipts to Wave',
    description: 'Find business receipts in Gmail or Outlook, send them to your Wave receipt forwarding address, and check the expense transactions Wave creates.',
  },
  eyebrow: 'Wave setup guide',
  title: 'From emailed receipts',
  accent: 'to expenses in Wave.',
  lead: 'MCPEmails finds receipts across your inboxes and emails each file separately. Wave scans each receipt and creates a transaction with the receipt attached.',
  cta: 'Find my receipts for free',
  note: 'Preview for free. Forwarding requires a paid MCPEmails plan and a Wave Pro or Receipts subscription.',
  stepsTitle: 'How to email receipts to Wave',
  steps: [
    ['Copy your Wave receipts address', 'In Wave, open Receipts and look at the bottom of the page. If you’re setting this up for the first time, select Forward via email. Double-check the address before saving. Wave won’t let you change it later.'],
    ['Collect receipts from your inboxes', 'Connect Gmail, Outlook, or another IMAP mailbox to MCPEmails. In Invoices, set up collection, turn on Include receipts, and choose Review first. Add your Wave address as an email destination.'],
    ['Send one paid expense', 'Save your settings and scan the dates you need. Pick a receipt for a purchase you’ve paid for. Open the file, check that it contains just one receipt, and select Send now.'],
  ],
  checkTitle: 'Check the transaction in Wave',
  check: 'Open the expense in Wave and compare the date and amount with the attached receipt. Check the payment account and look for a matching bank transaction before sending another copy.',
  faqTitle: 'Questions about Wave receipt forwarding',
  faq: [
    ['Can I send an unpaid vendor bill?', 'Keep unpaid bills out of this workflow. Wave’s receipt address creates a transaction for a purchase. Use Wave’s bills workflow for money you still owe.'],
    ['Can I send receipts from different email addresses?', 'Yes. Wave accepts receipts from any sender. Keep your forwarding address private and use Review first in MCPEmails to control what you send.'],
    ['Can I send several receipts at once?', 'Wave accepts one receipt per email. MCPEmails sends each selected file in a separate message. If a PDF contains several receipts, split the file and upload each receipt separately in Wave.'],
  ],
  sourceLabel: 'Wave’s guide to forwarding a receipt',
  sourceUrl: 'https://support.waveapps.com/hc/en-us/articles/18179242197140-Forward-a-receipt-to-create-a-transaction',
  backLabel: 'Back to invoice collection',
  linkTitle: 'Forward email receipts to Wave',
  linkText: 'Find your receipt address and check the expense Wave creates from your first receipt.',
};

export default wave;
