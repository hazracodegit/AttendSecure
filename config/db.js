const path = require('path');
const sqlite3 = require('sqlite3').verbose();

const dbFileRaw = process.env.DB_FILE || 'database/attendsecure.sqlite';
const dbFile = dbFileRaw === ':memory:' || dbFileRaw === 'memory' ? ':memory:' : path.resolve(process.cwd(), dbFileRaw);
const pool = new sqlite3.Database(dbFile);
pool.serialize(() => {
  if (process.env.SQLITE_JOURNAL_MODE) {
    pool.run(`PRAGMA journal_mode = ${process.env.SQLITE_JOURNAL_MODE}`);
  }
  if (process.env.SQLITE_SYNCHRONOUS) {
    pool.run(`PRAGMA synchronous = ${process.env.SQLITE_SYNCHRONOUS}`);
  }
  pool.run('PRAGMA foreign_keys = ON');
});

function normalizeSql(sql) {
  return sql
    .replace(/DATE_ADD\(UTC_TIMESTAMP\(\), INTERVAL :(\w+) SECOND\)/g, "datetime('now', '+' || :$1 || ' seconds')")
    .replace(/DATE_ADD\(datetime\('now'\), INTERVAL :(\w+) SECOND\)/g, "datetime('now', '+' || :$1 || ' seconds')")
    .replace(/UTC_TIMESTAMP\(\)/g, "datetime('now')")
    .replace(/CURRENT_TIMESTAMP/g, "datetime('now')")
    .replace(/CURRENT_DATE/g, "date('now')");
}

function isWrite(sql) {
  return /^(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|BEGIN|COMMIT|ROLLBACK)/i.test(sql.trim());
}

function convertParams(params) {
  if (Array.isArray(params)) return params;
  return Object.fromEntries(Object.entries(params).map(([key, value]) => [`:${key}`, value]));
}

function execute(sql, params = {}) {
  const normalized = normalizeSql(sql);
  const convertedParams = convertParams(params);

  return new Promise((resolve, reject) => {
    if (isWrite(normalized)) {
      pool.run(normalized, convertedParams, function onRun(error) {
        if (error) return reject(error);
        resolve([{ insertId: this.lastID, affectedRows: this.changes }]);
      });
      return;
    }

    pool.all(normalized, convertedParams, (error, rows) => {
      if (error) return reject(error);
      resolve([rows]);
    });
  });
}

async function query(sql, params = {}) {
  const [rows] = await execute(sql, params);
  return rows;
}

async function transaction(callback) {
  await execute('BEGIN IMMEDIATE');
  const connection = {
    execute
  };
  try {
    const result = await callback(connection);
    await execute('COMMIT');
    return result;
  } catch (error) {
    await execute('ROLLBACK');
    throw error;
  }
}

module.exports = {
  pool,
  execute,
  query,
  transaction
};
