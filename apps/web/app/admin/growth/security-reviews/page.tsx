import { requireAdmin } from '@/lib/admin/require-admin';
import { loadSecurityReviews } from '@/lib/analytics/security-reviews';
import { createServiceRoleClient } from '@/lib/supabase/service';
import '../../../../styles/admin-board.css';
import '../../../../styles/admin-experiments.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Security reviews', robots: { index: false, follow: false } };

export default async function SecurityReviewsPage() {
  await requireAdmin();
  let report;
  try {
    report = await loadSecurityReviews(createServiceRoleClient());
  } catch {
    // Never render or log raw database errors, which can include ticket data.
    report = null;
  }
  const eligible = report ? report.contacts - report.prior : 0;
  return (
    <main className="board">
      <header className="bd-head">
        <h1>Security reviews</h1>
        <p className="bd-head-sub">Trust Center contact form · Last 90 days</p>
        <a href="/admin/growth">← Growth</a>
      </header>
      <article className="ac-card xp-card">
        {!report ? <p className="xp-note xp-sum-bad">Could not load security reviews. Try again later.</p>
          : report.contacts === 0 ? <p className="xp-desc">No external inquiries through the Trust Center in this period.</p>
          : (
            <>
              <div className="xp-head">
                <h2>First subscription checkout after an inquiry</h2>
                {eligible > 0 && <span className="xp-pill xp-pill-running">
                  {report.later} of {eligible} · {Math.round(report.later / eligible * 100)}%
                </span>}
              </div>
              <table className="ac-table xp-table">
                <tbody>
                  <tr><th scope="row">External inquiries</th><td>{report.tickets}</td></tr>
                  <tr><th scope="row">Distinct contact addresses</th><td>{report.contacts}</td></tr>
                  <tr><th scope="row">Checkout before or at first inquiry</th><td>{report.prior}</td></tr>
                  <tr><th scope="row">Checkout after first inquiry</th><td>{report.later}</td></tr>
                  <tr><th scope="row">No matching checkout yet</th><td>{report.unmatched}</td></tr>
                </tbody>
              </table>
            </>
          )}
        <p className="xp-note">
          Each address counts once from its first inquiry in this period. Signed-in requests match the active workspace.
          Signed-out requests match the exact owner email. The rate excludes prior checkouts and includes unmatched
          contacts. Recent inquiries have had less time to convert.
        </p>
        <p className="xp-note">
          This measures completed checkouts, including discounted ones. Direct emails and other support forms are outside this report.
        </p>
      </article>
    </main>
  );
}
