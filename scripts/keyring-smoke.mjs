// Verifies the OS credential store round trip used by the local API route.
// On Windows this exercises Credential Manager, on Linux Secret Service, on macOS Keychain.
import { AsyncEntry } from "@napi-rs/keyring";

const service = process.argv[2] ?? "AnalystCI";
const entry = new AsyncEntry(service, "ci-smoke", {
  linux: { store: "secret-service" },
});
const secret = "ci-synthetic-not-a-real-secret";
await entry.setPassword(secret);
try {
  const read = await entry.getPassword();
  if (read !== secret) throw new Error("credential store round trip failed");
  if (!(await entry.deletePassword())) throw new Error("credential store delete failed");
  if ((await entry.getPassword()) !== null) throw new Error("credential remained after delete");
  console.log(service + " credential store write/read/delete passed");
} finally {
  await entry.deletePassword().catch(() => {});
}
