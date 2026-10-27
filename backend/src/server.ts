import { app } from './app.js';
import { env } from './config/env.js';
import { MemberService } from './modules/members/member.service.js';
import { PackageService } from './modules/packages/package.service.js';
import { MembershipService } from './modules/memberships/membership.service.js';
import { CheckInService } from './modules/checkins/checkin.service.js';
import { FingerprintService } from './modules/fingerprints/fingerprint.service.js';
import { QrCodeService } from './modules/qrcodes/qr-code.service.js';

async function warmupServices(): Promise<void> {
  const memberService = new MemberService();
  const packageService = new PackageService();
  const membershipService = new MembershipService();
  const checkInService = new CheckInService();
  const fingerprintService = new FingerprintService();
  const qrCodeService = new QrCodeService();

  try {
    await memberService.ensureReady();
    await packageService.ensureReady();
    await membershipService.ensureReady();
    await checkInService.ensureReady();
    await fingerprintService.ensureReady();
    await qrCodeService.ensureReady();
    console.log('Backend services warmed up successfully');
  } catch (error) {
    console.warn('Backend started before all services were ready', error);
  }
}

async function bootstrap(): Promise<void> {
  app.listen(env.port, () => {
    console.log(`Backend listening on http://localhost:${env.port}`);
  });

  if (env.nodeEnv === 'production') {
    void warmupServices();
  } else {
    console.log('Backend warmup skipped in development');
  }
}

bootstrap().catch((error) => {
  console.error('Failed to start backend server', error);
  process.exit(1);
});
