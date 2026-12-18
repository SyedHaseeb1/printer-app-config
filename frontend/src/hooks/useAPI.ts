/**
 * useAPI Hook
 * Provides axios-based HTTP client for REST API calls to backend
 */

import { useCallback, useState } from 'react';
import axios, { AxiosInstance, AxiosError } from 'axios';
import { APIError } from '../types';

interface UseAPIReturn {
  api: AxiosInstance;
  loading: boolean;
  error: APIError | null;
  execute: <T = any>(
    method: 'get' | 'post' | 'put' | 'delete',
    endpoint: string,
    data?: any
  ) => Promise<T | null>;
}

const API_BASE_URL = 'http://localhost:3000/api';

// Create axios instance with default config
const createApiInstance = (): AxiosInstance => {
  return axios.create({
    baseURL: API_BASE_URL,
    headers: {
      'Content-Type': 'application/json',
    },
    timeout: 10000,
  });
};

export const useAPI = (): UseAPIReturn => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<APIError | null>(null);

  const api = createApiInstance();

  const execute = useCallback(
    async <T = any>(
      method: 'get' | 'post' | 'put' | 'delete',
      endpoint: string,
      data?: any
    ): Promise<T | null> => {
      setLoading(true);
      setError(null);

      try {
        const response = await api({
          method,
          url: endpoint,
          data,
        });

        setLoading(false);
        return response.data as T;
      } catch (err) {
        const axiosError = err as AxiosError<any>;
        const apiError: APIError = {
          error: axiosError.message || 'Unknown error',
          code: axiosError.code || 'UNKNOWN',
          details: axiosError.response?.data,
        };

        setError(apiError);
        setLoading(false);
        return null;
      }
    },
    [api]
  );

  // Convenience methods for common API operations
  const get = useCallback(
    <T = any>(endpoint: string) => execute<T>('get', endpoint),
    [execute]
  );

  const post = useCallback(
    <T = any>(endpoint: string, data?: any) =>
      execute<T>('post', endpoint, data),
    [execute]
  );

  const put = useCallback(
    <T = any>(endpoint: string, data?: any) =>
      execute<T>('put', endpoint, data),
    [execute]
  );

  const del = useCallback(
    <T = any>(endpoint: string) => execute<T>('delete', endpoint),
    [execute]
  );

  // Attach convenience methods to api object
  (api as any).get = get;
  (api as any).post = post;
  (api as any).put = put;
  (api as any).delete = del;

  return {
    api,
    loading,
    error,
    execute,
  };
};
