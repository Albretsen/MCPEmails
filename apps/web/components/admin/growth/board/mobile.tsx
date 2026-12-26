/**
 * The mobile app band: who has signed in to the iPhone or Android app.
 *
 * Read from sign-in sessions (growth_mobile_usage), not from the app's own
 * opt-in statistics, so it covers everyone who signs in. It is a floor: a
 * person who signs out again leaves the count, and one who only opens the app
 * never enters it. The table names accounts, like the last band on the page.
 */

import { fetchMobileUsage } from '@/lib/analytics/growth-queries';
import type { GrowthMobilePerson, GrowthMobileUsage } from '@/lib/analytics/growth-types';
import { MOBILE_RELEASED_AT, osloTime } from '@/lib/analytics/mobile-usage';
import { formatCount } from '../../charts';
import { GroupedColumns, Tile, TileError } from '../../kiosk/primitives';
import { BigStats } from './big-stats';

function app(person: GrowthMobilePerson): string {
  const iphone = person.build === null ? 'iPhone' : `iPhone (build ${person.build})`;
  if (person.ios && person.android) return `${iphone}, Android`;
  return person.ios ? iphone : 'Android';
}

export async function MobileGrowth({ days }: { days: number }) {
  const usage = await fetchMobileUsage(days);
  if (!usage.ok) {
    return (
      <div className="gb-cell gb-w12">
        <TileError label="Mobile app" message={usage.error} />
      </div>
    );
  }
  return <MobileUsageTiles usage={usage.data} />;
}

export function MobileUsageTiles({ usage }: { usage: GrowthMobileUsage }) {
  return (
    <>
      <div className="gb-cell gb-w12">
        <Tile label="Customers signed in to the app" aside={`since release, ${osloTime(MOBILE_RELEASED_AT)} Oslo`}>
          <BigStats
            stats={[
              {
                label: 'People',
                value: formatCount(usage.people),
                note: usage.first_at ? `first one ${osloTime(usage.first_at)} Oslo` : 'nobody yet',
              },
              { label: 'iPhone', value: formatCount(usage.ios) },
              { label: 'Android', value: formatCount(usage.android) },
              {
                label: 'Used it last 24 hours',
                value: formatCount(usage.active_1d),
                note: `${formatCount(usage.active_7d)} in the last 7 days`,
              },
              { label: 'New accounts', value: formatCount(usage.new_accounts), note: 'joined through the app' },
              { label: 'Approval alerts on', value: formatCount(usage.alerts) },
            ]}
          />
        </Tile>
      </div>
      {usage.people > 0 && (
        <>
          <div className="gb-cell gb-w4 gb-h2">
            <Tile label="New app users per day" aside="UTC days">
              <GroupedColumns
                series={[
                  { name: 'iPhone', color: 'var(--kiosk-accent)' },
                  { name: 'Android', color: 'var(--mint-500)' },
                ]}
                buckets={usage.daily.slice(-14).map((day) => ({
                  label: String(Number(day.day.slice(8))),
                  values: [day.ios, day.android],
                }))}
              />
            </Tile>
          </div>
          <div className="gb-cell gb-w8 gb-h2">
            <Tile label="Latest app users" aside={`newest ${usage.recent.length}, times in Oslo`}>
              <div className="bd-scroll">
                <table className="bd-table">
                  <thead>
                    <tr>
                      <th scope="col" style={{ textAlign: 'left' }}>Account</th>
                      <th scope="col">App</th>
                      <th scope="col">First sign-in</th>
                      <th scope="col">Last used</th>
                      <th scope="col">Account is</th>
                      <th scope="col">Alerts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usage.recent.map((person) => (
                      <tr key={person.user_id}>
                        <th scope="row" className="bd-cell-text">
                          <a href={`/admin/growth/users/${person.user_id}`}>{person.email}</a>
                        </th>
                        <td className="bd-cell-text">{app(person)}</td>
                        <td className="bd-cell-text">{osloTime(person.first_at)}</td>
                        <td className="bd-cell-text">{osloTime(person.last_at)}</td>
                        <td className="bd-cell-text">{person.new_account ? 'New' : 'Existing'}</td>
                        <td className="bd-cell-text">{person.alerts ? 'On' : 'Off'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Tile>
          </div>
        </>
      )}
    </>
  );
}
