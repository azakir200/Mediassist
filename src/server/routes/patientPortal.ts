import type { Express, Response } from 'express';
import { and, asc, desc, eq, gt, lt, ne } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  appointments,
  clinics,
  doctors,
  invoices,
  labResults,
  medicalDocuments,
  notifications,
  patients,
  prescriptionItems,
  prescriptions,
  users,
} from '../../db/schema.ts';
import { requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';
import { emitRealtimeEvent } from '../realtime.ts';

export function registerPatientPortalRoutes(app: Express): void {
  // Patient portal dashboard & own records
  app.get(
    '/api/portal/overview',
    requireAuth,
    requireRoles('patient'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const [pat] = await db
          .select()
          .from(patients)
          .where(eq(patients.userId, ctx.user.id))
          .limit(1);

        if (!pat) {
          res.json({
            patient: null,
            appointments: [],
            prescriptions: [],
            documents: [],
            labResults: [],
            invoices: [],
            availableDoctors: [],
          });
          return;
        }

        const [
          myAppts,
          myRx,
          myDocs,
          myLabs,
          myInvoices,
          clinicDoctors,
        ] = await Promise.all([
          db
            .select({
              appointment: appointments,
              doctorFirstName: users.firstName,
              doctorLastName: users.lastName,
              doctorSpecialty: doctors.specialty,
            })
            .from(appointments)
            .innerJoin(doctors, eq(appointments.doctorId, doctors.id))
            .innerJoin(users, eq(doctors.userId, users.id))
            .where(eq(appointments.patientId, pat.id))
            .orderBy(asc(appointments.startTime)),
          db
            .select()
            .from(prescriptions)
            .where(and(eq(prescriptions.patientId, pat.id), eq(prescriptions.isValidated, true)))
            .orderBy(desc(prescriptions.createdAt)),
          db
            .select()
            .from(medicalDocuments)
            .where(
              and(
                eq(medicalDocuments.patientId, pat.id),
                eq(medicalDocuments.isValidated, true),
                eq(medicalDocuments.visibleToPatient, true),
              ),
            )
            .orderBy(desc(medicalDocuments.createdAt)),
          db
            .select()
            .from(labResults)
            .where(and(eq(labResults.patientId, pat.id), eq(labResults.visibleToPatient, true)))
            .orderBy(desc(labResults.createdAt)),
          db
            .select()
            .from(invoices)
            .where(eq(invoices.patientId, pat.id))
            .orderBy(desc(invoices.createdAt)),
          db
            .select({
              doctor: doctors,
              firstName: users.firstName,
              lastName: users.lastName,
              clinicName: clinics.name,
            })
            .from(doctors)
            .innerJoin(users, eq(doctors.userId, users.id))
            .innerJoin(clinics, eq(doctors.clinicId, clinics.id))
            .where(eq(doctors.clinicId, pat.clinicId)),
        ]);

        const fullRx = await Promise.all(
          myRx.map(async (rx) => {
            const items = await db
              .select()
              .from(prescriptionItems)
              .where(eq(prescriptionItems.prescriptionId, rx.id));
            return { ...rx, items };
          }),
        );

        const [clinicRow] = await db
          .select()
          .from(clinics)
          .where(eq(clinics.id, pat.clinicId))
          .limit(1);
        const rawClinicWa = clinicRow?.settingsJson?.['whatsappNumber'];
        const clinicWhatsappNumber =
          typeof rawClinicWa === 'string' && rawClinicWa.trim()
            ? rawClinicWa.trim()
            : process.env['WHATSAPP_BUSINESS_NUMBER'] || '';

        res.json({
          patient: pat,
          clinicWhatsappNumber,
          appointments: myAppts.map((a) => ({
            ...a.appointment,
            doctorName: `Dr. ${a.doctorFirstName} ${a.doctorLastName}`,
            doctorSpecialty: a.doctorSpecialty,
          })),
          prescriptions: fullRx,
          documents: myDocs,
          labResults: myLabs,
          invoices: myInvoices,
          availableDoctors: clinicDoctors.map((d) => ({
            id: d.doctor.id,
            name: `Dr. ${d.firstName} ${d.lastName}`,
            specialty: d.doctor.specialty,
            clinicName: d.clinicName,
          })),
        });
      } catch (err) {
        console.error('Portal overview error:', err);
        res.status(500).json({ error: 'Impossible de charger votre espace patient.' });
      }
    },
  );

  // Patient links to a clinic or updates own personal coordinates
  app.patch(
    '/api/portal/profile',
    requireAuth,
    requireRoles('patient'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const b = req.body as Record<string, unknown>;
        const [pat] = await db
          .select()
          .from(patients)
          .where(eq(patients.userId, ctx.user.id))
          .limit(1);

        if (!pat) {
          const clinicId = Number(b['clinicId']);
          if (!Number.isFinite(clinicId)) {
            res.status(400).json({ error: 'Sélectionnez un cabinet médical.' });
            return;
          }
          const [created] = await db
            .insert(patients)
            .values({
              clinicId,
              userId: ctx.user.id,
              firstName: ctx.user.firstName,
              lastName: ctx.user.lastName,
              email: ctx.user.email,
              phone: String(b['phone'] || ctx.user.phone || ''),
              address: String(b['address'] || ''),
              dateOfBirth: String(b['dateOfBirth'] || '1990-01-01'),
              emergencyContactName: String(b['emergencyContactName'] || ''),
              emergencyContactPhone: String(b['emergencyContactPhone'] || ''),
              consentSigned: true,
              consentDate: new Date().toISOString().slice(0, 10),
            })
            .returning();
          res.json({ patient: created });
          return;
        }

        const [updated] = await db
          .update(patients)
          .set({
            phone: typeof b['phone'] === 'string' ? b['phone'] : pat.phone,
            address: typeof b['address'] === 'string' ? b['address'] : pat.address,
            emergencyContactName:
              typeof b['emergencyContactName'] === 'string'
                ? b['emergencyContactName']
                : pat.emergencyContactName,
            emergencyContactPhone:
              typeof b['emergencyContactPhone'] === 'string'
                ? b['emergencyContactPhone']
                : pat.emergencyContactPhone,
            updatedAt: new Date(),
          })
          .where(eq(patients.id, pat.id))
          .returning();

        res.json({ patient: updated });
      } catch (err) {
        console.error('Portal profile update error:', err);
        res.status(500).json({ error: 'Erreur lors de la mise à jour.' });
      }
    },
  );

  // Patient online appointment booking
  app.post(
    '/api/portal/appointments',
    requireAuth,
    requireRoles('patient'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const [pat] = await db
          .select()
          .from(patients)
          .where(eq(patients.userId, ctx.user.id))
          .limit(1);
        if (!pat) {
          res.status(400).json({ error: 'Complétez d’abord votre fiche patient et choix de cabinet.' });
          return;
        }
        const b = req.body as Record<string, unknown>;
        const doctorId = Number(b['doctorId']);
        const startTime = new Date(String(b['startTime'] || ''));
        if (!Number.isFinite(doctorId) || Number.isNaN(startTime.getTime())) {
          res.status(400).json({ error: 'Médecin et créneau horaire valides requis.' });
          return;
        }
        const endTime = new Date(startTime.getTime() + 30 * 60 * 1000);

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
        if (conflicts.length > 0) {
          res.status(409).json({ error: 'Ce créneau n’est plus disponible. Choisissez une autre heure.' });
          return;
        }

        const [created] = await db
          .insert(appointments)
          .values({
            clinicId: pat.clinicId,
            patientId: pat.id,
            doctorId,
            startTime,
            endTime,
            durationMinutes: 30,
            reason: String(b['reason'] || 'Consultation'),
            status: 'pending',
            bookedOnline: true,
            createdByUserId: ctx.user.id,
          })
          .returning();

        // Notify doctor
        const [doc] = await db.select().from(doctors).where(eq(doctors.id, doctorId)).limit(1);
        if (doc) {
          await db.insert(notifications).values({
            clinicId: pat.clinicId,
            userId: doc.userId,
            title: 'Nouvelle demande de rendez-vous en ligne',
            message: `${pat.firstName} ${pat.lastName} souhaite un RDV le ${startTime.toLocaleString('fr-FR')}.`,
            type: 'appointment',
          });
          emitRealtimeEvent({
            type: 'appointment:changed',
            clinicId: pat.clinicId,
            doctorId,
            targetUserId: doc.userId,
            title: 'Nouveau rendez-vous en ligne',
            message: `${pat.firstName} ${pat.lastName} — ${startTime.toLocaleString('fr-FR')}`,
          });
        }

        res.status(201).json({ appointment: created });
      } catch (err) {
        console.error('Portal booking error:', err);
        res.status(500).json({ error: 'Impossible de réserver le rendez-vous.' });
      }
    },
  );

  // Patient cancel or reschedule request
  app.patch(
    '/api/portal/appointments/:id',
    requireAuth,
    requireRoles('patient'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const id = Number(req.params['id']);
        const [pat] = await db
          .select()
          .from(patients)
          .where(eq(patients.userId, ctx.user.id))
          .limit(1);
        const [appt] = await db.select().from(appointments).where(eq(appointments.id, id)).limit(1);
        if (!pat || !appt || appt.patientId !== pat.id) {
          res.status(404).json({ error: 'Rendez-vous introuvable.' });
          return;
        }

        const b = req.body as Record<string, unknown>;
        const updates: Partial<typeof appointments.$inferInsert> = { updatedAt: new Date() };
        if (b['action'] === 'cancel') {
          updates.status = 'cancelled';
        } else if (b['startTime']) {
          const newStart = new Date(String(b['startTime']));
          updates.startTime = newStart;
          updates.endTime = new Date(newStart.getTime() + appt.durationMinutes * 60 * 1000);
          updates.status = 'pending';
        }
        const [updated] = await db
          .update(appointments)
          .set(updates)
          .where(eq(appointments.id, id))
          .returning();
        emitRealtimeEvent({
          type: 'appointment:changed',
          clinicId: pat.clinicId,
          doctorId: appt.doctorId,
        });
        res.json({ appointment: updated });
      } catch (err) {
        console.error('Portal update appt error:', err);
        res.status(500).json({ error: 'Erreur lors de la modification du rendez-vous.' });
      }
    },
  );
}
