import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { securityControls, securityPlans } from '@/lib/plans/security';
import './security-plans.css';

function Inclusion({ included, label }) {
  return (
    <span className="security-plans-mark" role="img" aria-label={label} data-included={included}>
      {included
        ? <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none">
            <path d="M4 10l4 4 8-9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        : <span aria-hidden="true">–</span>}
    </span>
  );
}

export default async function SecurityPlans({ locale }) {
  const t = await getTranslations({ locale, namespace: 'pricing' });
  const planName = id => t(`comparison.${id === 'pro' ? 'business' : id}`);
  const controls = Object.entries(securityControls).map(([key, plans]) => {
    const label = t(`securityPlans.${key}`);
    const included = securityPlans.filter(id => plans[id]);
    return {
      key,
      label: key === 'dpa' ? <Link href="/dpa">{label}</Link> : label,
      plans,
      summary: included.length === securityPlans.length
        ? t('securityPlans.all')
        : included.map(planName).join(', '),
    };
  });

  return (
    <section className="security-plans" id="security-plans" aria-labelledby="security-plans-heading">
      <h2 id="security-plans-heading">{t('securityPlans.title')}</h2>
      <table aria-labelledby="security-plans-heading">
        <thead>
          <tr>
            <th scope="col">{t('comparison.featureCol')}</th>
            {securityPlans.map(id => <th scope="col" key={id}>{planName(id)}</th>)}
          </tr>
        </thead>
        <tbody>
          {controls.map(({ key, label, plans }) => (
            <tr key={key}>
              <th scope="row">{label}</th>
              {securityPlans.map(id => (
                <td key={id}>
                  <Inclusion included={plans[id]} label={t(plans[id] ? 'securityPlans.yes' : 'securityPlans.no')} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <dl>
        {controls.map(({ key, label, summary }) => (
          <div key={key}><dt>{label}</dt><dd>{summary}</dd></div>
        ))}
      </dl>
      <p>{t('securityPlans.setup')}</p>
    </section>
  );
}
