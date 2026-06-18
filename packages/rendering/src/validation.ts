import type { CarouselSlideInput } from './types.js';

export function coerceCarouselSlide(input: unknown): CarouselSlideInput {
  if (!isRecord(input)) {
    throw new TypeError('Carousel slide must be an object.');
  }

  return {
    position: coerceInteger(input.position, 'position', 1, 20),
    title: coerceRequiredString(input.title, 'title', 160),
    body: coerceRequiredString(input.body, 'body', 900),
    source_label: coerceOptionalString(input.source_label, 'source_label', 180),
    news_item_id: coerceOptionalString(input.news_item_id, 'news_item_id', 160),
  };
}

export function coerceCarouselSlides(input: unknown): CarouselSlideInput[] {
  if (!Array.isArray(input)) {
    throw new TypeError('Carousel slides must be an array.');
  }

  if (input.length < 1 || input.length > 20) {
    throw new RangeError('Carousel slides must include between 1 and 20 slides.');
  }

  const slides = input.map(coerceCarouselSlide);

  return [...slides].sort((a, b) => a.position - b.position);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function coerceInteger(value: unknown, fieldName: string, min: number, max: number): number {
  const numberValue = typeof value === 'number' ? value : Number(value);

  if (!Number.isInteger(numberValue) || numberValue < min || numberValue > max) {
    throw new RangeError(`${fieldName} must be an integer between ${min} and ${max}.`);
  }

  return numberValue;
}

function coerceRequiredString(value: unknown, fieldName: string, maxLength: number): string {
  const stringValue = coerceString(value).trim();

  if (stringValue.length < 1 || stringValue.length > maxLength) {
    throw new RangeError(`${fieldName} must be between 1 and ${maxLength} characters.`);
  }

  return stringValue;
}

function coerceOptionalString(
  value: unknown,
  fieldName: string,
  maxLength: number,
): string | undefined {
  if (value === null || value === undefined) return undefined;

  const stringValue = coerceString(value).trim();
  if (stringValue.length === 0) return undefined;

  if (stringValue.length > maxLength) {
    throw new RangeError(`${fieldName} must be ${maxLength} characters or fewer.`);
  }

  return stringValue;
}

function coerceString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }

  throw new TypeError('Expected a string-compatible value.');
}
