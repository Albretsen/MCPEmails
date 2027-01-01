const en = {
  calendar: {
    title: 'Calendar MCP server for Claude and ChatGPT',
    description: 'Check availability across calendars in Claude or ChatGPT. Find a time that works and draft an email reply without sharing private event titles.',
    h1: 'Find a time before you reply',
    intro: 'A client asks if you can meet on Thursday. Let your assistant check the calendars you choose and draft a reply with two times that work.',
    prompt: 'Check Work and Family for Thursday afternoon. Give me two half-hour options in London time and draft a reply to Sam.',
    answer: 'Draft saved. “Hi Sam, I can do Thursday at 2 or 4 pm London time. Does either work for you?”',
    steps: [
      'Open Calendars and select the connection your assistant uses. Choose a provider available in your workspace and sign in.',
      'Select the calendars to include. Choose availability only to keep event titles and descriptions private. Leave the others off.',
      'Refresh the tools in your assistant. Ask for a duration, date and time zone. To save a reply, also give it access to drafts in the right inbox.',
    ],
    caveat: 'A free time is a suggestion. It stays open until someone books it. Checking availability sends no invitation.',
    faq: [
      ['Can I check a personal calendar alongside a work calendar?', 'Yes. Connect both to the same key and select the calendars to check. Your assistant can look for gaps that work across both schedules.'],
      ['What does availability only reveal?', 'The assistant can see which calendar it is checking and when you are busy. To ask what a meeting is about, grant event details on that calendar separately.'],
      ['Does connecting my email include my calendar?', 'No. Email access lets your assistant read a proposed time in a message. You choose calendar access separately so it can check for conflicts.'],
      ["Can I change events in Google Calendar?", "Yes, for events without guests. Allow change requests on that calendar, approve each proposal through its review link and ask your assistant to apply it."],
    ],
  },
  contacts: {
    title: 'Contacts MCP server for Claude and ChatGPT',
    description: 'Look up saved contacts and recent correspondents from chat. Find the right email address, check similar names and draft a message from the right inbox.',
    h1: 'Email someone you’ve never emailed before',
    intro: 'Priya gave you her address last week. You saved it on your phone. Now you can ask your assistant to find it in your address book while you draft the introduction.',
    prompt: 'Look up Priya in my saved contacts. I need the architect’s email for a project introduction.',
    answer: 'I found two matches. Which address should I use, priya@studio.example or priya@hill.example?',
    steps: [
      'Open Contacts and choose the connection you use in chat. Select the provider that stores your contacts, even if you use a different one for email.',
      'Connect the address book with read access. Refresh the tools in your assistant, then look up someone by name or email address.',
      'Check the suggested address before asking for a draft. If several people match, choose the person you mean and specify the sending inbox.',
    ],
    caveat: 'Mail search finds people in recent messages. An address book can also find someone you saved but have never emailed. Searching leaves their record unchanged.',
    faq: [
      ['What happens when two people share a name?', 'Ask to see the matches. MCPEmails only resolves a saved address automatically when the search is complete and the exact match is unique.'],
      ['Why can’t I find a contact from my phone?', 'Check which account owns the contact. A phone can display contacts from several accounts together. A record stored only on the device is unavailable through a cloud address book.'],
      ['Can I search without giving edit access?', 'Google Contacts is read-only. You can search saved names and email addresses. To edit a contact, open Google Contacts.'],
    ],
  },
  labels: ['Calendar', 'Contacts', 'Example conversation', 'You', 'Assistant', 'Set up', 'Choose your provider', 'Common questions', 'Provider instructions', 'Open Calendars', 'Open Contacts', 'You choose what to share and can disconnect at any time.', 'Related guides'],
};
export default en;
