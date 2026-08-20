import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAuthorizedSession, requireAuth, requireUuid } from '../_lib/auth';

const DECISION_MAP: Record<string, 'PRESENT' | 'ABSENT' | 'LATE'> = {
  PRESENT: 'PRESENT',
  CONFIRM: 'PRESENT',
  ABSENT: 'ABSENT',
  REJECT: 'ABSENT',
  LATE: 'LATE',
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const auth = await requireAuth(req, res);
  if (!auth) return;

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const sessionId = requireUuid(body.session_id, 'session_id');
    const observationId = requireUuid(body.observation_id, 'observation_id');
    const decisionKey = typeof body.decision === 'string' ? body.decision.toUpperCase() : '';
    const decision = DECISION_MAP[decisionKey];
    if (!decision) {
      return res.status(400).json({ error: 'decision must be PRESENT, ABSENT, LATE, CONFIRM, or REJECT' });
    }

    const session = await getAuthorizedSession(auth, sessionId);
    if (!session) return res.status(403).json({ error: 'Attendance session is not authorized' });

    const { data: observation, error: observationError } = await auth.db
      .from('attendance_observations')
      .select('id, session_id, student_id, similarity, confidence')
      .eq('id', observationId)
      .eq('session_id', sessionId)
      .maybeSingle();
    if (observationError || !observation) {
      return res.status(404).json({ error: 'Attendance observation not found' });
    }

    const studentId = body.student_id ? requireUuid(body.student_id, 'student_id') : observation.student_id;
    if (studentId) {
      const { data: student, error: studentError } = await auth.db
        .from('students')
        .select('id')
        .eq('id', studentId)
        .eq('classroom_id', session.classroom_id)
        .maybeSingle();
      if (studentError || !student) {
        return res.status(400).json({ error: 'student_id is not enrolled in this classroom' });
      }
    }

    const { error: updateError } = await auth.db
      .from('attendance_observations')
      .update({
        student_id: studentId || null,
        status: decision,
        verification: 'MANUAL',
      })
      .eq('id', observationId)
      .eq('session_id', sessionId);
    if (updateError) {
      console.error('Unable to persist review decision:', updateError);
      return res.status(500).json({ error: 'Unable to persist review decision' });
    }

    if (studentId && decision !== 'ABSENT') {
      const { error } = await auth.db.from('attendance').upsert({
        session_id: sessionId,
        classroom_id: session.classroom_id,
        student_id: studentId,
        status: decision === 'LATE' ? 'Late' : 'Present',
        confidence: observation.confidence ?? observation.similarity,
        verification_method: 'MANUAL',
      }, { onConflict: 'session_id,student_id' });
      if (error) {
        console.error('Unable to persist reviewed attendance:', error);
        return res.status(500).json({ error: 'Unable to persist reviewed attendance' });
      }
    }

    return res.status(200).json({
      session_id: sessionId,
      observation_id: observationId,
      decision,
      student_id: studentId || null,
      status: 'REVIEW_RECORDED',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid request';
    return res.status(400).json({ error: message });
  }
}
