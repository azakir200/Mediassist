import type { Express, Response } from 'express';
import { and, desc, eq, ilike, isNull, or } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  allergies,
  consultations,
  invoices,
  labResults,
  medicalDocuments,
  medicalHistory,
  medicalRecords,
  patients,
  prescriptions,
} from '../../db/schema.ts';
import { decryptSensitiveText, encryptSensitiveText } from '../crypto.ts';
import {
  createSecurityAlert,
  logAudit,
  requireAuth,
  requireRoles,
  type AuthRequest,
} from '../middleware.ts';
import { emitRealtimeEvent } from '../realtime.ts';

function computeAge(dob: string): number {
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return 0;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) {
    age--;
  }
  return Math.max(0, age);
}

function formatPatientForRole(p: typeof patients.$inferSelect, role: string) {
  const isMedical = role === 'doctor';
  return {
    ...p,
    age: computeAge(p.dateOfBirth),
    doctorPrivateNotes: isMedical ? decryptSensitiveText(p.doctorPrivateNotes) : '[Accès médical réservé]',
    chronicConditions: isMedical ? p.chronicConditions : '',
    regularMedications: isMedical ? p.regularMedications : '',
  };
}

export function registerPatientRoutes(app: Express): void {
  // List patients (doctor sees ONLY own patients; staff/clinic_admin see clinic administrative list)
  app.get(
    '/api/patients',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.json({ patients: [] });
          return;
        }
        const search = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
        const gender = typeof req.query['gender'] === 'string' ? req.query['gender'].trim() : '';
        const includeArchived = req.query['archived'] === 'true';

        const conditions = [eq(patients.clinicId, ctx.clinicId)];
        if (!includeArchived) {
          conditions.push(isNull(patients.archivedAt));
        }
        if (ctx.role === 'doctor' && ctx.doctor) {
          conditions.push(eq(patients.primaryDoctorId, ctx.doctor.id));
        }
        if (gender && gender !== 'all') {
          conditions.push(eq(patients.gender, gender));
        }
        if (search) {
          conditions.push(
            or(
              ilike(patients.firstName, `%${search}%`),
              ilike(patients.lastName, `%${search}%`),
              ilike(patients.phone, `%${search}%`),
              ilike(patients.email, `%${search}%`),
            )!,
          );
        }

        const rows = await db
          .select()
          .from(patients)
          .where(and(...conditions))
          .orderBy(desc(patients.updatedAt));

        res.json({
          patients: rows.map((p) => formatPatientForRole(p, ctx.role)),
        });
      } catch (err) {
        console.error('List patients error:', err);
        res.status(500).json({ error: 'Impossible de charger les dossiers patients.' });
      }
    },
  );

  // Get full patient file (with strict doctor isolation & staff medical redaction)
  app.get(
    '/api/patients/:id',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const patientId = Number(req.params['id']);
        if (!Number.isFinite(patientId)) {
          res.status(400).json({ error: 'Identifiant patient invalide.' });
          return;
        }

        const [patientRow] = await db
          .select()
          .from(patients)
          .where(eq(patients.id, patientId))
          .limit(1);

        if (!patientRow || patientRow.clinicId !== ctx.clinicId) {
          res.status(404).json({ error: 'Dossier patient introuvable.' });
          return;
        }

        // Strict isolation: A doctor NEVER accesses another doctor's patient record
        if (
          ctx.role === 'doctor' &&
          ctx.doctor &&
          patientRow.primaryDoctorId !== null &&
          patientRow.primaryDoctorId !== ctx.doctor.id
        ) {
          await createSecurityAlert({
            userId: ctx.user.id,
            targetEmail: ctx.user.email,
            anomalyType: 'Tentative d’accès au dossier patient d’un autre médecin',
            severity: 'high',
            description: `Dr ${ctx.user.lastName} (${ctx.user.email}) a tenté de consulter le dossier patient #${patientId}.`,
          });
          res.status(403).json({
            error: 'Accès refusé : ce dossier patient est suivi par un autre médecin.',
          });
          return;
        }

        const isDoctor = ctx.role === 'doctor';
        const [
          patientAllergies,
          patientHistory,
          patientConsultations,
          patientPrescriptions,
          patientDocs,
          patientLabs,
          patientRecords,
          patientInvoices,
        ] = await Promise.all([
          isDoctor
            ? db.select().from(allergies).where(eq(allergies.patientId, patientId))
            : Promise.resolve([]),
          isDoctor
            ? db.select().from(medicalHistory).where(eq(medicalHistory.patientId, patientId))
            : Promise.resolve([]),
          isDoctor
            ? db
                .select()
                .from(consultations)
                .where(eq(consultations.patientId, patientId))
                .orderBy(desc(consultations.createdAt))
            : Promise.resolve([]),
          isDoctor
            ? db
                .select()
                .from(prescriptions)
                .where(eq(prescriptions.patientId, patientId))
                .orderBy(desc(prescriptions.createdAt))
            : Promise.resolve([]),
          isDoctor
            ? db
                .select()
                .from(medicalDocuments)
                .where(eq(medicalDocuments.patientId, patientId))
                .orderBy(desc(medicalDocuments.createdAt))
            : Promise.resolve([]),
          isDoctor
            ? db
                .select()
                .from(labResults)
                .where(eq(labResults.patientId, patientId))
                .orderBy(desc(labResults.createdAt))
            : Promise.resolve([]),
          isDoctor
            ? db
                .select()
                .from(medicalRecords)
                .where(eq(medicalRecords.patientId, patientId))
                .orderBy(desc(medicalRecords.createdAt))
            : Promise.resolve([]),
          db
            .select()
            .from(invoices)
            .where(eq(invoices.patientId, patientId))
            .orderBy(desc(invoices.createdAt)),
        ]);

        await logAudit({
          clinicId: ctx.clinicId,
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: ctx.role,
          action: 'VIEW_PATIENT_FILE',
          resourceType: 'patient',
          resourceId: patientId,
          req,
        });

        res.json({
          patient: formatPatientForRole(patientRow, ctx.role),
          allergies: patientAllergies,
          medicalHistory: patientHistory,
          consultations: patientConsultations,
          prescriptions: patientPrescriptions,
          documents: patientDocs,
          labResults: patientLabs,
          medicalRecords: patientRecords,
          invoices: patientInvoices,
        });
      } catch (err) {
        console.error('Get patient error:', err);
        res.status(500).json({ error: 'Erreur lors du chargement de la fiche patient.' });
      }
    },
  );

  // Create patient
  app.post(
    '/api/patients',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.status(400).json({ error: 'Aucun cabinet associé à votre compte.' });
          return;
        }
        const b = req.body as Record<string, unknown>;
        const firstName = String(b['firstName'] || '').trim();
        const lastName = String(b['lastName'] || '').trim();
        const dateOfBirth = String(b['dateOfBirth'] || '').trim();

        if (!firstName || !lastName || !dateOfBirth) {
          res.status(400).json({ error: 'Prénom, nom et date de naissance sont requis.' });
          return;
        }

        const primaryDoctorId =
          ctx.doctor?.id ?? (b['primaryDoctorId'] ? Number(b['primaryDoctorId']) : null);

        const retentionDate = new Date();
        retentionDate.setFullYear(retentionDate.getFullYear() + 20);

        const [created] = await db
          .insert(patients)
          .values({
            clinicId: ctx.clinicId,
            primaryDoctorId,
            photoUrl: String(b['photoUrl'] || ''),
            firstName,
            lastName,
            dateOfBirth,
            gender: String(b['gender'] || 'Non spécifié'),
            phone: String(b['phone'] || ''),
            email: String(b['email'] || '').toLowerCase(),
            address: String(b['address'] || ''),
            emergencyContactName: String(b['emergencyContactName'] || ''),
            emergencyContactPhone: String(b['emergencyContactPhone'] || ''),
            emergencyContactRelation: String(b['emergencyContactRelation'] || ''),
            bloodGroup: String(b['bloodGroup'] || 'Inconnu'),
            chronicConditions: ctx.role === 'doctor' ? String(b['chronicConditions'] || '') : '',
            regularMedications: ctx.role === 'doctor' ? String(b['regularMedications'] || '') : '',
            doctorPrivateNotes:
              ctx.role === 'doctor'
                ? encryptSensitiveText(String(b['doctorPrivateNotes'] || ''))
                : '',
            consentSigned: Boolean(b['consentSigned']),
            consentDate: b['consentSigned'] ? new Date().toISOString().slice(0, 10) : '',
            retentionUntil: retentionDate.toISOString().slice(0, 10),
          })
          .returning();

        await logAudit({
          clinicId: ctx.clinicId,
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: ctx.role,
          action: 'CREATE_PATIENT',
          resourceType: 'patient',
          resourceId: created!.id,
          req,
        });

        emitRealtimeEvent({
          type: 'patient:changed',
          clinicId: ctx.clinicId,
          doctorId: created!.primaryDoctorId,
        });

        res.status(201).json({ patient: formatPatientForRole(created!, ctx.role) });
      } catch (err) {
        console.error('Create patient error:', err);
        res.status(500).json({ error: 'Impossible de créer le dossier patient.' });
      }
    },
  );

  // Update patient
  app.patch(
    '/api/patients/:id',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const id = Number(req.params['id']);
        const [existing] = await db.select().from(patients).where(eq(patients.id, id)).limit(1);
        if (!existing || existing.clinicId !== ctx.clinicId) {
          res.status(404).json({ error: 'Patient introuvable.' });
          return;
        }
        if (ctx.role === 'doctor' && ctx.doctor && existing.primaryDoctorId !== ctx.doctor.id) {
          res.status(403).json({ error: 'Accès non autorisé.' });
          return;
        }

        const b = req.body as Record<string, unknown>;
        const updates: Partial<typeof patients.$inferInsert> = { updatedAt: new Date() };
        const adminFields = [
          'photoUrl',
          'firstName',
          'lastName',
          'dateOfBirth',
          'gender',
          'phone',
          'email',
          'address',
          'emergencyContactName',
          'emergencyContactPhone',
          'emergencyContactRelation',
        ] as const;
        for (const f of adminFields) {
          if (typeof b[f] === 'string') {
            (updates as Record<string, unknown>)[f] = b[f];
          }
        }
        if (typeof b['consentSigned'] === 'boolean') {
          updates.consentSigned = b['consentSigned'];
          updates.consentDate = b['consentSigned'] ? new Date().toISOString().slice(0, 10) : '';
        }
        if (ctx.role === 'doctor') {
          if (typeof b['bloodGroup'] === 'string') updates.bloodGroup = b['bloodGroup'];
          if (typeof b['chronicConditions'] === 'string') updates.chronicConditions = b['chronicConditions'];
          if (typeof b['regularMedications'] === 'string') updates.regularMedications = b['regularMedications'];
          if (typeof b['doctorPrivateNotes'] === 'string') {
            updates.doctorPrivateNotes = encryptSensitiveText(b['doctorPrivateNotes']);
          }
        }

        const [updated] = await db.update(patients).set(updates).where(eq(patients.id, id)).returning();
        await logAudit({
          clinicId: ctx.clinicId,
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: ctx.role,
          action: 'UPDATE_PATIENT',
          resourceType: 'patient',
          resourceId: id,
          req,
        });

        emitRealtimeEvent({
          type: 'patient:changed',
          clinicId: ctx.clinicId,
          doctorId: updated!.primaryDoctorId,
        });

        res.json({ patient: formatPatientForRole(updated!, ctx.role) });
      } catch (err) {
        console.error('Update patient error:', err);
        res.status(500).json({ error: 'Erreur lors de la mise à jour du patient.' });
      }
    },
  );

  // Legal archival / deletion honoring medical retention policy
  app.delete(
    '/api/patients/:id',
    requireAuth,
    requireRoles('doctor', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const id = Number(req.params['id']);
        const [existing] = await db.select().from(patients).where(eq(patients.id, id)).limit(1);
        if (!existing || existing.clinicId !== ctx.clinicId) {
          res.status(404).json({ error: 'Patient introuvable.' });
          return;
        }
        if (ctx.role === 'doctor' && ctx.doctor && existing.primaryDoctorId !== ctx.doctor.id) {
          res.status(403).json({ error: 'Accès non autorisé.' });
          return;
        }

        const forceDelete = req.query['force'] === 'true';
        const retentionActive =
          existing.retentionUntil && existing.retentionUntil > new Date().toISOString().slice(0, 10);

        if (retentionActive && !forceDelete) {
          const [archived] = await db
            .update(patients)
            .set({ archivedAt: new Date(), updatedAt: new Date() })
            .where(eq(patients.id, id))
            .returning();
          await logAudit({
            clinicId: ctx.clinicId,
            actorUserId: ctx.user.id,
            actorEmail: ctx.user.email,
            actorRole: ctx.role,
            action: 'ARCHIVE_PATIENT_LEGAL_RETENTION',
            resourceType: 'patient',
            resourceId: id,
            req,
          });
          emitRealtimeEvent({
            type: 'patient:changed',
            clinicId: ctx.clinicId,
            doctorId: existing.primaryDoctorId,
          });
          res.json({
            archived: true,
            message: `Dossier archivé conformément à la conservation légale (jusqu'au ${existing.retentionUntil}).`,
            patient: archived,
          });
          return;
        }

        await db.delete(patients).where(eq(patients.id, id));
        await logAudit({
          clinicId: ctx.clinicId,
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: ctx.role,
          action: 'DELETE_PATIENT',
          resourceType: 'patient',
          resourceId: id,
          req,
        });
        emitRealtimeEvent({
          type: 'patient:changed',
          clinicId: ctx.clinicId,
          doctorId: existing.primaryDoctorId,
        });
        res.json({ deleted: true });
      } catch (err) {
        console.error('Delete patient error:', err);
        res.status(500).json({ error: 'Erreur lors de la suppression du dossier.' });
      }
    },
  );

  // Allergies & Medical History (Doctors only)
  app.post(
    '/api/patients/:id/allergies',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const patientId = Number(req.params['id']);
        const [pat] = await db.select().from(patients).where(eq(patients.id, patientId)).limit(1);
        if (!pat || pat.clinicId !== ctx.clinicId || pat.primaryDoctorId !== ctx.doctor?.id) {
          res.status(403).json({ error: 'Accès non autorisé.' });
          return;
        }
        const b = req.body as Record<string, unknown>;
        const [created] = await db
          .insert(allergies)
          .values({
            patientId,
            allergen: String(b['allergen'] || '').trim(),
            reaction: String(b['reaction'] || ''),
            severity: String(b['severity'] || 'moderate'),
            verifiedByDoctorId: ctx.doctor!.id,
            notes: String(b['notes'] || ''),
          })
          .returning();
        res.status(201).json({ allergy: created });
      } catch (err) {
        console.error('Add allergy error:', err);
        res.status(500).json({ error: 'Impossible d’ajouter l’allergie.' });
      }
    },
  );

  app.delete(
    '/api/patients/:id/allergies/:allergyId',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const allergyId = Number(req.params['allergyId']);
        await db.delete(allergies).where(eq(allergies.id, allergyId));
        res.json({ deleted: true });
      } catch (err) {
        console.error('Delete allergy error:', err);
        res.status(500).json({ error: 'Impossible de supprimer l’allergie.' });
      }
    },
  );

  app.post(
    '/api/patients/:id/history',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const patientId = Number(req.params['id']);
        const [pat] = await db.select().from(patients).where(eq(patients.id, patientId)).limit(1);
        if (!pat || pat.clinicId !== ctx.clinicId || pat.primaryDoctorId !== ctx.doctor?.id) {
          res.status(403).json({ error: 'Accès non autorisé.' });
          return;
        }
        const b = req.body as Record<string, unknown>;
        const [created] = await db
          .insert(medicalHistory)
          .values({
            patientId,
            category: String(b['category'] || 'chronic'),
            title: String(b['title'] || '').trim(),
            description: String(b['description'] || ''),
            diagnosedDate: String(b['diagnosedDate'] || ''),
            status: String(b['status'] || 'Actif'),
          })
          .returning();
        res.status(201).json({ historyItem: created });
      } catch (err) {
        console.error('Add medical history error:', err);
        res.status(500).json({ error: 'Impossible d’ajouter l’antécédent.' });
      }
    },
  );

  app.post(
    '/api/patients/:id/labs',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const patientId = Number(req.params['id']);
        const [pat] = await db.select().from(patients).where(eq(patients.id, patientId)).limit(1);
        if (!pat || pat.clinicId !== ctx.clinicId || pat.primaryDoctorId !== ctx.doctor?.id) {
          res.status(403).json({ error: 'Accès non autorisé.' });
          return;
        }
        const b = req.body as Record<string, unknown>;
        const [created] = await db
          .insert(labResults)
          .values({
            clinicId: ctx.clinicId!,
            patientId,
            doctorId: ctx.doctor!.id,
            testName: String(b['testName'] || '').trim(),
            category: String(b['category'] || 'biology'),
            resultValue: String(b['resultValue'] || '').trim(),
            referenceRange: String(b['referenceRange'] || ''),
            unit: String(b['unit'] || ''),
            isAbnormal: Boolean(b['isAbnormal']),
            performedAt: String(b['performedAt'] || new Date().toISOString().slice(0, 10)),
            notes: String(b['notes'] || ''),
            visibleToPatient: Boolean(b['visibleToPatient']),
          })
          .returning();
        res.status(201).json({ labResult: created });
      } catch (err) {
        console.error('Add lab result error:', err);
        res.status(500).json({ error: 'Impossible d’enregistrer le résultat d’analyse.' });
      }
    },
  );

  // Import patients batch (JSON)
  app.post(
    '/api/patients/import',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.status(400).json({ error: 'Cabinet non configuré.' });
          return;
        }
        const items = Array.isArray((req.body as Record<string, unknown>)['patients'])
          ? ((req.body as Record<string, unknown>)['patients'] as Array<Record<string, unknown>>)
          : [];
        if (items.length === 0 || items.length > 200) {
          res.status(400).json({ error: 'Fournissez entre 1 et 200 dossiers patients à importer.' });
          return;
        }

        const inserted = [];
        for (const row of items) {
          const firstName = String(row['firstName'] || '').trim();
          const lastName = String(row['lastName'] || '').trim();
          const dateOfBirth = String(row['dateOfBirth'] || '1990-01-01').trim();
          if (!firstName || !lastName) continue;
          const [created] = await db
            .insert(patients)
            .values({
              clinicId: ctx.clinicId,
              primaryDoctorId: ctx.doctor?.id ?? null,
              firstName,
              lastName,
              dateOfBirth,
              gender: String(row['gender'] || 'Non spécifié'),
              phone: String(row['phone'] || ''),
              email: String(row['email'] || '').toLowerCase(),
              address: String(row['address'] || ''),
              bloodGroup: String(row['bloodGroup'] || 'Inconnu'),
              consentSigned: true,
              consentDate: new Date().toISOString().slice(0, 10),
            })
            .returning();
          inserted.push(created);
        }

        await logAudit({
          clinicId: ctx.clinicId,
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: ctx.role,
          action: 'IMPORT_PATIENTS',
          resourceType: 'patient',
          details: { importedCount: inserted.length },
          req,
        });

        res.status(201).json({ importedCount: inserted.length });
      } catch (err) {
        console.error('Import patients error:', err);
        res.status(500).json({ error: 'Erreur lors de l’importation des patients.' });
      }
    },
  );
}
