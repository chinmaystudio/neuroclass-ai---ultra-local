import type { VercelRequest } from '@vercel/node';

export function readRawBody(req: VercelRequest): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export async function parseMultipartForm(
  req: VercelRequest,
  body: Buffer,
): Promise<FormData> {
  const contentType = req.headers['content-type'];
  if (!contentType) throw new Error('Missing multipart content type');
  const request = new Request('http://internal.neuroclass', {
    method: 'POST',
    headers: { 'content-type': contentType },
    body: body as unknown as BodyInit,
  });
  return request.formData();
}
