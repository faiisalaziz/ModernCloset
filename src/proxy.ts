import NextAuth from 'next-auth';
import { NextResponse } from 'next/server';
import { authConfig } from './auth.config';
import { stagingGate } from './lib/staging-gate';

// 1. Staging only (STAGING_PASSWORD set): every page asks for the staging password, except webhooks,
//    scheduled jobs and the health check (see src/lib/staging-gate.ts).
// 2. First line of defence only: "is anyone logged in?", from the session cookie, for /account, /admin
//    and /api/admin. Roles are NOT checked here: the role saved in the cookie can be out of date (someone
//    promoted or demoted since logging in). Every admin page, route handler and server action calls
//    requirePermission(), which reads the current role from the database.
const { auth } = NextAuth(authConfig);

const LOGIN_REQUIRED = /^\/(account|admin)(\/|$)|^\/api\/admin(\/|$)/;

export default auth((req) => {
  const { pathname, search } = req.nextUrl;

  const gate = stagingGate(pathname, req.headers.get('authorization'), process.env.STAGING_PASSWORD);
  if (gate) return gate;

  if (!LOGIN_REQUIRED.test(pathname)) return NextResponse.next();

  const user = req.auth?.user;
  const isApi = pathname.startsWith('/api/');

  if (!user?.id) {
    if (isApi) return NextResponse.json({ error: 'Please log in.' }, { status: 401 });
    const login = new URL('/login', req.nextUrl);
    login.searchParams.set('callbackUrl', pathname + search);
    return NextResponse.redirect(login);
  }

  return NextResponse.next();
});

export const config = {
  // Everything except Next's static files and images (the staging gate needs every page).
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon|opengraph-image).*)'],
};
