/**
 * Alerts Component
 * Displays warnings and errors based on printer state
 */

import { PrinterState, ErrorLogEntry } from '../types';
import { useState, useEffect } from 'react';
import { useAPI } from '../hooks/useAPI';

interface AlertsProps {
  printerState: PrinterState | null;
}

interface Alert {
  id: string;
  type: 'error' | 'warning' | 'info';
  title: string;
  message: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
}

export const Alerts: React.FC<AlertsProps> = ({ printerState }) => {
  const { execute } = useAPI();
  const [errorLogs, setErrorLogs] = useState<ErrorLogEntry[]>([]);
  const [dismissedAlerts, setDismissedAlerts] = useState<Set<string>>(new Set());

  // Fetch error logs
  useEffect(() => {
    const fetchErrorLogs = async () => {
      try {
        const response = await execute<ErrorLogEntry[]>('get', '/errors/logs');
        if (response) {
          setErrorLogs(response.slice(0, 5)); // Show latest 5 errors
        }
      } catch (err) {
        console.error('Failed to fetch error logs:', err);
      }
    };

    fetchErrorLogs();
    const interval = setInterval(fetchErrorLogs, 10000); // Refresh every 10 seconds

    return () => clearInterval(interval);
  }, [execute]);

  const generateAlerts = (): Alert[] => {
    const alerts: Alert[] = [];

    if (!printerState) return alerts;

    // Offline Alert
    if (!printerState.is_online) {
      alerts.push({
        id: 'offline',
        type: 'error',
        title: 'Printer Offline',
        message: 'The printer is not responding. Check connection and power.',
        severity: 'critical',
      });
    }

    // High Temperature Alert
    if (printerState.temperature > 85) {
      alerts.push({
        id: 'high-temp',
        type: 'error',
        title: 'High Temperature',
        message: `Printhead temperature is critically high (${printerState.temperature}°C). Allow cooling before resuming.`,
        severity: 'critical',
      });
    } else if (printerState.temperature > 75) {
      alerts.push({
        id: 'warn-temp',
        type: 'warning',
        title: 'Temperature Rising',
        message: `Printhead temperature is elevated (${printerState.temperature}°C). Monitor closely.`,
        severity: 'high',
      });
    }

    // Low Paper Alert
    if (printerState.paper_level < 10) {
      alerts.push({
        id: 'critical-paper',
        type: 'error',
        title: 'Critical Paper Level',
        message: `Paper level is critically low (${printerState.paper_level}%). Replace roll immediately.`,
        severity: 'critical',
      });
    } else if (printerState.paper_level < 30) {
      alerts.push({
        id: 'low-paper',
        type: 'warning',
        title: 'Low Paper Level',
        message: `Paper level is low (${printerState.paper_level}%). Have replacement ready.`,
        severity: 'high',
      });
    }

    // Error State Alert
    if (printerState.error_state) {
      alerts.push({
        id: 'error-state',
        type: 'error',
        title: 'Printer Error',
        message: printerState.error_state,
        severity: 'critical',
      });
    }

    // High Queue Alert
    if (printerState.print_queue_length > 50) {
      alerts.push({
        id: 'queue-backlog',
        type: 'warning',
        title: 'Queue Backlog',
        message: `${printerState.print_queue_length} jobs waiting. Processing may be slow.`,
        severity: 'medium',
      });
    }

    return alerts;
  };

  const getAlertStyles = (severity: string): string => {
    switch (severity) {
      case 'critical':
        return 'alert alert-error';
      case 'high':
        return 'alert alert-warning';
      case 'medium':
        return 'alert alert-warning';
      default:
        return 'alert alert-info';
    }
  };

  const getAlertIcon = (type: string): string => {
    switch (type) {
      case 'error':
        return '❌';
      case 'warning':
        return '⚠️';
      default:
        return 'ℹ️';
    }
  };

  const dismissAlert = (id: string) => {
    setDismissedAlerts((prev) => new Set([...prev, id]));
  };

  const alerts = generateAlerts().filter((alert) => !dismissedAlerts.has(alert.id));

  return (
    <div className="space-y-3">
      {/* Active Alerts */}
      {alerts.length > 0 ? (
        alerts.map((alert) => (
          <div key={alert.id} className={getAlertStyles(alert.severity)}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2 flex-1">
                <span className="text-xl mt-0.5">{getAlertIcon(alert.type)}</span>
                <div>
                  <p className="font-semibold">{alert.title}</p>
                  <p className="text-sm mt-1">{alert.message}</p>
                </div>
              </div>
              <button
                onClick={() => dismissAlert(alert.id)}
                className="text-xl hover:opacity-75 transition-opacity flex-shrink-0"
                aria-label="Dismiss alert"
              >
                ✕
              </button>
            </div>
          </div>
        ))
      ) : (
        <div className="alert alert-success">
          <div className="flex items-center gap-2">
            <span>✓</span>
            <div>
              <p className="font-semibold">All Systems Normal</p>
              <p className="text-sm">No alerts or warnings at this time</p>
            </div>
          </div>
        </div>
      )}

      {/* Error History */}
      {errorLogs.length > 0 && (
        <div className="card">
          <p className="card-header">Recent Errors</p>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {errorLogs.map((log) => (
              <div
                key={log.id}
                className="p-3 bg-red-50 border-l-4 border-red-400 rounded-r"
              >
                <div className="flex justify-between items-start">
                  <div className="flex-1">
                    <p className="font-semibold text-red-800 text-sm">{log.error_type}</p>
                    <p className="text-red-700 text-xs mt-1">{log.error_message}</p>
                    {log.printer_error_code && (
                      <p className="text-red-600 text-xs mt-1">Code: {log.printer_error_code}</p>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 whitespace-nowrap ml-2">
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </p>
                </div>
                {log.resolved_at && (
                  <p className="text-xs text-green-600 mt-2">✓ Resolved at {new Date(log.resolved_at).toLocaleTimeString()}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Alert Summary */}
      {alerts.length > 0 && (
        <div className="card border-yellow-300 bg-yellow-50">
          <div className="text-sm">
            <p className="font-semibold text-yellow-900 mb-2">⚠️ {alerts.length} Active Alert{alerts.length > 1 ? 's' : ''}</p>
            <ul className="text-yellow-800 text-xs space-y-1">
              {alerts.map((alert) => (
                <li key={alert.id}>
                  • {alert.title}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
