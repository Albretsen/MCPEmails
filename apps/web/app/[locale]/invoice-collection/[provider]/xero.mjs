const xero = {
  meta: {
    title: 'How to forward supplier invoices to Xero by email',
    description: 'Find bills in Gmail, Outlook or IMAP inboxes. Learn where to find your Xero bills email address, forward a supplier invoice and check the draft in Xero.',
  },
  eyebrow: 'Xero setup guide',
  title: 'From your inbox',
  accent: 'to Xero drafts.',
  lead: 'MCPEmails finds supplier invoices across Gmail, Outlook and IMAP inboxes and forwards the attachments to Xero. You check the draft bills before approving them.',
  cta: 'Find my invoices for free',
  note: 'The free preview sends nothing. Forwarding requires a paid plan.',
  stepsTitle: 'How to email bills to Xero',
  steps: [
    ['Copy your Xero bills email address', 'Open the right organisation in Xero. Under Purchases, choose Bills, then New bill. Select Copy your forwarding email address. Each organisation has its own address.'],
    ['Find your first supplier invoice', 'Connect Gmail, Outlook or an IMAP mailbox to MCPEmails. Open Invoices, choose the inboxes that receive bills and run a preview. Pick a PDF you haven’t entered in Xero yet.'],
    ['Send one bill for review', 'In Set up collection, choose Review first. Add an Email destination, select Xero and paste the address you copied. Enable collection, open the invoice in MCPEmails and choose Send now. Check the address before confirming.'],
  ],
  checkTitle: 'Check the draft before sending more',
  check: 'Give Xero a few minutes, then open the Draft tab under Purchases → Bills. Compare the supplier, invoice number, dates and total with the attached PDF. Check the currency too. Xero starts with your organisation’s base currency.',
  faqTitle: 'Questions about forwarding bills to Xero',
  faq: [
    ['Can I forward invoices to Xero automatically?', 'Yes. Once you’ve checked the first draft, choose Automatic in MCPEmails, enter the company name as it appears on your invoices and confirm the destination. Clear matches go to Xero. Uncertain documents wait for your review.'],
    ['What if my Xero address contains an exclamation mark?', 'MCPEmails can’t accept that character. To remove it, Xero recommends going to Accounting → Documents → Email to Documents Inbox and selecting Reset email address. This also changes your bills address. The old addresses stop working, so copy the new bills address and update all forwarding rules.'],
    ['Does Xero receive the whole email thread?', 'MCPEmails sends only the selected document. Replies and unrelated attachments stay in your mailbox.'],
    ['Does Sent mean Xero approved the bill?', 'Sent means MCPEmails submitted the email. Check Xero for the draft before you resend a file. MCPEmails cannot approve or pay bills in Xero.'],
  ],
  sourceLabel: 'Xero’s guide to emailing bills',
  sourceUrl: 'https://central.xero.com/0/article/Email-PDF-bills-into-your-Xero-organisation',
  backLabel: 'Invoice collection',
  linkTitle: 'Forward invoices to Xero',
  linkText: 'Find your Xero bills email address and send your first supplier invoice for review.',
};

export default xero;
