// Create the first ADMIN (or add STAFF) from the command line.
//
//   npm run create-admin                         → asks for email, name and password
//   npm run create-admin -- you@example.com      → asks only for what's missing
//   npm run create-admin -- helper@example.com --staff
//
// Or set ADMIN_EMAIL / ADMIN_NAME / ADMIN_PASSWORD in the environment (e.g. on a server
// with no terminal). Leave the password empty to get a one-time set-password link instead.
// If you put ADMIN_PASSWORD in .env, delete it again afterwards.
import 'dotenv/config';
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline';
import { db } from '../src/lib/db';
import { CreateAdminError, createAdmin } from '../src/server/admin/create-admin';
import { appUrl } from '../src/server/auth/service';

const interactive = Boolean(stdin.isTTY);

function ask(question: string, { hidden = false } = {}): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: stdin, output: stdout, terminal: true });
    if (hidden) {
      // Print the question, then echo nothing while the password is typed.
      const out = rl as unknown as { _writeToOutput: (s: string) => void };
      let prompted = false;
      out._writeToOutput = (s: string) => {
        if (!prompted) {
          stdout.write(s);
          prompted = true;
        } else if (s.includes('\n') || s.includes('\r')) stdout.write('\n');
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function main() {
  const args = process.argv.slice(2);
  const role = args.includes('--staff') ? 'STAFF' : 'ADMIN';

  let email = args.find((a) => !a.startsWith('--')) ?? process.env.ADMIN_EMAIL ?? '';
  if (!email && interactive) email = await ask('Email: ');
  if (!email) throw new CreateAdminError('Give an email: npm run create-admin -- you@example.com (or set ADMIN_EMAIL).');

  let name = process.env.ADMIN_NAME ?? '';
  if (!name && interactive) name = await ask('Name (optional): ');

  let password = process.env.ADMIN_PASSWORD ?? '';
  if (!password && interactive) {
    password = await ask('Password (leave empty to get a set-password link instead): ', { hidden: true });
    if (password && (await ask('Repeat password: ', { hidden: true })) !== password) {
      throw new CreateAdminError("The passwords don't match.");
    }
  }

  const result = await createAdmin({ email, name, password, role });
  console.log(`\n✓ ${result.created ? 'Created' : 'Updated'} ${email.trim().toLowerCase()} as ${result.role}.`);
  if (result.setPasswordToken) {
    console.log(`\nSet the password within 1 hour (the link works once):\n${appUrl(`/reset-password?token=${result.setPasswordToken}`)}\n`);
  } else {
    console.log('Log in at', appUrl('/login'));
  }
  if (process.env.ADMIN_PASSWORD) console.log('\nReminder: remove ADMIN_PASSWORD from your environment/.env now.');
}

main()
  .catch((e) => {
    console.error(`\n✗ ${e instanceof CreateAdminError ? e.message : e}`);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
