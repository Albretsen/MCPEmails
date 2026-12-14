const zohoBooks = {
  meta: {
    title: 'How to email vendor bills to Zoho Books',
    description: 'Find vendor invoices in Gmail, Outlook or IMAP, send a PDF to your Zoho Books Documents Inbox and match it to an existing bill.',
  },
  eyebrow: 'Zoho Books setup guide',
  title: 'From your inbox',
  accent: 'to Zoho Books.',
  lead: 'MCPEmails finds vendor invoices across your mailboxes. Pick a PDF and send it to your organization’s Documents Inbox in Zoho Books. The email conversation stays in your mailbox.',
  cta: 'Find my invoices for free',
  note: 'The free preview sends nothing. Sending files or downloading a ZIP requires a paid MCPEmails plan.',
  stepsTitle: 'How to send a bill to Zoho Books',
  steps: [
    ['Get your Documents Inbox address', 'Open the right organization in Zoho Books and go to Documents. Click “Send your document(s) to” at the top. Use the suggested email address or choose your own, then copy it. Bank statements have a separate address.'],
    ['Find a vendor invoice', 'Connect Gmail, Outlook or an IMAP mailbox to MCPEmails. Open Invoices, select the mailboxes where you receive bills and run a preview. Open one PDF and check the vendor and invoice number.'],
    ['Send the PDF for review', 'In Set up collection, choose Review first. Add an Email destination, choose Accountant or other address and paste the Documents Inbox address. Enable collection, open the invoice and choose Send now. Confirm the destination before sending.'],
  ],
  checkTitle: 'Match the PDF to a bill',
  check: 'Open Documents in Zoho Books and check the Inbox. Look for an existing bill with the same vendor, invoice number and total. If you find it, attach the PDF to that bill. Otherwise, use the document to create a bill and check the details before saving.',
  faqTitle: 'Questions about sending bills to Zoho Books',
  faq: [
    ['Does sending a PDF create a bill?', 'MCPEmails emails the attachment to your Documents Inbox. You decide which transaction it belongs to in Zoho Books.'],
    ['Can I send new bills automatically?', 'MCPEmails requires a verification code for a custom email destination. If you can’t read the code at your Zoho Books address, keep Review first selected and send bills manually.'],
    ['Can I upload several invoices together?', 'Yes. Select the invoices in MCPEmails and download the ZIP. Extract the PDFs, open Documents in Zoho Books and use Upload Files to select the PDFs together.'],
  ],
  sourceLabel: 'Zoho Books US guide to uploading and emailing documents',
  sourceUrl: 'https://www.zoho.com/us/books/help/documents/documents.html',
  backLabel: 'Back to invoice collection',
  linkTitle: 'Email vendor bills to Zoho Books',
  linkText: 'Find your Documents Inbox address and match your first PDF to a bill.',
};

export default zohoBooks;
