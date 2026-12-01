import NextAuth from 'next-auth';
import { NextResponse } from 'next/server';
import { authConfig } from './auth.config';

// First line of defence only: a quick check of the session cookie.
// Every page, route handler and server action still calls requireUser()/requireRole(),
// which re-checks the user in the database.
const { auth } = NextAuth(authConfig);

export default auth((req) => {
  const { pathname, search } = req.nextUrl;
  const user = req.auth?.user;
  const isApi = pathname.startsWith('/api/');

  if (!user?.id) {
    if (isApi) return NextResponse.json({ error: 'Please log in.' }, { status: 401 });
    const login = new URL('/login', req.nextUrl);
    login.searchParams.set('callbackUrl', pathname + search);
    return NextResponse.redirect(login);
  }

  const isAdminArea = pathname.startsWith('/admin') || pathname.startsWith('/api/admin');
  if (isAdminArea && user.role !== 'STAFF' && user.role !== 'ADMIN') {
    if (isApi) return NextResponse.json({ error: "You don't have access to this." }, { status: 403 });
    return NextResponse.redirect(new URL('/', req.nextUrl));
  }

  return NextResponse.next();
});

export const config = {
  matcher: ['/account/:path*', '/admin/:path*', '/api/admin/:path*'],
};
