const BACKEND_ORIGIN = 'https://tripzobox-api.onrender.com';

async function proxyToBackend(request, url) {
  const targetUrl = new URL(url.pathname + url.search, BACKEND_ORIGIN);
  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.set('x-forwarded-host', url.host);
  headers.set('x-forwarded-proto', 'https');

  const isGoogleBrowserGet =
    request.method === 'GET' &&
    (url.pathname === '/api/auth/google' || url.pathname.startsWith('/api/auth/google/'));

  const buildErrorResponse = (message) => {
    if (isGoogleBrowserGet) {
      const errorRedirect = new URL('/login', url.origin);
      errorRedirect.searchParams.set('oauth_error', 'auth_failed');
      errorRedirect.searchParams.set('message', message);
      return Response.redirect(errorRedirect.toString(), 302);
    }
    return new Response(JSON.stringify({ success: false, message }), {
      status: 503,
      headers: { 'content-type': 'application/json' },
    });
  };

  try {
    const upstream = await fetch(targetUrl.toString(), {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      redirect: 'manual',
    });

    if (isGoogleBrowserGet && upstream.status >= 502) {
      return buildErrorResponse(
        'Authentication service is waking up. Please try again in a moment.'
      );
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: upstream.headers,
    });
  } catch {
    return buildErrorResponse(
      'Unable to reach authentication server. Please try again in a moment.'
    );
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) {
      return proxyToBackend(request, url);
    }

    return env.ASSETS.fetch(request);
  },
};
