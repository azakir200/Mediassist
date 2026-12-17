import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { count, desc, eq, gte } from 'drizzle-orm';
import { adminAuth } from '../../lib/firebase-admin.ts';
import { db } from '../../db/index.ts';
import {
  authTokens,
  clinicMembers,
  clinics,
  doctors,
  notifications,
  patients,
  staff,
  users,
} from '../../db/schema.ts';
import {
  generateTotpSecret,
  getOtpAuthUri,
  hashPassword,
  hashToken,
  signSessionToken,
  verifyPassword,
  verifyTotpCode,
} from '../crypto.ts';
import {
  SESSION_COOKIE_NAME,
  createSecurityAlert,
  isAllowedMutationOrigin,
  logAudit,
  requireAuth,
  type AuthRequest,
} from '../middleware.ts';
import { ensureReferenceCatalog } from '../medicationsSeed.ts';
import { emitRealtimeEvent } from '../realtime.ts';

const ALLOWED_SIGNUP_ROLES = ['doctor', 'staff', 'clinic_admin', 'patient'] as const;

const SESSION_COOKIE_OPTS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

function sanitizeUser(u: typeof users.$inferSelect) {
  const { passwordHash: _ph, mfaSecret: _ms, ...safe } = u;
  return safe;
}

async function detectRapidRegistrations(email: string) {
  try {
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
    const [{ recentCount }] = await db
      .select({ recentCount: count() })
      .from(users)
      .where(gte(users.createdAt, tenMinAgo));
    if (recentCount >= 5) {
      await createSecurityAlert({
        targetEmail: email,
        anomalyType: 'Multiples inscriptions suspectes',
        severity: 'high',
        description: `${recentCount} inscriptions détectées en moins de 10 minutes (dernier compte : ${email}).`,
      });
    }
  } catch (e) {
    console.error('Anomaly check failed:', e);
  }
}

export function registerAuthRoutes(app: Express): void {
  // Public clinic list for joining an existing clinic during onboarding/patient booking
  app.get('/api/clinics/public', async (_req: Request, res: Response) => {
    try {
      await ensureReferenceCatalog();
      const rows = await db
        .select({
          id: clinics.id,
          name: clinics.name,
          specialty: clinics.specialty,
          address: clinics.address,
          phone: clinics.phone,
        })
        .from(clinics)
        .orderBy(desc(clinics.id));
      res.json({ clinics: rows });
    } catch (err) {
      console.error('Failed to list public clinics:', err);
      res.status(500).json({ error: 'Impossible de charger la liste des cabinets.' });
    }
  });

  // Public registration (never allows super_admin)
  app.post('/api/auth/register', async (req: Request, res: Response) => {
    try {
      await ensureReferenceCatalog();
      const body = req.body as Record<string, unknown>;
      const email = String(body['email'] || '').trim().toLowerCase();
      const password = String(body['password'] || '');
      const firstName = String(body['firstName'] || '').trim();
      const lastName = String(body['lastName'] || '').trim();
      const requestedRole = String(body['role'] || 'doctor').trim();
      const phone = String(body['phone'] || '').trim();
      const clinicName = String(body['clinicName'] || '').trim();
      const clinicIdInput = body['clinicId'] ? Number(body['clinicId']) : null;
      const specialty = String(body['specialty'] || 'Médecine Générale').trim();
      const rppsNumber = String(body['rppsNumber'] || '').trim();

      if (!email || !email.includes('@') || password.length < 8 || !firstName || !lastName) {
        res.status(400).json({
          error: 'Prénom, nom, email valide et mot de passe (min. 8 caractères) sont requis.',
        });
        return;
      }

      if (requestedRole === 'super_admin') {
        await createSecurityAlert({
          targetEmail: email,
          anomalyType: 'Tentative d’escalade de privilèges',
          severity: 'critical',
          description: `Tentative d'inscription directe avec le rôle super_admin pour ${email}.`,
        });
        res.status(403).json({
          error: 'Le rôle Super Administrateur ne peut jamais être attribué lors de l’inscription.',
        });
        return;
      }

      const role = ALLOWED_SIGNUP_ROLES.includes(requestedRole as (typeof ALLOWED_SIGNUP_ROLES)[number])
        ? requestedRole
        : 'doctor';

      const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (existing) {
        res.status(409).json({ error: 'Un compte existe déjà avec cette adresse email.' });
        return;
      }

      const uid = `local_${crypto.randomUUID()}`;
      const passwordHash = hashPassword(password);

      const [newUser] = await db
        .insert(users)
        .values({
          uid,
          email,
          firstName,
          lastName,
          phone,
          role,
          accountStatus: 'active',
          authProvider: 'email',
          emailVerified: false,
          passwordHash,
          professionalInfo: { specialty, rppsNumber, clinicName },
          lastLoginAt: new Date(),
        })
        .returning();

      let targetClinicId: number | null = clinicIdInput;
      if (!targetClinicId && (role === 'doctor' || role === 'clinic_admin' || role === 'staff')) {
        const [createdClinic] = await db
          .insert(clinics)
          .values({
            name: clinicName || `Cabinet Dr. ${lastName}`,
            specialty,
            email,
            phone,
          })
          .returning();
        targetClinicId = createdClinic!.id;
      }

      if (targetClinicId && (role === 'doctor' || role === 'clinic_admin' || role === 'staff')) {
        await db.insert(clinicMembers).values({
          clinicId: targetClinicId,
          userId: newUser!.id,
          role,
          permissionsJson:
            role === 'clinic_admin'
              ? ['manage_clinic', 'manage_staff', 'manage_billing', 'view_appointments']
              : role === 'doctor'
                ? ['manage_patients', 'consultations', 'prescriptions', 'documents', 'billing']
                : ['manage_appointments', 'register_patients', 'manage_billing'],
        });

        if (role === 'doctor' || role === 'clinic_admin') {
          await db.insert(doctors).values({
            userId: newUser!.id,
            clinicId: targetClinicId,
            specialty,
            rppsNumber,
            consultationFee: '30.00',
          });
        } else if (role === 'staff') {
          await db.insert(staff).values({
            userId: newUser!.id,
            clinicId: targetClinicId,
            position: 'Secrétaire médicale',
          });
        }
      } else if (role === 'patient') {
        // Link or create patient record if clinic selected
        const existingPatient = await db
          .select()
          .from(patients)
          .where(eq(patients.email, email))
          .limit(1);
        if (existingPatient[0]) {
          await db
            .update(patients)
            .set({ userId: newUser!.id })
            .where(eq(patients.id, existingPatient[0].id));
        } else if (targetClinicId) {
          await db.insert(patients).values({
            clinicId: targetClinicId,
            userId: newUser!.id,
            firstName,
            lastName,
            email,
            phone,
            dateOfBirth: String(body['dateOfBirth'] || '1990-01-01'),
            consentSigned: true,
            consentDate: new Date().toISOString().slice(0, 10),
          });
        }
      }

      // Create email verification token
      const rawVerifyToken = crypto.randomBytes(24).toString('hex');
      await db.insert(authTokens).values({
        userId: newUser!.id,
        tokenHash: hashToken(rawVerifyToken),
        tokenType: 'email_verify',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      await db.insert(notifications).values({
        clinicId: targetClinicId,
        userId: newUser!.id,
        title: 'Bienvenue sur MediAssist AI',
        message: 'Veuillez vérifier votre adresse email pour sécuriser l’ensemble de vos accès.',
        type: 'system',
      });

      await detectRapidRegistrations(email);
      await logAudit({
        clinicId: targetClinicId,
        actorUserId: newUser!.id,
        actorEmail: email,
        actorRole: role,
        action: 'REGISTER',
        resourceType: 'user',
        resourceId: newUser!.id,
        req,
      });

      const sessionToken = signSessionToken({
        userId: newUser!.id,
        uid: newUser!.uid,
        role: newUser!.role,
      });

      res.cookie(SESSION_COOKIE_NAME, sessionToken, {
        ...SESSION_COOKIE_OPTS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.status(201).json({
        user: sanitizeUser(newUser!),
        sessionToken,
        verificationToken: rawVerifyToken,
      });
    } catch (err) {
      console.error('Register error:', err);
      res.status(500).json({ error: 'Erreur lors de la création du compte.' });
    }
  });

  // Email/password login
  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      await ensureReferenceCatalog();
      const body = req.body as Record<string, unknown>;
      const email = String(body['email'] || '').trim().toLowerCase();
      const password = String(body['password'] || '');

      if (!email || !password) {
        res.status(400).json({ error: 'Email et mot de passe requis.' });
        return;
      }

      const [userRow] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (!userRow || !verifyPassword(password, userRow.passwordHash)) {
        if (userRow) {
          const newCount = (userRow.failedLoginCount || 0) + 1;
          await db
            .update(users)
            .set({ failedLoginCount: newCount })
            .where(eq(users.id, userRow.id));
          if (newCount >= 3) {
            await createSecurityAlert({
              userId: userRow.id,
              targetEmail: email,
              anomalyType: 'Tentatives répétées de connexion échouées',
              severity: newCount >= 5 ? 'critical' : 'high',
              description: `${newCount} tentatives de connexion échouées consécutives sur le compte ${email}.`,
            });
          }
        }
        res.status(401).json({ error: 'Identifiants invalides.' });
        return;
      }

      if (userRow.role === 'super_admin') {
        res.status(403).json({
          error: 'Les comptes Super Administrateur doivent utiliser le portail de connexion sécurisé MFA.',
        });
        return;
      }

      if (userRow.accountStatus === 'suspended' || userRow.accountStatus === 'disabled') {
        res.status(403).json({ error: 'Ce compte est suspendu ou désactivé.' });
        return;
      }

      const [updated] = await db
        .update(users)
        .set({ lastLoginAt: new Date(), failedLoginCount: 0 })
        .where(eq(users.id, userRow.id))
        .returning();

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
        action: 'LOGIN_PASSWORD',
        resourceType: 'user',
        resourceId: userRow.id,
        req,
      });

      res.json({
        user: sanitizeUser(updated!),
        sessionToken,
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Erreur lors de la connexion.' });
    }
  });

  // Sync Firebase Auth user (Google Login via Firebase popup)
  app.post('/api/auth/firebase-sync', async (req: Request, res: Response) => {
    try {
      await ensureReferenceCatalog();
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Jeton Firebase manquant.' });
        return;
      }
      const idToken = authHeader.slice('Bearer '.length).trim();
      const decoded = await adminAuth.verifyIdToken(idToken);
      const email = (decoded.email || '').toLowerCase();
      if (!email) {
        res.status(400).json({ error: 'Adresse email absente du profil Google.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const requestedRole = String(body['role'] || 'doctor');
      if (requestedRole === 'super_admin') {
        await createSecurityAlert({
          targetEmail: email,
          anomalyType: 'Tentative d’escalade de privilèges OAuth',
          severity: 'critical',
          description: `Tentative d'attribution du rôle super_admin via OAuth pour ${email}.`,
        });
        res.status(403).json({ error: 'Rôle non autorisé.' });
        return;
      }

      const safeRole = ALLOWED_SIGNUP_ROLES.includes(requestedRole as (typeof ALLOWED_SIGNUP_ROLES)[number])
        ? requestedRole
        : 'doctor';

      const [existingByUid] = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
      const [existingByEmail] = existingByUid
        ? [existingByUid]
        : await db.select().from(users).where(eq(users.email, email)).limit(1);

      let userRow = existingByEmail;
      let isNewUser = false;

      if (!userRow) {
        const displayName = String(decoded.name || email.split('@')[0] || 'Utilisateur');
        const parts = displayName.split(' ');
        const firstName = parts[0] || 'Utilisateur';
        const lastName = parts.slice(1).join(' ') || '';

        const [created] = await db
          .insert(users)
          .values({
            uid: decoded.uid,
            email,
            firstName,
            lastName,
            avatarUrl: decoded.picture || '',
            role: safeRole,
            accountStatus: 'active',
            authProvider: 'google',
            emailVerified: Boolean(decoded.email_verified),
            lastLoginAt: new Date(),
          })
          .returning();
        userRow = created!;
        isNewUser = true;
        await detectRapidRegistrations(email);
      } else {
        if (userRow.accountStatus === 'suspended' || userRow.accountStatus === 'disabled') {
          res.status(403).json({ error: 'Compte suspendu ou désactivé.' });
          return;
        }
        const [updated] = await db
          .update(users)
          .set({
            uid: userRow.uid.startsWith('local_') ? decoded.uid : userRow.uid,
            avatarUrl: userRow.avatarUrl || decoded.picture || '',
            emailVerified: userRow.emailVerified || Boolean(decoded.email_verified),
            lastLoginAt: new Date(),
            failedLoginCount: 0,
          })
          .where(eq(users.id, userRow.id))
          .returning();
        userRow = updated!;
      }

      const [membership] = await db
        .select()
        .from(clinicMembers)
        .where(eq(clinicMembers.userId, userRow.id))
        .limit(1);

      const needsOnboarding =
        userRow.role !== 'super_admin' && userRow.role !== 'patient' && !membership;

      await logAudit({
        clinicId: membership?.clinicId ?? null,
        actorUserId: userRow.id,
        actorEmail: userRow.email,
        actorRole: userRow.role,
        action: 'LOGIN_GOOGLE',
        resourceType: 'user',
        resourceId: userRow.id,
        req,
      });

      res.json({
        user: sanitizeUser(userRow),
        isNewUser,
        needsOnboarding,
      });
    } catch (err) {
      console.error('Firebase sync error:', err);
      res.status(401).json({ error: 'Échec de vérification du jeton Google/Firebase.' });
    }
  });

  // Complete clinic/role onboarding for OAuth users
  app.post('/api/auth/complete-onboarding', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const ctx = req.authContext!;
      if (ctx.role === 'super_admin') {
        res.status(403).json({ error: 'Action non applicable.' });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const requestedRole = String(body['role'] || ctx.role);
      if (requestedRole === 'super_admin') {
        res.status(403).json({ error: 'Rôle super_admin interdit.' });
        return;
      }

      const role = ALLOWED_SIGNUP_ROLES.includes(requestedRole as (typeof ALLOWED_SIGNUP_ROLES)[number])
        ? requestedRole
        : 'doctor';
      const firstName = String(body['firstName'] || ctx.user.firstName).trim();
      const lastName = String(body['lastName'] || ctx.user.lastName).trim();
      const specialty = String(body['specialty'] || 'Médecine Générale').trim();
      const rppsNumber = String(body['rppsNumber'] || '').trim();
      const clinicName = String(body['clinicName'] || `Cabinet Dr. ${lastName || firstName}`).trim();
      const clinicIdInput = body['clinicId'] ? Number(body['clinicId']) : null;

      await db
        .update(users)
        .set({
          role,
          firstName,
          lastName,
          professionalInfo: { specialty, rppsNumber, clinicName },
          updatedAt: new Date(),
        })
        .where(eq(users.id, ctx.user.id));

      let targetClinicId = clinicIdInput || ctx.clinicId;
      if (!targetClinicId && role !== 'patient') {
        const [newClinic] = await db
          .insert(clinics)
          .values({ name: clinicName, specialty, email: ctx.user.email })
          .returning();
        targetClinicId = newClinic!.id;
      }

      if (targetClinicId && role !== 'patient') {
        const [existingMem] = await db
          .select()
          .from(clinicMembers)
          .where(eq(clinicMembers.userId, ctx.user.id))
          .limit(1);
        if (!existingMem) {
          await db.insert(clinicMembers).values({
            clinicId: targetClinicId,
            userId: ctx.user.id,
            role,
            permissionsJson: ['full_role_access'],
          });
        }
        if ((role === 'doctor' || role === 'clinic_admin') && !ctx.doctor) {
          await db.insert(doctors).values({
            userId: ctx.user.id,
            clinicId: targetClinicId,
            specialty,
            rppsNumber,
            consultationFee: '30.00',
          });
        } else if (role === 'staff' && !ctx.staffProfile) {
          await db.insert(staff).values({
            userId: ctx.user.id,
            clinicId: targetClinicId,
            position: 'Secrétaire médicale',
          });
        }
      } else if (role === 'patient' && targetClinicId) {
        const [existingPat] = await db
          .select()
          .from(patients)
          .where(eq(patients.userId, ctx.user.id))
          .limit(1);
        if (!existingPat) {
          await db.insert(patients).values({
            clinicId: targetClinicId,
            userId: ctx.user.id,
            firstName,
            lastName,
            email: ctx.user.email,
            dateOfBirth: String(body['dateOfBirth'] || '1990-01-01'),
            consentSigned: true,
            consentDate: new Date().toISOString().slice(0, 10),
          });
        }
      }

      const [updatedUser] = await db.select().from(users).where(eq(users.id, ctx.user.id)).limit(1);
      res.json({ user: sanitizeUser(updatedUser!), clinicId: targetClinicId });
    } catch (err) {
      console.error('Onboarding error:', err);
      res.status(500).json({ error: 'Erreur lors de la finalisation du profil.' });
    }
  });

  // Verify email token
  app.post('/api/auth/verify-email', async (req: Request, res: Response) => {
    try {
      const token = String((req.body as Record<string, unknown>)['token'] || '').trim();
      if (!token) {
        res.status(400).json({ error: 'Jeton de vérification manquant.' });
        return;
      }
      const tokenHash = hashToken(token);
      const [record] = await db
        .select()
        .from(authTokens)
        .where(eq(authTokens.tokenHash, tokenHash))
        .limit(1);

      if (!record || record.tokenType !== 'email_verify' || record.usedAt || record.expiresAt <= new Date()) {
        res.status(400).json({ error: 'Jeton de vérification invalide ou expiré.' });
        return;
      }

      await db.update(authTokens).set({ usedAt: new Date() }).where(eq(authTokens.id, record.id));
      await db
        .update(users)
        .set({ emailVerified: true, updatedAt: new Date() })
        .where(eq(users.id, record.userId));

      res.json({ verified: true });
    } catch (err) {
      console.error('Email verify error:', err);
      res.status(500).json({ error: 'Impossible de vérifier l’adresse email.' });
    }
  });

  app.post('/api/auth/resend-verification', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const rawToken = crypto.randomBytes(24).toString('hex');
      await db.insert(authTokens).values({
        userId: req.authContext!.user.id,
        tokenHash: hashToken(rawToken),
        tokenType: 'email_verify',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      res.json({ verificationToken: rawToken, message: 'Nouveau jeton de vérification généré.' });
    } catch (err) {
      console.error('Resend verification error:', err);
      res.status(500).json({ error: 'Erreur lors de la génération du jeton.' });
    }
  });

  // Forgot & Reset Password
  app.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
    try {
      const email = String((req.body as Record<string, unknown>)['email'] || '')
        .trim()
        .toLowerCase();
      if (!email) {
        res.status(400).json({ error: 'Adresse email requise.' });
        return;
      }
      const [userRow] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (!userRow) {
        res.json({
          message: 'Si un compte correspond à cet email, une demande de réinitialisation a été créée.',
        });
        return;
      }

      const rawToken = crypto.randomBytes(24).toString('hex');
      await db.insert(authTokens).values({
        userId: userRow.id,
        tokenHash: hashToken(rawToken),
        tokenType: 'password_reset',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      });

      await logAudit({
        actorUserId: userRow.id,
        actorEmail: userRow.email,
        actorRole: userRow.role,
        action: 'PASSWORD_RESET_REQUESTED',
        resourceType: 'user',
        resourceId: userRow.id,
        req,
      });

      res.json({
        message: 'Jeton de réinitialisation généré (valide 1 heure).',
        resetToken: rawToken,
      });
    } catch (err) {
      console.error('Forgot password error:', err);
      res.status(500).json({ error: 'Erreur lors de la demande de réinitialisation.' });
    }
  });

  app.post('/api/auth/reset-password', async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      const token = String(body['token'] || '').trim();
      const newPassword = String(body['newPassword'] || '');
      if (!token || newPassword.length < 8) {
        res.status(400).json({ error: 'Jeton et nouveau mot de passe (min. 8 caractères) requis.' });
        return;
      }

      const [record] = await db
        .select()
        .from(authTokens)
        .where(eq(authTokens.tokenHash, hashToken(token)))
        .limit(1);

      if (!record || record.tokenType !== 'password_reset' || record.usedAt || record.expiresAt <= new Date()) {
        res.status(400).json({ error: 'Jeton de réinitialisation invalide ou expiré.' });
        return;
      }

      await db.update(authTokens).set({ usedAt: new Date() }).where(eq(authTokens.id, record.id));
      await db
        .update(users)
        .set({ passwordHash: hashPassword(newPassword), failedLoginCount: 0, updatedAt: new Date() })
        .where(eq(users.id, record.userId));

      res.json({ ok: true });
    } catch (err) {
      console.error('Reset password error:', err);
      res.status(500).json({ error: 'Impossible de réinitialiser le mot de passe.' });
    }
  });

  // Current user profile & clinic info
  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const ctx = req.authContext!;
      let clinicInfo = null;
      if (ctx.clinicId) {
        const [c] = await db.select().from(clinics).where(eq(clinics.id, ctx.clinicId)).limit(1);
        clinicInfo = c ?? null;
      }
      const [membership] = await db
        .select()
        .from(clinicMembers)
        .where(eq(clinicMembers.userId, ctx.user.id))
        .limit(1);
      const needsOnboarding =
        ctx.role !== 'super_admin' && ctx.role !== 'patient' && !membership;

      res.json({
        user: sanitizeUser(ctx.user),
        doctor: ctx.doctor,
        staff: ctx.staffProfile,
        clinic: clinicInfo,
        needsOnboarding,
      });
    } catch (err) {
      console.error('Failed to get /api/auth/me:', err);
      res.status(500).json({ error: 'Impossible de charger le profil utilisateur.' });
    }
  });

  app.patch('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const ctx = req.authContext!;
      const body = req.body as Record<string, unknown>;
      const updates: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
      if (typeof body['firstName'] === 'string') updates.firstName = body['firstName'].trim();
      if (typeof body['lastName'] === 'string') updates.lastName = body['lastName'].trim();
      if (typeof body['phone'] === 'string') updates.phone = body['phone'].trim();
      if (typeof body['avatarUrl'] === 'string') updates.avatarUrl = body['avatarUrl'];

      const [updatedUser] = await db
        .update(users)
        .set(updates)
        .where(eq(users.id, ctx.user.id))
        .returning();

      if (ctx.doctor) {
        const docUpdates: Partial<typeof doctors.$inferInsert> = {};
        if (typeof body['specialty'] === 'string') docUpdates.specialty = body['specialty'].trim();
        if (typeof body['rppsNumber'] === 'string') docUpdates.rppsNumber = body['rppsNumber'].trim();
        if (typeof body['licenseNumber'] === 'string') docUpdates.licenseNumber = body['licenseNumber'].trim();
        if (typeof body['consultationFee'] === 'string' || typeof body['consultationFee'] === 'number') {
          docUpdates.consultationFee = String(body['consultationFee']);
        }
        if (typeof body['bio'] === 'string') docUpdates.bio = body['bio'];
        if (typeof body['signatureDataUrl'] === 'string') docUpdates.signatureDataUrl = body['signatureDataUrl'];
        if (body['workingHoursJson'] && typeof body['workingHoursJson'] === 'object') {
          docUpdates.workingHoursJson = body['workingHoursJson'] as Record<string, unknown>;
        }
        if (Object.keys(docUpdates).length > 0) {
          await db.update(doctors).set(docUpdates).where(eq(doctors.id, ctx.doctor.id));
        }
      }

      await logAudit({
        clinicId: ctx.clinicId,
        actorUserId: ctx.user.id,
        actorEmail: ctx.user.email,
        actorRole: ctx.role,
        action: 'UPDATE_PROFILE',
        resourceType: 'user',
        resourceId: ctx.user.id,
        req,
      });

      res.json({ user: sanitizeUser(updatedUser!) });
    } catch (err) {
      console.error('Update profile error:', err);
      res.status(500).json({ error: 'Erreur lors de la mise à jour du profil.' });
    }
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    if (!isAllowedMutationOrigin(req)) {
      res.status(403).json({ error: 'Origine refusée.' });
      return;
    }
    res.clearCookie(SESSION_COOKIE_NAME, SESSION_COOKIE_OPTS);
    res.json({ ok: true });
  });

  app.post('/api/auth/revoke-all-sessions', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const ctx = req.authContext!;
      const now = new Date();
      await db
        .update(users)
        .set({ sessionRevokedAt: now, updatedAt: now })
        .where(eq(users.id, ctx.user.id));

      if (!ctx.user.uid.startsWith('local_') && !ctx.user.uid.startsWith('sadmin_') && !ctx.user.uid.startsWith('ms_')) {
        try {
          await adminAuth.revokeRefreshTokens(ctx.user.uid);
        } catch {
          // ignore if Firebase user does not exist for local/MS accounts
        }
      }

      emitRealtimeEvent({
        type: 'session:revoked',
        targetUserId: ctx.user.id,
        title: 'Déconnexion à distance',
        message: 'Toutes vos sessions actives ont été révoquées.',
      });

      await logAudit({
        clinicId: ctx.clinicId,
        actorUserId: ctx.user.id,
        actorEmail: ctx.user.email,
        actorRole: ctx.role,
        action: 'REVOKE_ALL_SESSIONS',
        resourceType: 'user',
        resourceId: ctx.user.id,
        req,
      });

      res.clearCookie(SESSION_COOKIE_NAME, SESSION_COOKIE_OPTS);
      res.json({ ok: true, revokedAt: now.toISOString() });
    } catch (err) {
      console.error('Revoke sessions error:', err);
      res.status(500).json({ error: 'Impossible de révoquer les sessions à distance.' });
    }
  });

  // =========================================================================
  // SEPARATE SUPER ADMIN AUTHENTICATION PORTAL (Mandatory TOTP MFA)
  // =========================================================================
  app.get('/api/superadmin/auth/status', async (_req: Request, res: Response) => {
    try {
      const [{ adminCount }] = await db
        .select({ adminCount: count() })
        .from(users)
        .where(eq(users.role, 'super_admin'));
      res.json({
        hasSuperAdmin: adminCount > 0,
        passcodeConfigured: Boolean(process.env['ADMIN_BOOTSTRAP_PASSCODE']),
      });
    } catch (err) {
      console.error('Superadmin status error:', err);
      res.status(500).json({ error: 'Impossible de vérifier le statut administrateur.' });
    }
  });

  app.post('/api/superadmin/auth/bootstrap', async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      const email = String(body['email'] || '').trim().toLowerCase();
      const password = String(body['password'] || '');
      const firstName = String(body['firstName'] || 'Super').trim();
      const lastName = String(body['lastName'] || 'Admin').trim();
      const passcode = String(body['passcode'] || '');

      const [{ adminCount }] = await db
        .select({ adminCount: count() })
        .from(users)
        .where(eq(users.role, 'super_admin'));

      const envPasscode = process.env['ADMIN_BOOTSTRAP_PASSCODE'];
      if (adminCount > 0) {
        res.status(403).json({
          error: 'Un Super Administrateur existe déjà. La création manuelle initiale est verrouillée.',
        });
        return;
      }
      if (envPasscode && passcode !== envPasscode) {
        res.status(403).json({ error: 'Code d’amorçage administrateur incorrect.' });
        return;
      }

      if (!email || password.length < 10) {
        res.status(400).json({
          error: 'Email valide et mot de passe robuste (min. 10 caractères) requis.',
        });
        return;
      }

      const totpSecret = generateTotpSecret();
      const [adminUser] = await db
        .insert(users)
        .values({
          uid: `sadmin_${crypto.randomUUID()}`,
          email,
          firstName,
          lastName,
          role: 'super_admin',
          accountStatus: 'active',
          authProvider: 'email',
          emailVerified: true,
          passwordHash: hashPassword(password),
          mfaEnabled: true,
          mfaSecret: totpSecret,
          lastLoginAt: new Date(),
        })
        .returning();

      await logAudit({
        actorUserId: adminUser!.id,
        actorEmail: email,
        actorRole: 'super_admin',
        action: 'SUPER_ADMIN_BOOTSTRAP',
        resourceType: 'user',
        resourceId: adminUser!.id,
        req,
      });

      res.status(201).json({
        message: 'Super Administrateur créé. Enregistrez la clé TOTP dans votre application d’authentification.',
        totpSecret,
        otpAuthUri: getOtpAuthUri(email, totpSecret),
        email,
      });
    } catch (err) {
      console.error('Superadmin bootstrap error:', err);
      res.status(500).json({ error: 'Erreur lors de la création du Super Administrateur.' });
    }
  });

  app.post('/api/superadmin/auth/login', async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      const email = String(body['email'] || '').trim().toLowerCase();
      const password = String(body['password'] || '');
      const totpCode = String(body['totpCode'] || '').trim();

      const [adminUser] = await db
        .select()
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (!adminUser || adminUser.role !== 'super_admin' || !verifyPassword(password, adminUser.passwordHash)) {
        await createSecurityAlert({
          userId: adminUser?.id ?? null,
          targetEmail: email,
          anomalyType: 'Échec de connexion Super Administrateur',
          severity: 'critical',
          description: `Tentative de connexion échouée au portail Super Administrateur pour ${email}.`,
        });
        res.status(401).json({ error: 'Identifiants Super Administrateur invalides.' });
        return;
      }

      if (!verifyTotpCode(adminUser.mfaSecret, totpCode)) {
        await createSecurityAlert({
          userId: adminUser.id,
          targetEmail: email,
          anomalyType: 'Code MFA invalide sur portail Super Administrateur',
          severity: 'high',
          description: `Code d'authentification multifacteur invalide saisi pour ${email}.`,
        });
        res.status(401).json({ error: 'Code MFA TOTP invalide ou expiré (6 chiffres).' });
        return;
      }

      const [updated] = await db
        .update(users)
        .set({ lastLoginAt: new Date(), failedLoginCount: 0 })
        .where(eq(users.id, adminUser.id))
        .returning();

      const sessionToken = signSessionToken(
        { userId: adminUser.id, uid: adminUser.uid, role: 'super_admin' },
        12 * 60 * 60 * 1000,
      );

      res.cookie(SESSION_COOKIE_NAME, sessionToken, {
        ...SESSION_COOKIE_OPTS,
        maxAge: 12 * 60 * 60 * 1000,
      });

      await logAudit({
        actorUserId: adminUser.id,
        actorEmail: adminUser.email,
        actorRole: 'super_admin',
        action: 'SUPER_ADMIN_LOGIN_MFA',
        resourceType: 'user',
        resourceId: adminUser.id,
        req,
      });

      res.json({
        user: sanitizeUser(updated!),
        sessionToken,
      });
    } catch (err) {
      console.error('Superadmin login error:', err);
      res.status(500).json({ error: 'Erreur lors de la connexion administrateur.' });
    }
  });
}
