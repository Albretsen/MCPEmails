const quickbooks = {
  meta: {
    title: 'How to email bills and receipts to QuickBooks Online',
    description: 'Find vendor bills in Gmail or Outlook, set up your QuickBooks Online forwarding address, and check which inboxes can send receipts to QuickBooks.',
  },
  eyebrow: 'QuickBooks Online setup guide',
  title: 'From your inbox',
  accent: 'to QuickBooks Online.',
  lead: 'MCPEmails finds vendor bills and receipts across your inboxes. Send each file from the mailbox that received it to QuickBooks, where you can match it to a transaction.',
  cta: 'Find my bills for free',
  note: 'Preview for free. Sending requires a paid MCPEmails plan and an authorized QuickBooks sender.',
  stepsTitle: 'How to forward bills to QuickBooks Online',
  steps: [
    ['Get your QuickBooks forwarding address', 'In Business view, open All apps → Accounting → Receipts. Have an admin select Forward from email to create your company’s @assist.intuit.com address.'],
    ['Check the sending inbox', 'Under Manage forwarding email, enable the user whose sign-in email matches the mailbox that receives the bills. QuickBooks requires at least standard user permissions with vendor access.'],
    ['Try one bill', 'Connect that inbox to MCPEmails and scan it under Invoices. Choose Review first, add the QuickBooks address as an email destination, and save. Open a bill with one invoice per PDF and select Send now.'],
  ],
  checkTitle: 'Look for the bill in Receipts',
  check: 'Give QuickBooks a few minutes to process the file. Compare the vendor, date, and amount with the PDF. Check for an existing transaction to match before adding a new one.',
  faqTitle: 'Questions about QuickBooks email forwarding',
  faq: [
    ['What if bills arrive in a shared inbox?', 'MCPEmails sends from the mailbox that received each bill. If QuickBooks doesn’t authorize that address, download the file and upload it under Receipts, or email it yourself from an authorized account.'],
    ['Can I forward bills automatically?', 'Yes, after testing each sending inbox. Choose Automatic in MCPEmails, enter the company name shown on your bills, and confirm the destination. Uncertain matches stay in review.'],
    ['Why is a bill missing from QuickBooks?', 'Check sender permissions and file size. Intuit lists a range of 46 KB to 20 MB per attachment. If email fails, try uploading the original file in Receipts.'],
  ],
  sourceLabel: 'Intuit’s guide to emailing receipts and bills',
  sourceUrl: 'https://quickbooks.intuit.com/learn-support/en-us/help-article/accounts-payable/email-receipts-bills-quickbooks-online/L7r2LAQ7C_US_en_US',
  backLabel: 'Back to invoice collection',
  linkTitle: 'Email bills to QuickBooks Online',
  linkText: 'Set up your forwarding address and check which inboxes can send bills and receipts.',
};

export default quickbooks;
