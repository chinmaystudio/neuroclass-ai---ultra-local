import type { VercelRequest, VercelResponse } from '@vercel/node';
import { randomUUID } from 'node:crypto';
import { assertTeacherOwnsClassroom, requireAuth, requireUuid } from '../_lib/auth';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const auth = await requireAuth(req, res);
  if (!auth) return;

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const classroomId = requireUuid(body.classroom_id, 'classroom_id');
    if (!(await assertTeacherOwnsClassroom(auth, classroomId))) {
      return res.status(403).json({ error: 'You do not own this classroom' });
    }

    const requestedSessionId = body.session_id ? requireUuid(body.session_id, 'session_id') : null;
    if (requestedSessionId) {
      const { data: existing, error } = await auth.db
        .from('attendance_sessions')
        .select('id, classroom_id, teacher_id, status, started_at, finished_at')
        .eq('id', requestedSessionId)
        .maybeSingle();
      if (error) return res.status(500).json({ error: 'Unable to load attendance session' });
      if (existing) {
        if (existing.classroom_id !== classroomId || existing.teacher_id !== auth.user.id) {
          return res.status(403).json({ error: 'Attendance session is not owned by this teacher' });
        }
        return res.status(200).json({ session_id: existing.id, ...existing });
      }
    }

    const sessionId = requestedSessionId || randomUUID();
    const { data, error } = await auth.db
      .from('attendance_sessions')
      .insert({ id: sessionId, classroom_id: classroomId, teacher_id: auth.user.id, status: 'ACTIVE' })
      .select('id, classroom_id, teacher_id, status, started_at, finished_at')
      .single();
    if (error || !data) {
      console.error('Unable to create attendance session:', error);
      return res.status(500).json({ error: 'Unable to create attendance session' });
    }

    return res.status(201).json({ session_id: data.id, ...data });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid request';
    return res.status(400).json({ error: message });
  }
}
