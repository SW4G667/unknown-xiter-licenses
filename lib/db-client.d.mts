export interface QueryResult<Row = any> {
  rows: Row[];
  rowCount: number | null;
}
export interface DbClient {
  query<Row = any>(text: string, params?: unknown[]): Promise<QueryResult<Row>>;
  transaction<T>(callback: (transaction: Pick<DbClient, "query">) => Promise<T>): Promise<T>;
  end(options?: { timeout?: number }): Promise<void>;
}
export function createDbClient(sql: unknown): DbClient;
