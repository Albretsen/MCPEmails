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

test('staging ChatGPT setup distinguishes a computer-only install from changing a connection', () => {
  const first = desktopInstructions('ChatGPT');
  assert.match(first, /install the plugin.*type @/);
  assert.match(first, /on a computer/);
  assert.match(first, /If \+ is missing/);
  assert.match(first, /Add custom MCP server.*MCPEmails STAGING/);
  const installed = desktopInstructions('ChatGPT', true);
  assert.match(installed, /Plugins → Installed/);
  assert.match(installed, /MCPEmails STAGING/);
  assert.match(installed, /Change connection.*Several accounts/);
  assert.doesNotMatch(installed, /Add custom|Create as|Any Mailbox/);
});

test('shares keep vendor formats, privacy constraints and fallbacks intact', () => {
  assert.deepEqual(JSON.parse(commands.Windsurf), { mcpServers: { mcpemails: { url: stagingServer } } });
  assert.match(desktopInstructions('Windsurf'), /Devin Local 3\.6/);
  assert.doesNotMatch(desktopInstructions('Windsurf'), /codeium|serverUrl/);
  assert.deepEqual(JSON.parse(commands.Zed), { context_servers: { mcpemails: { url: stagingServer } } });
  assert.match(desktopInstructions('Muse'), /If supported/);
  for (const route of ['register', 'token'])
    assert.ok(desktopInstructions('Muse').includes('https://staging.mcpemails.com/api/oauth/' + route));
  assert.match(desktopInstructions('Claude Code'), /claude mcp login --no-browser mcpemails/);
  assert.match(desktopInstructions('Gemini CLI'), /trusted project folder/);
  assert.match(desktopInstructions('Muse'), /Do not read mail/);
  assert.match(desktopInstructions('Muse'), /Always allow.*subdomains/);
  assert.match(desktopInstructions('Muse'), /Return only the number/);
  assert.match(desktopInstructions('Claude'), /URL already exists/);
  assert.doesNotMatch(desktopInstructions('API / curl'), /ask your assistant/);
  for (const client of ['Cline', 'JetBrains', 'API / curl'] as const)
    assert.ok(desktopInstructions(client).includes('https://staging.mcpemails.com/dashboard/keys'));
  for (const client of ['Cline', 'JetBrains'] as const)
    assert.match(desktopInstructions(client), /only if your client supports private request headers/);
  const cursor = new URL(desktopLink('Cursor')!);
  assert.deepEqual(JSON.parse(Buffer.from(cursor.searchParams.get('config')!, 'base64').toString()), { url: stagingServer });
  const vscode = new URL(desktopLink('VS Code')!);
  assert.deepEqual(JSON.parse(vscode.searchParams.get('config')!), { type: 'http', url: stagingServer });
});

test('desktop guides carry tested transport formats and private default checks', () => {
  assert.match(desktopInstructions('Cursor'), /Sign in to Cursor if prompted/);
  assert.match(desktopLink('Cursor')!, /%3D$/);
  assert.match(desktopInstructions('Cline'), /cline mcp add mcpemails https:\/\/staging.mcpemails.com\/api\/mcp --transport http/);
  assert.match(desktopInstructions('Cline'), /cline mcp in Terminal/);
  assert.deepEqual(JSON.parse(instructions.JetBrains.command!), { mcpServers: { mcpemails: { url: stagingServer } } });
  assert.match(desktopInstructions('Raycast'), /Dynamic OAuth/);
  assert.match(desktopInstructions('Other'), /PKCE and dynamic registration/);
  const count = instructions['API / curl'].command!;
  assert.match(count, /read -rs/);
  assert.match(count, /-H @-/);
  assert.match(count, /jq -e.*length/);
  assert.match(count, /"name":"inbox_list","arguments":\{\}/);
  assert.doesNotMatch(count, /mcpe_|email_read|--location|curl .*[$]key/);
});
