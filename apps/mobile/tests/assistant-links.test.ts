/// <reference types="node" />
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHIP_CLIENTS, chipClientLabel } from '../../web/src/lib/onboarding/clients.mjs';
import { cursorWebInstallHref, vscodeWebInstallHref, getInstallAction } from '../../web/src/lib/clients/install-links.mjs';
import { desktopLink, commands, stagingServer } from '../src/onboarding/assistantLinks.ts';
import { clientIds, instructions, desktopInstructions, initializedClient, matchesActivity } from '../src/onboarding/instructions.ts';
import { assistants } from '../src/onboarding/model.ts';

test('every web onboarding assistant has one native branded guide and a staging-only handoff', () => {
  for (const id of CHIP_CLIENTS) {
    const clients = assistants.filter(name => clientIds[name] === id);
    assert.deepEqual(clients, [chipClientLabel(id)]);
    assert.ok(instructions[clients[0]].steps.length);
    assert.ok(desktopInstructions(clients[0]).includes(stagingServer));
  }
  for (const name of ['Claude Code', 'Codex', 'Gemini CLI'] as const)
    assert.equal(commands[name], getInstallAction(clientIds[name], { mcpUrl: stagingServer })?.command);
  assert.equal(desktopLink('Cursor'), cursorWebInstallHref(stagingServer));
  assert.equal(desktopLink('VS Code'), vscodeWebInstallHref(stagingServer));
  for (const name of ['Cursor', 'VS Code']) {
    const link = desktopLink(name)!;
    assert.ok(link.startsWith('https://'));
    assert.ok(desktopInstructions(name as 'Cursor' | 'VS Code').includes(link));
  }
});

test('a different assistant, old history, future timestamps or an unknown client cannot verify setup', () => {
  const event = { client:'claude', connectedAt:new Date(1000).toISOString() };
  assert.ok(matchesActivity('Claude',event,900,1200));
  assert.ok(!matchesActivity('Claude',undefined,900,1200));
  assert.ok(!matchesActivity('ChatGPT',event,900,1200));
  assert.ok(!matchesActivity('Claude',event,1100,1200));
  assert.ok(!matchesActivity('Claude',event,800,900));
  assert.ok(!matchesActivity('Other',{...event,client:'other'},900,1200));
});

test('an existing initialization matches only its own client, independent of subsequent assistant usage', () => {
  const clients = ['chatgpt', 'claude', 'other'];
  assert.ok(initializedClient('Claude', clients));
  assert.ok(initializedClient('ChatGPT', clients));
  assert.ok(!initializedClient('Claude Code', clients));
  assert.ok(!initializedClient('Other', clients));
  assert.ok(!initializedClient('Claude', undefined));
  assert.ok(!initializedClient('Claude', []));
});
