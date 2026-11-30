export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends HttpError {
  constructor(details: Record<string, string>, message = 'Revise os dados informados.') {
    super(400, message, details);
  }
}

export class UnauthorizedError extends HttpError {
  constructor(message = 'Autenticação necessária.') {
    super(401, message);
  }
}

export class AccessDeniedError extends HttpError {
  constructor(message = 'Você não tem permissão para esta ação.') {
    super(403, message);
  }
}

export class NotFoundError extends HttpError {
  constructor(message = 'Registro não encontrado.') {
    super(404, message);
  }
}

export class BusinessError extends HttpError {
  constructor(message: string) {
    super(422, message);
  }
}

export class PayloadTooLargeError extends HttpError {
  constructor(message = 'O arquivo deve possuir no máximo 10 MB.') {
    super(413, message);
  }
}

export class ConflictError extends HttpError {
  constructor(message = 'Já existe um registro com estes dados ou alguma informação relacionada é inválida.') {
    super(409, message);
  }
}
