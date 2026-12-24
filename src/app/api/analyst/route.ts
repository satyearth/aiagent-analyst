import { z } from "zod";
import { baseURL, settingsSchema, upstream } from "@/lib/ai/provider";

const requestSchema = z
  .object({
    action: z.enum(["save", "delete", "models", "plan"]),
    config: settingsSchema,
    key: z.string().trim().max(4096).optional(),
    prompt: z.string().min(1).max(32000).optional(),
  })
  .strict();

export async function POST(request: Request) {
  const host = request.headers.get("host");
  if (
    process.env.ANALYST_LOCAL !== "1" ||
    (host !== "127.0.0.1:3000" && host !== "localhost:3000") ||
    request.headers.get("origin") !== "http://" + host ||
    request.headers.get("sec-fetch-site") !== "same-origin" ||
    request.headers.get("x-analyst") !== "local" ||
    request.headers.get("content-type") !== "application/json"
  ) {
    return new Response(null, { status: 403 });
  }
  if (Number(request.headers.get("content-length") ?? Infinity) > 131072)
    return new Response(null, { status: 413 });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const { config, action, key, prompt } = parsed.data;
  if (config.vault !== "system" || ["Custom", "WebLLM"].includes(config.provider))
    return new Response(null, { status: 400 });
  let credential = key;
  try {
    const origin = baseURL(config);
    if (action === "save" || action === "delete" || !key) {
      const { AsyncEntry } = await import("@napi-rs/keyring");
      const entry = new AsyncEntry("Analyst", config.provider + ":" + origin, {
        linux: { store: "secret-service" },
      });
      if (action === "delete") {
        await entry.deletePassword();
        return Response.json({ deleted: true });
      }
      if (action === "save") {
        if (!key) return new Response(null, { status: 400 });
        await entry.setPassword(key);
        return Response.json({ saved: true });
      }
      credential = (await entry.getPassword()) ?? "";
    }
  } catch {
    return new Response(null, { status: 503 });
  }

  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(config.timeout * 1000)]);
    const response = await upstream(config, credential ?? "", signal, action === "plan" ? prompt : undefined);
    if (!response.ok) {
      await response.body?.cancel();
      return new Response(null, { status: response.status });
    }
    return new Response(response.body, {
      headers: {
        "Content-Type": action === "plan" ? "text/event-stream" : "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
