import type { Express, Response } from 'express';
import { count, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  clinics,
  doctors,
  notifications,
  patients,
  platformConfig,
  platformIncidents,
  securityAlerts,
  users,
} from '../../db/schema.ts';
import { runMedicalTextInteraction } from '../gemini.ts';
import { logAudit, requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';

// NOTE: Super Admin NEVER accesses confidential clinical patient content
// (no consultations, medical_records, prescriptions, doctorPrivateNotes, labResults).
export function registerSuperAdminRoutes(app: Express): void {
  app.get(
    '/api/superadmin/overview',
    requireAuth,
    requireRoles('super_admin'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const [allUsers, allClinics, allAlerts, allIncidents, [{ patientTotal }]] =
          await Promise.all([
            db
              .select({
                id: users.id,
                email: users.email,
                firstName: users.firstName,
                lastName: users.lastName,
                role: users.role,
                accountStatus: users.accountStatus,
                authProvider: users.authProvider,
                emailVerified: users.emailVerified,
                professionalInfo: users.professionalInfo,
                lastLoginAt: users.lastLoginAt,
                failedLoginCount: users.failedLoginCount,
                createdAt: users.createdAt,
              })
              .from(users)
              .orderBy(desc(users.createdAt)),
            db.select().from(clinics).orderBy(desc(clinics.createdAt)),
            db.select().from(securityAlerts).orderBy(desc(securityAlerts.createdAt)),
            db.select().from(platformIncidents).orderBy(desc(platformIncidents.createdAt)),
            db.select({ patientTotal: count() }).from(patients),
          ]);

        const now = new Date();
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const startOfWeek = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

        const stats = {
          totalUsers: allUsers.length,
          doctorsCount: allUsers.filter((u) => u.role === 'doctor' || u.role === 'clinic_admin').length,
          staffCount: allUsers.filter((u) => u.role === 'staff').length,
          patientsAccountsCount: allUsers.filter((u) => u.role === 'patient').length,
          totalPatientRecords: patientTotal,
          clinicsCount: allClinics.length,
          newToday: allUsers.filter((u) => new Date(u.createdAt) >= startOfToday).length,
          newThisWeek: allUsers.filter((u) => new Date(u.createdAt) >= startOfWeek).length,
          newThisMonth: allUsers.filter((u) => new Date(u.createdAt) >= startOfMonth).length,
          activeAccounts: allUsers.filter((u) => u.accountStatus === 'active').length,
          suspendedAccounts: allUsers.filter(
            (u) => u.accountStatus === 'suspended' || u.accountStatus === 'disabled',
          ).length,
          recentLogins24h: allUsers.filter(
            (u) => u.lastLoginAt && new Date(u.lastLoginAt) >= oneDayAgo,
          ).length,
          openSecurityAlerts: allAlerts.filter((a) => a.status !== 'resolved').length,
          openIncidents: allIncidents.filter((i) => i.status !== 'resolved').length,
        };

        // 7-day registration trend
        const registrationTrend = [];
        for (let i = 6; i >= 0; i--) {
          const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
          const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
          const countForDay = allUsers.filter((u) => {
            const c = new Date(u.createdAt);
            return c >= dayStart && c < dayEnd;
          }).length;
          registrationTrend.push({
            day: dayStart.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }),
            registrations: countForDay,
          });
        }

        res.json({
          stats,
          registrationTrend,
          users: allUsers,
          clinics: allClinics,
          alerts: allAlerts,
          incidents: allIncidents,
        });
      } catch (err) {
        console.error('Superadmin overview error:', err);
        res.status(500).json({ error: 'Impossible de charger la console Super Administrateur.' });
      }
    },
  );

  // Manage user status / role (never exposes passwordHash or mfaSecret)
  app.patch(
    '/api/superadmin/users/:id',
    requireAuth,
    requireRoles('super_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const targetId = Number(req.params['id']);
        const b = req.body as Record<string, unknown>;

        const [target] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
        if (!target) {
          res.status(404).json({ error: 'Utilisateur introuvable.' });
          return;
        }

        const updates: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
        if (typeof b['accountStatus'] === 'string') {
          updates.accountStatus = b['accountStatus'];
        }
        if (typeof b['role'] === 'string' && b['role'] !== 'super_admin') {
          updates.role = b['role'];
        }
        if (typeof b['emailVerified'] === 'boolean') {
          updates.emailVerified = b['emailVerified'];
        }

        const [updated] = await db
          .update(users)
          .set(updates)
          .where(eq(users.id, targetId))
          .returning({
            id: users.id,
            email: users.email,
            role: users.role,
            accountStatus: users.accountStatus,
            emailVerified: users.emailVerified,
          });

        await logAudit({
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: 'super_admin',
          action: 'ADMIN_UPDATE_USER',
          resourceType: 'user',
          resourceId: targetId,
          details: updates as Record<string, unknown>,
          req,
        });

        res.json({ user: updated });
      } catch (err) {
        console.error('Superadmin update user error:', err);
        res.status(500).json({ error: 'Impossible de modifier l’utilisateur.' });
      }
    },
  );

  // Security alerts workflow + AI anomaly explanation (non-accusatory)
  app.patch(
    '/api/superadmin/alerts/:id',
    requireAuth,
    requireRoles('super_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const id = Number(req.params['id']);
        const status = String((req.body as Record<string, unknown>)['status'] || 'investigating');
        const [updated] = await db
          .update(securityAlerts)
          .set({
            status,
            resolvedByUserId: status === 'resolved' ? ctx.user.id : null,
            updatedAt: new Date(),
          })
          .where(eq(securityAlerts.id, id))
          .returning();

        await logAudit({
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: 'super_admin',
          action: 'ADMIN_UPDATE_SECURITY_ALERT',
          resourceType: 'security_alert',
          resourceId: id,
          details: { status },
          req,
        });

        res.json({ alert: updated });
      } catch (err) {
        console.error('Update alert error:', err);
        res.status(500).json({ error: 'Erreur.' });
      }
    },
  );

  app.post(
    '/api/superadmin/alerts/:id/ai-explain',
    requireAuth,
    requireRoles('super_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const id = Number(req.params['id']);
        const [alert] = await db
          .select()
          .from(securityAlerts)
          .where(eq(securityAlerts.id, id))
          .limit(1);
        if (!alert) {
          res.status(404).json({ error: 'Alerte introuvable.' });
          return;
        }

        const prompt = `Analyse cette alerte de sécurité logicielle pour le Super Administrateur :
Type d'anomalie : ${alert.anomalyType}
Gravité : ${alert.severity}
Compte concerné : ${alert.targetEmail || 'Non spécifié'}
Description : ${alert.description}

Explique les causes possibles (bénignes comme malveillantes) et les vérifications recommandées.
RÈGLE IMPÉRATIVE : N'accuse JAMAIS automatiquement l'utilisateur de malveillance ; présente des hypothèses objectives et des étapes de vérification.`;

        const explanation = await runMedicalTextInteraction(
          prompt,
          'Tu es un analyste SOC / cybersécurité prudent et objectif en langue française.',
        );

        const [updated] = await db
          .update(securityAlerts)
          .set({ aiExplanation: explanation, updatedAt: new Date() })
          .where(eq(securityAlerts.id, id))
          .returning();

        res.json({ alert: updated });
      } catch (err) {
        console.error('AI explain alert error:', err);
        res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur IA.' });
      }
    },
  );

  // Audit logs viewer
  app.get(
    '/api/superadmin/audit-logs',
    requireAuth,
    requireRoles('super_admin'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const logs = await db
          .select()
          .from(auditLogs)
          .orderBy(desc(auditLogs.createdAt))
          .limit(100);
        res.json({ logs });
      } catch (err) {
        console.error('Audit logs error:', err);
        res.status(500).json({ error: 'Impossible de charger le journal d’audit.' });
      }
    },
  );

  // Technical incidents & service health
  app.post(
    '/api/superadmin/incidents',
    requireAuth,
    requireRoles('super_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const b = req.body as Record<string, unknown>;
        const [created] = await db
          .insert(platformIncidents)
          .values({
            title: String(b['title'] || '').trim(),
            serviceName: String(b['serviceName'] || 'API Centrale'),
            severity: String(b['severity'] || 'minor'),
            status: 'open',
            description: String(b['description'] || ''),
            reportedByUserId: ctx.user.id,
          })
          .returning();
        res.status(201).json({ incident: created });
      } catch (err) {
        console.error('Create incident error:', err);
        res.status(500).json({ error: 'Impossible de créer l’incident.' });
      }
    },
  );

  app.patch(
    '/api/superadmin/incidents/:id',
    requireAuth,
    requireRoles('super_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const id = Number(req.params['id']);
        const status = String((req.body as Record<string, unknown>)['status'] || 'resolved');
        const [updated] = await db
          .update(platformIncidents)
          .set({ status, updatedAt: new Date() })
          .where(eq(platformIncidents.id, id))
          .returning();
        res.json({ incident: updated });
      } catch (err) {
        console.error('Update incident error:', err);
        res.status(500).json({ error: 'Erreur.' });
      }
    },
  );

  // Global broadcast notifications
  app.post(
    '/api/superadmin/broadcast',
    requireAuth,
    requireRoles('super_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const b = req.body as Record<string, unknown>;
        const title = String(b['title'] || '').trim();
        const message = String(b['message'] || '').trim();
        if (!title || !message) {
          res.status(400).json({ error: 'Titre et message requis.' });
          return;
        }
        const allUsers = await db.select({ id: users.id }).from(users);
        if (allUsers.length > 0) {
          await db.insert(notifications).values(
            allUsers.map((u) => ({
              userId: u.id,
              title,
              message,
              type: 'system',
            })),
          );
        }
        await logAudit({
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: 'super_admin',
          action: 'ADMIN_GLOBAL_BROADCAST',
          resourceType: 'notification',
          details: { title, recipientCount: allUsers.length },
          req,
        });
        res.json({ sentCount: allUsers.length });
      } catch (err) {
        console.error('Broadcast error:', err);
        res.status(500).json({ error: 'Erreur lors de la diffusion.' });
      }
    },
  );

  // Global platform settings
  app.get(
    '/api/superadmin/settings',
    requireAuth,
    requireRoles('super_admin'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const [cfg] = await db
          .select()
          .from(platformConfig)
          .where(eq(platformConfig.key, 'platform_general'))
          .limit(1);
        const [{ doctorCount }] = await db.select({ doctorCount: count() }).from(doctors);
        res.json({ config: cfg?.valueJson || {}, doctorCount });
      } catch (err) {
        console.error('Get platform settings error:', err);
        res.status(500).json({ error: 'Erreur.' });
      }
    },
  );

  app.patch(
    '/api/superadmin/settings',
    requireAuth,
    requireRoles('super_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const valueJson = req.body as Record<string, unknown>;
        const [updated] = await db
          .insert(platformConfig)
          .values({
            key: 'platform_general',
            valueJson,
            updatedByUserId: ctx.user.id,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: platformConfig.key,
            set: { valueJson, updatedByUserId: ctx.user.id, updatedAt: new Date() },
          })
          .returning();
        res.json({ config: updated?.valueJson || {} });
      } catch (err) {
        console.error('Update platform settings error:', err);
        res.status(500).json({ error: 'Erreur.' });
      }
    },
  );
}
