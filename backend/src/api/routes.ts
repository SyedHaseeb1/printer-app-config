/**
 * Route Setup - Configure all REST API endpoints
 */

import { Express } from 'express';
import { CommandHandler } from './commands.js';
import { handleGetErrors, handleGetJobs, handleGetTemperatureGraph } from './logs.js';
import { handleGetStatus } from './status.js';

/**
 * Setup all REST API routes
 * @param app Express application instance
 * @param printerHost Printer device host/IP
 * @param printerPort Printer device port
 */
export function setupRoutes(
  app: Express,
  printerHost: string = 'localhost',
  printerPort: number = 9100
): void {
  // Initialize command handler with printer connection info
  const commandHandler = new CommandHandler(printerHost, printerPort);

  // Status endpoint
  app.get('/api/status', (req, res) => {
    handleGetStatus(req, res);
  });

  // Log endpoints
  app.get('/api/logs/errors', (req, res) => {
    handleGetErrors(req, res);
  });

  app.get('/api/logs/jobs', (req, res) => {
    handleGetJobs(req, res);
  });

  // Graph endpoints
  app.get('/api/graphs/temperature', (req, res) => {
    handleGetTemperatureGraph(req, res);
  });

  // Command endpoints
  app.post('/api/command/beep', async (req, res) => {
    await commandHandler.handleBeep(req, res);
  });

  app.post('/api/command/heat', async (req, res) => {
    await commandHandler.handleHeat(req, res);
  });

  app.post('/api/command/speed', async (req, res) => {
    await commandHandler.handleSpeed(req, res);
  });

  app.post('/api/command/cut', async (req, res) => {
    await commandHandler.handleCut(req, res);
  });

  app.post('/api/command/feed', async (req, res) => {
    await commandHandler.handleFeed(req, res);
  });

  app.post('/api/command/reset', async (req, res) => {
    await commandHandler.handleReset(req, res);
  });

  console.log('API routes configured successfully');
}
