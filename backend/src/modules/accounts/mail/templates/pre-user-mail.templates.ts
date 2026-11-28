import { buildCodeBox, buildLocalizedMail, buildPrimaryButton, escapeHtml } from './utils/mail-template.util';

export function buildEmailVerificationMail(params: { code: string; name?: string; language?: string | null }): {
  subject: string;
  html: string;
} {
  const safeName = params.name ? escapeHtml(params.name) : '';
  const codeBox = buildCodeBox(params.code);

  return buildLocalizedMail(
    {
      az: {
        subject: 'E-poçt təsdiqləmə kodu',
        title: 'E-poçtunuzu təsdiqləyin',
        previewText: 'EduPortal IELTS qeydiyyatınızı tamamlamaq üçün təsdiqləmə kodunuz.',
        body: `<p>${safeName ? `Salam, ${safeName}!` : 'Salam!'}</p><p>Qeydiyyatı tamamlamaq üçün aşağıdakı təsdiqləmə kodundan istifadə edin:</p>${codeBox}<p>Bu kod 5 dəqiqə ərzində etibarlıdır. Hesabı siz yaratmamısınızsa, bu məktubu nəzərə almayın.</p>`,
      },
      en: {
        subject: 'Email verification code',
        title: 'Verify your email',
        previewText: 'Your verification code to complete your EduPortal IELTS registration.',
        body: `<p>${safeName ? `Hello, ${safeName}!` : 'Hello!'}</p><p>Use the verification code below to complete your registration:</p>${codeBox}<p>This code is valid for 5 minutes. If you did not create this account, you can ignore this email.</p>`,
      },
      ru: {
        subject: 'Код подтверждения электронной почты',
        title: 'Подтвердите электронную почту',
        previewText: 'Код для завершения регистрации в EduPortal IELTS.',
        body: `<p>${safeName ? `Здравствуйте, ${safeName}!` : 'Здравствуйте!'}</p><p>Используйте код ниже, чтобы завершить регистрацию:</p>${codeBox}<p>Код действует 5 минут. Если вы не создавали аккаунт, проигнорируйте это письмо.</p>`,
      },
    },
    params.language,
  );
}

export function buildWelcomeMail(params: { name: string; language?: string | null }): {
  subject: string;
  html: string;
} {
  const safeName = escapeHtml(params.name);

  return buildLocalizedMail(
    {
      az: {
        subject: 'EduPortal IELTS-a xoş gəlmisiniz',
        title: 'Xoş gəlmisiniz!',
        previewText: 'EduPortal IELTS hesabınız istifadəyə hazırdır.',
        body: `<p>Salam, ${safeName}!</p><p>Hesabınız uğurla yaradıldı və e-poçtunuz təsdiqləndi. İndi EduPortal IELTS imkanlarından istifadə edə bilərsiniz.</p><p>Profilinizi tənzimləyin və IELTS məşq testlərinə başlayın.</p>`,
      },
      en: {
        subject: 'Welcome to EduPortal IELTS',
        title: 'Welcome aboard!',
        previewText: 'Your EduPortal IELTS account is ready to use.',
        body: `<p>Hello, ${safeName}!</p><p>Your account has been created and your email is verified. You can start using EduPortal IELTS right away.</p><p>Update your profile and start practising with IELTS mock tests.</p>`,
      },
      ru: {
        subject: 'Добро пожаловать в EduPortal IELTS',
        title: 'Добро пожаловать!',
        previewText: 'Ваш аккаунт EduPortal IELTS готов к работе.',
        body: `<p>Здравствуйте, ${safeName}!</p><p>Ваш аккаунт создан, а электронная почта подтверждена. Теперь вы можете пользоваться EduPortal IELTS.</p><p>Настройте профиль и начните подготовку с пробными тестами IELTS.</p>`,
      },
    },
    params.language,
  );
}
