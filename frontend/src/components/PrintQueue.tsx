/**
 * PrintQueue Component
 * Displays pending print jobs and queue information
 */

import { useState, useEffect } from 'react';
import { useAPI } from '../hooks/useAPI';
import { PrintJob } from '../types';

interface PrintQueueProps {
  queueLength: number;
}

export const PrintQueue: React.FC<PrintQueueProps> = ({ queueLength }) => {
  const { execute } = useAPI();
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [loading, setLoading] = useState(false);

  // Fetch jobs periodically
  useEffect(() => {
    const fetchJobs = async () => {
      setLoading(true);
      try {
        const response = await execute<PrintJob[]>('get', '/jobs');
        if (response) {
          setJobs(response);
        }
      } catch (err) {
        console.error('Failed to fetch jobs:', err);
      } finally {
        setLoading(false);
      }
    };

    // Fetch immediately and then every 5 seconds
    fetchJobs();
    const interval = setInterval(fetchJobs, 5000);

    return () => clearInterval(interval);
  }, [execute]);

  const getPendingJobs = () => jobs.filter((job) => job.status === 'pending');
  const getPrintingJobs = () => jobs.filter((job) => job.status === 'printing');
  const getCompletedJobs = () => jobs.filter((job) => job.status === 'completed');

  const pendingJobs = getPendingJobs();
  const printingJobs = getPrintingJobs();
  const completedJobs = getCompletedJobs();

  const formatTime = (timestamp: string) => {
    return new Date(timestamp).toLocaleTimeString();
  };

  const formatDuration = (seconds?: number) => {
    if (!seconds) return 'N/A';
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}m ${secs}s`;
  };

  return (
    <div className="space-y-4">
      {/* Queue Overview */}
      <div className="grid grid-cols-3 gap-3">
        {/* Total Queue */}
        <div className="card">
          <p className="card-header text-lg">Total Queue</p>
          <p className="text-3xl font-bold text-blue-600">{queueLength}</p>
          <p className="text-xs text-gray-600 mt-1">jobs waiting</p>
        </div>

        {/* Currently Printing */}
        <div className="card">
          <p className="card-header text-lg">Printing</p>
          <p className="text-3xl font-bold text-orange-600">{printingJobs.length}</p>
          <p className="text-xs text-gray-600 mt-1">active job{printingJobs.length !== 1 ? 's' : ''}</p>
        </div>

        {/* Pending */}
        <div className="card">
          <p className="card-header text-lg">Pending</p>
          <p className="text-3xl font-bold text-purple-600">{pendingJobs.length}</p>
          <p className="text-xs text-gray-600 mt-1">waiting</p>
        </div>
      </div>

      {/* Jobs Table */}
      <div className="card">
        <p className="card-header">Recent Jobs</p>

        {loading ? (
          <p className="text-gray-600 py-4">Loading jobs...</p>
        ) : jobs.length === 0 ? (
          <p className="text-gray-600 py-4">No jobs in queue</p>
        ) : (
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Job ID</th>
                  <th>Status</th>
                  <th>Time</th>
                  <th>Duration</th>
                  <th>Pages</th>
                </tr>
              </thead>
              <tbody>
                {/* Currently Printing Jobs */}
                {printingJobs.map((job) => (
                  <tr key={job.id} className="bg-orange-50">
                    <td className="font-semibold">#{job.id}</td>
                    <td>
                      <span className="badge-status bg-orange-100 text-orange-800">
                        🔄 Printing
                      </span>
                    </td>
                    <td>{formatTime(job.timestamp)}</td>
                    <td>{formatDuration(job.duration_seconds)}</td>
                    <td>{job.pages || '-'}</td>
                  </tr>
                ))}

                {/* Pending Jobs */}
                {pendingJobs.map((job) => (
                  <tr key={job.id}>
                    <td className="font-semibold">#{job.id}</td>
                    <td>
                      <span className="badge-status bg-purple-100 text-purple-800">
                        ⏳ Pending
                      </span>
                    </td>
                    <td>{formatTime(job.timestamp)}</td>
                    <td>{formatDuration(job.duration_seconds)}</td>
                    <td>{job.pages || '-'}</td>
                  </tr>
                ))}

                {/* Recently Completed Jobs */}
                {completedJobs.slice(0, 3).map((job) => (
                  <tr key={job.id} className="opacity-75">
                    <td className="font-semibold">#{job.id}</td>
                    <td>
                      <span className="badge-status bg-green-100 text-green-800">
                        ✓ Completed
                      </span>
                    </td>
                    <td>{formatTime(job.timestamp)}</td>
                    <td>{formatDuration(job.duration_seconds)}</td>
                    <td>{job.pages || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Empty State */}
        {queueLength === 0 && !loading && (
          <div className="text-center py-8">
            <p className="text-4xl mb-2">📋</p>
            <p className="text-gray-600">No print jobs in queue</p>
            <p className="text-sm text-gray-500 mt-1">Ready to accept new jobs</p>
          </div>
        )}
      </div>

      {/* Queue Stats */}
      {jobs.length > 0 && (
        <div className="card bg-blue-50 border-blue-200">
          <p className="card-header text-blue-900">Queue Information</p>
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-gray-600">Total Jobs Today</p>
              <p className="text-xl font-bold text-blue-600">{jobs.length}</p>
            </div>
            <div>
              <p className="text-gray-600">Completion Rate</p>
              <p className="text-xl font-bold text-green-600">
                {jobs.length > 0 ? Math.round((completedJobs.length / jobs.length) * 100) : 0}%
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
