export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
    readonly code = 'app_error',
  ) {
    super(message);
    this.name = 'AppError';
  }
}
