import { useEffect, useState } from 'react';
import api from '../api/axios';
import { PHASES as STATIC_PHASES } from '../data/questionsData';

/**
 * Flat question list for one checklist (audit), mirroring the Questions page:
 * DB subtype phases when the audit uses a custom type, static IEC 62443
 * phases otherwise. Each entry: { id, ref, title, phase }.
 */
export default function useChecklistQuestions(checklist) {
  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    const subtypeId = checklist?.subtype_obj;
    if (!checklist) { setQuestions([]); return undefined; }
    if (!subtypeId) {
      setQuestions(STATIC_PHASES.flatMap(p => (p.questions || []).map(q => ({
        id: q.id, ref: q.ref, title: q.title, phase: p.label,
      }))));
      return undefined;
    }
    setLoading(true);
    api.get(`/subtypes/${subtypeId}/`)
      .then(r => {
        if (!alive) return;
        // Retired questions are hidden unless this audit already holds an answer for them.
        const resp = checklist?.responses || {};
        const answered = id => ['_compliance', '_obs', '_text'].some(sf => resp[`${id}${sf}`]);
        setQuestions((r.data.phases || []).flatMap(p => (p.questions || [])
          .filter(q => q.is_active !== false || answered(q.id)).map(q => ({
          id: q.id, ref: q.ref, title: q.title, phase: p.label,
        }))));
      })
      .catch(() => { if (alive) setQuestions([]); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [checklist?.id, checklist?.subtype_obj]); // eslint-disable-line react-hooks/exhaustive-deps

  return { questions, loading };
}
