import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * Session refresh and coarse route protection.
 *
 * Middleware exists here for two reasons:
 *
 *  1. Supabase auth tokens expire. Server components cannot set cookies, so
 *     without a middleware refresh a user gets silently logged out mid-session.
 *
 *  2. It short-circuits obviously-unauthorized navigation before rendering.
 *
 * It is emphatically NOT the authorization layer. Middleware runs on the edge
 * with an unverified session read, and route matching is easy to get subtly
 * wrong. Real enforcement is RLS in the database plus explicit guards in each
 * page — this is a redirect for good UX, not a security boundary.
 */

const PUBLIC_ROUTES = [
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/auth/callback',
];

const isPublic = (pathname: string): boolean =>
  pathname === '/' ||
  PUBLIC_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  /*
   * Read directly from process.env rather than @arvo/config.
   *
   * Middleware runs in the edge runtime, where Next inlines NEXT_PUBLIC_*
   * values at build time. Importing the config module here would pull Zod and
   * its validation into every edge invocation for two strings that are already
   * validated wherever the app actually uses Supabase. This is the one
   * sanctioned exception to the no-process.env rule.
   */
  const supabase = createServerClient(
    // eslint-disable-next-line no-restricted-properties
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    // eslint-disable-next-line no-restricted-properties
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (
          cookies: { name: string; value: string; options?: Record<string, unknown> }[],
        ) => {
          for (const { name, value } of cookies) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookies) {
            response.cookies.set(name, value, options as never);
          }
        },
      },
    },
  );

  // getUser() rather than getSession(): it validates the JWT with the auth
  // server instead of trusting the cookie contents.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  if (!user && !isPublic(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    // Preserve the destination so sign-in returns the user where they meant
    // to go rather than dumping them on the dashboard.
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  if (user && (pathname === '/login' || pathname === '/signup')) {
    const url = request.nextUrl.clone();
    url.pathname = '/dashboard';
    url.search = '';
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Everything except static assets and image files. Auth cookies are
     * irrelevant to those, and running middleware on them wastes edge
     * invocations on every page load.
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|woff2?)$).*)',
  ],
};
