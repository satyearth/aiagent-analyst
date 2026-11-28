export const operations = ["Remove duplicates","Drop missing rows","Fill missing values","Trim whitespace","Lowercase","Uppercase","Replace value","Rename column","Remove column","Convert type"] as const;
export type Operation = typeof operations[number];
export interface Step { op: Operation; column: string; value: string; replacement: string }
export const castTypes = ["DOUBLE","BIGINT","DATE","BOOLEAN","VARCHAR"];
