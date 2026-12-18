/**
 * PrinterClient - HTTP client for communicating with thermal printer
 */

export interface PrinterConfig {
  host: string;
  port: number;
  timeout?: number;
}

export interface PrinterResponse {
  success: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

export class PrinterClient {
  private host: string;
  private port: number;
  private timeout: number;
  private baseUrl: string;

  constructor(config: PrinterConfig) {
    this.host = config.host;
    this.port = config.port;
    this.timeout = config.timeout || 5000;
    this.baseUrl = `http://${this.host}:${this.port}`;
  }

  /**
   * Check the status of the printer
   */
  async checkStatus(): Promise<PrinterResponse> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.timeout);

      const response = await fetch(`${this.baseUrl}/status`, {
        method: 'GET',
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        return {
          success: false,
          error: `HTTP ${response.status}: ${response.statusText}`,
        };
      }

      const data = await response.json();
      return {
        success: true,
        data: data as Record<string, unknown>,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        error: `Failed to check status: ${errorMessage}`,
      };
    }
  }

  /**
   * Send a raw command to the printer
   */
  async sendRawCommand(command: Buffer): Promise<PrinterResponse> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.timeout);

      const response = await fetch(`${this.baseUrl}/raw`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
        },
        body: command,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        return {
          success: false,
          error: `HTTP ${response.status}: ${response.statusText}`,
        };
      }

      const data = await response.json();
      return {
        success: true,
        data: data as Record<string, unknown>,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        error: `Failed to send command: ${errorMessage}`,
      };
    }
  }
}
