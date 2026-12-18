/**
 * TemperatureChart Component
 * Displays temperature history over the last 24 hours
 */

import { useEffect, useState } from 'react';
import axios from 'axios';

interface TemperatureDataPoint {
  timestamp: string;
  temperature: number;
}

interface APIResponse {
  success: boolean;
  data: Array<{
    timestamp: string | Date;
    temperature: number;
  }>;
  metadata?: {
    hoursBack: number;
    dataPoints: number;
  };
}

interface TemperatureChartProps {
  hours?: number;
}

export function TemperatureChart({ hours = 24 }: TemperatureChartProps): JSX.Element {
  const [data, setData] = useState<TemperatureDataPoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchTemperatureData = async (): Promise<void> => {
      setLoading(true);
      setError(null);

      try {
        const response = await axios.get<APIResponse>(
          `http://localhost:3000/api/graphs/temperature?hours=${hours}`
        );

        if (response.data.success && response.data.data) {
          const formattedData: TemperatureDataPoint[] = response.data.data.map(
            (point) => ({
              timestamp: new Date(point.timestamp).toLocaleTimeString('en-US', {
                hour: '2-digit',
                minute: '2-digit',
                hour12: true,
              }),
              temperature: Number(point.temperature.toFixed(1)),
            })
          );
          setData(formattedData);
        }
      } catch (err) {
        const errorMessage =
          err instanceof Error ? err.message : 'Failed to fetch temperature data';
        setError(errorMessage);
        console.error('Error fetching temperature data:', errorMessage);
      } finally {
        setLoading(false);
      }
    };

    fetchTemperatureData();
  }, [hours]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <p className="text-gray-600">Loading temperature data...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="text-center">
          <p className="text-red-600 font-semibold">Error loading data</p>
          <p className="text-gray-600 text-sm">{error}</p>
        </div>
      </div>
    );
  }

  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-96">
        <p className="text-gray-600">No temperature data available</p>
      </div>
    );
  }

  // Simple bar chart visualization without recharts
  const maxTemp = Math.max(...data.map((d) => d.temperature));
  const minTemp = Math.min(...data.map((d) => d.temperature));
  const tempRange = maxTemp - minTemp || 1;

  return (
    <div className="w-full bg-white p-6 rounded-lg shadow-md">
      <h3 className="text-lg font-semibold mb-4">Temperature History ({hours}h)</h3>
      <div className="h-96 flex items-end justify-around gap-1 bg-gray-50 p-4 rounded">
        {data.map((point, index) => {
          const heightPercent = ((point.temperature - minTemp) / tempRange) * 100;
          return (
            <div
              key={index}
              className="flex-1 flex flex-col items-center group relative"
            >
              <div
                className="w-full bg-blue-500 rounded-t transition-colors hover:bg-blue-700"
                style={{ height: `${heightPercent || 5}%` }}
                title={`${point.timestamp}: ${point.temperature}°C`}
              />
              <span className="text-xs text-gray-600 mt-2 text-center truncate w-full">
                {point.timestamp}
              </span>
              <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 bg-gray-900 text-white text-xs px-2 py-1 rounded whitespace-nowrap hidden group-hover:block">
                {point.temperature}°C
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex justify-between text-sm text-gray-600">
        <span>Min: {minTemp.toFixed(1)}°C</span>
        <span>Max: {maxTemp.toFixed(1)}°C</span>
      </div>
    </div>
  );
}
