import { NextResponse } from "next/server";
import { SandboxOrderError } from "@/lib/delivery-sandbox-orders";
export const sandboxJson = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
export function sameSandboxOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  // Next's development server can normalize request.url to localhost even
  // when the browser connected to 127.0.0.1. Use the browser's actual Host
  // header, not a forwarded host supplied by a proxy.
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  try {
    return origin === new URL(url.protocol + "//" + host).origin;
  } catch { return false; }
}
export async function sandboxBody(request: Request, max = 65536): Promise<Record<string, unknown>> {
  if (!sameSandboxOrigin(request)) throw new SandboxOrderError("Invalid request origin.", 403);
  const text = await request.text();
  if (text.length > max) throw new SandboxOrderError("Request too large.", 413);
  try {
    const body = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body;
  } catch { throw new SandboxOrderError("Invalid request."); }
}
export function sandboxError(error: unknown) {
  if (error instanceof SandboxOrderError) return sandboxJson({ error: error.message }, error.status);
  return sandboxJson({ error: "Local delivery test failed. Check the development server and retry." }, 500);
}
