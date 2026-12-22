'use client';

import * as React from 'react';
import {
  type DatabaseHealthResponse,
  type ServiceHealthResponse,
  type WorkerHealthResponse,
} from '@gitpronet/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface ProbeResult<T> {
  loading: boolean;
  ok: boolean;
  statusCode: number | null;
  data: T | null;
  error: string | null;
}

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4000/api/v1';

async function fetchEndpoint<T>(path: string): Promise<ProbeResult<T>> {
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'GET',
      cache: 'no-store',
    });
    const body = (await response.json()) as T & { message?: string };
    if (!response.ok) {
      return {
        loading: false,
        ok: false,
        statusCode: response.status,
        data: null,
        error: body.message ?? `HTTP ${response.status}`,
      };
    }
    return {
      loading: false,
      ok: true,
      statusCode: response.status,
      data: body,
      error: null,
    };
  } catch (err) {
    return {
      loading: false,
      ok: false,
      statusCode: null,
      data: null,
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export function SystemHealthPanel(): React.JSX.Element {
  const [apiState, setApiState] = React.useState<ProbeResult<ServiceHealthResponse>>({
    loading: true,
    ok: false,
    statusCode: null,
    data: null,
    error: null,
  });
  const [dbState, setDbState] = React.useState<ProbeResult<DatabaseHealthResponse>>({
    loading: true,
    ok: false,
    statusCode: null,
    data: null,
    error: null,
  });
  const [workerState, setWorkerState] = React.useState<ProbeResult<WorkerHealthResponse>>({
    loading: true,
    ok: false,
    statusCode: null,
    data: null,
    error: null,
  });

  const runChecks = React.useCallback(async () => {
    setApiState((prev) => ({ ...prev, loading: true }));
    setDbState((prev) => ({ ...prev, loading: true }));
    setWorkerState((prev) => ({ ...prev, loading: true }));

    const [apiRes, dbRes, workerRes] = await Promise.all([
      fetchEndpoint<ServiceHealthResponse>('/health'),
      fetchEndpoint<DatabaseHealthResponse>('/health/database'),
      fetchEndpoint<WorkerHealthResponse>('/health/worker'),
    ]);

    setApiState(apiRes);
    setDbState(dbRes);
    setWorkerState(workerRes);
  }, []);

  React.useEffect(() => {
    void runChecks();
  }, [runChecks]);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle>Live Platform Health</CardTitle>
          <CardDescription>
            Queried directly from <code>{API_BASE_URL}</code>
          </CardDescription>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => void runChecks()}>
          Refresh Status
        </Button>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-3">
        <StatusTile
          title="NestJS API"
          endpoint="/health"
          state={apiState}
          detail={
            apiState.data
              ? `v${apiState.data.apiVersion} · uptime ${apiState.data.uptimeSeconds}s`
              : null
          }
        />
        <StatusTile
          title="PostgreSQL"
          endpoint="/health/database"
          state={dbState}
          detail={dbState.data ? `Connected (${dbState.data.latencyMs} ms)` : null}
        />
        <StatusTile
          title="Background Worker"
          endpoint="/health/worker"
          state={workerState}
          detail={
            workerState.data
              ? `${workerState.data.workerId ?? 'worker'} (${workerState.data.workerStatus ?? 'UNKNOWN'})`
              : null
          }
        />
      </CardContent>
    </Card>
  );
}

function StatusTile<T>({
  title,
  endpoint,
  state,
  detail,
}: {
  title: string;
  endpoint: string;
  state: ProbeResult<T>;
  detail: string | null;
}): React.JSX.Element {
  return (
    <div className="rounded-md border p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">{title}</span>
        {state.loading ? (
          <Badge variant="secondary">Checking</Badge>
        ) : state.ok ? (
          <Badge variant="success">Healthy</Badge>
        ) : (
          <Badge variant="warning">Unavailable</Badge>
        )}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{endpoint}</p>
      <p className="mt-2 text-xs text-foreground">
        {state.loading
          ? 'Querying backend...'
          : state.ok
            ? (detail ?? 'Operational')
            : `${state.error ?? 'Not reachable'}${state.statusCode ? ` (HTTP ${state.statusCode})` : ''}`}
      </p>
    </div>
  );
}
