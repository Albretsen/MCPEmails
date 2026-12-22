import type { Scenario } from '../firstRun/scenarios.ts';

export type Goal = Scenario['id'];
type Event = 'consent_granted' | 'sample_started' | 'sample_completed' | 'signup_started' |
  'signup_completed' | 'inbox_connected' | 'assistant_connected' | 'activated' | 'review_completed';
type Step = 'sample' | 'register' | 'created' | 'review';
type Payload = { v: 1; platform: 'ios' | 'android'; event: Event; intent: Goal | 'none'; elapsed: string };

export const prompts: Record<Goal, string> = {
  reply: 'Find the latest email that needs a reply. Suggest a response here. Don’t send it.',
  summary: 'Summarize today’s priorities and group newsletters I could archive. Don’t change anything.',
  invoice: 'Find my most recent invoice and show me the sender, date and amount.',
  followup: 'Which messages are still waiting for my reply? List the most urgent first.',
};

export function duration(ms: number) {
  return ms < 0 ? 'unknown' : ms < 15000 ? 'under_15s' : ms < 30000 ? '15_29s' :
    ms < 60000 ? '30_59s' : ms < 300000 ? '1_4m' : '5m_plus';
}

// All state is local to one setup attempt. Never replay actions from before permission.
export function createJourney(platform: Payload['platform'], send: (body: Payload) => void, now = Date.now) {
  let started: number | undefined;
  let goal: Goal | undefined;
  let intent: Payload['intent'] = 'none';
  const sent = new Set<Event>();
  function emit(event: Event) {
    if (started === undefined || sent.has(event)) return;
    sent.add(event);
    send({ v: 1, platform, event, intent, elapsed: duration(now() - started) });
  }
  return {
    enabled: () => started !== undefined,
    allow(value: boolean) {
      if (value && started === undefined) {
        started = now();
        emit('consent_granted');
      } else if (!value) {
        started = undefined;
        sent.clear();
        intent = 'none';
      }
    },
    goal: () => goal,
    select(id: Goal) {
      goal = id;
      if (started === undefined) return;
      if (!sent.has('sample_started')) intent = id;
      emit('sample_started');
    },
    step(step: Step) {
      if (step === 'sample' && sent.has('sample_started') && goal === intent) emit('sample_completed');
      if (step === 'register') emit('signup_started');
      if (step === 'created' && sent.has('signup_started')) emit('signup_completed');
      if (step === 'review' && sent.has('signup_completed')) emit('review_completed');
    },
    connected(inbox: boolean, assistant: boolean) {
      if (!sent.has('signup_completed')) return;
      if (inbox) emit('inbox_connected');
      if (assistant) emit('assistant_connected');
      if (inbox && assistant) emit('activated');
    },
    reset() {
      goal = undefined;
      this.allow(false);
    },
  };
}
