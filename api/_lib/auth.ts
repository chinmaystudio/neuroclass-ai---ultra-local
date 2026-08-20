import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { VercelRequest, VercelResponse } from '@vercel/node';

export type AuthContext = {
  user: User;
  token: string;
  db: SupabaseClient;
};

function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anonKey || !serviceRoleKey) {
    throw new Error('Supabase server configuration is incomplete');
  }
  return { url, anonKey, serviceRoleKey };
}

function getBearerToken(req: VercelRequest): string | null {
  const header = req.headers.authorization;
  if (!header || !header.toLowerCase().startsWith('bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

export async function requireAuth(
  req: VercelRequest,
  res: VercelResponse,
): Promise<AuthContext | null> {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Missing Supabase access token' });
    return null;
  }

  try {
    const { url, anonKey, serviceRoleKey } = getSupabaseConfig();
    const authClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data.user) {
      res.status(401).json({ error: 'Invalid or expired Supabase access token' });
      return null;
    }

    const db = createClient(url, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    return { user: data.user, token, db };
  } catch (error) {
    console.error('Authentication configuration/error:', error);
    res.status(500).json({ error: 'Authentication service is unavailable' });
    return null;
  }
}

export async function assertTeacherOwnsClassroom(
  auth: AuthContext,
  classroomId: string,
): Promise<boolean> {
  const { data, error } = await auth.db
    .from('classrooms')
    .select('id')
    .eq('id', classroomId)
    .eq('user_id', auth.user.id)
    .maybeSingle();
  return !error && !!data;
}

export async function assertStudentOwnsClassroom(
  auth: AuthContext,
  studentId: string,
  classroomId: string,
): Promise<boolean> {
  const { data, error } = await auth.db
    .from('students')
    .select('id')
    .eq('id', studentId)
    .eq('classroom_id', classroomId)
    .eq('user_id', auth.user.id)
    .maybeSingle();
  return !error && !!data;
}

export async function getAuthorizedSession(auth: AuthContext, sessionId: string) {
  const { data, error } = await auth.db
    .from('attendance_sessions')
    .select('id, classroom_id, teacher_id, status, started_at, finished_at')
    .eq('id', sessionId)
    .maybeSingle();
  if (error || !data) return null;

  const ownsByTeacherId = data.teacher_id === auth.user.id;
  const ownsClassroom = await assertTeacherOwnsClassroom(auth, data.classroom_id);
  return ownsByTeacherId || ownsClassroom ? data : null;
}

export function requireUuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(`${field} must be a UUID`);
  }
  return value;
}
