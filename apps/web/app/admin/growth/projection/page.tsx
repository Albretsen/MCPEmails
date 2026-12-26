/**
 * /admin/growth/projection: a two year projection as it was made, what has
 * happened since, and a second projection run again on live data.
 *
 * The arithmetic is in src/lib/analytics/projection. The numbers are in the
 * private `growth_projections` table: this repository is public, so none of
 * them may appear in code, tests or pull requests.
 */

import { Suspense } from 'react';
import { requireAdmin } from '@/lib/admin/require-admin';
import { fetchProjectionBoard } from '@/lib/analytics/projection/load';
import { KeepLive } from '../../../../components/admin/projection/KeepLive';
import { ProjectionBoard } from '../../../../components/admin/projection/ProjectionBoard';
import '../../../../styles/admin-growth.css';
import '../../../../styles/admin-projection.css';

export const metadata = { title: 'Projection', robots: { index: false, follow: false } };

export const dynamic = 'force-dynamic';

export default async function ProjectionPage() {
  await requireAdmin();
  return (
    <div className="gb pj">
      <main className="gb-inner">
        <header className="gb-head">
          <h1 className="gb-wordmark">Projection</h1>
          <nav className="gb-jump" aria-label="Growth"><a href="/admin/growth">Growth</a></nav>
          <div className="gb-tools">
            <form action="/admin/growth/refresh" method="POST"><button type="submit">Refresh</button></form>
          </div>
        </header>
        <div className="gb-grid">
          <Suspense fallback={<div className="gb-cell gb-w12"><div className="gb-skeleton" /></div>}>
            <Loaded />
          </Suspense>
        </div>
      </main>
      <KeepLive />
    </div>
  );
}

async function Loaded() {
  const result = await fetchProjectionBoard().catch((error: unknown) => {
    console.error('[growth-projection]', error);
    return error instanceof Error ? error.message : 'Unknown error';
  });
  if (typeof result === 'string') return <p className="pj-empty">Could not load the projection: {result}</p>;
  if (!result) return <p className="pj-empty">No projection is stored here.</p>;
  return <ProjectionBoard board={result} />;
}
