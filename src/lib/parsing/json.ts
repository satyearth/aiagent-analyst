export async function jsonRows(file: Blob, format: string, textFields = new Set<string>()) {
  if (file.size > 32 * 1024 * 1024) throw new Error("JSON imports are limited to 32 MiB.");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  function parse(source: string) {
    return JSON.parse(source, (_, value) => {
      if (
        typeof value === "number" &&
        (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))
      ) {
        throw new Error("Quote large JSON numbers to preserve precision.");
      }
      return value;
    });
  }
  const records =
    format === "json"
      ? parse(text)
      : text
          .split(/\r?\n/)
          .filter((line) => line.trim())
          .map(parse);
  if (
    !Array.isArray(records) ||
    !records.length ||
    records.some((row) => !row || typeof row !== "object" || Array.isArray(row))
  ) {
    throw new Error("Expected an array of records or one object per JSON Lines record.");
  }
  const keys = new Set<string>();
  const maxFields = Math.min(1000, Math.floor(2000000 / records.length));
  for (const row of records) {
    for (const key of Object.keys(row)) {
      keys.add(key);
      if (keys.size > maxFields) throw new Error("Use 1–1000 fields and at most two million JSON cells.");
    }
  }
  const fields = Array.from(keys);
  if (!fields.length) throw new Error("Provide at least one JSON field.");
  if (
    fields.some((name) => !name.trim() || name.includes("\0")) ||
    new Set(fields.map((name) => name.toLowerCase())).size !== fields.length
  ) {
    throw new Error("Use nonempty JSON keys that are distinct regardless of case.");
  }
  return [
    fields,
    ...records.map((row) =>
      fields.map((field) => {
        const value = Object.hasOwn(row, field) ? row[field] : null;
        if (typeof value === "string" && !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value)) textFields.add(field);
        return value == null ? null : typeof value === "string" ? value : JSON.stringify(value);
      }),
    ),
  ];
}
