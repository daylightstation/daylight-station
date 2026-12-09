import { labelize } from "../teacher/labelize.js";

/**
 * A learner's day as a list: each subject on today's plan and where it stands.
 *
 * The sections are the dry-run agenda (`schoolApi.agendaPreview`), the same
 * side-effect-free preview the teacher's LearnerDay panel reads. Shared by the
 * home rail's student panel and the tablet's page for one child.
 */
export function sectionStatus(section) {
  if (section.servedToday) return 'done today';
  if (section.suppressed) return 'focus work scheduled today';
  return section.next?.title ?? section.next?.label
    ?? (section.next?.unitId ? labelize(section.next.unitId) : undefined)
    ?? section.lockedRemedy ?? section.timingNotice ?? 'nothing offered';
}

/** Nothing to show (no sections) renders nothing: never an error card. */
export default function TodaySections({ sections, title = 'Today' }) {
  if (!sections || sections.length === 0) return null;
  return (
    <div className="school-rail__today">
      <h4 className="school-rail__today-title">{title}</h4>
      <ul className="school-rail__today-list">
        {sections.map((section) => (
          <li
            key={section.subject}
            className={`school-rail__today-item${section.servedToday ? ' is-done' : ''}`}
          >
            <span className="school-rail__today-subject">{labelize(section.subject)}</span>
            <span className="school-rail__today-next">{sectionStatus(section)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
