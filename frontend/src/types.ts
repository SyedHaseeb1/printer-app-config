/**
 * Frontend TypeScript Interfaces
 * Shared types for the React application
 */

/**
 * Current printer state snapshot
 */
export interface PrinterState {
  temperature: number;
  paper_level: number;
  error_state: string | null;
  is_online: boolean;
  print_queue_length: number;
}

/**
 * Error log entry
 */
export interface ErrorLogEntry {
  id: number;
  timestamp: string;
  error_type: string;
  error_message: string;
  printer_error_code?: string;
  resolved_at?: string | null;
}

/**
 * Print job record
 */
export interface PrintJob {
  id: number;
  timestamp: string;
  status: 'pending' | 'printing' | 'completed' | 'failed';
  duration_seconds?: number;
  pages?: number;
  result?: string;
}

/**
 * WebSocket message from backend
 */
export interface WebSocketMessage {
  type: 'status_update' | 'error' | 'reconnect' | 'disconnect';
  timestamp: string;
  data?: PrinterState | ErrorLogEntry | any;
}

/**
 * Command request sent to backend
 */
export interface CommandRequest {
  action: string;
  params?: Record<string, any>;
}

/**
 * Command response from backend
 */
export interface CommandResponse {
  success: boolean;
  message?: string;
  data?: any;
  error?: string;
}

/**
 * Settings object
 */
export interface Settings {
  polling_interval: number;
  auto_reconnect: boolean;
  data_retention_hours: number;
}

/**
 * API Error response
 */
export interface APIError {
  error: string;
  code: string;
  details?: any;
}
