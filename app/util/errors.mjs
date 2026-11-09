export class AppError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isAppError(error) {
  return error instanceof AppError;
}

export function toErrorPayload(error, requestId) {
  if (isAppError(error)) {
    return {
      ok: false,
      error: {
        code: error.code,
        message: error.message,
        details: error.details ?? null
      },
      request_id: requestId
    };
  }
  return {
    ok: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: '服务内部错误，请稍后重试。',
      details: null
    },
    request_id: requestId
  };
}
