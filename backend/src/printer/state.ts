/**
 * PrinterStateManager - Manages printer state history and current state
 */

import { PrinterState } from '../types.js';

export class PrinterStateManager {
  private currentState: PrinterState;
  private stateHistory: PrinterState[] = [];
  private maxHistorySize: number = 100;

  constructor(initialState: Partial<PrinterState> = {}) {
    this.currentState = {
      id: 1,
      timestamp: new Date(),
      temperature: 0,
      paperLevel: 100,
      errorState: null,
      isOnline: false,
      printQueueLength: 0,
      ...initialState,
    };
    this.stateHistory.push({ ...this.currentState });
  }

  /**
   * Get the current printer state
   */
  getState(): PrinterState {
    return { ...this.currentState };
  }

  /**
   * Get the last known state (from history)
   */
  getLastState(): PrinterState | undefined {
    if (this.stateHistory.length > 0) {
      return { ...this.stateHistory[this.stateHistory.length - 1] };
    }
    return undefined;
  }

  /**
   * Update the current state
   */
  setState(updates: Partial<PrinterState>): void {
    this.currentState = {
      ...this.currentState,
      ...updates,
      timestamp: new Date(),
    };
    this.addToHistory(this.currentState);
  }

  /**
   * Add a state to history
   */
  private addToHistory(state: PrinterState): void {
    this.stateHistory.push({ ...state });

    // Trim history if it exceeds max size
    if (this.stateHistory.length > this.maxHistorySize) {
      this.stateHistory = this.stateHistory.slice(
        this.stateHistory.length - this.maxHistorySize
      );
    }
  }

  /**
   * Get state history (optionally limited)
   */
  getHistory(limit?: number): PrinterState[] {
    if (limit && limit > 0) {
      const startIndex = Math.max(0, this.stateHistory.length - limit);
      return this.stateHistory.slice(startIndex).map((state) => ({ ...state }));
    }
    return this.stateHistory.map((state) => ({ ...state }));
  }

  /**
   * Clear history
   */
  clearHistory(): void {
    this.stateHistory = [{ ...this.currentState }];
  }

  /**
   * Reset to initial state
   */
  reset(): void {
    this.currentState = {
      id: 1,
      timestamp: new Date(),
      temperature: 0,
      paperLevel: 100,
      errorState: null,
      isOnline: false,
      printQueueLength: 0,
    };
    this.stateHistory = [{ ...this.currentState }];
  }
}
