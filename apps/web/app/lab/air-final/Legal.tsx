import { POSTAL_ADDRESS_LINE, CANCEL_PATH, WITHDRAWAL_PATH } from '@/lib/email/legal';
import s from './lab.module.css';

export function Legal({ compact = false }: { compact?: boolean }) {
  return <div className={s.legal}>
    {compact && <nav aria-label="Terms and consumer rights">
      <a href="/terms">Terms</a>
      <a href="/terms#agreement">Legal notice</a>
      <a href={WITHDRAWAL_PATH}>Withdrawal rights</a>
      <a href={CANCEL_PATH + '?type=withdraw'}>Withdraw from contract here</a>
      <a href={CANCEL_PATH}>Cancel contracts here</a>
    </nav>}
    <p>{compact && POSTAL_ADDRESS_LINE} <a href="https://virksomhet.brreg.no/nb/oppslag/enheter/938702373">Foretaksregisteret</a> · NO 938 702 373 MVA · <a href="mailto:support@mcpemails.com">support@mcpemails.com</a></p>
  </div>;
}
