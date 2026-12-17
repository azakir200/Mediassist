import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import {
  auditLogs,
  clinicMembers,
  doctors,
  securityAlerts,
  staff,
  users,
} from '../db/schema.ts';
import { verifySessionToken } from './crypto.ts';

export const SESSION_COOKIE_NAME = 'mediassist_session';

export interface AuthContext {
  user: typeof users.$inferSelect;
  doctor: typeof doctors.$inferSelect | null;
  staffProfile: typeof staff.$inferSelect | null;
  clinicId: number | null;
  role: string;
}

export interface AuthRequest extends Request {
  authContext?: AuthContext;
  authViaCookie?: boolean;
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0]!.trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

export async function logAudit(params: {
  clinicId?: number | null;
  actorUserId?: number | null;
  actorEmail?: string;
  actorRole?: string;
  action: string;
  resourceType: string;
  resourceId?: string | number;
  details?: Record<string, unknown>;
  req?: Request;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      clinicId: params.clinicId ?? null,
      actorUserId: params.actorUserId ?? null,
      actorEmail: params.actorEmail ?? '',
      actorRole: params.actorRole ?? '',
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId !== undefined ? String(params.resourceId) : '',
      detailsJson: params.details ?? {},
      ipAddress: params.req ? getClientIp(params.req) : '',
    });
  } catch (err) {
    console.error('Audit log write failed:', err);
  }
}

export async function createSecurityAlert(params: {
  userId?: number | null;
  targetEmail?: string;
  anomalyType: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  description: string;
}): Promise<void> {
  try {
    await db.insert(securityAlerts).values({
      userId: params.userId ?? null,
      targetEmail: params.targetEmail ?? '',
      anomalyType: params.anomalyType,
      severity: params.severity,
      description: params.description,
      status: 'new',
    });
  } catch (err) {
    console.error('Security alert creation failed:', err);
  }
}

export function isAllowedMutationOrigin(req: Request): boolean {
  const appUrl = process.env['APP_URL'];
  if (!appUrl) return true;
  try {
    const expectedOrigin = new URL(appUrl.replace(/\/+$/, '')).origin;
    const origin = req.headers.origin;
    if (!origin) return true; // Non-browser or same-origin fetch without Origin
    return origin === expectedOrigin;
  } catch {
    return true;
  }
}

async function buildAuthContext(userRow: typeof users.$inferSelect): Promise<AuthContext> {
  const [doctorRow] = await db.select().from(doctors).where(eq(doctors.userId, userRow.id)).limit(1);
  const [staffRow] = await db.select().from(staff).where(eq(staff.userId, userRow.id)).limit(1);
  const [membership] = await db
    .select()
    .from(clinicMembers)
    .where(eq(clinicMembers.userId, userRow.id))
    .limit(1);

  const clinicId = doctorRow?.clinicId ?? staffRow?.clinicId ?? membership?.clinicId ?? null;

  return {
    user: userRow,
    doctor: doctorRow ?? null,
    staffProfile: staffRow ?? null,
    clinicId,
    role: userRow.role,
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    const cookieToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    let bearerToken = '';
    if (authHeader && authHeader.startsWith('Bearer ')) {
      bearerToken = authHeader.slice('Bearer '.length).trim();
    }

    const token = bearerToken || cookieToken || '';
    const usingCookieOnly = !bearerToken && Boolean(cookieToken);

    if (!token) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }

    if (
      usingCookieOnly &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase()) &&
      !isAllowedMutationOrigin(req)
    ) {
      res.status(403).json({ error: 'Origine de requête non autorisée.' });
      return;
    }

    let userRow: typeof users.$inferSelect | undefined;
    let tokenIssuedAtMs = Date.now();

    if (token.startsWith('ms.')) {
      const parsed = verifySessionToken(token);
      if (!parsed) {
        res.status(401).json({ error: 'Session expirée ou invalide.' });
        return;
      }
      tokenIssuedAtMs = parsed.iat ?? 0;
      const [found] = await db.select().from(users).where(eq(users.id, parsed.userId)).limit(1);
      userRow = found;
    } else {
      // Verify Firebase ID Token
      const decoded = await adminAuth.verifyIdToken(token);
      tokenIssuedAtMs = (decoded.auth_time || decoded.iat || 0) * 1000;
      const [found] = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
      if (found) {
        userRow = found;
      } else if (decoded.email) {
        // Also check by email to link existing account safely
        const [byEmail] = await db
          .select()
          .from(users)
          .where(eq(users.email, decoded.email.toLowerCase()))
          .limit(1);
        userRow = byEmail;
      }
    }

    if (!userRow) {
      res.status(401).json({ error: 'Compte utilisateur introuvable. Veuillez terminer votre inscription.' });
      return;
    }

    if (userRow.sessionRevokedAt && tokenIssuedAtMs <= userRow.sessionRevokedAt.getTime()) {
      res.status(401).json({ error: 'Session révoquée à distance. Veuillez vous reconnecter.' });
      return;
    }

    if (userRow.accountStatus === 'suspended' || userRow.accountStatus === 'disabled') {
      res.status(403).json({
        error: 'Votre compte est suspendu ou désactivé. Contactez un administrateur.',
      });
      return;
    }

    req.authContext = await buildAuthContext(userRow);
    req.authViaCookie = usingCookieOnly;
    next();
  } catch (err) {
    console.error('Auth verification failed:', err);
    res.status(401).json({ error: 'Jeton d’authentification invalide ou expiré.' });
  }
};

export const requireRoles = (...allowedRoles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const ctx = req.authContext;
    if (!ctx) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }
    if (!allowedRoles.includes(ctx.role)) {
      void createSecurityAlert({
        userId: ctx.user.id,
        targetEmail: ctx.user.email,
        anomalyType: 'Tentative d’accès non autorisée',
        severity: ctx.role === 'super_admin' ? 'low' : 'high',
        description: `Le compte ${ctx.user.email} (rôle: ${ctx.role}) a tenté d'accéder à ${req.method} ${req.originalUrl}.`,
      });
      res.status(403).json({ error: 'Permissions insuffisantes pour cette action.' });
      return;
    }
    next();
  };
};
