import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StagingProcessingNotice } from './StagingProcessingNotice.jsx';

test('connection and workspace notices disclose scope and stay out of production', (t) => {
  const previous = process.env.NEXT_PUBLIC_APP_ENV;
  t.after(() => {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
    else process.env.NEXT_PUBLIC_APP_ENV = previous;
  });
  for (const compact of [true, false]) {
    const render = () => renderToStaticMarkup(createElement(StagingProcessingNotice, { compact }));
    process.env.NEXT_PUBLIC_APP_ENV = 'production';
    assert.equal(render(), '');
    process.env.NEXT_PUBLIC_APP_ENV = 'staging';
    assert.match(render(), /Stockholm.*Frankfurt.*outside the EU/);
  }
});
