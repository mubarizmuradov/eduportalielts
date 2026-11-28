export class TwoFactorSetupResponseDto {
  secret: string;
  qrCodeUrl: string;
  otpauthUrl: string;

  constructor(secret: string, qrCodeUrl: string, otpauthUrl: string) {
    this.secret = secret;
    this.qrCodeUrl = qrCodeUrl;
    this.otpauthUrl = otpauthUrl;
  }
}
