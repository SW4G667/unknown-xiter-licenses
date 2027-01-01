export function createDbClient(sql) {
  const makeQuery = (executor) => async (text, params = []) => {
    const rows = await executor.unsafe(text, params);
    return { rows, rowCount: rows.count };
  };

  return {
    query: makeQuery(sql),
    transaction(callback) {
      return sql.begin((transactionSql) => callback({ query: makeQuery(transactionSql) }));
    },
    end(options) {
      return sql.end(options);
    },
  };
}
