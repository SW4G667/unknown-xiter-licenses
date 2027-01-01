export interface LicenseBatchItem {
  id: string;
  keyHash: string;
  keyPrefix: string;
}

export interface LicenseBatchInput {
  count: number;
  duration: number;
  unit: "days" | "hours";
  label: string;
}

export interface LicenseBatchQueryResult {
  rows: unknown[];
  rowCount: number | null;
}

export interface LicenseBatchTransaction {
  query(text: string, params?: unknown[]): Promise<LicenseBatchQueryResult>;
}

export declare function insertLicenseBatch(
  tx: LicenseBatchTransaction,
  items: LicenseBatchItem[],
  input: LicenseBatchInput,
): Promise<LicenseBatchQueryResult>;
