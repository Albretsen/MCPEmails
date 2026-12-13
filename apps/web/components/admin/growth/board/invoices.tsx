import { createServiceRoleClient } from '@/lib/supabase/service';
import { formatCount, formatPercent } from '../../charts';
import { Tile, TileError } from '../../kiosk/primitives';
import { BigStats } from './big-stats';

type Stats = {
  events: Record<string, number> | null;
  regions: Record<string, number> | null;
  previews: number;
  paying_after_preview: number;
  activated: number;
  enabled: number;
  exporters: number;
  documents: number;
  duplicates: number;
  review: number;
  stalled: number;
};
async function read(days: number) {
  try {
    const { data, error } = await createServiceRoleClient().rpc('invoice_growth', { p_days: days });
    return error ? null : (data as Stats | null);
  } catch {
    return null;
  }
}

export async function InvoiceGrowth({ days }: { days: number }) {
  const stats = await read(days);
  if (!stats)
    return (
      <div className="gb-cell gb-w12">
        <TileError label="Invoice collection" message="Invoice counts unavailable" />
      </div>
    );
  const events = stats.events ?? {};
  const n = (key: string) => formatCount(events[key] ?? 0);
  const top = Object.entries(stats.regions ?? {})
    .sort((a, b) => b[1] - a[1])
    .map(([region, total]) => region + ' ' + formatCount(total));
  return (
    <>
      <div className="gb-cell gb-w12">
        <Tile
          label="From discovery to collection"
          aside={days + ' days · workspace counts after the landing page'}
        >
          <BigStats
            stats={[
              {
                label: 'Landing views',
                value: n('invoice_landing_view'),
                note: n('invoice_landing_cta') + ' starts · ' + (top.join(' · ') || 'no region selected'),
              },
              {
                label: 'Tried preview',
                value: formatCount(stats.previews),
                note:
                  n('preview') +
                  ' scans · ' +
                  formatCount(stats.paying_after_preview) +
                  ' now paid after a free preview',
              },
              {
                label: 'Enabled after preview',
                value: stats.previews ? formatPercent(stats.activated / stats.previews, 1) : '—',
                note: formatCount(stats.activated) + ' in this window',
              },
              {
                label: 'Enabled now',
                value: formatCount(stats.enabled),
                note: formatCount(stats.stalled) + ' need attention · ' + n('paused') + ' pauses',
              },
              { label: 'Exported', value: formatCount(stats.exporters), note: n('zip') + ' ZIP downloads' },
            ]}
          />
        </Tile>
      </div>
      <div className="gb-cell gb-w12">
        <Tile label="Invoice processing" aside="Documents found in window · successful exports by action date">
          <BigStats
            stats={[
              {
                label: 'Unique files',
                value: formatCount(stats.documents),
                note:
                  formatCount(stats.duplicates) +
                  ' duplicates · ' +
                  formatCount(stats.review) +
                  ' still in review',
              },
              { label: 'Automatic', value: n('automatic'), note: n('manual') + ' manually delivered' },
              {
                label: 'Email submissions',
                value: n('email'),
                note: n('google_drive') + ' Google Drive · ' + n('onedrive') + ' OneDrive',
              },
              {
                label: 'Failed deliveries',
                value: n('delivery_error'),
                note: n('scan_error') + ' scan errors · ' + n('limit') + ' limits reached',
              },
            ]}
          />
        </Tile>
      </div>
    </>
  );
}
