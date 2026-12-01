import type { NextAuthConfig } from 'next-auth';

const secure = process.env.NODE_ENV === 'production';

/**
 * The part of the Auth.js config that needs no database, shared by `src/auth.ts`
 * and the route-guard proxy. Providers and DB callbacks live in `src/auth.ts`.
 */
export const authConfig = {
  pages: { signIn: '/login', error: '/login' },
  session: { strategy: 'jwt', maxAge: 30 * 24 * 60 * 60 }, // 30 days
  trustHost: true,
  useSecureCookies: secure,
  cookies: {
    sessionToken: {
      name: `${secure ? '__Secure-' : ''}authjs.session-token`,
      options: { httpOnly: true, sameSite: 'lax', path: '/', secure },
    },
  },
  providers: [],
  callbacks: {
    // Expose only what the app needs. Helpers re-check the user in the database.
    session({ session, token }) {
      session.user.id = token.uid;
      session.user.role = token.role;
      session.sessionVersion = token.sv;
      return session;
    },
  },
} satisfies NextAuthConfig;
