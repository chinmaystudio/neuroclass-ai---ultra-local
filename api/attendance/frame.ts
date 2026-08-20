import type { VercelRequest, VercelResponse } from '@vercel/node';
import { assertTeacherOwnsClassroom, getAuthorizedSession, requireAuth, requireUuid } from '../_lib/auth';
import { parseMultipartForm, readRawBody } from '../_lib/request';

export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const auth = await requireAuth(req, res);
  if (!auth) return;

  try {
    const rawBody = await readRawBody(req);
    const form = await parseMultipartForm(req, rawBody);
    const classroomId = requireUuid(form.get('classroom_id'), 'classroom_id');
    const sessionId = requireUuid(form.get('session_id'), 'session_id');
    const session = await getAuthorizedSession(auth, sessionId);

    if (!session || session.classroom_id !== classroomId) {
      return res.status(403).json({ error: 'Attendance session is not authorized for this classroom' });
    }
    if (session.status !== 'ACTIVE') {
      return res.status(409).json({ error: 'Attendance session is not active' });
    }
    if (!(await assertTeacherOwnsClassroom(auth, classroomId))) {
      return res.status(403).json({ error: 'You do not own this classroom' });
    }

    const baseUrl = process.env.AI_SERVICE_URL;
    const secret = process.env.AI_SERVICE_SECRET;
    if (!baseUrl || !secret) {
      return res.status(500).json({ error: 'AI service configuration is missing' });
    }

    const response = await fetch(`${baseUrl}/ai/v1/attendance/frame`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': req.headers['content-type'] as string,
      },
      body: rawBody as unknown as BodyInit,
    });

    if (!response.ok) {
      return res.status(response.status).json({ error: 'AI Service failed to process frame' });
    }

    const data = await response.json() as {
      classroom_id: string;
      timestamp: number;
      results?: Array<{
        student_id?: string | null;
        track_id?: number;
        status?: string;
        similarity?: number;
        confidence?: string | number;
        verification?: string;
        observation_id?: string;
      }>;
    };

    const observations = (data.results || []).map((result) => ({
      session_id: sessionId,
      student_id: result.student_id || null,
      track_id: result.track_id ?? null,
      status: result.status || 'UNKNOWN',
      similarity: typeof result.similarity === 'number' ? result.similarity : null,
      confidence: typeof result.similarity === 'number' ? result.similarity : null,
      verification: result.verification || null,
    }));
    if (observations.length > 0) {
      const { data: insertedObservations, error } = await auth.db
        .from('attendance_observations')
        .insert(observations)
        .select('id');
      if (error) {
        console.error('Unable to persist attendance observations:', error);
        return res.status(500).json({ error: 'Unable to persist attendance observations' });
      }
      data.results = (data.results || []).map((result, index) => ({
        ...result,
        observation_id: insertedObservations?.[index]?.id,
      }));
    }

    return res.status(200).json(data);
  } catch (error) {
    console.error(error);
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    return res.status(message.includes('must be a UUID') ? 400 : 500).json({ error: message });
  }
}
