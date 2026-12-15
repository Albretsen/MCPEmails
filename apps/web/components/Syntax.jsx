import { memo } from 'react';
import { highlightCode } from '@/lib/syntax.mjs';

// Only Highlight.js output goes through the HTML sink. Plain text and
// unsupported languages keep React's normal escaping.
export default memo(function Syntax({ code, language, highlight = highlightCode }) {
  const html = highlight(code, language);
  if (html == null) return code;
  return <span className="syntax" translate="no" dangerouslySetInnerHTML={{ __html: html }} />;
});
