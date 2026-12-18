import express, { Express, Request, Response } from 'express';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';
import { createServer } from 'http';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { PrinterState, WebSocketMessage } from './types.js';
import { setupRoutes } from './api/routes.js';

// Load environment variables
dotenv.config();

// Get __dirname for ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Configuration
const PORT: number = parseInt(process.env.PORT || '3000', 10);
const CORS_ORIGIN: string = process.env.CORS_ORIGIN || 'http://localhost:3001';

// Express app setup
const app: Express = express();
const httpServer = createServer(app);
const io = new SocketIOServer(httpServer, {
  cors: {
    origin: CORS_ORIGIN,
    methods: ['GET', 'POST'],
  },
});

// Middleware
app.use(cors({ origin: CORS_ORIGIN }));
app.use(express.json());

// Setup REST API routes
const printerHost = process.env.PRINTER_HOST || 'localhost';
const printerPort = parseInt(process.env.PRINTER_PORT || '9100', 10);
setupRoutes(app, printerHost, printerPort);

// Serve frontend in production
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, 'public')));

  // SPA fallback
  app.get('*', (_req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });
}

// Current printer state (in-memory, will be replaced with DB in Task 3)
let currentPrinterState: PrinterState = {
  id: 1,
  timestamp: new Date(),
  temperature: 0,
  paperLevel: 100,
  errorState: null,
  isOnline: false,
  printQueueLength: 0,
};

/**
 * Emit a printer state update to all connected WebSocket clients
 */
export function emitPrinterUpdate(state: Partial<PrinterState>): void {
  currentPrinterState = {
    ...currentPrinterState,
    ...state,
    timestamp: new Date(),
  };

  const message: WebSocketMessage = {
    type: 'status_update',
    timestamp: new Date(),
    data: {
      ...currentPrinterState,
    },
  };

  io.emit('message', message);
}

/**
 * Get the current printer state
 */
export function getPrinterState(): PrinterState {
  return { ...currentPrinterState };
}

// Health check endpoint
app.get('/health', (_req: Request, res: Response): void => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// WebSocket connection handler
io.on('connection', (socket) => {
  console.log(`Client connected: ${socket.id}`);

  // Send current state to newly connected client
  const message: WebSocketMessage = {
    type: 'status_update',
    timestamp: new Date(),
    data: {
      ...currentPrinterState,
    },
  };
  socket.emit('message', message);

  // Handle disconnection
  socket.on('disconnect', () => {
    console.log(`Client disconnected: ${socket.id}`);
  });

  // Handle incoming commands (placeholder for later tasks)
  socket.on('command', (data: unknown) => {
    console.log(`Command received from ${socket.id}:`, data);
    // Command processing will be implemented in Task 5
  });
});

// Error handler for Express
app.use(
  (
    err: Error,
    _req: Request,
    res: Response,
  ): void => {
    console.error('Error:', err);
    res.status(500).json({
      error: err.message || 'Internal server error',
      code: 'INTERNAL_ERROR',
    });
  }
);

// Graceful shutdown handler
function gracefulShutdown(): void {
  console.log('Shutting down gracefully...');

  // Close all WebSocket connections
  io.close();

  // Close HTTP server
  httpServer.close(() => {
    console.log('Server closed');
    process.exit(0);
  });

  // Force exit after 30 seconds
  setTimeout(() => {
    console.error('Forced shutdown after timeout');
    process.exit(1);
  }, 30000);
}

// Handle termination signals
process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

// Start server
httpServer.listen(PORT, () => {
  console.log(`Backend server listening on http://localhost:${PORT}`);
  console.log(`WebSocket endpoint: ws://localhost:${PORT}`);
});
