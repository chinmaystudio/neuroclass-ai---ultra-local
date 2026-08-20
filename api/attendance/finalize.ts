import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAuthorizedSession, requireAuth, requireUuid } from '../_lib/auth';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const auth = await requireAuth(req, res);
  if (!auth) return;

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const sessionId = requireUuid(body.session_id, 'session_id');
    const session = await getAuthorizedSession(auth, sessionId);
    if (!session) return res.status(403).json({ error: 'Attendance session is not authorized' });
    if (session.status === 'FINISHED') {
      return res.status(200).json({ session_id: sessionId, status: 'FINALIZED', finalized_at: session.finished_at });
    }

    const { data: observations, error: observationError } = await auth.db
      .from('attendance_observations')
      .select('student_id, similarity, confidence, verification, status, created_at')
      .eq('session_id', sessionId)
      .not('student_id', 'is', null)
      .in('status', ['PRESENT', 'Present']);
    if (observationError) {
      console.error('Unable to load attendance observations:', observationError);
      return res.status(500).json({ error: 'Unable to finalize attendance observations' });
    }

    const bestByStudent = new Map<string, (typeof observations)[number]>();
    for (const observation of observations || []) {
      if (!observation.student_id) continue;
      const current = bestByStudent.get(observation.student_id);
      if (!current || Number(observation.similarity || 0) > Number(current.similarity || 0)) {
        bestByStudent.set(observation.student_id, observation);
      }
    }

    const attendanceRows = [...bestByStudent.entries()].map(([studentId, observation]) => ({
      session_id: sessionId,
      classroom_id: session.classroom_id,
      student_id: studentId,
      status: 'Present',
      confidence: observation.confidence ?? observation.similarity,
      verification_method: observation.verification || 'AUTO',
    }));
    if (attendanceRows.length > 0) {
      const { error } = await auth.db
        .from('attendance')
        .upsert(attendanceRows, { onConflict: 'session_id,student_id' });
      if (error) {
        console.error('Unable to persist final attendance:', error);
        return res.status(500).json({ error: 'Unable to persist final attendance' });
      }
    }

    const finalizedAt = new Date().toISOString();
    const { error: updateError } = await auth.db
      .from('attendance_sessions')
      .update({ status: 'FINISHED', finished_at: finalizedAt })
      .eq('id', sessionId);
    if (updateError) {
      console.error('Unable to close attendance session:', updateError);
      return res.status(500).json({ error: 'Unable to close attendance session' });
    }

    return res.status(200).json({
      session_id: sessionId,
      status: 'FINALIZED',
      finalized_at: finalizedAt,
      attendance_count: attendanceRows.length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid request';
    return res.status(400).json({ error: message });
  }
}
