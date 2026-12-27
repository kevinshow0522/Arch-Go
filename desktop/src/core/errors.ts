export type Json = null | boolean | number | string | Json[] | {[key: string]: Json};

export type ErrorCode = 'forbidden' | 'invalid' | 'not_found' | 'changed' | 'busy' | 'blocked' | 'request_conflict';

export class ApiError extends Error {
  code: ErrorCode;
  details: Json;

  constructor(code: ErrorCode, message: string, details: Json = null) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.details = details;
  }
}
