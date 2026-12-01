import type { DefaultSession } from 'next-auth';
import type { Role } from '@/generated/prisma/client';

declare module 'next-auth' {
  interface Session {
    user: { id: string; role: Role } & DefaultSession['user'];
    sessionVersion: number;
  }
  interface User {
    role?: Role;
    sessionVersion?: number;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    uid: string;
    role: Role;
    sv: number;
  }
}

// next-auth v5 re-exports JWT from @auth/core; augment the source too.
declare module '@auth/core/jwt' {
  interface JWT {
    uid: string;
    role: Role;
    sv: number;
  }
}
