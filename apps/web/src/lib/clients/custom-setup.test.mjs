import test from 'node:test';
import assert from 'node:assert/strict';
import { customChatGPTSetup } from './custom-setup.mjs';
import { assistantCopy } from '../../../app/onboarding/mobile/[task]/assistant-copy.mjs';

test('all ChatGPT custom guides include creation and selection, never routing staging to the directory', () => {
  for (const locale of ['en', 'nb', 'es', 'fr', 'de', 'pt', 'it', 'ja', 'ko', 'zh']) {
    const guide = customChatGPTSetup('chatgpt', 'https://staging.mcpemails.com/api/mcp', locale);
    assert.equal(guide.href, 'https://chatgpt.com/plugins');
    const steps = guide.steps.join(' ');
    assert.match(steps, /MCPEmails STAGING.*OAuth.*Create as a plugin.*@/);
    if (locale === 'en') assert.match(steps, /check the box.*install the plugin.*new chat/);
    assert.equal(customChatGPTSetup('chatgpt', 'https://mcpemails.com/api/mcp', locale), null);
  }
});
test('Muse permission recovery explains the scope of persistent access and how to decline', () => {
  assert.match(assistantCopy('en').muse, /Always allow.*subdomains.*stop/);
});
