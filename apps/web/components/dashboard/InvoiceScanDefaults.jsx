// Recompute the rolling UTC range on each visit, including after midnight.
export const scanDay = (now, offset) => new Date(now - 86400000 * offset).toISOString().slice(0, 10);
export const scanPeriod = now => ({ from: scanDay(now, 29), to: scanDay(now, 0) });

export function LanguageSummary({ c, names, selected }) {
  return <summary>
    {c.ocrLanguages}
    <span className="inv-sub"> · {selected.slice(0, 2).map(code => names.of(code)).join(', ')}
      {selected.length > 2 && ' +' + (selected.length - 2)}
    </span>
  </summary>;
}
