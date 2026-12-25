import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

// Source archives and Windows installs don't necessarily have Git metadata.
export function buildId() {
  const hash = createHash("sha256");
  const files = [
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "next.config.ts",
    "postcss.config.mjs",
    "eslint.config.mjs",
  ];
  for (const dir of ["src", "scripts"]) {
    const absDir = path.join(root, dir);
    for (const file of readdirSync(absDir, { recursive: true, withFileTypes: true })) {
      if (file.isFile()) {
        files.push(path.relative(root, path.join(file.parentPath, file.name)).replaceAll("\\", "/"));
      }
    }
  }
  for (const rel of files.sort()) {
    const raw = readFileSync(path.join(root, rel));
    const bytes = raw.includes(0) ? raw : Buffer.from(raw.toString("utf8").replaceAll("\r\n", "\n"), "utf8");
    hash.update(rel).update("\0").update(bytes).update("\0");
  }
  return hash.digest("hex").slice(0, 16);
}
