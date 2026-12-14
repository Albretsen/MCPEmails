const freshbooks = {
  meta: {
    title: 'Forward email receipts to FreshBooks for scanning',
    description: 'Collect receipts across Gmail, Outlook and IMAP. Find your FreshBooks forwarding address, send one receipt per email and review expenses in Uploads.',
  },
  eyebrow: 'FreshBooks receipt scanning',
  title: 'Find receipts.',
  accent: 'Review in FreshBooks.',
  lead: 'MCPEmails finds receipts buried in your inboxes and sends each one in a separate email. FreshBooks scans the file so you can check the expense details before saving.',
  cta: 'Find my receipts for free',
  note: 'Preview for free. Sending requires a paid MCPEmails plan and receipt scanning in FreshBooks.',
  document: 'Receipt',
  stepsTitle: 'Send a receipt to FreshBooks',
  steps: [
    ['Copy the receipt address', 'In FreshBooks, open Expenses → Uploads. Choose Upload Documents, then Send by Email. Copy the unique address for the business you’re working on.'],
    ['Choose receipts to review', 'Connect your mailbox to MCPEmails. In Invoices, turn on Include receipts and choose Review first. Add the address as an email destination. Save your settings and scan a date range.'],
    ['Try a single purchase', 'Open a paid receipt and check that the file contains just that purchase. Choose Send now. A PDF, JPEG or PNG works. FreshBooks cannot scan a link to a supplier portal.'],
  ],
  checkTitle: 'Check Uploads before resending',
  check: 'Scanning can take 30 minutes to several hours. In Expenses → Uploads, open the scan and compare the merchant, date and total with the receipt. Check for an existing expense before creating one.',
  faqTitle: 'FreshBooks receipt questions',
  faq: [
    ['Which accounts have receipt scanning?', 'FreshBooks offers expense receipt scanning in the US, Canada and the UK on trials and on Plus, Premium and Select plans. Check the business country in your settings.'],
    ['Can I send a PDF containing several receipts?', 'Split the PDF into separate files first. FreshBooks expects one receipt per email. MCPEmails sends files individually but does not separate purchases inside a single PDF.'],
    ['What if I only have an unpaid invoice?', 'Keep it out of this receipt workflow. Use the bills section if your FreshBooks plan supports bills, or send the document to your bookkeeper.'],
  ],
  sourceLabel: 'FreshBooks receipt scanning instructions',
  sourceUrl: 'https://support.freshbooks.com/hc/en-us/articles/4411170164109-How-do-I-scan-my-expense-receipts',
  backLabel: 'Invoice collection',
  linkTitle: 'Scan receipts in FreshBooks',
  linkText: 'Send one purchase per email and check the scan in Uploads.',
};

export default freshbooks;
