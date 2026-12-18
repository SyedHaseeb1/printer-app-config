/**
 * StatusCard Component
 * Displays printer status information: temperature, paper level, online status, and queue length
 */

import { PrinterState } from '../types';

interface StatusCardProps {
  printerState: PrinterState | null;
}

export const StatusCard: React.FC<StatusCardProps> = ({ printerState }) => {
  if (!printerState) {
    return (
      <div className="card">
        <p className="card-header">Printer Status</p>
        <p className="text-gray-600">Waiting for printer data...</p>
      </div>
    );
  }

  const getTemperatureColor = (temp: number) => {
    if (temp < 50) return 'text-blue-600';
    if (temp < 70) return 'text-yellow-600';
    return 'text-red-600';
  };

  const getPaperLevelColor = (level: number) => {
    if (level > 50) return 'bg-green-500';
    if (level > 20) return 'bg-yellow-500';
    return 'bg-red-500';
  };

  const getStatusBadgeColor = (isOnline: boolean) => {
    return isOnline ? 'badge-online' : 'badge-offline';
  };

  return (
    <div className="grid-auto">
      {/* Temperature Card */}
      <div className="card">
        <p className="card-header">Temperature</p>
        <div className="flex items-end justify-between">
          <div>
            <p className={`text-4xl font-bold ${getTemperatureColor(printerState.temperature)}`}>
              {printerState.temperature.toFixed(1)}°C
            </p>
            <p className="text-sm text-gray-600 mt-2">Printhead Temp</p>
          </div>
          <div className="text-right">
            <p className={`text-xs font-semibold uppercase ${printerState.temperature > 80 ? 'text-red-600' : 'text-green-600'}`}>
              {printerState.temperature > 80 ? 'High' : 'Normal'}
            </p>
          </div>
        </div>
      </div>

      {/* Paper Level Card */}
      <div className="card">
        <p className="card-header">Paper Level</p>
        <div className="flex flex-col gap-3">
          <div className="w-full bg-gray-200 rounded-full h-3 overflow-hidden">
            <div
              className={`${getPaperLevelColor(printerState.paper_level)} h-3 rounded-full transition-all duration-300`}
              style={{ width: `${printerState.paper_level}%` }}
            />
          </div>
          <div className="flex justify-between items-center">
            <p className="text-2xl font-bold text-blue-600">{printerState.paper_level}%</p>
            <p className="text-xs text-gray-600">
              {printerState.paper_level > 50 ? 'Good' : printerState.paper_level > 20 ? 'Low' : 'Critical'}
            </p>
          </div>
        </div>
      </div>

      {/* Online Status Card */}
      <div className="card">
        <p className="card-header">Online Status</p>
        <div className="flex items-center gap-3">
          <div className={`w-4 h-4 rounded-full ${printerState.is_online ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`} />
          <div>
            <p className={`text-xl font-bold ${printerState.is_online ? 'text-green-600' : 'text-red-600'}`}>
              {printerState.is_online ? 'Online' : 'Offline'}
            </p>
            <p className="text-xs text-gray-600 mt-1">
              {printerState.is_online ? 'Ready to print' : 'Not responding'}
            </p>
          </div>
        </div>
        <div className="mt-3">
          <span className={`${getStatusBadgeColor(printerState.is_online)}`}>
            {printerState.is_online ? '✓ Connected' : '✗ Disconnected'}
          </span>
        </div>
      </div>

      {/* Print Queue Card */}
      <div className="card">
        <p className="card-header">Print Queue</p>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-4xl font-bold text-purple-600">{printerState.print_queue_length}</p>
            <p className="text-sm text-gray-600 mt-2">Pending Job{printerState.print_queue_length !== 1 ? 's' : ''}</p>
          </div>
          <div className={`text-5xl opacity-30 ${printerState.print_queue_length > 0 ? 'text-purple-400' : 'text-gray-400'}`}>
            📄
          </div>
        </div>
      </div>

      {/* Error State Card */}
      {printerState.error_state && (
        <div className="card border-red-300 bg-red-50">
          <p className="card-header text-red-700">Error State</p>
          <p className="text-red-600 font-semibold">{printerState.error_state}</p>
          <p className="text-xs text-red-500 mt-2">Please check the printer and take corrective action</p>
        </div>
      )}
    </div>
  );
};
