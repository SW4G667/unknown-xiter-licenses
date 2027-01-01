export type IssueInputResult =
  | { ok: true; count: number; duration: number; unit: "days" | "hours"; label: string }
  | { ok: false; error: string };
export function parseIssueInput(body: Record<string, unknown>): IssueInputResult;
export const ISSUE_LIMITS: Readonly<{ maxDays: number; maxHours: number; maxBatch: number }>;
