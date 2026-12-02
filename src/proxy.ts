import NextAuth from 'next-auth';
import { NextResponse } from 'next/server';
import { authConfig } from './auth.config';

// First line of defence only: "is anyone logged in?", from the session cookie.
// Roles are NOT checked here: the role saved in the cookie can be out of date (someone
// promoted or demoted since logging in). Every admin page, route handler and server
// action calls requirePermission(), which reads the current role from the database.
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

  return NextResponse.next();
});

export const config = {
  matcher: ['/account/:path*', '/admin/:path*', '/api/admin/:path*'],
};
