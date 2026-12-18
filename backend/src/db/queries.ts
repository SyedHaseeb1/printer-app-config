import { getDatabase } from './init.js';
import { PrinterState, ErrorLogEntry, PrintJob } from '../types.js';

/**
 * Insert a printer status record
 */
export function insertPrinterStatus(state: Omit<PrinterState, 'id' | 'timestamp'>): PrinterState {
  const db = getDatabase();

  const stmt = db.prepare(`
    INSERT INTO printer_status (temperature, paperLevel, errorState, isOnline, printQueueLength)
    VALUES (?, ?, ?, ?, ?)
  `);

  const result = stmt.run(
    state.temperature,
    state.paperLevel,
    state.errorState || null,
    state.isOnline ? 1 : 0,
    state.printQueueLength
  );

  const id = typeof result.lastInsertRowid === 'bigint'
    ? Number(result.lastInsertRowid)
    : (result.lastInsertRowid as number);

  return {
    id,
    timestamp: new Date(),
    temperature: state.temperature,
    paperLevel: state.paperLevel,
    errorState: state.errorState || null,
    isOnline: state.isOnline,
    printQueueLength: state.printQueueLength,
  };
}

/**
 * Insert an error log entry
 */
export function insertErrorLog(
  entry: Omit<ErrorLogEntry, 'id' | 'timestamp'>
): ErrorLogEntry {
  const db = getDatabase();

  const stmt = db.prepare(`
    INSERT INTO error_log (errorType, errorMessage, printerErrorCode, resolvedAt)
    VALUES (?, ?, ?, ?)
  `);

  const result = stmt.run(
    entry.errorType,
    entry.errorMessage,
    entry.printerErrorCode || null,
    entry.resolvedAt ? Math.floor(entry.resolvedAt.getTime()) : null
  );

  const id = typeof result.lastInsertRowid === 'bigint'
    ? Number(result.lastInsertRowid)
    : (result.lastInsertRowid as number);

  return {
    id,
    timestamp: new Date(),
    errorType: entry.errorType,
    errorMessage: entry.errorMessage,
    printerErrorCode: entry.printerErrorCode,
    resolvedAt: entry.resolvedAt || null,
  };
}

/**
 * Insert a print job record
 */
export function insertPrintJob(
  job: Omit<PrintJob, 'id' | 'timestamp'>
): PrintJob {
  const db = getDatabase();

  const stmt = db.prepare(`
    INSERT INTO print_jobs (status, durationSeconds, pages, result)
    VALUES (?, ?, ?, ?)
  `);

  const result = stmt.run(
    job.status,
    job.durationSeconds,
    job.pages,
    job.result || null
  );

  const id = typeof result.lastInsertRowid === 'bigint'
    ? Number(result.lastInsertRowid)
    : (result.lastInsertRowid as number);

  return {
    id,
    timestamp: new Date(),
    status: job.status,
    durationSeconds: job.durationSeconds,
    pages: job.pages,
    result: job.result,
  };
}

/**
 * Get error logs with optional filtering and pagination
 */
export function getErrorLogs(
  limit: number = 100,
  offset: number = 0
): ErrorLogEntry[] {
  const db = getDatabase();

  const stmt = db.prepare(`
    SELECT id, timestamp, errorType, errorMessage, printerErrorCode, resolvedAt
    FROM error_log
    ORDER BY timestamp DESC
    LIMIT ? OFFSET ?
  `);

  const rows = stmt.all(limit, offset) as Array<{
    id: number;
    timestamp: number;
    errorType: string;
    errorMessage: string;
    printerErrorCode: string | null;
    resolvedAt: number | null;
  }>;

  return rows.map((row) => ({
    id: row.id,
    timestamp: new Date(row.timestamp),
    errorType: row.errorType,
    errorMessage: row.errorMessage,
    printerErrorCode: row.printerErrorCode || undefined,
    resolvedAt: row.resolvedAt ? new Date(row.resolvedAt) : null,
  }));
}

/**
 * Get print jobs with optional filtering and pagination
 */
export function getPrintJobs(
  limit: number = 100,
  offset: number = 0
): PrintJob[] {
  const db = getDatabase();

  const stmt = db.prepare(`
    SELECT id, timestamp, status, durationSeconds, pages, result
    FROM print_jobs
    ORDER BY timestamp DESC
    LIMIT ? OFFSET ?
  `);

  const rows = stmt.all(limit, offset) as Array<{
    id: number;
    timestamp: number;
    status: 'pending' | 'printing' | 'completed' | 'failed';
    durationSeconds: number;
    pages: number;
    result: string | null;
  }>;

  return rows.map((row) => ({
    id: row.id,
    timestamp: new Date(row.timestamp),
    status: row.status,
    durationSeconds: row.durationSeconds,
    pages: row.pages,
    result: row.result || undefined,
  }));
}

/**
 * Get temperature history for a given time range
 */
export function getTemperatureHistory(
  hoursBack: number = 24
): Array<{ timestamp: Date; temperature: number }> {
  const db = getDatabase();

  const msInHour = 60 * 60 * 1000;
  const cutoffTime = Date.now() - hoursBack * msInHour;

  const stmt = db.prepare(`
    SELECT timestamp, temperature
    FROM printer_status
    WHERE timestamp >= ?
    ORDER BY timestamp DESC
  `);

  const rows = stmt.all(cutoffTime) as Array<{
    timestamp: number;
    temperature: number;
  }>;

  return rows.map((row) => ({
    timestamp: new Date(row.timestamp),
    temperature: row.temperature,
  }));
}

/**
 * Clean up old logs older than specified days
 */
export function cleanupOldLogs(daysOld: number = 30): { deletedCount: number } {
  const db = getDatabase();

  const msPerDay = 24 * 60 * 60 * 1000;
  const cutoffTime = Date.now() - daysOld * msPerDay;

  // Delete old error logs
  const errorStmt = db.prepare('DELETE FROM error_log WHERE timestamp < ?');
  const errorResult = errorStmt.run(cutoffTime);
  const errorDeleted = typeof errorResult.changes === 'number'
    ? errorResult.changes
    : Number(errorResult.changes);

  // Delete old printer status records
  const statusStmt = db.prepare('DELETE FROM printer_status WHERE timestamp < ?');
  const statusResult = statusStmt.run(cutoffTime);
  const statusDeleted = typeof statusResult.changes === 'number'
    ? statusResult.changes
    : Number(statusResult.changes);

  // Delete old print jobs
  const jobsStmt = db.prepare('DELETE FROM print_jobs WHERE timestamp < ?');
  const jobsResult = jobsStmt.run(cutoffTime);
  const jobsDeleted = typeof jobsResult.changes === 'number'
    ? jobsResult.changes
    : Number(jobsResult.changes);

  const deletedCount = errorDeleted + statusDeleted + jobsDeleted;

  console.log(
    `Cleaned up ${deletedCount} old records (${daysOld} days old or older)`
  );

  return { deletedCount };
}

/**
 * Get a setting value by key
 */
export function getSetting(key: string): string | null {
  const db = getDatabase();

  const stmt = db.prepare('SELECT value FROM settings WHERE key = ?');
  const row = stmt.get(key) as { value: string } | undefined;

  return row?.value || null;
}

/**
 * Set a setting value
 */
export function setSetting(key: string, value: string): void {
  const db = getDatabase();

  const stmt = db.prepare(`
    INSERT INTO settings (key, value, updatedAt)
    VALUES (?, ?, unixepoch('now', 'milliseconds'))
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updatedAt = unixepoch('now', 'milliseconds')
  `);

  stmt.run(key, value);
}
