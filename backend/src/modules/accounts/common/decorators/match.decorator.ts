import {
  registerDecorator,
  ValidationOptions,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'Match', async: false })
export class MatchValidator implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    const constraints: readonly unknown[] = args.constraints;
    const [relatedPropertyName] = constraints;
    const relatedValue =
      typeof relatedPropertyName === 'string'
        ? (args.object as Record<string, unknown>)[relatedPropertyName]
        : undefined;
    return value === relatedValue;
  }

  defaultMessage(args: ValidationArguments): string {
    const constraints: readonly unknown[] = args.constraints;
    const [relatedPropertyName] = constraints;
    return `${args.property} must match ${typeof relatedPropertyName === 'string' ? relatedPropertyName : ''}`;
  }
}

export function Match(property: string, validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'Match',
      target: object.constructor,
      propertyName: propertyName,
      constraints: [property],
      options: validationOptions,
      validator: MatchValidator,
    });
  };
}
