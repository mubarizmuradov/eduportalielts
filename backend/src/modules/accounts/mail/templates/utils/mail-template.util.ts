import type { ContentLanguage } from '../../../common/types/contracts.types';
export type SupportedMailLanguage = ContentLanguage;

export type LocalizedMailValue<T> = Record<SupportedMailLanguage, T>;

const AUTOMATED_FOOTER: LocalizedMailValue<string> = {
  az: 'Bu, EduPortal IELTS tərəfindən avtomatik göndərilən məktubdur.',
  en: 'This is an automated email from EduPortal IELTS.',
  ru: 'Это автоматическое письмо от EduPortal IELTS.',
};

export function normalizeMailLanguage(language: string | null | undefined): SupportedMailLanguage {
  const normalized = (language || 'en').trim().toLowerCase();

  if (normalized === 'az') return 'az';
  if (normalized === 'ru') return 'ru';
  return 'en';
}

export function selectLocalizedMailValue<T>(values: LocalizedMailValue<T>, language: string | null | undefined): T {
  return values[normalizeMailLanguage(language)];
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function buildCodeBox(code: string): string {
  return `
    <div class="code-box" role="presentation">
      <span class="code">${escapeHtml(code)}</span>
    </div>
  `;
}

export function buildPrimaryButton(label: string, url: string): string {
  return `
    <div class="button-wrap">
      <a class="button" href="${escapeHtml(url)}" target="_blank">${escapeHtml(label)}</a>
    </div>
  `;
}

export function plainTextToHtml(value: string): string {
  return value
    .trim()
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export function buildMailTemplate(params: {
  language?: string | null;
  title: string;
  body: string;
  previewText?: string;
  eyebrow?: string;
  footer?: string;
}): string {
  const language = normalizeMailLanguage(params.language);
  const previewText = escapeHtml(params.previewText || params.title);
  const eyebrow = params.eyebrow ? `<div class="eyebrow">${escapeHtml(params.eyebrow)}</div>` : '';
  const footer = escapeHtml(params.footer || AUTOMATED_FOOTER[language]);

  return `<!doctype html>
<html lang="${language}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light">
    <meta name="supported-color-schemes" content="light">
    <title>${escapeHtml(params.title)}</title>
    <style>
      body { margin: 0 !important; padding: 0 !important; background: #f6f7fb; color: #0f172a; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; }
      table { border-collapse: collapse; }
      p { margin: 0 0 16px; }
      p:last-child { margin-bottom: 0; }
      .shell { width: 100%; background: #f6f7fb; }
      .frame { width: 100%; max-width: 640px; }
      .brand { padding: 22px 32px 20px; background: #ffffff; border: 1px solid #e2e8f0; border-bottom: 0; border-top: 4px solid #1e3a8a; border-radius: 18px 18px 0 0; }
      .brand-name { color: #1e3a8a; font-size: 22px; line-height: 28px; font-weight: 700; letter-spacing: -0.4px; }
      .brand-byline { padding-top: 2px; color: #64748b; font-size: 12px; line-height: 18px; }
      .content { padding: 34px 40px 38px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 0 0 18px 18px; }
      .eyebrow { margin-bottom: 10px; color: #1e3a8a; font-size: 12px; line-height: 18px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; }
      .title { margin: 0 0 20px; color: #0f172a; font-size: 28px; line-height: 36px; font-weight: 800; letter-spacing: -0.5px; }
      .body { color: #334155; font-size: 16px; line-height: 25px; }
      .body strong { color: #0f172a; }
      .code-box { margin: 24px 0; padding: 20px 16px; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 14px; text-align: center; }
      .code { color: #1e3a8a; font-family: Consolas, 'Courier New', monospace; font-size: 32px; line-height: 40px; font-weight: 800; letter-spacing: 0.22em; }
      .button-wrap { margin: 26px 0; }
      .button { display: inline-block; padding: 13px 22px; background: #1e3a8a; border-radius: 10px; color: #ffffff !important; font-size: 15px; line-height: 20px; font-weight: 700; text-decoration: none; }
      .footer { padding: 22px 28px 0; color: #64748b; font-size: 12px; line-height: 18px; text-align: center; }
      .preheader { display: none !important; max-height: 0; max-width: 0; opacity: 0; overflow: hidden; mso-hide: all; }
      @media only screen and (max-width: 680px) {
        .outer-pad { padding: 16px !important; }
        .brand { padding: 24px; border-radius: 16px 16px 0 0; }
        .content { padding: 28px 24px; border-radius: 0 0 16px 16px; }
        .title { font-size: 24px; line-height: 31px; }
        .code { font-size: 28px; letter-spacing: 0.16em; }
      }
    </style>
  </head>
  <body style="margin: 0; padding: 0; background: #f6f7fb; color: #0f172a; font-family: 'Segoe UI', Tahoma, Arial, sans-serif;">
    <div class="preheader">${previewText}</div>
    <table role="presentation" class="shell" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td class="outer-pad" align="center" style="padding: 32px 20px;">
          <table role="presentation" class="frame" width="100%" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td class="brand">
                <div class="brand-name">EduPortal IELTS</div>
                <div class="brand-byline">by CodeChest Ltd</div>
              </td>
            </tr>
            <tr>
              <td class="content">
                ${eyebrow}
                <h1 class="title">${escapeHtml(params.title)}</h1>
                <div class="body">${params.body}</div>
              </td>
            </tr>
            <tr>
              <td class="footer">${footer}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export type MailCopy = {
  subject: string;
  title: string;
  previewText: string;
  body: string;
};
export function buildLocalizedMail(
  copies: LocalizedMailValue<MailCopy>,
  language?: string | null,
): { subject: string; html: string } {
  const normalizedLanguage = normalizeMailLanguage(language);
  const copy = copies[normalizedLanguage];

  return {
    subject: copy.subject,
    html: buildMailTemplate({
      language: normalizedLanguage,
      title: copy.title,
      previewText: copy.previewText,
      body: copy.body,
    }),
  };
}
