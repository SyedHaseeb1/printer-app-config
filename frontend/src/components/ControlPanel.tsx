/**
 * ControlPanel Component
 * Provides controls for printer settings: volume, heat, speed, and action buttons
 */

import { useState, useCallback } from 'react';
import { useAPI } from '../hooks/useAPI';
import { CommandResponse } from '../types';

interface ControlPanelProps {
  onCommandSent?: (action: string) => void;
}

export const ControlPanel: React.FC<ControlPanelProps> = ({ onCommandSent }) => {
  const { execute, loading, error } = useAPI();
  const [volume, setVolume] = useState(50);
  const [heat, setHeat] = useState(70);
  const [speed, setSpeed] = useState(60);
  const [feedStatus, setFeedStatus] = useState<string | null>(null);

  const handleCommand = useCallback(
    async (action: string, params?: Record<string, any>) => {
      try {
        const response = await execute<CommandResponse>(
          'post',
          '/commands/execute',
          { action, params }
        );

        if (response?.success) {
          setFeedStatus(`✓ ${action} completed successfully`);
          setTimeout(() => setFeedStatus(null), 3000);
          onCommandSent?.(action);
        } else {
          setFeedStatus(`✗ Failed: ${response?.message || 'Unknown error'}`);
          setTimeout(() => setFeedStatus(null), 3000);
        }
      } catch (err) {
        setFeedStatus('✗ Command failed');
        setTimeout(() => setFeedStatus(null), 3000);
      }
    },
    [execute, onCommandSent]
  );

  const handleFeed = () => handleCommand('feed_paper');
  const handleCut = () => handleCommand('cut_paper');
  const handleReset = () => handleCommand('reset_printer');
  const handleTest = () => handleCommand('test_print');

  const handleVolumeChange = async (value: number) => {
    setVolume(value);
    await handleCommand('set_volume', { volume: value });
  };

  const handleHeatChange = async (value: number) => {
    setHeat(value);
    await handleCommand('set_heat', { temperature: value });
  };

  const handleSpeedChange = async (value: number) => {
    setSpeed(value);
    await handleCommand('set_speed', { speed: value });
  };

  return (
    <div className="space-y-6">
      {/* Control Sliders */}
      <div className="card">
        <p className="card-header">Settings</p>

        {/* Volume Control */}
        <div className="input-group">
          <div className="flex justify-between items-center mb-2">
            <label className="input-label">Volume Level</label>
            <span className="text-sm font-semibold text-blue-600">{volume}%</span>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            value={volume}
            onChange={(e) => handleVolumeChange(parseInt(e.target.value))}
            className="slider"
            disabled={loading}
            aria-label="Volume control"
          />
        </div>

        {/* Heat Control */}
        <div className="input-group">
          <div className="flex justify-between items-center mb-2">
            <label className="input-label">Heat Setting</label>
            <span className="text-sm font-semibold text-orange-600">{heat}°</span>
          </div>
          <input
            type="range"
            min="30"
            max="100"
            value={heat}
            onChange={(e) => handleHeatChange(parseInt(e.target.value))}
            className="slider"
            disabled={loading}
            aria-label="Heat control"
          />
          <p className="text-xs text-gray-500 mt-1">Range: 30° - 100°</p>
        </div>

        {/* Speed Control */}
        <div className="input-group">
          <div className="flex justify-between items-center mb-2">
            <label className="input-label">Print Speed</label>
            <span className="text-sm font-semibold text-green-600">{speed} mm/s</span>
          </div>
          <input
            type="range"
            min="20"
            max="100"
            value={speed}
            onChange={(e) => handleSpeedChange(parseInt(e.target.value))}
            className="slider"
            disabled={loading}
            aria-label="Speed control"
          />
          <p className="text-xs text-gray-500 mt-1">Range: 20 - 100 mm/s</p>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="card">
        <p className="card-header">Actions</p>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <button
            onClick={handleFeed}
            disabled={loading}
            className="btn btn-secondary"
            title="Feed paper"
            aria-label="Feed paper"
          >
            📄 Feed
          </button>

          <button
            onClick={handleCut}
            disabled={loading}
            className="btn btn-secondary"
            title="Cut paper"
            aria-label="Cut paper"
          >
            ✂️ Cut
          </button>

          <button
            onClick={handleTest}
            disabled={loading}
            className="btn btn-success"
            title="Print test pattern"
            aria-label="Print test pattern"
          >
            🧪 Test
          </button>

          <button
            onClick={handleReset}
            disabled={loading}
            className="btn btn-danger"
            title="Reset printer"
            aria-label="Reset printer"
          >
            🔄 Reset
          </button>
        </div>
      </div>

      {/* Status Feedback */}
      {feedStatus && (
        <div className={`card border-l-4 ${feedStatus.startsWith('✓') ? 'border-green-500 bg-green-50' : 'border-red-500 bg-red-50'}`}>
          <p className={feedStatus.startsWith('✓') ? 'text-green-700' : 'text-red-700'}>
            {feedStatus}
          </p>
        </div>
      )}

      {/* Error Display */}
      {error && (
        <div className="alert alert-error">
          <p className="font-semibold">Error</p>
          <p>{error.error}</p>
          {error.details && <p className="text-xs mt-1">{JSON.stringify(error.details)}</p>}
        </div>
      )}

      {/* Loading Indicator */}
      {loading && (
        <div className="card border-blue-300 bg-blue-50">
          <p className="text-blue-700 flex items-center gap-2">
            <span className="spinner">⏳</span>
            Processing command...
          </p>
        </div>
      )}
    </div>
  );
};
