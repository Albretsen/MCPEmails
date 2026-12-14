import { examples } from './copy';

export const motions = { still: 'Still', glide: 'Paper plane', clouds: 'Cloud drift', breeze: 'Both' };
export type Motion = keyof typeof motions;

export const sets = {
  sales: { label: 'Sales', examples },
  invoices: {
    label: 'Invoices',
    examples: [
      { label: 'Find bills', prompt: 'Which invoices in my inbox are due this week?', reply: 'I found two. The studio rent is due on Tuesday and the print bill is due on Friday.', subject: 'June statement · Print.pdf', source: 'Print shop · Accounts inbox', detail: '200 booklets · £240\nDelivery · £15\nPayment due Friday' },
      { label: 'Check totals', prompt: 'How much do I need to set aside for both?', reply: '£1,455 in total. That includes £1,200 for rent and £255 for printing and delivery.', subject: 'Studio rent · June.pdf', source: 'Property manager · Accounts inbox', detail: 'June studio rent · £1,200\nPayment due Tuesday' },
      { label: 'Draft note', prompt: 'Draft a note to my bookkeeper with both due dates.', reply: 'Your draft is ready to review. Nothing has been sent.', subject: 'Bills due this week', source: 'Draft · Accounts inbox', detail: 'Hi Sam, please schedule £1,200 for studio rent by Tuesday and £255 for printing by Friday. Thanks!' },
    ],
  },
  followups: {
    label: 'Follow-ups',
    examples: [
      { label: 'Find leads', prompt: 'Which quotes did I send last week that nobody replied to?', reply: 'Two are still waiting for replies. You sent a workshop quote on Monday and a catering estimate on Thursday.', subject: 'Team workshop · September', source: 'Sent Monday · Client inbox', detail: 'Hi Jo, I’ve attached the estimate for your team workshop. I can hold the room until Friday.' },
      { label: 'Prioritize', prompt: 'Who should I follow up with first?', reply: 'Jo. You promised to hold the workshop room until Friday. The catering estimate is valid until next month.', subject: 'Re: Team workshop · September', source: 'Jo · Client inbox', detail: '“Could you hold the room while I check the dates with our team?”' },
      { label: 'Follow up', prompt: 'Draft a friendly follow-up to Jo in the same thread.', reply: 'I saved a reply in the workshop thread for you to review.', subject: 'Re: Team workshop · September', source: 'Draft · Client inbox', detail: 'Hi Jo, did the dates work for everyone? I can hold the room until Friday. Happy to look at other dates if that helps.' },
    ],
  },
};
export type Demo = keyof typeof sets;
export type Query = Record<string, string | string[] | undefined>;

export function readOptions(query: Query) {
  const motion = typeof query.motion === 'string' && Object.hasOwn(motions, query.motion) ? query.motion as Motion : query.layout === 'launch' ? 'breeze' : 'still';
  const demo = typeof query.demo === 'string' && Object.hasOwn(sets, query.demo) ? query.demo as Demo : 'sales';
  return { motion, demo, launch: query.layout === 'launch' };
}
