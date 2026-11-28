import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import { buildEmailVerificationMail, buildWelcomeMail } from './templates/pre-user-mail.templates';
import { buildPasswordChangedMail, buildPasswordResetMail } from './templates/user-localized-mail.templates';

@Injectable()
export class MailService {
  private readonly log = new Logger(MailService.name);
  constructor(private readonly config: ConfigService) {}
  private async deliver(to: string, template: { subject: string; html: string }) {
    const key = this.config.get<string>('RESEND_API_KEY');
    const from = this.config.get<string>('RESEND_FROM_EMAIL');
    if (!key || !from) throw new Error('Email delivery is not configured');
    const result = await new Resend(key).emails.send({ from, to, ...template });
    if (result.error) throw new Error(result.error.message);
  }
  sendEmailVerificationCode(email: string, code: string, name?: string, language?: string | null) {
    return this.deliver(email, buildEmailVerificationMail({ code, name, language }));
  }
  sendWelcomeEmail(email: string, name?: string, language?: string | null) {
    return this.deliver(email, buildWelcomeMail({ name: name ?? 'User', language }));
  }
  sendPasswordResetCode(email: string, code: string, language?: string) {
    return this.deliver(email, buildPasswordResetMail({ code, language }));
  }
  async sendPasswordChangedNotification(email: string, name?: string, language?: string) {
    await this.deliver(email, buildPasswordChangedMail({ name: name ?? 'User', language })).catch(() =>
      this.log.warn('Password-change notification could not be delivered'),
    );
  }
}
