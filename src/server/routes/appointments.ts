import type { Express, Response } from 'express';
import { and, asc, eq, gt, lt, ne } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { appointments, doctors, notifications, patients, users } from '../../db/schema.ts';
import { logAudit, requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';
import { emitRealtimeEvent } from '../realtime.ts';

export function registerAppointmentRoutes(app: Express): void {
  // List clinic / doctor appointments
  app.get(
    '/api/appointments',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.json({ appointments: [] });
          return;
        }

        const conditions = [eq(appointments.clinicId, ctx.clinicId)];
        if (ctx.role === 'doctor' && ctx.doctor) {
          conditions.push(eq(appointments.doctorId, ctx.doctor.id));
        }

        const rows = await db
          .select({
            appointment: appointments,
            patientFirstName: patients.firstName,
            patientLastName: patients.lastName,
            patientPhone: patients.phone,
            patientEmail: patients.email,
            doctorSpecialty: doctors.specialty,
            doctorFirstName: users.firstName,
            doctorLastName: users.lastName,
          })
          .from(appointments)
          .innerJoin(patients, eq(appointments.patientId, patients.id))
          .innerJoin(doctors, eq(appointments.doctorId, doctors.id))
          .innerJoin(users, eq(doctors.userId, users.id))
          .where(and(...conditions))
          .orderBy(asc(appointments.startTime));

        res.json({
          appointments: rows.map((r) => ({
            ...r.appointment,
            patientName: `${r.patientFirstName} ${r.patientLastName}`,
            patientPhone: r.patientPhone,
            patientEmail: r.patientEmail,
            doctorName: `Dr. ${r.doctorFirstName} ${r.doctorLastName}`,
            doctorSpecialty: r.doctorSpecialty,
          })),
        });
      } catch (err) {
        console.error('List appointments error:', err);
        res.status(500).json({ error: 'Impossible de charger les rendez-vous.' });
      }
    },
  );

  // Create appointment with overlap conflict detection
  app.post(
    '/api/appointments',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.status(400).json({ error: 'Cabinet non configuré.' });
          return;
        }

        const b = req.body as Record<string, unknown>;
        const patientId = Number(b['patientId']);
        const durationMinutes = Math.max(10, Math.min(240, Number(b['durationMinutes'] || 30)));
        const startTime = new Date(String(b['startTime'] || ''));
        if (!Number.isFinite(patientId) || Number.isNaN(startTime.getTime())) {
          res.status(400).json({ error: 'Patient, date et heure valides sont requis.' });
          return;
        }
        const endTime = new Date(startTime.getTime() + durationMinutes * 60 * 1000);

        let doctorId = ctx.doctor?.id ?? Number(b['doctorId']);
        if (!doctorId) {
          const [firstDoc] = await db
            .select()
            .from(doctors)
            .where(eq(doctors.clinicId, ctx.clinicId))
            .limit(1);
          doctorId = firstDoc?.id ?? 0;
        }
        if (!doctorId) {
          res.status(400).json({ error: 'Aucun médecin sélectionné.' });
          return;
        }

        // Conflict detection: overlap when existing.startTime < newEndTime AND existing.endTime > newStartTime
        const conflicts = await db
          .select()
          .from(appointments)
          .where(
            and(
              eq(appointments.doctorId, doctorId),
              ne(appointments.status, 'cancelled'),
              lt(appointments.startTime, endTime),
              gt(appointments.endTime, startTime),
            ),
          );

        if (conflicts.length > 0 && !b['ignoreConflict']) {
          res.status(409).json({
            error: 'Conflit horaire détecté : un autre rendez-vous existe déjà sur ce créneau.',
            conflict: conflicts[0],
          });
          return;
        }

        const [created] = await db
          .insert(appointments)
          .values({
            clinicId: ctx.clinicId,
            patientId,
            doctorId,
            startTime,
            endTime,
            durationMinutes,
            reason: String(b['reason'] || 'Consultation').trim(),
            notes: String(b['notes'] || ''),
            status: String(b['status'] || 'confirmed'),
            isUrgent: Boolean(b['isUrgent']),
            bookedOnline: false,
            createdByUserId: ctx.user.id,
          })
          .returning();

        await logAudit({
          clinicId: ctx.clinicId,
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: ctx.role,
          action: 'CREATE_APPOINTMENT',
          resourceType: 'appointment',
          resourceId: created!.id,
          req,
        });

        emitRealtimeEvent({
          type: 'appointment:changed',
          clinicId: ctx.clinicId,
          doctorId,
          title: 'Nouveau rendez-vous planifié',
          message: `Rendez-vous le ${startTime.toLocaleString('fr-FR')} (${created!.reason}).`,
        });

        res.status(201).json({ appointment: created });
      } catch (err) {
        console.error('Create appointment error:', err);
        res.status(500).json({ error: 'Impossible de créer le rendez-vous.' });
      }
    },
  );

  // Update / reschedule / change status
  app.patch(
    '/api/appointments/:id',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const id = Number(req.params['id']);
        const [existing] = await db
          .select()
          .from(appointments)
          .where(eq(appointments.id, id))
          .limit(1);
        if (!existing || existing.clinicId !== ctx.clinicId) {
          res.status(404).json({ error: 'Rendez-vous introuvable.' });
          return;
        }

        const b = req.body as Record<string, unknown>;
        const updates: Partial<typeof appointments.$inferInsert> = { updatedAt: new Date() };

        if (b['startTime']) {
          const newStart = new Date(String(b['startTime']));
          const duration = b['durationMinutes']
            ? Number(b['durationMinutes'])
            : existing.durationMinutes;
          const newEnd = new Date(newStart.getTime() + duration * 60 * 1000);

          const conflicts = await db
            .select()
            .from(appointments)
            .where(
              and(
                eq(appointments.doctorId, existing.doctorId),
                ne(appointments.id, id),
                ne(appointments.status, 'cancelled'),
                lt(appointments.startTime, newEnd),
                gt(appointments.endTime, newStart),
              ),
            );
          if (conflicts.length > 0 && !b['ignoreConflict']) {
            res.status(409).json({
              error: 'Conflit horaire détecté lors du déplacement du rendez-vous.',
              conflict: conflicts[0],
            });
            return;
          }
          updates.startTime = newStart;
          updates.endTime = newEnd;
          updates.durationMinutes = duration;
        }
        if (typeof b['reason'] === 'string') updates.reason = b['reason'];
        if (typeof b['notes'] === 'string') updates.notes = b['notes'];
        if (typeof b['status'] === 'string') updates.status = b['status'];
        if (typeof b['isUrgent'] === 'boolean') updates.isUrgent = b['isUrgent'];

        const [updated] = await db
          .update(appointments)
          .set(updates)
          .where(eq(appointments.id, id))
          .returning();

        emitRealtimeEvent({
          type: 'appointment:changed',
          clinicId: ctx.clinicId,
          doctorId: existing.doctorId,
        });

        res.json({ appointment: updated });
      } catch (err) {
        console.error('Update appointment error:', err);
        res.status(500).json({ error: 'Erreur lors de la mise à jour du rendez-vous.' });
      }
    },
  );

  // Send automatic appointment reminder
  app.post(
    '/api/appointments/:id/remind',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const id = Number(req.params['id']);
        const [appt] = await db
          .select()
          .from(appointments)
          .where(eq(appointments.id, id))
          .limit(1);
        if (!appt || appt.clinicId !== ctx.clinicId) {
          res.status(404).json({ error: 'Rendez-vous introuvable.' });
          return;
        }

        const [pat] = await db
          .select()
          .from(patients)
          .where(eq(patients.id, appt.patientId))
          .limit(1);

        if (pat?.userId) {
          await db.insert(notifications).values({
            clinicId: ctx.clinicId,
            userId: pat.userId,
            title: 'Rappel de rendez-vous médical',
            message: `Vous avez rendez-vous le ${new Date(appt.startTime).toLocaleString('fr-FR')} (${appt.reason}).`,
            type: 'appointment',
          });
        }

        const [updated] = await db
          .update(appointments)
          .set({ reminderSent: true, updatedAt: new Date() })
          .where(eq(appointments.id, id))
          .returning();

        res.json({
          appointment: updated,
          message: pat?.userId
            ? 'Rappel envoyé sur le portail du patient.'
            : 'Rappel enregistré (le patient n’a pas encore activé son portail en ligne).',
        });
      } catch (err) {
        console.error('Reminder error:', err);
        res.status(500).json({ error: 'Impossible d’envoyer le rappel.' });
      }
    },
  );

  app.delete(
    '/api/appointments/:id',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const id = Number(req.params['id']);
        await db.delete(appointments).where(eq(appointments.id, id));
        res.json({ deleted: true });
      } catch (err) {
        console.error('Delete appointment error:', err);
        res.status(500).json({ error: 'Impossible de supprimer le rendez-vous.' });
      }
    },
  );
}
