import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { signSessionToken } from './crypto.ts';
import { SESSION_COOKIE_NAME, logAudit } from './middleware.ts';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const STATE_COOKIE_NAME = 'oauth_state_nonce';

interface PendingStateEntry {
  nonceHash: string;
  roleHint: string;
  expiresAt: number;
}

const globalOAuth = globalThis as typeof globalThis & {
  __msOAuthPendingStates?: Map<string, PendingStateEntry>;
};
const pendingStates = (globalOAuth.__msOAuthPendingStates ??= new Map());

function getAppUrl(): string {
  return (process.env['APP_URL'] || 'http://localhost:3000').replace(/\/+$/, '');
}

function getRedirectUri(): string {
  return `${getAppUrl()}/auth/callback/microsoft`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function createOAuthState(roleHint: string) {
  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (v.expiresAt <= now) pendingStates.delete(k);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldest = pendingStates.keys().next().value;
    if (!oldest) break;
    pendingStates.delete(oldest);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    roleHint,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

function consumeOAuthState(incomingState: string | undefined, cookieNonce: string | undefined) {
  if (!incomingState || !cookieNonce) return null;
  const entry = pendingStates.get(incomingState);
  if (!entry) return null;
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return null;
  const expected = Buffer.from(entry.nonceHash, 'utf8');
  const actual = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return null;
  }
  return entry;
}

function renderCallbackHtml(success: boolean, payload?: Record<string, unknown>, errorMsg?: string): string {
  const msg = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider: 'microsoft', ...payload }
    : { type: 'OAUTH_AUTH_ERROR', provider: 'microsoft', error: errorMsg || 'Échec de connexion Microsoft' };
  const safeJson = JSON.stringify(msg).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="fr">
  <head><meta charset="utf-8" /><title>Connexion Microsoft — MediAssist AI</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 24px; text-align: center;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${success ? 'Connexion Microsoft réussie. Cette fenêtre va se fermer.' : 'Erreur d’authentification Microsoft.'}</p>
  </body>
</html>`;
}

export function registerMicrosoftOAuthRoutes(app: Express): void {
  const STATE_COOKIE_OPTS = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/auth/callback/microsoft',
  };

  const SESSION_COOKIE_OPTS = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/',
  };

  app.get('/api/auth/microsoft/status', (_req: Request, res: Response) => {
    const configured = Boolean(
      process.env['MICROSOFT_CLIENT_ID'] && process.env['MICROSOFT_CLIENT_SECRET'],
    );
    res.json({
      configured,
      callbackUrl: getRedirectUri(),
    });
  });

  app.get('/api/auth/microsoft/url', (req: Request, res: Response) => {
    const clientId = process.env['MICROSOFT_CLIENT_ID'];
    if (!clientId || !process.env['MICROSOFT_CLIENT_SECRET']) {
      res.status(400).json({
        error:
          'MICROSOFT_CLIENT_ID et MICROSOFT_CLIENT_SECRET doivent être configurés dans Settings > Secrets pour activer Microsoft OAuth.',
        callbackUrl: getRedirectUri(),
      });
      return;
    }

    const requestedRole = typeof req.query['role'] === 'string' ? req.query['role'] : 'doctor';
    const safeRole = ['doctor', 'staff', 'clinic_admin', 'patient'].includes(requestedRole)
      ? requestedRole
      : 'doctor';

    const { state, nonce } = createOAuthState(safeRole);
    res.cookie(STATE_COOKIE_NAME, nonce, { ...STATE_COOKIE_OPTS, maxAge: 10 * 60 * 1000 });

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: getRedirectUri(),
      response_mode: 'query',
      scope: 'openid profile email User.Read',
      state,
      prompt: 'select_account',
    });

    res.json({
      url: `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`,
    });
  });

  app.get(['/auth/callback/microsoft', '/auth/callback/microsoft/'], async (req: Request, res: Response) => {
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const errParam = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const nonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_OPTS);

    const stateEntry = consumeOAuthState(state, nonce);
    if (errParam || !code || !stateEntry) {
      res
        .status(400)
        .type('html')
        .send(renderCallbackHtml(false, undefined, errParam || 'État OAuth Microsoft invalide'));
      return;
    }

    try {
      const tokenRes = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: process.env['MICROSOFT_CLIENT_ID'] || '',
          client_secret: process.env['MICROSOFT_CLIENT_SECRET'] || '',
          code,
          redirect_uri: getRedirectUri(),
          grant_type: 'authorization_code',
          scope: 'openid profile email User.Read',
        }),
      });

      const tokenJson = (await tokenRes.json()) as { access_token?: string; error_description?: string };
      if (!tokenRes.ok || !tokenJson.access_token) {
        throw new Error(tokenJson.error_description || 'Échec d’échange de jeton Microsoft');
      }

      const profileRes = await fetch('https://graph.microsoft.com/v1.0/me', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      const profile = (await profileRes.json()) as {
        id?: string;
        mail?: string;
        userPrincipalName?: string;
        givenName?: string;
        surname?: string;
        displayName?: string;
      };

      const email = (profile.mail || profile.userPrincipalName || '').toLowerCase();
      if (!email || !profile.id) {
        throw new Error('Profil Microsoft incomplet (adresse email manquante)');
      }

      const msUid = `ms_${profile.id}`;
      const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1);

      let userRow = existing;
      let needsOnboarding = false;

      if (!userRow) {
        const [created] = await db
          .insert(users)
          .values({
            uid: msUid,
            email,
            firstName: profile.givenName || profile.displayName || 'Utilisateur',
            lastName: profile.surname || '',
            role: stateEntry.roleHint,
            accountStatus: 'active',
            authProvider: 'microsoft',
            emailVerified: true,
            lastLoginAt: new Date(),
          })
          .returning();
        userRow = created!;
        needsOnboarding = true;
      } else {
        if (userRow.accountStatus === 'suspended' || userRow.accountStatus === 'disabled') {
          res.status(403).type('html').send(renderCallbackHtml(false, undefined, 'Compte suspendu ou désactivé'));
          return;
        }
        const [updated] = await db
          .update(users)
          .set({ lastLoginAt: new Date(), emailVerified: true })
          .where(eq(users.id, userRow.id))
          .returning();
        userRow = updated!;
      }

      const sessionToken = signSessionToken({
        userId: userRow.id,
        uid: userRow.uid,
        role: userRow.role,
      });

      res.cookie(SESSION_COOKIE_NAME, sessionToken, {
        ...SESSION_COOKIE_OPTS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      await logAudit({
        actorUserId: userRow.id,
        actorEmail: userRow.email,
        actorRole: userRow.role,
        action: 'LOGIN_MICROSOFT',
        resourceType: 'user',
        resourceId: userRow.id,
        req,
      });

      res.type('html').send(renderCallbackHtml(true, { needsOnboarding, sessionToken }));
    } catch (err) {
      console.error('Microsoft OAuth callback error:', err);
      res
        .status(500)
        .type('html')
        .send(renderCallbackHtml(false, undefined, 'Erreur lors de la connexion Microsoft'));
    }
  });
}
