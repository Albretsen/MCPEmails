import { useEffect, useRef } from 'react';
import { tasks, type ReadRequest } from './task';
import styles from './review.module.css';

export type CountReview = ReadRequest & { count: number; receipt: string };
export type ShareAction = 'share' | 'decline';

export default function Share({ result, decide }: {
  result: CountReview;
  decide: (action: ShareAction) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return <section aria-labelledby="share-review">
    <h2 ref={heading} tabIndex={-1} id="share-review">Share this count?</h2>
    <dl>
      <dt>Task</dt><dd>{tasks[result.task]}</dd>
      <dt>Count</dt><dd>{result.count}</dd>
      <dt>Request ID</dt><dd>{result.request}</dd>
    </dl>
    <p>The staging test assistant with this request ID can check the task and its status.
      If you share, it can collect the count once before expiry. If you decline, it can see the refusal without the count.
      No email text, label names or Gmail credentials are shared.</p>
    <p>Decide within two minutes. The request expires ten minutes after creation, so it may expire sooner.</p>
    <div className={styles.actions}>
      <button type="button" onClick={() => decide('share')}>Share count once</button>
      <button type="button" onClick={() => decide('decline')}>Decline sharing</button>
    </div>
  </section>;
}
