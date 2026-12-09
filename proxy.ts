import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Refreshes the Supabase auth session on every request and guards the admin
 * workspace. Without this, access tokens silently expire and a signed-in admin
 * gets bounced to the login page — the classic cause of "I'm logged in but the
 * dashboard won't load".
 *
 * NOTE: In this Next.js version the file convention is `proxy.ts` (the old
 * `middleware.ts` was renamed). The function is exported as `proxy`.
 */
export async function proxy(request: NextRequest) {
  const { hostname, pathname } = request.nextUrl;

  // Keep alternate production hosts as permanent aliases for the canonical
  // www host. DNS and domain assignments still need to be configured in Vercel.
  if (
    hostname === "equitybridgefoundation.org" ||
    hostname === "equity-foundation.vercel.app"
  ) {
    const canonicalUrl = request.nextUrl.clone();
    canonicalUrl.hostname = "www.equitybridgefoundation.org";
    canonicalUrl.protocol = "https:";
    return NextResponse.redirect(canonicalUrl, 308);
  }

  // Only the admin workspace needs Supabase session refresh and route guards.
  if (!pathname.startsWith("/admin")) {
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  // If Supabase is not configured, let the app handle it (it shows a clear
  // "not configured" screen rather than crashing here).
  if (!supabaseUrl || !supabaseKey) {
    return response;
  }

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  // IMPORTANT: keep this call — it refreshes the session and writes fresh
  // cookies to `response`. Use getUser(), never getSession(), for trust.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Protect the admin workspace (but never the sign-in screen itself).
  const isAdminRoute = pathname.startsWith("/admin") && pathname !== "/admin/login";
  if (isAdminRoute && !user) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/admin/login";
    loginUrl.search = "";
    return NextResponse.redirect(loginUrl);
  }

  // A signed-in user should never see the login screen again.
  if (pathname === "/admin/login" && user) {
    const adminUrl = request.nextUrl.clone();
    adminUrl.pathname = "/admin";
    adminUrl.search = "";
    return NextResponse.redirect(adminUrl);
  }

  return response;
}

export const config = {
  // Run on page requests so the apex-to-www redirect applies site-wide, while
  // excluding Next.js internals and assets. Supabase session refresh remains
  // limited to /admin inside the proxy function above.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
