export interface ApiErrorResponse {
  statusCode: number;
  errorCode: string;
  message: string;
  details?: Record<string, unknown> | string[];
  timestamp: string;
  path: string;
  requestId: string;
}

export interface ApiSuccessResponse<T> {
  data: T;
  timestamp: string;
  requestId?: string;
}
