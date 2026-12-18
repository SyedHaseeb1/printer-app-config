import Database from 'better-sqlite3';

/**
 * Create all database tables with proper indexes
 */
export function createTables(db: Database.Database): void {
  // Create printer_status table to store current and historical printer status
  db.exec(`
    CREATE TABLE IF NOT EXISTS printer_status (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp INTEGER NOT NULL DEFAULT (unixepoch('now', 'milliseconds')),
      temperature REAL NOT NULL DEFAULT 0,
      paperLevel INTEGER NOT NULL DEFAULT 100,
      errorState TEXT,
      isOnline INTEGER NOT NULL DEFAULT 0,
      printQueueLength INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_printer_status_timestamp
      ON printer_status(timestamp DESC);
  `);

  // Create error_log table to store historical error records
  db.exec(`
    CREATE TABLE IF NOT EXISTS error_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp INTEGER NOT NULL DEFAULT (unixepoch('now', 'milliseconds')),
      errorType TEXT NOT NULL,
      errorMessage TEXT NOT NULL,
      printerErrorCode TEXT,
      resolvedAt INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_error_log_timestamp
      ON error_log(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_error_log_errorType
      ON error_log(errorType);
  `);

  // Create print_jobs table to store historical print job records
  db.exec(`
    CREATE TABLE IF NOT EXISTS print_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp INTEGER NOT NULL DEFAULT (unixepoch('now', 'milliseconds')),
      status TEXT NOT NULL DEFAULT 'pending',
      durationSeconds INTEGER NOT NULL DEFAULT 0,
      pages INTEGER NOT NULL DEFAULT 0,
      result TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_print_jobs_timestamp
      ON print_jobs(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_print_jobs_status
      ON print_jobs(status);
  `);

  // Create settings table for app configuration
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updatedAt INTEGER NOT NULL DEFAULT (unixepoch('now', 'milliseconds'))
    );

    CREATE INDEX IF NOT EXISTS idx_settings_key
      ON settings(key);
  `);
}
