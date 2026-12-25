# AI connections and recovery

Analyst starts offline on a fresh profile. To use AI, choose a provider and a model in Settings. The connection test requests a synthetic plan, which can incur usage charges. Choose native tools only for models that support forced function calls; otherwise the model returns the requested JSON object. Streamed planning progress counts received characters. Analyst validates every completed plan and executes all calculations locally. Stop cancels pending work, though a provider may still bill a submitted request.

## Capabilities and verification (2026-12-25)

| Preset | Endpoint / Auth | Verification status |
| --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` · Bearer · `max_completion_tokens` | Contract tested, browser mock tested (unverified live) |
| Anthropic Claude | `https://api.anthropic.com/v1` · `x-api-key` + `anthropic-version` | Contract tested (unverified live) |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` · Bearer | Contract tested (unverified live) |
| NVIDIA NIM | `https://integrate.api.nvidia.com/v1` · Bearer · OS keyring required (no CORS) | **Live tested on Windows** (`models` 200 / 17 filtered chat models in 126 ms; `nvidia/nemotron-3.5-lightning-30b-a3b` streamed plan 200 in 14.4 s & analytical SQL 200 in 27.9 s), contract tested, mock tested |
| DeepSeek, Groq, Mistral, Cerebras | OpenAI-compatible `/v1` (`Groq`/`Cerebras` use `max_completion_tokens`) | Contract tested (unverified live) |
| xAI | `https://api.x.ai/v1` · Bearer · `max_completion_tokens` | Contract tested (unverified live) |
| OpenRouter | `https://openrouter.ai/api/v1` · Bearer | Public catalog live tested (200 / 489 models, CORS `*`), contract tested (unverified live completion) |
| Together AI | `https://api.together.ai/v1` (legacy `.xyz` preserved) · Bearer | Contract tested (unverified live) |
| Hugging Face | `https://router.huggingface.co/v1` · Bearer | Public catalog live tested (200 / 107 models, CORS `*`), contract tested (unverified live completion) |
| Azure OpenAI | `https://<resource>.{openai.azure,services.ai.azure,cognitiveservices.azure}.com/openai/v1` · `api-key` | Contract tested (unverified live) |
| Ollama | `http://127.0.0.1:11434/v1` · optional Bearer | Contract tested, Linux launcher mock tested (unverified live) |
| LM Studio | `http://127.0.0.1:1234/v1` · optional Bearer | Contract tested (unverified live) |
| Custom | HTTPS OpenAI-compatible base including version path · browser vault only | Contract tested (DNS/loopback suffix blocking verified) |
| WebLLM | In-browser SmolLM2-360M-Instruct via WebGPU (210–340 MB download) | Schema test only (real WebGPU inference unverified) |

### NVIDIA NIM live findings (Windows, 2026-12-25)

Testing through `npm run local` and Windows Credential Manager reproduced both previously reported issues and confirmed an end-to-end working model:

- **HTTP 404**: `google/gemma-3-4b-it` and `google/gemma-3-12b-it` appeared in `/v1/models` yet returned HTTP 404 in ~470 ms on `/chat/completions`, indicating account/model entitlement unavailability. Analyst now classifies these safely without exposing upstream bodies and directs users to check `vendor/model` IDs and NVIDIA Build Public API Endpoints.
- **Timeouts**: `nvidia/nemotron-3.5-bolt-e4b`, `qwen/qwen4-35b-a3b`, and `z-ai/glm-5.3-flash` timed out waiting on NVIDIA's shared serverless endpoint (`504 timeout` at 20–45 s), while `nvidia/nemotron-3.5-lightning-30b-a3b` completed cleanly (`{"tool":"schema","sql":""}` in 14.4 s; `SELECT "region", SUM("sales") FROM dataset GROUP BY "region";` in 27.9 s).
- **CORS**: `integrate.api.nvidia.com` returned no `Access-Control-Allow-Origin` header, so use `npm run local` (OS keyring bridge) rather than direct browser calls.

### Models and connection errors

**Refresh models** queries `/models` (and leaving the API key field also triggers discovery for presets). Public catalogs (NVIDIA NIM, OpenRouter, Hugging Face) browse without sending credentials. The **Model ID** combobox filters matching models (exact/prefix first) and accepts manual IDs. Discovery omits recognized non-chat models (embeddings, image/audio/speech, OCR, parsing, safety/guard, reward, routing, biological/weather, completion-only, and Responses-only variants).

Streaming is enabled by default and counts received bytes to enforce the idle timeout (default 60 s, 5-minute total cap). Turn streaming off only for models that require single JSON responses. Errors distinguish rejected keys, missing permissions, unavailable models, rate limits, exhausted quota, rejected requests, outages, TLS/DNS/redirect/network failures, and timeouts without exposing provider error bodies.

If an update appears stale, stop the server, pull changes, run `npm ci && npm run build`, and start `npm run local`. Compare the printed build ID with Settings -> Privacy and keep using `http://127.0.0.1:3000`.

## Credentials

`npm run local` enables the loopback keyring bridge on `127.0.0.1:3000`. Windows uses **Windows Credential Manager** (note Windows' 2,560-byte / ~1,280 UTF-16 character blob limit); Linux requires an unlocked **Secret Service** session. Use this mode only on a trusted single-user OS account. Configuration metadata stays in the browser profile (`analyst-vault` IndexedDB) while keys stay in the OS store, indexed by provider and endpoint. Switching between `localhost` and `127.0.0.1` switches browser profiles while sharing the OS entry—Settings alerts you when an OS key exists without browser metadata.

The encrypted **browser vault** uses AES-256-GCM with a random 12-byte IV, PBKDF2-SHA-256 (600,000 iterations, random 16-byte salt), AAD binding to `provider:baseURL`, a minimum 12-character passphrase, and a 15-minute in-memory unlock timeout. Reloading requires unlocking again. A lost passphrase requires deleting the configuration and re-entering the key. Plaintext keys are never written to `localStorage` or project ZIP backups.

Use **Delete configuration** before retiring a profile and **Use offline** to pause external planning. Revoke any exposed key at its provider.
