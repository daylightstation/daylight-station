import { SchoolButton } from '../../portal/SchoolButton.jsx';
import CoinIcon from '../../../../../../frontend/src/lib/icons/CoinIcon.jsx';

/**
 * Before the first step of a day, the learner picks how many new sentences to
 * take on. Every number comes from the server (`day.daySize`), which reads it
 * from the enrollment's `stretch` block: the minimum is the enrollment's floor,
 * the options run to `stretch.max`, and each shows the bonus it pays.
 *
 * Presentational; the program shell sends the choice and reloads the day.
 */
export default function DaySizeChooser({ daySize, onChoose, pending = null, notice = null }) {
  const options = daySize?.options ?? [];
  return (
    <section className="lang-program__complete lang-daysize" aria-label="Choose today’s size">
      <h2 tabIndex={-1}>How many new sentences today?</h2>
      <p>
        {daySize.minimum} is today’s minimum.
        {daySize.coinsPerSentence > 0
          ? ` Each one more earns ${daySize.coinsPerSentence} extra ${daySize.coinsPerSentence === 1 ? 'coin' : 'coins'} when you finish the day.`
          : ''}
      </p>
      {daySize.followUpDays > 0 && (
        <p>Each new sentence comes back once a day for the next {daySize.followUpDays} days.</p>
      )}
      {daySize.reviewsWaiting > 0 && (
        <p>{daySize.reviewsWaiting} late {daySize.reviewsWaiting === 1 ? 'review is' : 'reviews are'} waiting. A few come back each day until they are done.</p>
      )}
      <ul className="lang-daysize__options" role="list">
        {options.map(({ sentences, bonusCoins }) => (
          <li key={sentences}>
            <SchoolButton
              type="button"
              variant={sentences === daySize.minimum ? 'primary' : 'secondary'}
              className="lang-daysize__option"
              aria-busy={pending === sentences || undefined}
              aria-disabled={pending != null || undefined}
              aria-label={bonusCoins > 0
                ? `${sentences} sentences, ${bonusCoins} bonus ${bonusCoins === 1 ? 'coin' : 'coins'}`
                : `${sentences} sentences`}
              onClick={() => { if (pending == null) onChoose(sentences); }}
            >
              <span className="lang-daysize__count">{sentences}</span>
              <span className="lang-daysize__bonus">
                {bonusCoins > 0
                  ? <>+{bonusCoins} <CoinIcon metal="silver" /></>
                  : 'minimum'}
              </span>
            </SchoolButton>
          </li>
        ))}
      </ul>
      {notice && <p role="alert">{notice}</p>}
    </section>
  );
}
