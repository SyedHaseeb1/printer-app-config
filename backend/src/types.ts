/**
 * Printer State - Current snapshot of printer status
 */
export interface PrinterState {
  id: number;
  timestamp: Date;
  temperature: number;
  paperLevel: number;
  errorState: string | null;
  isOnline: boolean;
  printQueueLength: number;
}

/**
 * Error Log Entry - Historical error record
 */
export interface ErrorLogEntry {
  id: number;
  timestamp: Date;
  errorType: string;
  errorMessage: string;
  printerErrorCode?: string;
  resolvedAt: Date | null;
}

/**
 * Print Job - Historical print job record
 */
export interface PrintJob {
  id: number;
  timestamp: Date;
  status: 'pending' | 'printing' | 'completed' | 'failed';
  durationSeconds: number;
  pages: number;
  result?: string;
}

/**
 * Command Request - Client request to execute a printer command
 */
export interface CommandRequest {
  action: string;
  params?: Record<string, unknown>;
  requestId?: string;
}

/**
 * Command Response - Server response to a command request
 */
export interface CommandResponse {
  success: boolean;
  action: string;
  result?: unknown;
  error?: string;
  code?: string;
  requestId?: string;
}

/**
 * WebSocket Message - Generic message format for WebSocket communication
 */
export interface WebSocketMessage {
  type: 'status_update' | 'error' | 'command_response' | 'alert';
  timestamp: Date;
  data: Record<string, unknown>;
  requestId?: string;
}
