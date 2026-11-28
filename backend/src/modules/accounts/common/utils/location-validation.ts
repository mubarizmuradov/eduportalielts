import { BadRequestException } from '@nestjs/common';
import countries from '../constants/countries.json';
import cities from '../constants/azerbaijan_cities.json';

const countriesByIso = new Map(countries.map((country) => [country.iso2, country]));
const cityNames = new Set(cities.map((city) => city.trim().toLocaleLowerCase('tr-TR')));

export function normalizeAndValidateSignupLocation(country: string, city?: string | null) {
  const code = country.trim().toUpperCase();
  if (!countriesByIso.has(code))
    throw new BadRequestException('Invalid country. Please choose a country from the list.');
  const normalizedCity = city?.trim() || null;
  if (code === 'AZ' && normalizedCity && !cityNames.has(normalizedCity.toLocaleLowerCase('tr-TR'))) {
    throw new BadRequestException('Invalid city for Azerbaijan. Please choose from the city list.');
  }
  return { country: code, city: normalizedCity };
}
