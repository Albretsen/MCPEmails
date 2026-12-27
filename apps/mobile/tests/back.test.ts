import assert from 'node:assert/strict';
import test from 'node:test';
import { CommonActions, StackActions, StackRouter, TabRouter } from '@react-navigation/routers';
import { setupDepth, tabBack } from '../src/navigation/back.ts';

test('Android Back goes to the last visited tab, without looping through repeated visits', () => {
  const router = TabRouter({ backBehavior: tabBack('android') });
  const options = { routeNames: ['Attention', 'Drafts', 'Automations', 'Activity'], routeParamList: {}, routeGetIdList: {} };
  let state = router.getInitialState(options);
  for (const tab of ['Activity', 'Drafts', 'Activity', 'Automations']) {
    state = router.getRehydratedState(router.getStateForAction(state, CommonActions.navigate(tab), options)!, options);
  }
  for (const tab of ['Activity', 'Drafts', 'Attention']) {
    state = router.getRehydratedState(router.getStateForAction(state, CommonActions.goBack(), options)!, options);
    assert.equal(state.routes[state.index].name, tab);
  }
  assert.equal(router.getStateForAction(state, CommonActions.goBack(), options), null);
  assert.equal(tabBack('ios'), undefined);
});

test('Back from resumed setup preserves the caller and Finish later closes only the current setup', () => {
  const router = StackRouter({});
  const options = { routeNames: ['Tabs', 'Settings', 'Setup'], routeParamList: {}, routeGetIdList: {} };
  const home = router.getInitialState(options);
  const push = (state: typeof home, name: string) =>
    router.getRehydratedState(router.getStateForAction(state, StackActions.push(name), options)!, options);
  const settings = push(home, 'Settings');
  const steps = (state: typeof home) => push(state, 'Setup');
  for (const caller of [home, settings, push(steps(home), 'Settings')]) {
    const resumed = steps(caller);
    assert.deepEqual(router.getStateForAction(resumed, CommonActions.goBack(), options)?.routes, caller.routes);
    const current = steps(steps(resumed));
    const pop = StackActions.pop(setupDepth(current.routes));
    assert.deepEqual(router.getStateForAction(current, pop, options)?.routes, caller.routes);
  }
  assert.equal(setupDepth([]), 0);
  assert.equal(setupDepth(settings.routes), 0);
});
