/**
 * useWebSocket Hook
 * Manages WebSocket connection to backend for real-time printer status updates
 */

import { useEffect, useRef, useState, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { WebSocketMessage, PrinterState } from '../types';

interface UseWebSocketReturn {
  connected: boolean;
  printerState: PrinterState | null;
  lastError: string | null;
  reconnect: () => void;
}

const WEBSOCKET_URL = 'http://localhost:3000';
const RECONNECT_INTERVAL = 1000;
const RECONNECT_MAX_INTERVAL = 30000;

export const useWebSocket = (): UseWebSocketReturn => {
  const socketRef = useRef<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [printerState, setPrinterState] = useState<PrinterState | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const reconnectAttemptsRef = useRef(0);

  const handleMessage = useCallback((message: WebSocketMessage) => {
    if (message.type === 'status_update' && message.data) {
      setPrinterState(message.data as PrinterState);
      setLastError(null);
    } else if (message.type === 'error') {
      setLastError(message.data?.error_message || 'Unknown error');
    }
  }, []);

  const reconnect = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.connect();
    }
  }, []);

  useEffect(() => {
    // Initialize Socket.io connection
    const socket = io(WEBSOCKET_URL, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: RECONNECT_INTERVAL,
      reconnectionDelayMax: RECONNECT_MAX_INTERVAL,
      reconnectionAttempts: Infinity,
    });

    socketRef.current = socket;

    // Connection event handlers
    socket.on('connect', () => {
      setConnected(true);
      reconnectAttemptsRef.current = 0;
      setLastError(null);
      console.log('WebSocket connected');
    });

    socket.on('disconnect', () => {
      setConnected(false);
      console.log('WebSocket disconnected');
    });

    socket.on('connect_error', (error: any) => {
      const errorMessage = error?.message || 'Connection failed';
      setLastError(errorMessage);
      console.error('WebSocket connection error:', errorMessage);
    });

    // Status update messages from backend
    socket.on('status_update', (message: WebSocketMessage) => {
      handleMessage(message);
    });

    socket.on('error', (message: WebSocketMessage) => {
      handleMessage(message);
    });

    // Cleanup on unmount
    return () => {
      if (socket) {
        socket.disconnect();
      }
    };
  }, [handleMessage]);

  return {
    connected,
    printerState,
    lastError,
    reconnect,
  };
};
