// Preloaded into the local server by connection.mjs. No request leaves the machine.
const key = process.env.MOCK_PROVIDER_KEY;
const reply = (status, body) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  const { signal } = init;
  signal?.throwIfAborted();
  if (url === "https://integrate.api.nvidia.com/v1/models") {
    if (init.headers.has("authorization")) throw new Error("Unnecessary authentication");
    return reply(200, {
      object: "list",
      data: [{ id: "org/chat-b" }, { id: "org/chat-a" }, { id: "org/embed-1" }, { id: "org/decision-8b" }],
    });
  }
  if (url !== "https://integrate.api.nvidia.com/v1/chat/completions") throw new Error("Unexpected request");
  const body = JSON.parse(init.body);
  if (body.model === "org/missing") return reply(404, "404 page not found");
  if (init.headers.get("authorization") !== "Bearer " + key)
    return init.headers.has("authorization")
      ? reply(403, { status: 403, title: "Forbidden", detail: "Authorization failed" })
      : reply(401, "Unauthorized access");
  if (body.model === "org/forbidden") return reply(403, { title: "Forbidden" });
  if (body.model === "org/limited")
    return new Response("{}", { status: 429, headers: { "Retry-After": "60" } });
  if (body.model === "org/offline") throw new TypeError("fetch failed");
  if (body.model === "org/down") return reply(500, "{}");
  if (body.model === "org/slow")
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  const delta = { content: JSON.stringify({ tool: "schema", sql: "" }) };
  if (!body.stream) return reply(200, { choices: [{ message: delta }] });
  return reply(200, "data: " + JSON.stringify({ choices: [{ delta }] }) + "\n\ndata: [DONE]\n\n");
};
