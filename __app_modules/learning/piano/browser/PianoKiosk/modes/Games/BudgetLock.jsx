/**
 * The time-up screen: today's piano game time is spent. Shared by the kiosk's
 * Games mode and the office screen, so a child meets the same words in both.
 *
 * `onBack` gives a touch way back; a screen with no touch says how to leave
 * from the keys instead (`keysHint`).
 */
import './SchoolLock.scss';

const BUDGET_LOCK_COPY = {
  learner: {
    heading: 'Games are done for today',
    body: 'You’ve used your piano game time for today. It comes back tomorrow.',
  },
  device: {
    heading: 'The piano’s games are done for today',
    body: 'This piano has reached its shared game time for the day.',
  },
};

export function BudgetLock({ kind, onBack = null, keysHint = null }) {
  const { heading, body } = BUDGET_LOCK_COPY[kind];
  return (
    <section className="piano-school-lock piano-games__budget-lock" role="status">
      <h2>{heading}</h2>
      <p>{body}</p>
      {onBack ? (
        <button type="button" className="piano-games__budget-back" onClick={onBack}>Back to games</button>
      ) : null}
      {keysHint ? <p className="piano-games__budget-keys">{keysHint}</p> : null}
    </section>
  );
}

export default BudgetLock;
