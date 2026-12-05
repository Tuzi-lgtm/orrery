/**
 * Keep the Grok broker's OAuth callback path on Better Auth 1.7+.
 *
 * Up to 1.6 the `genericOAuth` plugin mounted its own callback at
 * `/api/auth/oauth2/callback/<providerId>`, and the broker only accepts
 * redirect URIs on that path (the preview client allows
 * `https://*.grok-sandbox.com/api/auth/oauth2/callback/*`; per-app clients are
 * registered with it too). 1.7 moved generic providers onto the core
 * `/callback/:id` route, which would change every `redirect_uri` the broker sees.
 *
 * `withBrokerCallbackPath` wraps the `genericOAuth` plugin so that:
 *   - outbound: each provider's `callbackPath` is `/oauth2/callback/<id>`, so the
 *     authorize request and the token exchange both send the old `redirect_uri`
 *     (Better Auth builds it per request as `baseURL + callbackPath`, so the
 *     dynamic preview origin still works);
 *   - inbound: a request to `<basePath>/oauth2/callback/<id>` is rewritten to the
 *     core `<basePath>/callback/<id>` endpoint before routing.
 */
import type { BetterAuthPlugin } from "better-auth";

const BROKER_CALLBACK_SEGMENT = "/oauth2/callback/";

/** The callback path (under Better Auth's basePath) the broker accepts. */
export function brokerCallbackPath(providerId: string): string {
  return `${BROKER_CALLBACK_SEGMENT}${providerId}`;
}

/**
 * Map `<basePath>/oauth2/callback/<id>` onto the core `<basePath>/callback/<id>`
 * route, keeping the query string, headers and body. Returns null for any other
 * path.
 */
export async function toCoreCallbackRequest(
  request: Request,
  basePath: string,
): Promise<Request | null> {
  const url = new URL(request.url);
  const prefix = `${basePath.replace(/\/+$/, "")}${BROKER_CALLBACK_SEGMENT}`;
  if (!url.pathname.startsWith(prefix)) return null;
  const providerId = url.pathname.slice(prefix.length);
  if (!providerId || providerId.includes("/")) return null;
  url.pathname = `${basePath.replace(/\/+$/, "")}/callback/${providerId}`;
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  return new Request(url, {
    method: request.method,
    headers: request.headers,
    body: hasBody ? await request.arrayBuffer() : undefined,
    redirect: request.redirect,
    signal: request.signal,
  });
}

const nonEmpty = (v: unknown): v is string | number =>
  (typeof v === "string" && v !== "") || typeof v === "number";

/**
 * The account id Better Auth 1.6 stored for a generic OAuth profile: `id` when
 * set, else `sub`. 1.7 reads `id` only for non-OIDC providers, which would fail
 * (or re-key accounts) when the broker's profile carries only `sub`.
 */
export function legacyAccountSubject(profile: { id?: unknown; sub?: unknown }): string | number {
  if (nonEmpty(profile.id)) return profile.id;
  if (nonEmpty(profile.sub)) return profile.sub;
  return "";
}

/** Wrap the `genericOAuth` plugin so its providers keep the broker's callback path. */
export function withBrokerCallbackPath<P extends BetterAuthPlugin>(
  plugin: P,
  providerIds: readonly string[],
): P {
  const ids = new Set(providerIds);
  const init = plugin.init;
  return {
    ...plugin,
    init: async (ctx) => {
      const result = await init?.(ctx);
      // The plugin's init returns the provider list (generic providers first).
      const providers: unknown = result?.context?.socialProviders;
      if (Array.isArray(providers)) {
        for (const provider of providers as { id: string; callbackPath?: string }[]) {
          if (ids.has(provider.id)) provider.callbackPath = brokerCallbackPath(provider.id);
        }
      }
      return result;
    },
    onRequest: async (request, ctx) => {
      const rewritten = await toCoreCallbackRequest(request, ctx.options.basePath ?? "/api/auth");
      if (rewritten) return { request: rewritten };
      return plugin.onRequest?.(request, ctx);
    },
  };
}
