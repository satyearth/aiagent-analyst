// Preloaded into the local server by connection.mjs. No request leaves the machine.
const key = process.env.MOCK_PROVIDER_KEY;
const reply = (status, body) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  const { signal } = init;
  signal?.throwIfAborted();
  if (url === "https://integrate.api.nvidia.com/v1/models")
    return reply(200, {
      object: "list",
      data: [{ id: "org/chat-b" }, { id: "org/chat-a" }, { id: "org/embed-1" }],
    });
  if (url !== "https://integrate.api.nvidia.com/v1/chat/completions") throw new Error("Unexpected request");
  const body = JSON.parse(init.body);
  if (body.model === "org/missing") return reply(404, "404 page not found");
  if (init.headers.get("authorization") !== "Bearer " + key)
    return reply(401, { status: 401, title: "Unauthorized" });
  if (body.model === "org/forbidden") return reply(403, { title: "Forbidden" });
  if (body.model === "org/limited")
    return new Response("{}", { status: 429, headers: { "Retry-After": "60" } });
  if (body.model === "org/offline") throw new TypeError("fetch failed");
  if (body.model === "org/down") return reply(500, "{}");
  if (body.model === "org/slow")
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  const delta = { content: JSON.stringify({ tool: "schema", sql: "" }) };
  return reply(200, "data: " + JSON.stringify({ choices: [{ delta }] }) + "\n\ndata: [DONE]\n\n");
};
