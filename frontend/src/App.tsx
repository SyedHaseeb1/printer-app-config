import { useWebSocket } from './hooks/useWebSocket';

function App(): JSX.Element {
  const { connected, printerState, lastError } = useWebSocket();

  return (
    <div className="min-h-screen bg-gray-100">
      <header className="bg-white shadow">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <h1 className="text-3xl font-bold text-gray-900">
            Thermal Printer Control
          </h1>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Connection Status */}
        <div className="mb-6">
          <div className={`card ${connected ? 'border-green-500' : 'border-red-500'}`}>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-600">Connection Status</p>
                <p className={`text-lg font-semibold ${connected ? 'text-green-600' : 'text-red-600'}`}>
                  {connected ? '✓ Connected' : '✗ Disconnected'}
                </p>
              </div>
              <div className={`w-4 h-4 rounded-full ${connected ? 'bg-green-500' : 'bg-red-500'} ${connected ? 'animate-pulse' : ''}`} />
            </div>
          </div>
        </div>

        {/* Error Display */}
        {lastError && (
          <div className="mb-6 alert alert-error">
            <p className="font-semibold">Error</p>
            <p>{lastError}</p>
          </div>
        )}

        {/* Printer State Display */}
        {printerState && (
          <div className="grid-auto">
            <div className="card">
              <p className="card-header">Temperature</p>
              <p className="text-3xl font-bold text-blue-600">
                {printerState.temperature.toFixed(1)}°C
              </p>
            </div>

            <div className="card">
              <p className="card-header">Paper Level</p>
              <div className="w-full bg-gray-200 rounded-full h-4">
                <div
                  className="bg-blue-600 h-4 rounded-full transition-all"
                  style={{ width: `${printerState.paper_level}%` }}
                />
              </div>
              <p className="text-sm text-gray-600 mt-2">{printerState.paper_level}%</p>
            </div>

            <div className="card">
              <p className="card-header">Status</p>
              <div className="flex items-center gap-2">
                <div className={`w-3 h-3 rounded-full ${printerState.is_online ? 'bg-green-500' : 'bg-red-500'}`} />
                <span className={printerState.is_online ? 'text-green-600 font-semibold' : 'text-red-600 font-semibold'}>
                  {printerState.is_online ? 'Online' : 'Offline'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Coming Soon Message */}
        {!printerState && connected && (
          <div className="text-center py-12">
            <p className="text-gray-600 text-lg">Waiting for printer data...</p>
          </div>
        )}

        {!connected && (
          <div className="text-center py-12">
            <p className="text-gray-600 text-lg">Connect to the server to see printer status</p>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
