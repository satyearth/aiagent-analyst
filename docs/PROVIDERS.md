# AI connections and recovery

Analyst starts offline on a fresh profile. To use AI, choose a provider and a model in Settings. The connection test requests a synthetic plan, which can incur usage charges. Choose native tools only for models that support forced function calls. Otherwise the model must return the requested JSON object. Streamed planning progress counts received characters. Analyst validates the completed plan and calculates the result locally. Stop cancels pending work. A provider may still bill a submitted request.

## Capabilities and verification

| Preset | Discovery and planning | Verification |
| --- | --- | --- |
| OpenAI | Models and streamed chat completions | Synthetic contract and browser mock |
| Anthropic Claude | Models and streamed Messages with Anthropic headers and tool blocks | Synthetic contract |
| Google Gemini | OpenAI-compatible v1beta endpoint | Synthetic contract |
| NVIDIA NIM, DeepSeek, xAI, Groq, Mistral, OpenRouter, Together, Cerebras, Hugging Face | OpenAI-compatible models and streamed chat completions | Synthetic contract per preset |
| Azure OpenAI | Enter the resource HTTPS URL and deployment name. Uses openai/v1 with api-key. Enter the deployment manually if listing fails. | Synthetic contract |
| Ollama | Loopback port 11434, v1 | Synthetic contract and Linux launcher mock |
| LM Studio | Loopback port 1234, v1 | Synthetic contract |
| Custom | HTTPS OpenAI-compatible API base including version path, browser vault only | Synthetic contract |
| WebLLM | Automatic SmolLM2 selection, local JSON planning via WebGPU, initial model download | Schema test only |

No authenticated live completion or WebGPU inference has been verified. Listing, stream formats, tool choice and supported token parameters vary by model. Browser access requires compatible CORS. NVIDIA NIM did not return CORS headers when checked, so use the OS keyring for it. If discovery fails, enter a known model ID. Disable native tools if the model rejects forced tool choice.

### Models and connection errors

Refresh models reads the provider's `/models` endpoint. Leaving the API key field also starts discovery for presets with a model list. For Custom, use Refresh models. The Model ID field searches that list and accepts any ID you type. Discovery omits models marked as inactive, embedding, image, speech, routing or safety models. A listed model can still lack a chat endpoint. NVIDIA NIM answers HTTP 404 in that case. NVIDIA NIM, OpenRouter and Hugging Face expose public model catalogs. Use Test connection to validate the key and selected model.

Streaming is enabled by default. Turn it off if the model returns a single JSON response. The timeout is the longest wait without any response data, with a total limit of five minutes per provider request. Increase it for large reasoning models. Errors separate rejected keys, missing permission, unavailable models, rate limits, exhausted quota, rejected requests, provider outages, network failures and timeouts. Provider error bodies are discarded after classification.

If you still see the old NVIDIA message after an update, stop the local server, pull the feature branch, run `npm ci` and `npm run build`, then launch with `npm run local`. Compare the build ID in the terminal with the one in Settings under Privacy. Use the same browser origin to retain local settings and data.

## Credentials

The local launcher enables the loopback keyring bridge on port 3000. Windows uses the signed-in user's credential store. Linux requires a running, unlocked Secret Service session. Use this mode only on a trusted single-user machine. Configuration metadata stays in the browser profile. The system entry is shared by provider and endpoint within that OS account. Delete the configuration before changing vault or endpoint. Replacing a key affects other profiles using that entry.

The browser vault encrypts each key with AES-256-GCM, a random IV and a key derived by PBKDF2-SHA-256 with 600,000 iterations and a fresh salt. The provider and endpoint are authenticated. Use a unique passphrase of at least 12 characters. The derived key stays in page memory for up to 15 minutes after use. Reloading requires another unlock. A compromised page or extension can access unlocked data. Clearing site storage removes browser keys and settings. A lost passphrase requires deleting the configuration and entering a new credential. Resetting site storage leaves system credentials in the OS store.

Use Delete configuration for each provider before retiring a profile. Clear saved data handles workspace content separately. Revoke the key at its provider if it was exposed. Project backups omit the vault. Avoid putting secrets in questions, filenames, data or model IDs.
