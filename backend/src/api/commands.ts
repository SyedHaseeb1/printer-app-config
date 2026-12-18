/**
 * Command Handlers - Execute printer commands via REST API
 */

import { Request, Response } from 'express';
import { PrinterClient } from '../printer/client.js';
import { insertPrintJob } from '../db/queries.js';
import {
  buildBeepCommand,
  buildHeatCommand,
  buildSpeedCommand,
  buildCutCommand,
  buildFeedCommand,
  buildResetCommand,
} from '../printer/commands.js';

/**
 * CommandHandler - Class to handle printer commands
 */
export class CommandHandler {
  private printerClient: PrinterClient;

  constructor(printerHost: string, printerPort: number) {
    this.printerClient = new PrinterClient({
      host: printerHost,
      port: printerPort,
      timeout: 5000,
    });
  }

  /**
   * Handle beep command
   */
  async handleBeep(req: Request, res: Response): Promise<void> {
    try {
      const duration = parseInt(req.body?.duration || '100', 10);

      const command = buildBeepCommand(duration);
      const response = await this.printerClient.sendRawCommand(command);

      // Log the command execution
      insertPrintJob({
        status: response.success ? 'completed' : 'failed',
        durationSeconds: 0,
        pages: 0,
        result: response.success ? 'Beep executed' : response.error,
      });

      res.json({
        success: response.success,
        action: 'beep',
        error: response.error,
      });
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown error';
      res.status(500).json({
        success: false,
        action: 'beep',
        error: errorMessage,
      });
    }
  }

  /**
   * Handle heat command
   */
  async handleHeat(req: Request, res: Response): Promise<void> {
    try {
      const temperature = parseInt(req.body?.temperature || '210', 10);
      const printSpeed = parseInt(req.body?.printSpeed || '50', 10);

      const command = buildHeatCommand(temperature, printSpeed);
      const response = await this.printerClient.sendRawCommand(command);

      // Log the command execution
      insertPrintJob({
        status: response.success ? 'completed' : 'failed',
        durationSeconds: 0,
        pages: 0,
        result: response.success
          ? `Heat set to ${temperature}°C, speed ${printSpeed}`
          : response.error,
      });

      res.json({
        success: response.success,
        action: 'heat',
        data: { temperature, printSpeed },
        error: response.error,
      });
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown error';
      res.status(500).json({
        success: false,
        action: 'heat',
        error: errorMessage,
      });
    }
  }

  /**
   * Handle speed command
   */
  async handleSpeed(req: Request, res: Response): Promise<void> {
    try {
      const speed = parseInt(req.body?.speed || '50', 10);

      const command = buildSpeedCommand(speed);
      const response = await this.printerClient.sendRawCommand(command);

      // Log the command execution
      insertPrintJob({
        status: response.success ? 'completed' : 'failed',
        durationSeconds: 0,
        pages: 0,
        result: response.success
          ? `Speed set to ${speed}`
          : response.error,
      });

      res.json({
        success: response.success,
        action: 'speed',
        data: { speed },
        error: response.error,
      });
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown error';
      res.status(500).json({
        success: false,
        action: 'speed',
        error: errorMessage,
      });
    }
  }

  /**
   * Handle cut command
   */
  async handleCut(req: Request, res: Response): Promise<void> {
    try {
      const partial = (req.body?.partial as boolean) ?? false;

      const command = buildCutCommand(partial);
      const response = await this.printerClient.sendRawCommand(command);

      // Log the command execution
      insertPrintJob({
        status: response.success ? 'completed' : 'failed',
        durationSeconds: 0,
        pages: 0,
        result: response.success
          ? `${partial ? 'Partial' : 'Full'} cut executed`
          : response.error,
      });

      res.json({
        success: response.success,
        action: 'cut',
        data: { partial },
        error: response.error,
      });
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown error';
      res.status(500).json({
        success: false,
        action: 'cut',
        error: errorMessage,
      });
    }
  }

  /**
   * Handle feed command
   */
  async handleFeed(req: Request, res: Response): Promise<void> {
    try {
      const lines = parseInt(req.body?.lines || '1', 10);

      const command = buildFeedCommand(lines);
      const response = await this.printerClient.sendRawCommand(command);

      // Log the command execution
      insertPrintJob({
        status: response.success ? 'completed' : 'failed',
        durationSeconds: 0,
        pages: 0,
        result: response.success
          ? `Fed ${lines} lines`
          : response.error,
      });

      res.json({
        success: response.success,
        action: 'feed',
        data: { lines },
        error: response.error,
      });
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown error';
      res.status(500).json({
        success: false,
        action: 'feed',
        error: errorMessage,
      });
    }
  }

  /**
   * Handle reset command
   */
  async handleReset(_req: Request, res: Response): Promise<void> {
    try {
      const command = buildResetCommand();
      const response = await this.printerClient.sendRawCommand(command);

      // Log the command execution
      insertPrintJob({
        status: response.success ? 'completed' : 'failed',
        durationSeconds: 0,
        pages: 0,
        result: response.success ? 'Printer reset' : response.error,
      });

      res.json({
        success: response.success,
        action: 'reset',
        error: response.error,
      });
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown error';
      res.status(500).json({
        success: false,
        action: 'reset',
        error: errorMessage,
      });
    }
  }
}
