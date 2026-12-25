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

const MAX_BODY_BYTES = 131072;
const KEYRING_TIMEOUT_MS = 10_000;
const BASE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function emptyResponse(status: number, extra?: Record<string, string>) {
  return new Response(null, { status, headers: { ...BASE_HEADERS, ...extra } });
}

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: BASE_HEADERS });
}

function fail(error: ProviderError, status: number) {
  const headers = {
    ...BASE_HEADERS,
    "X-Analyst-Failure": error.code,
    ...(error.status ? { "X-Analyst-Status": String(error.status) } : {}),
  };
  return error.detail
    ? Response.json({ error: error.detail }, { status, headers })
    : new Response(null, { status, headers });
}

async function readBoundedBody(request: Request, maxBytes: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

function classifyUpstreamError(error: unknown): { error: ProviderError; status: number } {
  if (error instanceof ProviderError) {
    return { error, status: error.code === "timeout" ? 504 : 400 };
  }
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return { error: new ProviderError("timeout"), status: 504 };
  }
  const cause = (error as { cause?: { code?: string; message?: string } } | null)?.cause;
  const code = cause?.code ?? (error as { code?: string } | null)?.code ?? "";
  const msg = `${error instanceof Error ? error.message : ""} ${cause?.message ?? ""}`;
  if (
    code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    code === "SELF_SIGNED_CERT_IN_CHAIN" ||
    code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
    code.startsWith("CERT_")
  ) {
    return {
      error: new ProviderError("network", undefined, "TLS certificate verification failed for the provider endpoint."),
      status: 502,
    };
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return {
      error: new ProviderError("network", undefined, "Could not resolve the provider hostname. Check your DNS or connection."),
      status: 502,
    };
  }
  if (/redirect/i.test(msg)) {
    return {
      error: new ProviderError("network", undefined, "Provider endpoint redirected unexpectedly; redirects are blocked."),
      status: 502,
    };
  }
  return { error: new ProviderError("network"), status: 502 };
}

export async function POST(request: Request) {
  const host = request.headers.get("host");
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (
    process.env.ANALYST_LOCAL !== "1" ||
    (host !== "127.0.0.1:3000" && host !== "localhost:3000") ||
    request.headers.get("origin") !== "http://" + host ||
    request.headers.get("sec-fetch-site") !== "same-origin" ||
    request.headers.get("x-analyst") !== "local" ||
    contentType !== "application/json"
  ) {
    return fail(new ProviderError("local"), 403);
  }
  const contentLength = request.headers.get("content-length");
  if (!contentLength || !/^\d+$/.test(contentLength) || Number(contentLength) > MAX_BODY_BYTES) {
    return emptyResponse(413);
  }
  let rawBody: string | null;
  try {
    rawBody = await readBoundedBody(request, MAX_BODY_BYTES);
  } catch {
    return emptyResponse(400);
  }
  if (rawBody === null) return emptyResponse(413);
  let jsonBody: unknown = null;
  try {
    jsonBody = JSON.parse(rawBody);
  } catch {
    jsonBody = null;
  }
  const parsed = requestSchema.safeParse(jsonBody);
  if (!parsed.success) return emptyResponse(400);
  const { config, action, key, prompt } = parsed.data;
  if (config.vault !== "system" || ["Custom", "WebLLM"].includes(config.provider))
    return emptyResponse(400);

  let origin: string;
  try {
    origin = baseURL(config);
  } catch (error) {
    return fail(
      new ProviderError("request", undefined, error instanceof Error ? error.message : "Invalid endpoint URL."),
      400,
    );
  }

  const publicCatalog = action === "models" && !needsKey(config.provider, true) && needsKey(config.provider, false);
  const keylessAction =
    (action === "models" || action === "plan") && !needsKey(config.provider, action === "models");
  let credential = publicCatalog ? "" : key;
  if (!keylessAction && (action === "save" || action === "delete" || action === "status" || !key)) {
    const keyringSignal = AbortSignal.any([request.signal, AbortSignal.timeout(KEYRING_TIMEOUT_MS)]);
    try {
      const { AsyncEntry } = await import("@napi-rs/keyring");
      const entry = new AsyncEntry(
        process.env.ANALYST_CREDENTIAL_SERVICE ?? "Analyst",
        config.provider + ":" + origin,
        {
          linux: { store: "secret-service" },
        },
      );
      if (action === "delete") {
        await entry.deletePassword(keyringSignal);
        return jsonResponse({ deleted: true });
      }
      if (action === "save") {
        if (!key || /[^\x21-\x7e]/.test(key)) return fail(new ProviderError("auth"), 400);
        if (process.platform === "win32" && key.length > 1280) {
          return fail(
            new ProviderError(
              "request",
              undefined,
              "API key exceeds Windows Credential Manager's 1280-character limit. Use encrypted browser vault instead.",
            ),
            400,
          );
        }
        await entry.setPassword(key, keyringSignal);
        if ((await entry.getPassword(keyringSignal)) !== key) throw new Error("Credential was not stored.");
        return jsonResponse({ saved: true });
      }
      credential = (await entry.getPassword(keyringSignal)) ?? "";
      if (action === "status") return jsonResponse({ saved: !!credential });
    } catch (error) {
      const errCode = (error as { code?: string } | null)?.code;
      const errMsg = error instanceof Error ? error.message : "";
      if (errCode === "TooLong" || /TooLong|too long|exceeds.*size|credential.*blob/i.test(errMsg)) {
        return fail(
          new ProviderError(
            "request",
            undefined,
            "API key exceeds the OS credential store length limit. Use encrypted browser vault instead.",
          ),
          400,
        );
      }
      if (
        request.signal.aborted ||
        (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError"))
      ) {
        return fail(
          new ProviderError(
            "timeout",
            undefined,
            "OS credential store timed out. Unlock it or use encrypted browser vault.",
          ),
          504,
        );
      }
      return fail(new ProviderError("storage"), 503);
    }
  }
  if (!credential && needsKey(config.provider, action === "models"))
    return fail(new ProviderError("no_key"), 401);

  if (action === "plan" && (!prompt || !config.model.trim())) {
    return fail(
      new ProviderError(
        "request",
        undefined,
        !config.model.trim() ? "Choose a model or enter an ID." : "Missing analysis prompt.",
      ),
      400,
    );
  }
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
    const rawType = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() ?? "";
    if (rawType === "text/html" || rawType === "application/xhtml+xml") {
      await response.body?.cancel().catch(() => {});
      return fail(
        new ProviderError("network", undefined, "Provider returned an HTML page instead of an API response."),
        502,
      );
    }
    const responseType =
      action === "plan" &&
      (rawType === "text/event-stream" || (config.stream !== false && rawType !== "application/json"))
        ? "text/event-stream"
        : "application/json";
    return new Response(response.body, {
      headers: {
        "Content-Type": responseType,
        "Cache-Control": "no-store, no-transform",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const mapped = classifyUpstreamError(error);
    return fail(mapped.error, mapped.status);
  } finally {
    // The browser enforces the quiet period while the body streams.
    limit.stop();
  }
}
