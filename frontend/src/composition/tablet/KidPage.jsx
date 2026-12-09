import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import ProfileAvatar from '../../lib/identity/ProfileAvatar.jsx';
import { TodaySections, useTodaySections } from '../../../../__app_modules/learning/school/browser/today.mjs';
import ChessPartner from '../../../../__app_modules/games/chess/browser/ChessPartner.jsx';
import './KidPage.scss';

/** The household roster entry for this id, or null while it loads or when it is not there. */
function useRosterEntry(userId, fetchImpl) {
  const [person, setPerson] = useState(null);
  useEffect(() => {
    let alive = true;
    fetchImpl('/api/v1/household/roster')
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (alive) setPerson((body?.users ?? []).find((u) => u.id === userId) ?? null);
      })
      .catch(() => { if (alive) setPerson(null); });
    return () => { alive = false; };
  }, [userId, fetchImpl]);
  return person;
}

function SchoolToday({ userId }) {
  const { sections, loaded, failed } = useTodaySections(userId);
  if (!loaded) return <p className="tablet-kid__note">Reading today's work...</p>;
  if (failed) return <p className="tablet-kid__note">School work is not available right now.</p>;
  if (!sections.length) return <p className="tablet-kid__note">Nothing on today's plan.</p>;
  const done = sections.filter((s) => s.servedToday).length;
  const tally = done === sections.length ? 'All done today!' : `${done} of ${sections.length} done today`;
  return <TodaySections sections={sections} title={tally} />;
}

/**
 * One child's page on the tablet, opened by a tap on their photo panel on the
 * locked home: their school work for today and a chess game against the device.
 * Back or two idle minutes close it (the tablet's page window).
 */
export default function KidPage({ fetchImpl = globalThis.fetch?.bind(globalThis) }) {
  const { userId } = useParams();
  const person = useRosterEntry(userId, fetchImpl);
  const name = person?.group_label || person?.name || '';
  return (
    <main className="tablet-kid">
      <header className="tablet-kid__who">
        <ProfileAvatar id={userId} name={name || userId} size={192} />
        <h1 className="tablet-kid__name">{name}</h1>
      </header>
      <section className="tablet-kid__school" aria-label="School">
        <SchoolToday userId={userId} />
      </section>
      <section className="tablet-kid__chess">
        <ChessPartner userId={userId} />
      </section>
    </main>
  );
}
