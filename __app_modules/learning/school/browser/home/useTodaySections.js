import { useEffect, useState } from 'react';
import { useSchoolApi } from '../runtime/useSchoolApi.js';
import { schoolLog } from '../schoolLog.js';

/**
 * Today's plan for one learner: `{ sections, loaded, failed }`.
 *
 * `sections` is null until the preview answers, and stays null on a failure,
 * which the caller shows as "not available" rather than as an empty day.
 */
export function useTodaySections(learnerId) {
  const schoolApi = useSchoolApi();
  const [state, setState] = useState({ sections: null, loaded: false, failed: false });
  useEffect(() => {
    if (!learnerId) return undefined;
    let alive = true;
    setState({ sections: null, loaded: false, failed: false });
    schoolApi.agendaPreview(learnerId).then(({ ok, data }) => {
      if (!alive) return;
      if (!ok || !data) {
        schoolLog.materialsError('today-failed', { userId: learnerId });
        setState({ sections: null, loaded: true, failed: true });
        return;
      }
      setState({ sections: data.sections ?? [], loaded: true, failed: false });
    }, () => {
      if (alive) setState({ sections: null, loaded: true, failed: true });
    });
    return () => { alive = false; };
  }, [learnerId, schoolApi]);
  return state;
}
