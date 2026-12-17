import type { Express, Response } from 'express';
import { and, desc, eq, ilike, or } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  allergies,
  appointments,
  consultations,
  invoices,
  medicalDocuments,
  medicalRecords,
  medications,
  patients,
  prescriptionItems,
  prescriptions,
} from '../../db/schema.ts';
import { ensureReferenceCatalog } from '../medicationsSeed.ts';
import { logAudit, requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';
import { emitRealtimeEvent } from '../realtime.ts';

function generateNumber(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${datePart}-${randPart}`;
}

export function registerClinicalRoutes(app: Express): void {
  // =========================================================================
  // CONSULTATIONS
  // =========================================================================
  app.get(
    '/api/consultations',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.doctor) {
          res.json({ consultations: [] });
          return;
        }
        const rows = await db
          .select({
            consultation: consultations,
            patientFirstName: patients.firstName,
            patientLastName: patients.lastName,
            patientDob: patients.dateOfBirth,
          })
          .from(consultations)
          .innerJoin(patients, eq(consultations.patientId, patients.id))
          .where(eq(consultations.doctorId, ctx.doctor.id))
          .orderBy(desc(consultations.createdAt));

        res.json({
          consultations: rows.map((r) => ({
            ...r.consultation,
            patientName: `${r.patientFirstName} ${r.patientLastName}`,
            patientDob: r.patientDob,
          })),
        });
      } catch (err) {
        console.error('List consultations error:', err);
        res.status(500).json({ error: 'Impossible de charger les consultations.' });
      }
    },
  );

  app.post(
    '/api/consultations',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.doctor || !ctx.clinicId) {
          res.status(400).json({ error: 'Profil médecin requis.' });
          return;
        }
        const b = req.body as Record<string, unknown>;
        const patientId = Number(b['patientId']);
        if (!Number.isFinite(patientId)) {
          res.status(400).json({ error: 'Patient requis.' });
          return;
        }

        const [pat] = await db.select().from(patients).where(eq(patients.id, patientId)).limit(1);
        if (!pat || pat.clinicId !== ctx.clinicId || (pat.primaryDoctorId && pat.primaryDoctorId !== ctx.doctor.id)) {
          res.status(403).json({ error: 'Accès patient non autorisé.' });
          return;
        }

        const [created] = await db
          .insert(consultations)
          .values({
            clinicId: ctx.clinicId,
            appointmentId: b['appointmentId'] ? Number(b['appointmentId']) : null,
            patientId,
            doctorId: ctx.doctor.id,
            chiefComplaint: String(b['chiefComplaint'] || ''),
            symptoms: String(b['symptoms'] || ''),
            symptomDuration: String(b['symptomDuration'] || ''),
            heightCm: String(b['heightCm'] || ''),
            weightKg: String(b['weightKg'] || ''),
            bloodPressure: String(b['bloodPressure'] || ''),
            temperatureC: String(b['temperatureC'] || ''),
            heartRateBpm: String(b['heartRateBpm'] || ''),
            oxygenSaturation: String(b['oxygenSaturation'] || ''),
            observations: String(b['observations'] || ''),
            diagnosis: String(b['diagnosis'] || ''),
            requestedExams: String(b['requestedExams'] || ''),
            proposedTreatment: String(b['proposedTreatment'] || ''),
            nextConsultationDate: String(b['nextConsultationDate'] || ''),
            status: 'in_progress',
          })
          .returning();

        res.status(201).json({ consultation: created });
      } catch (err) {
        console.error('Create consultation error:', err);
        res.status(500).json({ error: 'Impossible de démarrer la consultation.' });
      }
    },
  );

  app.post(
    '/api/consultations/:id/complete',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const id = Number(req.params['id']);
        const [existing] = await db
          .select()
          .from(consultations)
          .where(eq(consultations.id, id))
          .limit(1);

        if (!existing || existing.doctorId !== ctx.doctor?.id) {
          res.status(404).json({ error: 'Consultation introuvable.' });
          return;
        }

        const b = req.body as Record<string, unknown>;
        const [completed] = await db
          .update(consultations)
          .set({
            chiefComplaint: String(b['chiefComplaint'] ?? existing.chiefComplaint),
            symptoms: String(b['symptoms'] ?? existing.symptoms),
            symptomDuration: String(b['symptomDuration'] ?? existing.symptomDuration),
            heightCm: String(b['heightCm'] ?? existing.heightCm),
            weightKg: String(b['weightKg'] ?? existing.weightKg),
            bloodPressure: String(b['bloodPressure'] ?? existing.bloodPressure),
            temperatureC: String(b['temperatureC'] ?? existing.temperatureC),
            heartRateBpm: String(b['heartRateBpm'] ?? existing.heartRateBpm),
            oxygenSaturation: String(b['oxygenSaturation'] ?? existing.oxygenSaturation),
            observations: String(b['observations'] ?? existing.observations),
            diagnosis: String(b['diagnosis'] ?? existing.diagnosis),
            requestedExams: String(b['requestedExams'] ?? existing.requestedExams),
            proposedTreatment: String(b['proposedTreatment'] ?? existing.proposedTreatment),
            nextConsultationDate: String(b['nextConsultationDate'] ?? existing.nextConsultationDate),
            status: 'completed',
            completedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(consultations.id, id))
          .returning();

        if (existing.appointmentId) {
          await db
            .update(appointments)
            .set({ status: 'completed', updatedAt: new Date() })
            .where(eq(appointments.id, existing.appointmentId));
        }

        // Write structured summary into medical_records
        await db.insert(medicalRecords).values({
          clinicId: existing.clinicId,
          patientId: existing.patientId,
          doctorId: existing.doctorId,
          consultationId: id,
          recordType: 'consultation_summary',
          title: `Consultation — ${completed!.chiefComplaint || 'Suivi médical'}`,
          summary: `${completed!.diagnosis ? `Diagnostic : ${completed!.diagnosis}. ` : ''}${completed!.observations || ''}`,
          dataJson: {
            vitals: {
              bp: completed!.bloodPressure,
              temp: completed!.temperatureC,
              hr: completed!.heartRateBpm,
              weight: completed!.weightKg,
            },
            treatment: completed!.proposedTreatment,
          },
          isConfidential: true,
        });

        let createdInvoice = null;
        if (b['generateInvoice']) {
          const fee = String(b['consultationFee'] || ctx.doctor?.consultationFee || '30.00');
          const [inv] = await db
            .insert(invoices)
            .values({
              clinicId: existing.clinicId,
              patientId: existing.patientId,
              doctorId: existing.doctorId,
              consultationId: id,
              invoiceNumber: generateNumber('FAC'),
              amount: fee,
              taxAmount: '0.00',
              totalAmount: fee,
              status: 'pending',
              description: `Consultation médicale (${completed!.chiefComplaint || 'Générale'})`,
              dueDate: new Date().toISOString().slice(0, 10),
            })
            .returning();
          createdInvoice = inv;
        }

        await logAudit({
          clinicId: ctx.clinicId,
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: ctx.role,
          action: 'COMPLETE_CONSULTATION',
          resourceType: 'consultation',
          resourceId: id,
          req,
        });

        emitRealtimeEvent({
          type: 'consultation:changed',
          clinicId: existing.clinicId,
          doctorId: existing.doctorId,
        });

        res.json({ consultation: completed, invoice: createdInvoice });
      } catch (err) {
        console.error('Complete consultation error:', err);
        res.status(500).json({ error: 'Impossible de finaliser la consultation.' });
      }
    },
  );

  // =========================================================================
  // MEDICATIONS & PRESCRIPTIONS
  // =========================================================================
  app.get('/api/medications', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      await ensureReferenceCatalog();
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
      const rows = q
        ? await db
            .select()
            .from(medications)
            .where(
              or(
                ilike(medications.name, `%${q}%`),
                ilike(medications.genericName, `%${q}%`),
                ilike(medications.category, `%${q}%`),
              ),
            )
        : await db.select().from(medications);
      res.json({ medications: rows });
    } catch (err) {
      console.error('Medications search error:', err);
      res.status(500).json({ error: 'Erreur lors de la recherche de médicaments.' });
    }
  });

  app.post(
    '/api/prescriptions/check-safety',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const b = req.body as Record<string, unknown>;
        const patientId = Number(b['patientId']);
        const itemNames = Array.isArray(b['medications'])
          ? (b['medications'] as string[]).map((s) => s.toLowerCase())
          : [];

        const warnings: Array<{ severity: 'warning' | 'critical'; message: string }> = [];

        if (Number.isFinite(patientId)) {
          const [pat] = await db.select().from(patients).where(eq(patients.id, patientId)).limit(1);
          const patAllergies = await db
            .select()
            .from(allergies)
            .where(eq(allergies.patientId, patientId));

          const catalog = await db.select().from(medications);
          const selectedMeds = catalog.filter((m) =>
            itemNames.some(
              (n) =>
                m.name.toLowerCase().includes(n) ||
                n.includes(m.genericName.toLowerCase()) ||
                n.includes(m.name.toLowerCase()),
            ),
          );

          // Check patient allergies against medication allergenClass & name
          for (const allergy of patAllergies) {
            const algLower = allergy.allergen.toLowerCase();
            for (const med of selectedMeds) {
              if (
                med.name.toLowerCase().includes(algLower) ||
                med.genericName.toLowerCase().includes(algLower) ||
                (med.allergenClass && algLower.includes(med.allergenClass.toLowerCase())) ||
                (med.allergenClass && med.allergenClass.toLowerCase().includes(algLower))
              ) {
                warnings.push({
                  severity: 'critical',
                  message: `ALERTE ALLERGIE : Le patient présente une allergie déclarée à "${allergy.allergen}" (${allergy.severity}). Risque avec ${med.name} (${med.allergenClass}).`,
                });
              }
            }
          }

          // Check pairwise drug-drug interactions & regular medications
          const regularMedsText = (pat?.regularMedications || '').toLowerCase();
          for (const med of selectedMeds) {
            for (const inter of med.interactions || []) {
              const interLower = inter.toLowerCase();
              const hitsSelected = itemNames.some((n) => n.includes(interLower) || interLower.includes(n));
              const hitsRegular = regularMedsText.includes(interLower);
              if (hitsSelected || hitsRegular) {
                warnings.push({
                  severity: 'warning',
                  message: `Interaction potentielle à vérifier : ${med.name} avec "${inter}" ${hitsRegular ? '(traitement habituel du patient)' : '(dans cette ordonnance)'}.`,
                });
              }
            }
          }
        }

        res.json({ warnings });
      } catch (err) {
        console.error('Prescription safety check error:', err);
        res.status(500).json({ error: 'Impossible d’effectuer la vérification de sécurité.' });
      }
    },
  );

  app.get(
    '/api/prescriptions',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.doctor) {
          res.json({ prescriptions: [] });
          return;
        }
        const rows = await db
          .select({
            prescription: prescriptions,
            patientFirstName: patients.firstName,
            patientLastName: patients.lastName,
            patientDob: patients.dateOfBirth,
          })
          .from(prescriptions)
          .innerJoin(patients, eq(prescriptions.patientId, patients.id))
          .where(eq(prescriptions.doctorId, ctx.doctor.id))
          .orderBy(desc(prescriptions.createdAt));

        const full = await Promise.all(
          rows.map(async (r) => {
            const items = await db
              .select()
              .from(prescriptionItems)
              .where(eq(prescriptionItems.prescriptionId, r.prescription.id));
            return {
              ...r.prescription,
              patientName: `${r.patientFirstName} ${r.patientLastName}`,
              patientDob: r.patientDob,
              items,
            };
          }),
        );

        res.json({ prescriptions: full });
      } catch (err) {
        console.error('List prescriptions error:', err);
        res.status(500).json({ error: 'Impossible de charger les ordonnances.' });
      }
    },
  );

  app.post(
    '/api/prescriptions',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.doctor || !ctx.clinicId) {
          res.status(403).json({ error: 'Seul un médecin peut créer une ordonnance.' });
          return;
        }
        const b = req.body as Record<string, unknown>;
        const patientId = Number(b['patientId']);
        const items = Array.isArray(b['items'])
          ? (b['items'] as Array<Record<string, unknown>>)
          : [];

        if (!Number.isFinite(patientId) || items.length === 0) {
          res.status(400).json({ error: 'Patient et au moins un médicament sont requis.' });
          return;
        }

        const rxNumber = generateNumber('RX');
        const validateNow = Boolean(b['validateAndSign']);

        const [created] = await db
          .insert(prescriptions)
          .values({
            clinicId: ctx.clinicId,
            patientId,
            doctorId: ctx.doctor.id,
            consultationId: b['consultationId'] ? Number(b['consultationId']) : null,
            prescriptionNumber: rxNumber,
            issueDate: String(b['issueDate'] || new Date().toISOString().slice(0, 10)),
            recommendations: String(b['recommendations'] || ''),
            aiWarningsJson: Array.isArray(b['warnings']) ? (b['warnings'] as string[]) : [],
            doctorSignatureUrl: validateNow
              ? String(b['doctorSignatureUrl'] || ctx.doctor.signatureDataUrl || `Signé électroniquement par Dr. ${ctx.user.lastName}`)
              : '',
            isValidated: validateNow,
            validatedAt: validateNow ? new Date() : null,
          })
          .returning();

        const insertedItems = await db
          .insert(prescriptionItems)
          .values(
            items.map((it) => ({
              prescriptionId: created!.id,
              medicationId: it['medicationId'] ? Number(it['medicationId']) : null,
              medicationName: String(it['medicationName'] || ''),
              dosage: String(it['dosage'] || ''),
              frequency: String(it['frequency'] || ''),
              duration: String(it['duration'] || ''),
              instructions: String(it['instructions'] || ''),
            })),
          )
          .returning();

        await logAudit({
          clinicId: ctx.clinicId,
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: ctx.role,
          action: validateNow ? 'CREATE_AND_SIGN_PRESCRIPTION' : 'CREATE_PRESCRIPTION_DRAFT',
          resourceType: 'prescription',
          resourceId: created!.id,
          req,
        });

        emitRealtimeEvent({
          type: 'prescription:changed',
          clinicId: ctx.clinicId,
          doctorId: ctx.doctor.id,
        });

        res.status(201).json({ prescription: { ...created, items: insertedItems } });
      } catch (err) {
        console.error('Create prescription error:', err);
        res.status(500).json({ error: 'Impossible d’enregistrer l’ordonnance.' });
      }
    },
  );

  app.post(
    '/api/prescriptions/:id/validate',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const id = Number(req.params['id']);
        const [existing] = await db
          .select()
          .from(prescriptions)
          .where(eq(prescriptions.id, id))
          .limit(1);
        if (!existing || existing.doctorId !== ctx.doctor?.id) {
          res.status(404).json({ error: 'Ordonnance introuvable.' });
          return;
        }
        const b = req.body as Record<string, unknown>;
        const [updated] = await db
          .update(prescriptions)
          .set({
            isValidated: true,
            validatedAt: new Date(),
            doctorSignatureUrl: String(
              b['doctorSignatureUrl'] ||
                ctx.doctor?.signatureDataUrl ||
                `Signé électroniquement par Dr. ${ctx.user.lastName}`,
            ),
          })
          .where(eq(prescriptions.id, id))
          .returning();

        await logAudit({
          clinicId: ctx.clinicId,
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: ctx.role,
          action: 'VALIDATE_PRESCRIPTION',
          resourceType: 'prescription',
          resourceId: id,
          req,
        });

        emitRealtimeEvent({
          type: 'prescription:changed',
          clinicId: existing.clinicId,
          doctorId: existing.doctorId,
        });

        res.json({ prescription: updated });
      } catch (err) {
        console.error('Validate prescription error:', err);
        res.status(500).json({ error: 'Erreur lors de la validation.' });
      }
    },
  );

  // =========================================================================
  // MEDICAL DOCUMENTS
  // =========================================================================
  app.get(
    '/api/documents',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.doctor) {
          res.json({ documents: [] });
          return;
        }
        const rows = await db
          .select({
            doc: medicalDocuments,
            patientFirstName: patients.firstName,
            patientLastName: patients.lastName,
            patientDob: patients.dateOfBirth,
          })
          .from(medicalDocuments)
          .innerJoin(patients, eq(medicalDocuments.patientId, patients.id))
          .where(eq(medicalDocuments.doctorId, ctx.doctor.id))
          .orderBy(desc(medicalDocuments.createdAt));

        res.json({
          documents: rows.map((r) => ({
            ...r.doc,
            patientName: `${r.patientFirstName} ${r.patientLastName}`,
            patientDob: r.patientDob,
          })),
        });
      } catch (err) {
        console.error('List documents error:', err);
        res.status(500).json({ error: 'Impossible de charger les documents médicaux.' });
      }
    },
  );

  app.post(
    '/api/documents',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.doctor || !ctx.clinicId) {
          res.status(403).json({ error: 'Profil médecin requis.' });
          return;
        }
        const b = req.body as Record<string, unknown>;
        const patientId = Number(b['patientId']);
        const docType = String(b['docType'] || 'certificate');
        const title = String(b['title'] || '').trim();
        const content = String(b['content'] || '').trim();
        if (!Number.isFinite(patientId) || !title || !content) {
          res.status(400).json({ error: 'Patient, titre et contenu sont requis.' });
          return;
        }

        const isValidated = Boolean(b['isValidated']);
        const [created] = await db
          .insert(medicalDocuments)
          .values({
            clinicId: ctx.clinicId,
            patientId,
            doctorId: ctx.doctor.id,
            consultationId: b['consultationId'] ? Number(b['consultationId']) : null,
            docType,
            title,
            content,
            isValidated,
            visibleToPatient: isValidated && Boolean(b['visibleToPatient']),
            validatedAt: isValidated ? new Date() : null,
          })
          .returning();

        await logAudit({
          clinicId: ctx.clinicId,
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: ctx.role,
          action: 'CREATE_MEDICAL_DOCUMENT',
          resourceType: 'medical_document',
          resourceId: created!.id,
          req,
        });

        res.status(201).json({ document: created });
      } catch (err) {
        console.error('Create document error:', err);
        res.status(500).json({ error: 'Impossible de créer le document médical.' });
      }
    },
  );

  app.post(
    '/api/documents/:id/validate',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const id = Number(req.params['id']);
        const [existing] = await db
          .select()
          .from(medicalDocuments)
          .where(eq(medicalDocuments.id, id))
          .limit(1);
        if (!existing || existing.doctorId !== ctx.doctor?.id) {
          res.status(404).json({ error: 'Document introuvable.' });
          return;
        }
        const b = req.body as Record<string, unknown>;
        const [updated] = await db
          .update(medicalDocuments)
          .set({
            isValidated: true,
            visibleToPatient: Boolean(b['visibleToPatient'] ?? true),
            validatedAt: new Date(),
          })
          .where(eq(medicalDocuments.id, id))
          .returning();

        res.json({ document: updated });
      } catch (err) {
        console.error('Validate document error:', err);
        res.status(500).json({ error: 'Erreur lors de la validation du document.' });
      }
    },
  );
}
