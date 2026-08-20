import type { VercelRequest, VercelResponse } from '@vercel/node';
import { assertStudentOwnsClassroom, requireAuth, requireUuid } from '../../api/_lib/auth';
import { parseMultipartForm, readRawBody } from '../../api/_lib/request';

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
    const studentId = requireUuid(form.get('student_id'), 'student_id');
    const classroomId = requireUuid(form.get('classroom_id'), 'classroom_id');

    if (!(await assertStudentOwnsClassroom(auth, studentId, classroomId))) {
      return res.status(403).json({ error: 'You do not own this student enrollment' });
    }

    const baseUrl = process.env.AI_SERVICE_URL;
    const secret = process.env.AI_SERVICE_SECRET;
    if (!baseUrl || !secret) {
      return res.status(500).json({ error: 'AI service configuration is missing' });
    }

    const response = await fetch(`${baseUrl}/ai/v1/enrollment`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': req.headers['content-type'] as string,
      },
      body: rawBody as unknown as BodyInit,
    });

    if (!response.ok) {
      return res.status(response.status).json({ error: 'AI Service rejected the enrollment' });
    }

    const data = await response.json() as {
      success?: boolean;
      accepted_samples?: number;
      profile_version?: number;
      [key: string]: unknown;
    };

    if (data.success) {
      const acceptedSamples = Number(data.accepted_samples || 0);
      const { data: existing } = await auth.db
        .from('face_profiles')
        .select('id, profile_version, enrollment_count, verified_count')
        .eq('student_id', studentId)
        .eq('classroom_id', classroomId)
        .maybeSingle();

      const { error } = await auth.db.from('face_profiles').upsert({
        ...(existing?.id ? { id: existing.id } : {}),
        student_id: studentId,
        classroom_id: classroomId,
        status: 'REGISTERED',
        profile_version: existing?.profile_version || Number(data.profile_version || 1),
        enrollment_count: Number(existing?.enrollment_count || 0) + acceptedSamples,
        verified_count: Number(existing?.verified_count || 0),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'student_id,classroom_id' });
      if (error) {
        console.error('Unable to persist face profile metadata:', error);
        return res.status(500).json({ error: 'Unable to persist face profile metadata' });
      }
    }

    return res.status(200).json(data);
  } catch (error) {
    console.error(error);
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    return res.status(message.includes('must be a UUID') ? 400 : 500).json({ error: message });
  }
}
