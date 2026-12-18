/**
 * Log Handlers - Retrieve printer logs and history
 */

import { Request, Response } from 'express';
import {
  getErrorLogs,
  getPrintJobs,
  getTemperatureHistory,
} from '../db/queries.js';

/**
 * Handle GET /api/logs/errors
 * Retrieve error logs with pagination
 */
export function handleGetErrors(req: Request, res: Response): void {
  try {
    const limit = parseInt((req.query.limit as string) || '50', 10);
    const offset = parseInt((req.query.offset as string) || '0', 10);

    const errors = getErrorLogs(limit, offset);

    res.json({
      success: true,
      data: errors,
      pagination: {
        limit,
        offset,
        count: errors.length,
      },
    });
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error';
    res.status(500).json({
      success: false,
      error: errorMessage,
    });
  }
}

/**
 * Handle GET /api/logs/jobs
 * Retrieve print job logs with pagination
 */
export function handleGetJobs(req: Request, res: Response): void {
  try {
    const limit = parseInt((req.query.limit as string) || '100', 10);
    const offset = parseInt((req.query.offset as string) || '0', 10);

    const jobs = getPrintJobs(limit, offset);

    res.json({
      success: true,
      data: jobs,
      pagination: {
        limit,
        offset,
        count: jobs.length,
      },
    });
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error';
    res.status(500).json({
      success: false,
      error: errorMessage,
    });
  }
}

/**
 * Handle GET /api/graphs/temperature
 * Retrieve temperature history for graphing
 */
export function handleGetTemperatureGraph(
  req: Request,
  res: Response
): void {
  try {
    const hours = parseInt((req.query.hours as string) || '24', 10);

    const temperatureData = getTemperatureHistory(hours);

    res.json({
      success: true,
      data: temperatureData,
      metadata: {
        hoursBack: hours,
        dataPoints: temperatureData.length,
      },
    });
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error';
    res.status(500).json({
      success: false,
      error: errorMessage,
    });
  }
}
