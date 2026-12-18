/**
 * Status Handler - Get current printer status
 */

import { Request, Response } from 'express';
import { getPrinterState } from '../index.js';

/**
 * Handle GET /api/status
 * Return current printer state
 */
export function handleGetStatus(_req: Request, res: Response): void {
  try {
    const currentState = getPrinterState();

    res.json({
      success: true,
      data: currentState,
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
