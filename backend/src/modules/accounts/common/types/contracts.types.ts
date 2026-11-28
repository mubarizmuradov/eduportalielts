export interface ClientContext {
  userAgent?: string;
  ipAddress?: string;
}
export interface MessageResult {
  message: string;
}
export interface TransformInput {
  value: unknown;
}
export type ContentLanguage = 'az' | 'en' | 'ru';
