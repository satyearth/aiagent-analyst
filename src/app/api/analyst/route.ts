import { z } from "zod";
import {
  baseURL,
  deadline,
  failure,
  needsKey,
  ProviderError,
  settingsSchema,
  upstream,
} from "@/lib/ai/provider";

const requestSchema = z
  .object({
    action: z.enum(["save", "delete", "status", "models", "plan"]),
    config: settingsSchema,
    key: z.string().trim().max(4096).optional(),
    prompt: z.string().min(1).max(32000).optional(),
  })
  .strict();

function fail(error: ProviderError, status: number) {
  return new Response(null, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Analyst-Failure": error.code,
      ...(error.status ? { "X-Analyst-Status": String(error.status) } : {}),
    },
  });
}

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
    return fail(new ProviderError("local"), 403);
  }
  if (Number(request.headers.get("content-length") ?? Infinity) > 131072)
    return new Response(null, { status: 413 });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const { config, action, key, prompt } = parsed.data;
  if (config.vault !== "system" || ["Custom", "WebLLM"].includes(config.provider))
    return new Response(null, { status: 400 });
  const publicCatalog = action === "models" && !needsKey(config.provider, true) && needsKey(config.provider, false);
  let credential = publicCatalog ? "" : key;
  try {
    const origin = baseURL(config);
    if (!publicCatalog && (action === "save" || action === "delete" || action === "status" || !key)) {
      const { AsyncEntry } = await import("@napi-rs/keyring");
      const entry = new AsyncEntry(
        process.env.ANALYST_CREDENTIAL_SERVICE ?? "Analyst",
        config.provider + ":" + origin,
        {
          linux: { store: "secret-service" },
        },
      );
      if (action === "delete") {
        if (await entry.getPassword()) await entry.deletePassword();
        return Response.json({ deleted: true });
      }
      if (action === "save") {
        if (!key || /[^\x21-\x7e]/.test(key)) return fail(new ProviderError("auth"), 400);
        await entry.setPassword(key);
        if ((await entry.getPassword()) !== key) throw new Error("Credential was not stored.");
        return Response.json({ saved: true });
      }
      credential = (await entry.getPassword()) ?? "";
      if (action === "status") return Response.json({ saved: !!credential });
    }
  } catch {
    return fail(new ProviderError("storage"), 503);
  }
  if (!credential && needsKey(config.provider, action === "models"))
    return fail(new ProviderError("no_key"), 401);

  if (action === "plan" && !prompt) return new Response(null, { status: 400 });
  const limit = deadline(config.timeout, request.signal);
  try {
    const response = await upstream(
      config,
      credential ?? "",
      limit.signal,
      action === "plan" ? prompt : undefined,
    );
    if (response.status !== 200) {
      const error = await failure(response, action === "models");
      return fail(error, response.ok ? 503 : response.status);
    }
    return new Response(response.body, {
      headers: {
        "Content-Type": action === "plan" && config.stream !== false &&
          !response.headers.get("content-type")?.includes("application/json") ? "text/event-stream" : "application/json",
        "Cache-Control": "no-store, no-transform",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return error instanceof ProviderError
      ? fail(error, error.code === "timeout" ? 504 : 400)
      : fail(new ProviderError("network"), 502);
  } finally {
    // The browser enforces the quiet period while the body streams.
    limit.stop();
  }
}
