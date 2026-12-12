import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';

/** Each refusal is its own class; the message is safe to show the user. */
export class InsufficientPaperCashError extends BadRequestException {
  constructor(message = 'Not enough paper cash for this buy.') {
    super(message);
    this.name = 'InsufficientPaperCashError';
  }
}

export class NoPaperHoldingError extends BadRequestException {
  constructor(ticker: string) {
    super(`The paper account holds no ${ticker} to sell.`);
    this.name = 'NoPaperHoldingError';
  }
}

export class PaperOrderTooSmallError extends BadRequestException {
  constructor() {
    super('This order is too small to fill after costs.');
    this.name = 'PaperOrderTooSmallError';
  }
}

export class PaperStockUnsupportedError extends BadRequestException {
  constructor() {
    super("This stock can't be paper traded right now.");
    this.name = 'PaperStockUnsupportedError';
  }
}

/** The holding changed between the quote and the fill; quoting again fixes it. */
export class PaperHoldingChangedError extends ConflictException {
  constructor() {
    super('The holding changed while this order was priced. Try again.');
    this.name = 'PaperHoldingChangedError';
  }
}

/** A retry key reused for a different order; the earlier order stands. */
export class PaperIdempotencyConflictError extends ConflictException {
  constructor() {
    super(
      'This idempotencyKey was already used for a different paper order. Use a new key for a new order.',
    );
    this.name = 'PaperIdempotencyConflictError';
  }
}

export class PaperOrderLimitError extends HttpException {
  constructor(perDay: number) {
    super(
      `A paper account can place ${perDay} orders a day. Try again tomorrow.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
    this.name = 'PaperOrderLimitError';
  }
}

export class PaperQuoteUnavailableError extends ServiceUnavailableException {
  constructor() {
    super('No live quote for this stock right now. Try again shortly.');
    this.name = 'PaperQuoteUnavailableError';
  }
}
