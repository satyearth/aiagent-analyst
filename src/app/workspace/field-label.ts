export function fieldTypeLabel(type: string) {
  const name = type.toUpperCase();
  if (/\b(?:VARCHAR|CHAR|TEXT|STRING)\b/.test(name)) return "Text";
  if (/\b(?:[U]?(?:TINY|SMALL|BIG|HUGE)INT|U?INTEGER|INT)\b/.test(name)) return "Whole number";
  if (/\b(?:DECIMAL|NUMERIC|DOUBLE|FLOAT|REAL)\b/.test(name)) return "Decimal number";
  if (name.startsWith("TIMESTAMP")) return "Date and time";
  if (name === "DATE") return "Date";
  if (name === "BOOLEAN") return "True or false";
  return type;
}
