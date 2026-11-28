import { BadRequestException } from '@nestjs/common';
import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validate } from 'class-validator';
export async function bodyAs<T extends object>(type: ClassConstructor<T>, body: unknown): Promise<T> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid request body');
  const input = { ...body } as Record<string, unknown>;
  if (typeof input.email === 'string') input.email = input.email.trim().toLowerCase();
  const value = plainToInstance(type, input);
  const errors = await validate(value, { whitelist: true, forbidNonWhitelisted: true, forbidUnknownValues: true });
  if (errors.length)
    throw new BadRequestException(
      errors.flatMap((error) => Object.values(error.constraints ?? { field: 'Invalid ' + error.property })),
    );
  return value;
}
