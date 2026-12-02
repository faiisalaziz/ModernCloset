// Creates or promotes a STAFF/ADMIN user. Used by scripts/create-admin.ts (and tested directly).
import { db } from '@/lib/db';
import type { Role } from '@/generated/prisma/client';
import { logAudit } from '@/server/audit';
import { hashPassword } from '@/server/auth/passwords';
import { issueToken } from '@/server/auth/tokens';
import { emailSchema, passwordSchema } from '@/server/auth/validation';

export type CreateAdminInput = {
  email: string;
  name?: string;
  /** Leave empty to get a one-time set-password link instead. */
  password?: string;
  role?: Extract<Role, 'ADMIN' | 'STAFF'>;
};

export type CreateAdminResult = {
  userId: string;
  created: boolean;
  role: Role;
  /** Raw set-password token when no password was given and the user has none. */
  setPasswordToken?: string;
};

export class CreateAdminError extends Error {}

export async function createAdmin(input: CreateAdminInput): Promise<CreateAdminResult> {
  const email = emailSchema.safeParse(input.email);
  if (!email.success) throw new CreateAdminError(email.error.issues[0]?.message ?? 'Invalid email.');
  let passwordHash: string | undefined;
  if (input.password) {
    const pw = passwordSchema.safeParse(input.password);
    if (!pw.success) throw new CreateAdminError(pw.error.issues[0]?.message ?? 'Invalid password.');
    passwordHash = await hashPassword(input.password);
  }
  const role = input.role ?? 'ADMIN';
  const name = input.name?.trim() || undefined;

  const result = await db.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { email: email.data } });
    const user = existing
      ? await tx.user.update({
          where: { id: existing.id },
          data: {
            role,
            isBlocked: false,
            emailVerified: existing.emailVerified ?? new Date(),
            ...(name && { name }),
            // A new password also logs out every existing session.
            ...(passwordHash && { passwordHash, sessionVersion: { increment: 1 } }),
          },
        })
      : await tx.user.create({ data: { email: email.data, name, role, emailVerified: new Date(), passwordHash } });

    await logAudit({
      tx,
      actor: null, // run from the command line
      action: existing ? 'user.role.grant' : 'user.create',
      entity: 'User',
      entityId: user.id,
      before: existing ? { role: existing.role, isBlocked: existing.isBlocked } : undefined,
      after: { email: user.email, role: user.role, isBlocked: user.isBlocked, passwordSet: Boolean(passwordHash) },
      ip: null,
    });
    return { user, created: !existing };
  });

  const setPasswordToken = result.user.passwordHash ? undefined : await issueToken(result.user.id, 'PASSWORD_RESET');
  return { userId: result.user.id, created: result.created, role: result.user.role, setPasswordToken };
}
