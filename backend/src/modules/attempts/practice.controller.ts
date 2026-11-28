import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { parse } from '../../common/zod';
import { forbidden } from '../../common/errors';
import { IeltsPrisma } from '../../prisma/ielts-prisma.service';
import { CurrentAuth, CurrentUser } from '../auth/auth.guard';
import type { AuthContext } from '../auth/auth.types';
import { TestsService } from '../tests/tests.service';
import type { EduUser } from '../identity/identity.types';
import { AttemptsService } from './attempts.service';

@Controller('practice')
export class PracticeController {
  constructor(
    private readonly db: IeltsPrisma,
    private readonly attempts: AttemptsService,
    private readonly tests: TestsService,
  ) {}
  private individual(user: EduUser) {
    if (user.accountType !== 'INDIVIDUAL') throw forbidden('Use your EduPortal class assignments');
  }
  @Get('tests')
  async catalog(@CurrentUser() user: EduUser) {
    this.individual(user);
    return this.db.ieltsTest.findMany({
      where: { publishedForPractice: true, archivedAt: null, storageState: 'READY' },
      select: { id: true, title: true, testType: true, summary: true },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }
  @Get('attempts')
  async mine(@CurrentUser() user: EduUser) {
    this.individual(user);
    return this.db.attempt.findMany({
      where: { userId: user.id, practiceTestId: { not: null } },
      select: {
        id: true,
        status: true,
        startedAt: true,
        submittedAt: true,
        listeningBand: true,
        readingBand: true,
        practiceTest: { select: { id: true, title: true, testType: true } },
      },
      orderBy: { startedAt: 'desc' },
      take: 300,
    });
  }
  @Post('tests/:id/start')
  @HttpCode(200)
  start(@CurrentUser() user: EduUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.attempts.startPractice(user, id);
  }
  @Patch('tests/:id/publication')
  async publish(@CurrentUser() user: EduUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentAuth() auth: AuthContext) {
    if (user.accountType === 'INDIVIDUAL' || !user.isSystemAdmin)
      throw forbidden('Only EduPortal system administrators can publish practice tests');
    const { published } = parse(z.object({ published: z.boolean() }).strict(), body);
    return this.tests.publish(user, id, published, auth);
  }
}
