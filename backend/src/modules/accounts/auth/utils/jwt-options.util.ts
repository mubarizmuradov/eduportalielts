import type { JwtSignOptions } from '@nestjs/jwt';

/** Match the duration formats accepted by jsonwebtoken/ms without unsafe configuration casts. */
export function jwtExpiresIn(value: unknown): JwtSignOptions['expiresIn'] {
  if (value === undefined) return undefined;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (
    typeof value === 'string' &&
    value.length <= 100 &&
    /^(-?(?:\d+)?\.?\d+) *(milliseconds?|msecs?|ms|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w|years?|yrs?|y)?$/i.test(
      value,
    )
  ) {
    return value as Exclude<JwtSignOptions['expiresIn'], number | undefined>;
  }
  throw new Error('JWT expiry must be a number of seconds or a supported duration string.');
}
