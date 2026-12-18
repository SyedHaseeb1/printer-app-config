/**
 * PrinterPoller - Polling loop for monitoring printer status
 */

import { PrinterClient } from './client.js';
import { PrinterStateManager } from './state.js';

export interface PollerConfig {
  client: PrinterClient;
  stateManager: PrinterStateManager;
  pollingInterval?: number; // milliseconds
  onStatusUpdate?: (data: Record<string, unknown>) => void;
  onError?: (error: string) => void;
}

export class PrinterPoller {
  private client: PrinterClient;
  private stateManager: PrinterStateManager;
  private pollingInterval: number;
  private isPolling: boolean = false;
  private pollTimer: NodeJS.Timeout | null = null;
  private onStatusUpdate?: (data: Record<string, unknown>) => void;
  private onError?: (error: string) => void;

  constructor(config: PollerConfig) {
    this.client = config.client;
    this.stateManager = config.stateManager;
    this.pollingInterval = config.pollingInterval || 5000; // Default: 5 seconds
    this.onStatusUpdate = config.onStatusUpdate;
    this.onError = config.onError;
  }

  /**
   * Start the polling loop
   */
  start(): void {
    if (this.isPolling) {
      console.warn('Poller is already running');
      return;
    }

    this.isPolling = true;
    console.log(`Starting printer poller with ${this.pollingInterval}ms interval`);
    this.poll();
  }

  /**
   * Stop the polling loop
   */
  stop(): void {
    if (!this.isPolling) {
      console.warn('Poller is not running');
      return;
    }

    this.isPolling = false;

    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }

    console.log('Printer poller stopped');
  }

  /**
   * Perform a single poll cycle
   */
  private async poll(): Promise<void> {
    if (!this.isPolling) {
      return;
    }

    try {
      const response = await this.client.checkStatus();

      if (response.success && response.data) {
        // Update state manager with new data
        const statusData = response.data as Record<string, unknown>;

        // Extract relevant fields from printer response
        const temperature =
          typeof statusData.temperature === 'number'
            ? statusData.temperature
            : 0;
        const paperLevel =
          typeof statusData.paperLevel === 'number' ? statusData.paperLevel : 100;
        const isOnline =
          typeof statusData.isOnline === 'boolean' ? statusData.isOnline : false;
        const errorState =
          typeof statusData.errorState === 'string' ||
          statusData.errorState === null
            ? (statusData.errorState as string | null)
            : null;
        const printQueueLength =
          typeof statusData.printQueueLength === 'number'
            ? statusData.printQueueLength
            : 0;

        this.stateManager.setState({
          temperature,
          paperLevel,
          isOnline,
          errorState,
          printQueueLength,
        });

        // Call callback if provided
        if (this.onStatusUpdate) {
          this.onStatusUpdate(statusData);
        }
      } else {
        const errorMsg =
          response.error || 'Failed to get printer status';

        // Mark printer as offline
        this.stateManager.setState({
          isOnline: false,
          errorState: errorMsg,
        });

        // Call error callback if provided
        if (this.onError) {
          this.onError(errorMsg);
        }
      }
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown error';

      // Mark printer as offline
      this.stateManager.setState({
        isOnline: false,
        errorState: `Polling error: ${errorMessage}`,
      });

      // Call error callback if provided
      if (this.onError) {
        this.onError(errorMessage);
      }
    }

    // Schedule next poll
    if (this.isPolling) {
      this.pollTimer = setTimeout(() => {
        void this.poll();
      }, this.pollingInterval);
    }
  }

  /**
   * Check if poller is currently running
   */
  isRunning(): boolean {
    return this.isPolling;
  }

  /**
   * Set the polling interval
   */
  setPollingInterval(interval: number): void {
    this.pollingInterval = Math.max(1000, interval); // Minimum 1 second
  }

  /**
   * Get the current polling interval
   */
  getPollingInterval(): number {
    return this.pollingInterval;
  }
}
