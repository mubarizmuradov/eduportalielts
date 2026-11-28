import { buildCodeBox, buildLocalizedMail, escapeHtml } from './utils/mail-template.util';

export function buildPasswordResetMail(params: { code: string; language?: string | null }): {
  subject: string;
  html: string;
} {
  const codeBox = buildCodeBox(params.code);

  return buildLocalizedMail(
    {
      az: {
        subject: 'Şifrə sıfırlama kodu',
        title: 'Şifrənizi yeniləyin',
        previewText: 'EduPortal IELTS şifrənizi yeniləmək üçün təhlükəsizlik kodunuz.',
        body: `<p>Salam,</p><p>Şifrənizi yeniləmək üçün aşağıdakı koddan istifadə edin:</p>${codeBox}<p>Kod 5 dəqiqə etibarlıdır. Bu sorğunu siz göndərməmisinizsə, məktubu nəzərə almayın.</p>`,
      },
      en: {
        subject: 'Password reset code',
        title: 'Reset your password',
        previewText: 'Your security code to reset your EduPortal IELTS password.',
        body: `<p>Hello,</p><p>Use the code below to reset your password:</p>${codeBox}<p>This code is valid for 5 minutes. If you did not request this, you can ignore this email.</p>`,
      },
      ru: {
        subject: 'Код для сброса пароля',
        title: 'Сброс пароля',
        previewText: 'Код безопасности для сброса пароля EduPortal IELTS.',
        body: `<p>Здравствуйте,</p><p>Используйте код ниже, чтобы сбросить пароль:</p>${codeBox}<p>Код действует 5 минут. Если вы не запрашивали сброс, проигнорируйте это письмо.</p>`,
      },
    },
    params.language,
  );
}

export function buildPasswordChangedMail(params: { name: string; language?: string | null }): {
  subject: string;
  html: string;
} {
  const safeName = escapeHtml(params.name);

  return buildLocalizedMail(
    {
      az: {
        subject: 'Şifrə uğurla dəyişdirildi',
        title: 'Şifrəniz dəyişdirildi',
        previewText: 'EduPortal IELTS hesabınızın şifrəsi uğurla dəyişdirildi.',
        body: `<p>Salam, ${safeName}!</p><p>Şifrəniz uğurla dəyişdirildi.</p><p>Təhlükəsizlik səbəbi ilə digər sessiyalar bağlanıb. Bu dəyişikliyi siz etməmisinizsə, dərhal dəstək komandası ilə əlaqə saxlayın.</p>`,
      },
      en: {
        subject: 'Password changed successfully',
        title: 'Your password was changed',
        previewText: 'Your EduPortal IELTS account password was changed successfully.',
        body: `<p>Hello, ${safeName}!</p><p>Your password has been changed successfully.</p><p>For security, your other sessions were signed out. If you did not make this change, contact support immediately.</p>`,
      },
      ru: {
        subject: 'Пароль успешно изменён',
        title: 'Ваш пароль изменён',
        previewText: 'Пароль вашего аккаунта EduPortal IELTS успешно изменён.',
        body: `<p>Здравствуйте, ${safeName}!</p><p>Ваш пароль был успешно изменён.</p><p>В целях безопасности другие сеансы были завершены. Если это сделали не вы, немедленно свяжитесь со службой поддержки.</p>`,
      },
    },
    params.language,
  );
}
