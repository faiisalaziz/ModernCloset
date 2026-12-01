import NextAuth, { CredentialsSignin, type NextAuthConfig } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import Google from 'next-auth/providers/google';
import { authConfig } from './auth.config';
import { db } from '@/lib/db';
import { authenticate, findOrCreateGoogleUser, type GoogleProfile } from '@/server/auth/service';
import { RateLimitError, clientIp } from '@/server/auth/rate-limit';

class RateLimitedSignin extends CredentialsSignin {
  code = 'rate_limited';
}
class BlockedSignin extends CredentialsSignin {
  code = 'blocked';
}

export const googleEnabled = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);

const providers: NextAuthConfig['providers'] = [
  Credentials({
    credentials: { email: {}, password: {} },
    async authorize(credentials, request) {
      try {
        const result = await authenticate(credentials ?? {}, clientIp(request.headers));
        if (result.status === 'blocked') throw new BlockedSignin();
        if (result.status === 'invalid') return null; // generic "email or password is incorrect"
        return result.user;
      } catch (e) {
        if (e instanceof RateLimitError) throw new RateLimitedSignin();
        throw e;
      }
    },
  }),
];

if (googleEnabled) providers.push(Google);

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers,
  callbacks: {
    ...authConfig.callbacks,

    async signIn({ account, profile }) {
      if (account?.provider !== 'google') return true;
      if (!profile?.email || profile.email_verified !== true) return '/login?error=google';
      // Refuse blocked users before anything is created or linked.
      const existing = await db.user.findUnique({
        where: { email: profile.email.toLowerCase() },
        select: { isBlocked: true },
      });
      return existing?.isBlocked ? '/login?error=blocked' : true;
    },

    // Runs at sign-in (with `user`/`account`) and on every session read (token only).
    async jwt({ token, user, account, profile }) {
      if (account?.provider === 'google' && profile) {
        const dbUser = await findOrCreateGoogleUser(profile as unknown as GoogleProfile);
        if (!dbUser || dbUser === 'blocked') throw new Error('Google sign-in refused');
        return { ...token, uid: dbUser.id, role: dbUser.role, sv: dbUser.sessionVersion };
      }
      if (account?.provider === 'credentials' && user?.id) {
        return { ...token, uid: user.id, role: user.role ?? 'CUSTOMER', sv: user.sessionVersion ?? 0 };
      }
      return token;
    },
  },
});
