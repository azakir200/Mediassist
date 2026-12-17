import crypto from 'node:crypto';
import type { Express, Response } from 'express';
import { and, desc, eq, ilike, isNull, or } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  appointments,
  auditLogs,
  clinicExpenses,
  clinicInventory,
  clinicMembers,
  clinics,
  consultations,
  doctors,
  invoices,
  patients,
  payments,
  prescriptions,
  staff,
  staffLeaves,
  users,
  waitlistEntries,
} from '../../db/schema.ts';
import { hashPassword } from '../crypto.ts';
import { logAudit, requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';

export function registerClinicRoutes(app: Express): void {
  // Dashboard analytics & KPIs
  app.get(
    '/api/dashboard/stats',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.json({
            totalPatients: 0,
            newPatientsThisMonth: 0,
            todayAppointments: 0,
            upcomingAppointments: 0,
            completedConsultations: 0,
            cancelledAppointments: 0,
            totalRevenue: 0,
            monthlyRevenue: 0,
            monthlyStats: [],
            recentActivity: [],
            upcomingList: [],
          });
          return;
        }

        const isDoctor = ctx.role === 'doctor' && ctx.doctor;
        const patientFilter = isDoctor
          ? and(eq(patients.clinicId, ctx.clinicId), eq(patients.primaryDoctorId, ctx.doctor!.id), isNull(patients.archivedAt))
          : and(eq(patients.clinicId, ctx.clinicId), isNull(patients.archivedAt));

        const apptFilter = isDoctor
          ? and(eq(appointments.clinicId, ctx.clinicId), eq(appointments.doctorId, ctx.doctor!.id))
          : eq(appointments.clinicId, ctx.clinicId);

        const [allPatients, allAppts, allConsults, allPayments, allExpenses, recentLogs] =
          await Promise.all([
            db.select().from(patients).where(patientFilter),
            db.select().from(appointments).where(apptFilter),
            isDoctor
              ? db
                  .select()
                  .from(consultations)
                  .where(eq(consultations.doctorId, ctx.doctor!.id))
              : Promise.resolve([]),
            db.select().from(payments).where(eq(payments.clinicId, ctx.clinicId)),
            db.select().from(clinicExpenses).where(eq(clinicExpenses.clinicId, ctx.clinicId)),
            db
              .select()
              .from(auditLogs)
              .where(eq(auditLogs.clinicId, ctx.clinicId))
              .orderBy(desc(auditLogs.createdAt))
              .limit(12),
          ]);

        const now = new Date();
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

        const newPatientsThisMonth = allPatients.filter(
          (p) => new Date(p.createdAt) >= startOfMonth,
        ).length;

        const todayAppointments = allAppts.filter((a) => {
          const d = new Date(a.startTime);
          return d >= startOfToday && d < endOfToday && a.status !== 'cancelled';
        }).length;

        const upcomingAppointments = allAppts.filter(
          (a) => new Date(a.startTime) >= now && a.status !== 'cancelled' && a.status !== 'completed',
        ).length;

        const completedConsultations = isDoctor
          ? allConsults.filter((c) => c.status === 'completed').length
          : allAppts.filter((a) => a.status === 'completed').length;

        const cancelledAppointments = allAppts.filter((a) => a.status === 'cancelled').length;

        const totalRevenue = allPayments.reduce((sum, p) => {
          const val = Number(p.amount);
          return p.status === 'refunded' ? sum - val : sum + val;
        }, 0);

        const monthlyRevenue = allPayments
          .filter((p) => new Date(p.paidAt) >= startOfMonth)
          .reduce((sum, p) => {
            const val = Number(p.amount);
            return p.status === 'refunded' ? sum - val : sum + val;
          }, 0);

        const totalExpenses = allExpenses.reduce((sum, e) => sum + Number(e.amount), 0);

        // Build last 6 months chart data from real DB records
        const monthlyStats = [];
        for (let i = 5; i >= 0; i--) {
          const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
          const nextD = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
          const label = d.toLocaleDateString('fr-FR', { month: 'short' });
          const apptCount = allAppts.filter((a) => {
            const dt = new Date(a.startTime);
            return dt >= d && dt < nextD;
          }).length;
          const revSum = allPayments
            .filter((p) => {
              const dt = new Date(p.paidAt);
              return dt >= d && dt < nextD;
            })
            .reduce((s, p) => (p.status === 'refunded' ? s - Number(p.amount) : s + Number(p.amount)), 0);
          monthlyStats.push({ month: label, appointments: apptCount, revenue: Math.round(revSum) });
        }

        const patientMap = new Map(allPatients.map((p) => [p.id, `${p.firstName} ${p.lastName}`]));
        const upcomingList = allAppts
          .filter((a) => new Date(a.startTime) >= startOfToday && a.status !== 'cancelled')
          .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
          .slice(0, 6)
          .map((a) => ({
            ...a,
            patientName: patientMap.get(a.patientId) || `Patient #${a.patientId}`,
          }));

        res.json({
          totalPatients: allPatients.length,
          newPatientsThisMonth,
          todayAppointments,
          upcomingAppointments,
          completedConsultations,
          cancelledAppointments,
          totalRevenue,
          monthlyRevenue,
          totalExpenses,
          monthlyStats,
          recentActivity: recentLogs,
          upcomingList,
        });
      } catch (err) {
        console.error('Dashboard stats error:', err);
        res.status(500).json({ error: 'Impossible de charger les statistiques du tableau de bord.' });
      }
    },
  );

  // Global search across clinic
  app.get(
    '/api/search',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
        if (!q || !ctx.clinicId) {
          res.json({ patients: [], appointments: [], prescriptions: [], invoices: [] });
          return;
        }

        const patRows = await db
          .select({
            id: patients.id,
            firstName: patients.firstName,
            lastName: patients.lastName,
            phone: patients.phone,
            dateOfBirth: patients.dateOfBirth,
          })
          .from(patients)
          .where(
            and(
              eq(patients.clinicId, ctx.clinicId),
              ctx.role === 'doctor' && ctx.doctor ? eq(patients.primaryDoctorId, ctx.doctor.id) : undefined,
              or(ilike(patients.firstName, `%${q}%`), ilike(patients.lastName, `%${q}%`), ilike(patients.phone, `%${q}%`)),
            ),
          )
          .limit(8);

        const invRows = await db
          .select()
          .from(invoices)
          .where(and(eq(invoices.clinicId, ctx.clinicId), ilike(invoices.invoiceNumber, `%${q}%`)))
          .limit(5);

        const rxRows =
          ctx.role === 'doctor' && ctx.doctor
            ? await db
                .select()
                .from(prescriptions)
                .where(
                  and(
                    eq(prescriptions.doctorId, ctx.doctor.id),
                    ilike(prescriptions.prescriptionNumber, `%${q}%`),
                  ),
                )
                .limit(5)
            : [];

        res.json({ patients: patRows, invoices: invRows, prescriptions: rxRows });
      } catch (err) {
        console.error('Global search error:', err);
        res.status(500).json({ error: 'Erreur lors de la recherche globale.' });
      }
    },
  );

  // Clinic settings & multi-clinic management
  app.get('/api/clinic', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const ctx = req.authContext!;
      if (!ctx.clinicId) {
        res.json({ clinic: null, doctors: [] });
        return;
      }
      const [clinicRow] = await db.select().from(clinics).where(eq(clinics.id, ctx.clinicId)).limit(1);
      const clinicDoctors = await db
        .select({
          doctor: doctors,
          firstName: users.firstName,
          lastName: users.lastName,
          email: users.email,
        })
        .from(doctors)
        .innerJoin(users, eq(doctors.userId, users.id))
        .where(eq(doctors.clinicId, ctx.clinicId));

      res.json({
        clinic: clinicRow ?? null,
        doctors: clinicDoctors.map((d) => ({
          ...d.doctor,
          fullName: `Dr. ${d.firstName} ${d.lastName}`,
          email: d.email,
        })),
      });
    } catch (err) {
      console.error('Get clinic error:', err);
      res.status(500).json({ error: 'Impossible de charger les informations du cabinet.' });
    }
  });

  app.patch(
    '/api/clinic',
    requireAuth,
    requireRoles('doctor', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.status(400).json({ error: 'Aucun cabinet associé.' });
          return;
        }
        const b = req.body as Record<string, unknown>;
        const updates: Partial<typeof clinics.$inferInsert> = { updatedAt: new Date() };
        for (const k of ['name', 'address', 'phone', 'email', 'specialty', 'siret', 'timezone', 'currency'] as const) {
          if (typeof b[k] === 'string') (updates as Record<string, unknown>)[k] = b[k];
        }
        if (typeof b['retentionYears'] === 'number') updates.retentionYears = b['retentionYears'];
        const [updated] = await db
          .update(clinics)
          .set(updates)
          .where(eq(clinics.id, ctx.clinicId))
          .returning();
        res.json({ clinic: updated });
      } catch (err) {
        console.error('Update clinic error:', err);
        res.status(500).json({ error: 'Impossible de mettre à jour le cabinet.' });
      }
    },
  );

  // Staff & Team management (multi-doctors + secretaries)
  app.get(
    '/api/staff',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.json({ members: [], leaves: [] });
          return;
        }
        const members = await db
          .select({
            member: clinicMembers,
            firstName: users.firstName,
            lastName: users.lastName,
            email: users.email,
            phone: users.phone,
            accountStatus: users.accountStatus,
          })
          .from(clinicMembers)
          .innerJoin(users, eq(clinicMembers.userId, users.id))
          .where(eq(clinicMembers.clinicId, ctx.clinicId));

        const leaves = await db
          .select({
            leave: staffLeaves,
            firstName: users.firstName,
            lastName: users.lastName,
          })
          .from(staffLeaves)
          .innerJoin(users, eq(staffLeaves.userId, users.id))
          .where(eq(staffLeaves.clinicId, ctx.clinicId))
          .orderBy(desc(staffLeaves.createdAt));

        res.json({
          members: members.map((m) => ({
            ...m.member,
            firstName: m.firstName,
            lastName: m.lastName,
            email: m.email,
            phone: m.phone,
            accountStatus: m.accountStatus,
          })),
          leaves: leaves.map((l) => ({
            ...l.leave,
            staffName: `${l.firstName} ${l.lastName}`,
          })),
        });
      } catch (err) {
        console.error('List staff error:', err);
        res.status(500).json({ error: 'Impossible de charger le personnel.' });
      }
    },
  );

  app.post(
    '/api/staff',
    requireAuth,
    requireRoles('doctor', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.status(400).json({ error: 'Cabinet requis.' });
          return;
        }
        const b = req.body as Record<string, unknown>;
        const email = String(b['email'] || '').trim().toLowerCase();
        const firstName = String(b['firstName'] || '').trim();
        const lastName = String(b['lastName'] || '').trim();
        const role = b['role'] === 'doctor' ? 'doctor' : 'staff';
        const tempPassword = String(b['password'] || 'MediAssist2026!');

        if (!email || !firstName || !lastName) {
          res.status(400).json({ error: 'Prénom, nom et email requis.' });
          return;
        }

        const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1);
        if (existing) {
          res.status(409).json({ error: 'Un utilisateur existe déjà avec cet email.' });
          return;
        }

        const [createdUser] = await db
          .insert(users)
          .values({
            uid: `local_${crypto.randomUUID()}`,
            email,
            firstName,
            lastName,
            phone: String(b['phone'] || ''),
            role,
            accountStatus: 'active',
            authProvider: 'email',
            emailVerified: true,
            passwordHash: hashPassword(tempPassword),
          })
          .returning();

        await db.insert(clinicMembers).values({
          clinicId: ctx.clinicId,
          userId: createdUser!.id,
          role,
        });

        if (role === 'doctor') {
          await db.insert(doctors).values({
            userId: createdUser!.id,
            clinicId: ctx.clinicId,
            specialty: String(b['specialty'] || 'Médecine Générale'),
            rppsNumber: String(b['rppsNumber'] || ''),
          });
        } else {
          await db.insert(staff).values({
            userId: createdUser!.id,
            clinicId: ctx.clinicId,
            position: String(b['position'] || 'Secrétaire médicale'),
          });
        }

        await logAudit({
          clinicId: ctx.clinicId,
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: ctx.role,
          action: 'ADD_CLINIC_MEMBER',
          resourceType: 'user',
          resourceId: createdUser!.id,
          req,
        });

        res.status(201).json({ member: createdUser });
      } catch (err) {
        console.error('Add staff error:', err);
        res.status(500).json({ error: 'Impossible d’ajouter le membre.' });
      }
    },
  );

  // Staff leaves
  app.post('/api/leaves', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const ctx = req.authContext!;
      if (!ctx.clinicId) {
        res.status(400).json({ error: 'Cabinet requis.' });
        return;
      }
      const b = req.body as Record<string, unknown>;
      const [created] = await db
        .insert(staffLeaves)
        .values({
          clinicId: ctx.clinicId,
          userId: ctx.user.id,
          startDate: String(b['startDate'] || ''),
          endDate: String(b['endDate'] || ''),
          reason: String(b['reason'] || ''),
          status: 'pending',
        })
        .returning();
      res.status(201).json({ leave: created });
    } catch (err) {
      console.error('Create leave error:', err);
      res.status(500).json({ error: 'Erreur.' });
    }
  });

  app.patch(
    '/api/leaves/:id',
    requireAuth,
    requireRoles('doctor', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const id = Number(req.params['id']);
        const status = String((req.body as Record<string, unknown>)['status'] || 'approved');
        const [updated] = await db
          .update(staffLeaves)
          .set({ status })
          .where(eq(staffLeaves.id, id))
          .returning();
        res.json({ leave: updated });
      } catch (err) {
        console.error('Update leave error:', err);
        res.status(500).json({ error: 'Erreur.' });
      }
    },
  );

  // Clinic Inventory (consumables & equipment)
  app.get(
    '/api/inventory',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.json({ items: [] });
          return;
        }
        const items = await db
          .select()
          .from(clinicInventory)
          .where(eq(clinicInventory.clinicId, ctx.clinicId))
          .orderBy(desc(clinicInventory.createdAt));
        res.json({ items });
      } catch (err) {
        console.error('Inventory error:', err);
        res.status(500).json({ error: 'Impossible de charger le stock.' });
      }
    },
  );

  app.post(
    '/api/inventory',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.status(400).json({ error: 'Cabinet requis.' });
          return;
        }
        const b = req.body as Record<string, unknown>;
        const qty = Number(b['quantity'] || 0);
        const min = Number(b['minThreshold'] || 5);
        const [created] = await db
          .insert(clinicInventory)
          .values({
            clinicId: ctx.clinicId,
            name: String(b['name'] || '').trim(),
            itemType: String(b['itemType'] || 'consumable'),
            quantity: qty,
            minThreshold: min,
            unit: String(b['unit'] || 'unités'),
            status: qty <= min ? 'low' : 'ok',
            lastCheckedAt: new Date().toISOString().slice(0, 10),
          })
          .returning();
        res.status(201).json({ item: created });
      } catch (err) {
        console.error('Create inventory error:', err);
        res.status(500).json({ error: 'Impossible d’ajouter l’élément.' });
      }
    },
  );

  app.patch(
    '/api/inventory/:id',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const id = Number(req.params['id']);
        const b = req.body as Record<string, unknown>;
        const qty = Number(b['quantity'] ?? 0);
        const min = Number(b['minThreshold'] ?? 5);
        const status =
          typeof b['status'] === 'string' ? b['status'] : qty <= min ? 'low' : 'ok';
        const [updated] = await db
          .update(clinicInventory)
          .set({
            quantity: qty,
            status,
            lastCheckedAt: new Date().toISOString().slice(0, 10),
          })
          .where(eq(clinicInventory.id, id))
          .returning();
        res.json({ item: updated });
      } catch (err) {
        console.error('Update inventory error:', err);
        res.status(500).json({ error: 'Impossible de mettre à jour le stock.' });
      }
    },
  );

  // Waitlist & Emergencies
  app.get(
    '/api/waitlist',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.json({ entries: [] });
          return;
        }
        const rows = await db
          .select({
            entry: waitlistEntries,
            patientFirstName: patients.firstName,
            patientLastName: patients.lastName,
          })
          .from(waitlistEntries)
          .innerJoin(patients, eq(waitlistEntries.patientId, patients.id))
          .where(eq(waitlistEntries.clinicId, ctx.clinicId))
          .orderBy(desc(waitlistEntries.createdAt));

        res.json({
          entries: rows.map((r) => ({
            ...r.entry,
            patientName: `${r.patientFirstName} ${r.patientLastName}`,
          })),
        });
      } catch (err) {
        console.error('Waitlist error:', err);
        res.status(500).json({ error: 'Impossible de charger la liste d’attente.' });
      }
    },
  );

  app.post(
    '/api/waitlist',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.status(400).json({ error: 'Cabinet requis.' });
          return;
        }
        const b = req.body as Record<string, unknown>;
        const patientId = Number(b['patientId']);
        let doctorId = ctx.doctor?.id ?? Number(b['doctorId']);
        if (!doctorId) {
          const [firstDoc] = await db
            .select()
            .from(doctors)
            .where(eq(doctors.clinicId, ctx.clinicId))
            .limit(1);
          doctorId = firstDoc?.id ?? 0;
        }
        const [created] = await db
          .insert(waitlistEntries)
          .values({
            clinicId: ctx.clinicId,
            patientId,
            doctorId,
            priority: String(b['priority'] || 'normal'),
            reason: String(b['reason'] || ''),
            status: 'waiting',
          })
          .returning();
        res.status(201).json({ entry: created });
      } catch (err) {
        console.error('Create waitlist error:', err);
        res.status(500).json({ error: 'Erreur.' });
      }
    },
  );

  app.patch(
    '/api/waitlist/:id',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const id = Number(req.params['id']);
        const status = String((req.body as Record<string, unknown>)['status'] || 'scheduled');
        const [updated] = await db
          .update(waitlistEntries)
          .set({ status })
          .where(eq(waitlistEntries.id, id))
          .returning();
        res.json({ entry: updated });
      } catch (err) {
        console.error('Update waitlist error:', err);
        res.status(500).json({ error: 'Erreur.' });
      }
    },
  );
}
