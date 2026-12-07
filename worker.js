const BACKEND_ORIGIN = 'https://tripzobox-api.onrender.com';

const GOOGLE_RETRY_DELAYS_MS = [1500, 2500, 4000, 5000];

async function fetchUpstreamWithRetry(targetUrl, request, headers, retryDelays = []) {
  const attempt = () =>
    fetch(targetUrl.toString(), {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      redirect: 'manual',
    });

  let lastError;
  for (let i = 0; i <= retryDelays.length; i += 1) {
    try {
      const upstream = await attempt();
      if (!(upstream.status >= 502 && upstream.status <= 504) || i === retryDelays.length) {
        return upstream;
      }
    } catch (err) {
      lastError = err;
      if (i === retryDelays.length) {
        throw err;
      }
    }
    await new Promise((r) => setTimeout(r, retryDelays[i]));
  }
  throw lastError || new Error('Upstream unavailable');
}

async function proxyToBackend(request, url, ctx) {
  const targetUrl = new URL(url.pathname + url.search, BACKEND_ORIGIN);
  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.set('x-forwarded-host', url.host);
  headers.set('x-forwarded-proto', 'https');

  const isGoogleOAuthStart =
    request.method === 'GET' && url.pathname === '/api/auth/google';
  const isGoogleBrowserGet =
    request.method === 'GET' &&
    (url.pathname === '/api/auth/google' || url.pathname.startsWith('/api/auth/google/'));

  const isUploadAssetGet = request.method === 'GET' && url.pathname.startsWith('/uploads/');
  const isCacheableApiGet =
    request.method === 'GET' &&
    !request.headers.get('authorization') &&
    (url.pathname === '/api/v1/destinations' ||
      url.pathname === '/api/v1/stories' ||
      url.pathname === '/api/v1/content/homepage' ||
      url.pathname === '/api/v1/config/auth' ||
      url.pathname === '/api/config/auth');

  // Serve public media assets and unauthenticated public GET responses from Cloudflare Edge Cache when fresh
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache && (isUploadAssetGet || isCacheableApiGet)) {
    const cacheKey = new Request(url.toString(), {
      method: 'GET',
      headers: url.search.includes('fmt=auto') && request.headers.get('accept')
        ? { Accept: request.headers.get('accept') }
        : undefined,
    });
    const cachedResponse = await cache.match(cacheKey);
    if (cachedResponse) {
      return cachedResponse;
    }

    const upstream = await fetchUpstreamWithRetry(targetUrl, request, headers, [1200, 2500]).catch(() => null);
    if (upstream) {
      const respHeaders = new Headers(upstream.headers);
      const cacheControl = respHeaders.get('cache-control') || '';
      const canEdgeCache =
        upstream.status === 200 &&
        !cacheControl.includes('no-store') &&
        !cacheControl.includes('private');

      if (canEdgeCache) {
        if (isUploadAssetGet && !cacheControl) {
          respHeaders.set('cache-control', 'public, max-age=31536000, immutable');
        }
        if (isCacheableApiGet && !cacheControl) {
          respHeaders.set('cache-control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=300');
        }
      }

      const response = new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: respHeaders,
      });

      if (canEdgeCache) {
        if (ctx && typeof ctx.waitUntil === 'function') {
          ctx.waitUntil(cache.put(cacheKey, response.clone()));
        } else {
          await cache.put(cacheKey, response.clone());
        }
      }
      return response;
    }
  }

  const buildGoogleResumeOrErrorResponse = (message, preferResume) => {
    if (isGoogleOAuthStart && preferResume) {
      const resumeRedirect = new URL('/login', url.origin);
      resumeRedirect.searchParams.set('oauth_resume', 'google');
      const requestedRedirect = url.searchParams.get('redirect');
      if (requestedRedirect && requestedRedirect.startsWith('/') && !requestedRedirect.startsWith('//')) {
        resumeRedirect.searchParams.set('redirect', requestedRedirect);
      }
      return Response.redirect(resumeRedirect.toString(), 302);
    }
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
    const retryDelays = isGoogleOAuthStart
      ? GOOGLE_RETRY_DELAYS_MS
      : (request.method === 'GET' || request.method === 'HEAD') && !isGoogleBrowserGet
        ? [1200, 2500]
        : [];
    const upstream = await fetchUpstreamWithRetry(targetUrl, request, headers, retryDelays);

    if (isGoogleBrowserGet && upstream.status >= 502) {
      return buildGoogleResumeOrErrorResponse(
        'Authentication service is waking up. Please try again in a moment.',
        isGoogleOAuthStart
      );
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: upstream.headers,
    });
  } catch {
    return buildGoogleResumeOrErrorResponse(
      'Unable to reach authentication server. Please try again in a moment.',
      isGoogleOAuthStart
    );
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (
      url.pathname === '/health' ||
      url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/uploads/')
    ) {
      return proxyToBackend(request, url, ctx);
    }

    const assetResponse = await env.ASSETS.fetch(request);
    if (url.pathname.startsWith('/assets/') && assetResponse.status === 200) {
      const headers = new Headers(assetResponse.headers);
      if (!headers.has('cache-control')) {
        headers.set('cache-control', 'public, max-age=31536000, immutable');
      }
      return new Response(assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      });
    }

    return assetResponse;
  },
};
