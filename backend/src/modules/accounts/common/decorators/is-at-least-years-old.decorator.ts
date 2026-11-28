import {
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'IsAtLeastYearsOld', async: false })
export class IsAtLeastYearsOldConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
      return false;
    }

    const [minimumAge] = args.constraints as [number];
    const today = new Date();
    const cutoff = new Date(today.getFullYear() - minimumAge, today.getMonth(), today.getDate());
    const birthDate = new Date(value.getFullYear(), value.getMonth(), value.getDate());

    return birthDate <= cutoff;
  }

  defaultMessage(args: ValidationArguments): string {
    const [minimumAge] = args.constraints as [number];
    return `${args.property} must indicate an age of at least ${minimumAge}`;
  }
}

export function IsAtLeastYearsOld(minimumAge: number, validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'IsAtLeastYearsOld',
      target: object.constructor,
      propertyName,
      constraints: [minimumAge],
      options: validationOptions,
      validator: IsAtLeastYearsOldConstraint,
    });
  };
}
