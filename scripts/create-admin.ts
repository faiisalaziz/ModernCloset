// Make someone an ADMIN (or STAFF).
//   npm run create-admin -- you@example.com
//   npm run create-admin -- helper@example.com --staff
//
// Creates the account if needed (email marked verified) and prints a one-time link to
// set the password, so no password is ever typed into the terminal or saved in history.
import 'dotenv/config';
import { db } from '../src/lib/db';
import { emailSchema } from '../src/server/auth/validation';
import { issueToken } from '../src/server/auth/tokens';
import { appUrl } from '../src/server/auth/service';

async function main() {
  const args = process.argv.slice(2);
  const role = args.includes('--staff') ? 'STAFF' : 'ADMIN';
  const parsed = emailSchema.safeParse(args.find((a) => !a.startsWith('--')));
  if (!parsed.success) {
    console.error('Usage: npm run create-admin -- you@example.com [--staff]');
    process.exitCode = 1;
    return;
  }
  const email = parsed.data;

  const existing = await db.user.findUnique({ where: { email } });
  const user = existing
    ? await db.user.update({
        where: { email },
        data: { role, isBlocked: false, emailVerified: existing.emailVerified ?? new Date() },
      })
    : await db.user.create({ data: { email, role, emailVerified: new Date() } });

  console.log(`${existing ? 'Updated' : 'Created'} ${email} as ${role}.`);

  if (!user.passwordHash) {
    const token = await issueToken(user.id, 'PASSWORD_RESET');
    console.log(`\nSet the password within 1 hour (works once):\n${appUrl(`/reset-password?token=${token}`)}\n`);
  } else {
    console.log('They keep their existing password.');
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
