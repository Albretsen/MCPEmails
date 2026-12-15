import core from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import json from 'highlight.js/lib/languages/json';

// Never scan the DOM or guess a language. Extra grammars stay in the
// server-rendered pages that use them.
export function createHighlighter(extra = {}) {
  const engine = core.newInstance();
  for (const [name, grammar] of Object.entries({ bash, json, ...extra })) {
    engine.registerLanguage(name, grammar);
  }
  return (source, language) => {
    if (!language || !engine.getLanguage(language)) return null;
    return engine.highlight(source, { language, ignoreIllegals: true }).value;
  };
}

export const highlightCode = createHighlighter();
