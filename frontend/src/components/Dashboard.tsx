/**
 * Dashboard Component
 * Main dashboard that composes all printer control components
 */

import { PrinterState } from '../types';
import { StatusCard } from './StatusCard';
import { ControlPanel } from './ControlPanel';
import { PrintQueue } from './PrintQueue';
import { Alerts } from './Alerts';
import { useState, useCallback } from 'react';

interface DashboardProps {
  printerState: PrinterState | null;
  connected: boolean;
  lastError?: string | null;
}

export const Dashboard: React.FC<DashboardProps> = ({ printerState, connected, lastError }) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'control' | 'queue' | 'alerts'>('overview');
  const [lastCommand, setLastCommand] = useState<string | null>(null);

  const handleCommandSent = useCallback((action: string) => {
    setLastCommand(action);
    setTimeout(() => setLastCommand(null), 5000);
  }, []);

  const getConnectionStatus = () => {
    if (!connected) return { text: 'Disconnected', color: 'text-red-600', bg: 'bg-red-100' };
    if (!printerState?.is_online) return { text: 'Offline', color: 'text-yellow-600', bg: 'bg-yellow-100' };
    return { text: 'Connected', color: 'text-green-600', bg: 'bg-green-100' };
  };

  const connectionStatus = getConnectionStatus();

  return (
    <div className="min-h-screen bg-gray-100">
      {/* Header */}
      <header className="bg-white shadow sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-3xl font-bold text-gray-900">Printer Dashboard</h1>
              <p className="text-sm text-gray-600 mt-1">Thermal Printer Control System</p>
            </div>

            {/* Status Indicator */}
            <div className={`flex items-center gap-2 px-4 py-2 rounded-lg ${connectionStatus.bg}`}>
              <div className={`w-3 h-3 rounded-full ${printerState?.is_online ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`} />
              <span className={`font-semibold ${connectionStatus.color}`}>
                {connectionStatus.text}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Connection Error Alert */}
      {lastError && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-6">
          <div className="alert alert-error">
            <div className="flex items-center gap-2">
              <span>❌</span>
              <div className="flex-1">
                <p className="font-semibold">Connection Error</p>
                <p className="text-sm">{lastError}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Not Connected State */}
        {!connected ? (
          <div className="card border-red-300 bg-red-50">
            <div className="text-center py-12">
              <p className="text-4xl mb-4">🔌</p>
              <p className="text-xl font-semibold text-red-800">Connection Lost</p>
              <p className="text-red-700 mt-2">Unable to connect to the printer service.</p>
              <p className="text-sm text-red-600 mt-1">Please check that the backend server is running.</p>
            </div>
          </div>
        ) : !printerState ? (
          <div className="card border-yellow-300 bg-yellow-50">
            <div className="text-center py-12">
              <p className="text-4xl mb-4">⏳</p>
              <p className="text-xl font-semibold text-yellow-800">Waiting for Data</p>
              <p className="text-yellow-700 mt-2">Attempting to retrieve printer status...</p>
            </div>
          </div>
        ) : (
          <>
            {/* Last Command Feedback */}
            {lastCommand && (
              <div className="mb-6 animate-fade-in">
                <div className="card border-green-300 bg-green-50">
                  <p className="text-green-700 flex items-center gap-2">
                    <span>✓</span>
                    <span>Command sent: <strong>{lastCommand}</strong></span>
                  </p>
                </div>
              </div>
            )}

            {/* Tab Navigation */}
            <div className="mb-6 flex gap-2 border-b border-gray-300 overflow-x-auto pb-0">
              <button
                onClick={() => setActiveTab('overview')}
                className={`px-4 py-3 font-medium whitespace-nowrap transition-colors border-b-2 ${
                  activeTab === 'overview'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-gray-600 hover:text-gray-900'
                }`}
              >
                📊 Overview
              </button>
              <button
                onClick={() => setActiveTab('control')}
                className={`px-4 py-3 font-medium whitespace-nowrap transition-colors border-b-2 ${
                  activeTab === 'control'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-gray-600 hover:text-gray-900'
                }`}
              >
                🎚️ Control
              </button>
              <button
                onClick={() => setActiveTab('queue')}
                className={`px-4 py-3 font-medium whitespace-nowrap transition-colors border-b-2 ${
                  activeTab === 'queue'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-gray-600 hover:text-gray-900'
                }`}
              >
                📋 Queue
              </button>
              <button
                onClick={() => setActiveTab('alerts')}
                className={`px-4 py-3 font-medium whitespace-nowrap transition-colors border-b-2 ${
                  activeTab === 'alerts'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-gray-600 hover:text-gray-900'
                }`}
              >
                🚨 Alerts
              </button>
            </div>

            {/* Tab Content */}
            <div className="fade-in">
              {/* Overview Tab */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  <StatusCard printerState={printerState} />
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div>
                      <Alerts printerState={printerState} />
                    </div>
                    <div>
                      <PrintQueue queueLength={printerState.print_queue_length} />
                    </div>
                  </div>
                </div>
              )}

              {/* Control Tab */}
              {activeTab === 'control' && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  <div className="lg:col-span-2">
                    <ControlPanel onCommandSent={handleCommandSent} />
                  </div>
                  <div>
                    <StatusCard printerState={printerState} />
                  </div>
                </div>
              )}

              {/* Queue Tab */}
              {activeTab === 'queue' && (
                <PrintQueue queueLength={printerState.print_queue_length} />
              )}

              {/* Alerts Tab */}
              {activeTab === 'alerts' && (
                <Alerts printerState={printerState} />
              )}
            </div>

            {/* Quick Stats Footer */}
            <div className="mt-8 grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="card">
                <p className="text-gray-600 text-sm">Temperature</p>
                <p className={`text-2xl font-bold ${printerState.temperature > 80 ? 'text-red-600' : 'text-blue-600'}`}>
                  {printerState.temperature.toFixed(1)}°C
                </p>
              </div>
              <div className="card">
                <p className="text-gray-600 text-sm">Paper Level</p>
                <p className={`text-2xl font-bold ${printerState.paper_level < 20 ? 'text-red-600' : 'text-green-600'}`}>
                  {printerState.paper_level}%
                </p>
              </div>
              <div className="card">
                <p className="text-gray-600 text-sm">Status</p>
                <p className={`text-2xl font-bold ${printerState.is_online ? 'text-green-600' : 'text-red-600'}`}>
                  {printerState.is_online ? 'Online' : 'Offline'}
                </p>
              </div>
              <div className="card">
                <p className="text-gray-600 text-sm">Queue</p>
                <p className={`text-2xl font-bold ${printerState.print_queue_length > 50 ? 'text-orange-600' : 'text-purple-600'}`}>
                  {printerState.print_queue_length}
                </p>
              </div>
            </div>
          </>
        )}
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-gray-200 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <p className="text-center text-gray-600 text-sm">
            Thermal Printer Control Dashboard • {new Date().toLocaleString()}
          </p>
        </div>
      </footer>
    </div>
  );
};
