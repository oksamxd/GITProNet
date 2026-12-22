export type HealthStatus = 'healthy' | 'degraded' | 'unhealthy';

export interface ServiceHealthResponse {
  status: HealthStatus;
  service: string;
  version: string;
  apiVersion: string;
  environment: string;
  uptimeSeconds: number;
  timestamp: string;
}

export interface DatabaseHealthResponse {
  status: HealthStatus;
  database: 'postgresql';
  connected: boolean;
  latencyMs: number;
  timestamp: string;
  message?: string;
}

export interface WorkerHealthResponse {
  status: HealthStatus;
  workerId: string | null;
  active: boolean;
  lastHeartbeatAt: string | null;
  ageMs: number | null;
  staleThresholdMs: number;
  workerStatus: string | null;
  timestamp: string;
  message?: string;
}
