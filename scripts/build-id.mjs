import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

// Source archives and Windows installs don't necessarily have Git metadata.
export function buildId() {
  const hash = createHash("sha256");
  const files = ["package.json", "package-lock.json", "tsconfig.json", "next.config.ts", "postcss.config.mjs"];
  for (const dir of ["src", "scripts"]) {
    for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (file.isFile()) files.push(`${file.parentPath}/${file.name}`.replaceAll("\\", "/"));
    }
  }
  for (const path of files.sort()) hash.update(path).update("\0").update(readFileSync(path)).update("\0");
  return hash.digest("hex").slice(0, 16);
}
