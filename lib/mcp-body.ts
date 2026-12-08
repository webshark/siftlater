export async function body(req: Request, mime: string) {
  if (req.headers.get('content-type')?.split(';')[0].trim() !== mime || !req.body)
    throw new Error('Invalid content type');
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.length;
    if (size > 16384) {
      await reader.cancel();
      throw new Error('Request too large');
    }
    parts.push(part.value);
  }
  return Buffer.concat(parts).toString();
}
export const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' } });
