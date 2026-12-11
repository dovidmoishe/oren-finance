import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../auth/public.decorator';
import { ReportingAuthGuard } from './reporting-auth.guard';
import { ReportingController } from './reporting.controller';
import { XCardReportController } from './x-card-report.controller';

/**
 * Report routes are opened by the admin cookie or the machine report credential, which the
 * global Privy SessionGuard doesn't know. Each report controller must skip that guard
 * (`@Public()`) and keep ReportingAuthGuard, or every report request is refused.
 */
describe.each([
  ['ReportingController', ReportingController],
  ['XCardReportController', XCardReportController],
])('%s auth', (_name, controller) => {
  const reflector = new Reflector();

  it('skips the user session guard', () => {
    expect(
      reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [controller]),
    ).toBe(true);
  });

  it('still requires reporting access', () => {
    const guards = reflector.get<unknown[]>(GUARDS_METADATA, controller) ?? [];
    expect(guards).toContain(ReportingAuthGuard);
  });
});
