import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { and, asc, desc, eq, gt, gte, lt, lte, ne } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  appointments,
  clinics,
  doctors,
  notifications,
  patients,
  users,
  whatsappLogs,
} from '../../db/schema.ts';
import { logAudit, requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';
import { emitRealtimeEvent } from '../realtime.ts';

function digitsOnly(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '');
  if (cleaned.startsWith('+')) return cleaned.slice(1);
  if (cleaned.startsWith('00')) return cleaned.slice(2);
  // Default France (+33) normalization for local 10-digit 06/07/01 numbers
  if (cleaned.length === 10 && cleaned.startsWith('0')) {
    return `33${cleaned.slice(1)}`;
  }
  return cleaned.replace(/\D/g, '');
}

function isWhatsappCloudConfigured(): boolean {
  return Boolean(
    process.env['WHATSAPP_ACCESS_TOKEN'] && process.env['WHATSAPP_PHONE_NUMBER_ID'],
  );
}

function buildWhatsappMessage(
  messageType: string,
  ctx: {
    patientName: string;
    doctorName: string;
    clinicName: string;
    startTime: Date;
    reason: string;
  },
): string {
  const dateStr = ctx.startTime.toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const timeStr = ctx.startTime.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  });

  switch (messageType) {
    case 'confirmation':
      return `Bonjour ${ctx.patientName}, votre rendez-vous avec ${ctx.doctorName} (${ctx.clinicName}) est confirmé le ${dateStr} à ${timeStr} (${ctx.reason}). Répondez ANNULER si vous avez un empêchement.`;
    case 'reschedule':
      return `Bonjour ${ctx.patientName}, votre rendez-vous avec ${ctx.doctorName} (${ctx.clinicName}) a été reprogrammé au ${dateStr} à ${timeStr} (${ctx.reason}). Répondez CONFIRMER pour valider.`;
    case 'cancellation':
      return `Bonjour ${ctx.patientName}, votre rendez-vous du ${dateStr} à ${timeStr} avec ${ctx.doctorName} (${ctx.clinicName}) a été annulé. Répondez RDV AAAA-MM-JJ HH:MM pour demander un autre créneau.`;
    case 'reminder':
    default:
      return `Bonjour ${ctx.patientName}, rappel de votre rendez-vous médical avec ${ctx.doctorName} (${ctx.clinicName}) le ${dateStr} à ${timeStr} (${ctx.reason}). Merci de répondre CONFIRMER ou ANNULER.`;
  }
}

async function sendViaMetaCloudApi(
  toDigits: string,
  text: string,
): Promise<{ sent: boolean; messageId?: string; error?: string }> {
  const token = process.env['WHATSAPP_ACCESS_TOKEN'];
  const phoneNumberId = process.env['WHATSAPP_PHONE_NUMBER_ID'];
  if (!token || !phoneNumberId) {
    return { sent: false, error: 'Meta Cloud API non configurée' };
  }

  try {
    const resp = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: toDigits,
        type: 'text',
        text: { preview_url: false, body: text },
      }),
    });
    const data = (await resp.json()) as {
      messages?: Array<{ id: string }>;
      error?: { message?: string };
    };
    if (!resp.ok) {
      return { sent: false, error: data.error?.message || `HTTP ${resp.status}` };
    }
    return { sent: true, messageId: data.messages?.[0]?.id || '' };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : 'Erreur réseau WhatsApp' };
  }
}

function verifyMetaWebhookSignature(req: Request): boolean {
  const appSecret = process.env['WHATSAPP_APP_SECRET'];
  if (!appSecret) return true;
  const sigHeader = req.headers['x-hub-signature-256'];
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  if (typeof sigHeader !== 'string' || !rawBody) return false;
  const expected = `sha256=${crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  const a = Buffer.from(sigHeader, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function registerWhatsappRoutes(app: Express): void {
  // Status & webhook URL (never exposes secrets)
  app.get(
    '/api/whatsapp/status',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        let clinicWhatsappNumber = process.env['WHATSAPP_BUSINESS_NUMBER'] || '';
        if (ctx.clinicId) {
          const [clinic] = await db
            .select()
            .from(clinics)
            .where(eq(clinics.id, ctx.clinicId))
            .limit(1);
          const customNum = clinic?.settingsJson?.['whatsappNumber'];
          if (typeof customNum === 'string' && customNum.trim()) {
            clinicWhatsappNumber = customNum.trim();
          }
        }
        const baseUrl = (process.env['APP_URL'] || '').replace(/\/+$/, '');
        res.json({
          cloudApiConfigured: isWhatsappCloudConfigured(),
          accessTokenConfigured: Boolean(process.env['WHATSAPP_ACCESS_TOKEN']),
          phoneNumberIdConfigured: Boolean(process.env['WHATSAPP_PHONE_NUMBER_ID']),
          verifyTokenConfigured: Boolean(process.env['WHATSAPP_VERIFY_TOKEN']),
          appSecretConfigured: Boolean(process.env['WHATSAPP_APP_SECRET']),
          businessNumberConfigured: Boolean(clinicWhatsappNumber),
          clinicWhatsappNumber,
          webhookUrl: baseUrl ? `${baseUrl}/api/webhooks/whatsapp` : '/api/webhooks/whatsapp',
        });
      } catch (err) {
        console.error('WhatsApp status error:', err);
        res.status(500).json({ error: 'Impossible de charger la configuration WhatsApp.' });
      }
    },
  );

  // Update clinic public WhatsApp Business phone number (no secrets)
  app.patch(
    '/api/whatsapp/settings',
    requireAuth,
    requireRoles('doctor', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.status(400).json({ error: 'Cabinet non configuré.' });
          return;
        }
        const b = req.body as Record<string, unknown>;
        const whatsappNumber = String(b['whatsappNumber'] || '').trim();
        const [clinic] = await db
          .select()
          .from(clinics)
          .where(eq(clinics.id, ctx.clinicId))
          .limit(1);
        if (!clinic) {
          res.status(404).json({ error: 'Cabinet introuvable.' });
          return;
        }

        const nextSettings = {
          ...(clinic.settingsJson || {}),
          whatsappNumber,
        };
        await db
          .update(clinics)
          .set({ settingsJson: nextSettings, updatedAt: new Date() })
          .where(eq(clinics.id, ctx.clinicId));

        res.json({ clinicWhatsappNumber: whatsappNumber });
      } catch (err) {
        console.error('Update WhatsApp settings error:', err);
        res.status(500).json({ error: 'Erreur lors de la mise à jour.' });
      }
    },
  );

  // Scoped WhatsApp message history
  app.get(
    '/api/whatsapp/logs',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.json({ logs: [] });
          return;
        }
        const conditions = [eq(whatsappLogs.clinicId, ctx.clinicId)];
        if (ctx.role === 'doctor' && ctx.doctor) {
          conditions.push(eq(whatsappLogs.doctorId, ctx.doctor.id));
        }

        const rows = await db
          .select({
            log: whatsappLogs,
            patientFirstName: patients.firstName,
            patientLastName: patients.lastName,
          })
          .from(whatsappLogs)
          .leftJoin(patients, eq(whatsappLogs.patientId, patients.id))
          .where(and(...conditions))
          .orderBy(desc(whatsappLogs.createdAt))
          .limit(50);

        res.json({
          logs: rows.map((r) => ({
            ...r.log,
            patientName:
              r.patientFirstName || r.patientLastName
                ? `${r.patientFirstName || ''} ${r.patientLastName || ''}`.trim()
                : r.log.phoneNumber,
          })),
        });
      } catch (err) {
        console.error('WhatsApp logs error:', err);
        res.status(500).json({ error: 'Impossible de charger le journal WhatsApp.' });
      }
    },
  );

  // Send / prepare WhatsApp appointment message for a specific appointment
  app.post(
    '/api/whatsapp/appointments/:id/send',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const apptId = Number(req.params['id']);
        if (!Number.isFinite(apptId)) {
          res.status(400).json({ error: 'Rendez-vous invalide.' });
          return;
        }

        const [row] = await db
          .select({
            appointment: appointments,
            patient: patients,
            doctorUser: users,
            clinic: clinics,
          })
          .from(appointments)
          .innerJoin(patients, eq(appointments.patientId, patients.id))
          .innerJoin(doctors, eq(appointments.doctorId, doctors.id))
          .innerJoin(users, eq(doctors.userId, users.id))
          .innerJoin(clinics, eq(appointments.clinicId, clinics.id))
          .where(eq(appointments.id, apptId))
          .limit(1);

        if (!row || row.appointment.clinicId !== ctx.clinicId) {
          res.status(404).json({ error: 'Rendez-vous introuvable.' });
          return;
        }
        if (ctx.role === 'doctor' && ctx.doctor && row.appointment.doctorId !== ctx.doctor.id) {
          res.status(403).json({ error: 'Accès non autorisé.' });
          return;
        }

        const b = req.body as Record<string, unknown>;
        const messageType = String(b['messageType'] || 'reminder');
        const targetPhone = String(b['phoneNumber'] || row.patient.phone || '').trim();
        const toDigits = digitsOnly(targetPhone);
        if (!toDigits || toDigits.length < 8) {
          res.status(400).json({
            error: 'Le patient ne possède pas de numéro de téléphone WhatsApp valide dans sa fiche.',
          });
          return;
        }

        const customText = typeof b['customMessage'] === 'string' ? b['customMessage'].trim() : '';
        const text =
          customText ||
          buildWhatsappMessage(messageType, {
            patientName: `${row.patient.firstName} ${row.patient.lastName}`,
            doctorName: `Dr. ${row.doctorUser.firstName} ${row.doctorUser.lastName}`,
            clinicName: row.clinic.name,
            startTime: new Date(row.appointment.startTime),
            reason: row.appointment.reason,
          });

        const apiResult = await sendViaMetaCloudApi(toDigits, text);
        const deliveryStatus = apiResult.sent ? 'sent_api' : 'prepared_link';

        const [logEntry] = await db
          .insert(whatsappLogs)
          .values({
            clinicId: row.appointment.clinicId,
            appointmentId: row.appointment.id,
            patientId: row.patient.id,
            doctorId: row.appointment.doctorId,
            phoneNumber: `+${toDigits}`,
            direction: 'outbound',
            messageType,
            content: text,
            deliveryStatus,
            externalMessageId: apiResult.messageId || '',
          })
          .returning();

        if (messageType === 'reminder' || messageType === 'confirmation') {
          await db
            .update(appointments)
            .set({ reminderSent: true, updatedAt: new Date() })
            .where(eq(appointments.id, apptId));
        }

        await logAudit({
          clinicId: ctx.clinicId,
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: ctx.role,
          action: 'WHATSAPP_APPOINTMENT_MESSAGE',
          resourceType: 'appointment',
          resourceId: apptId,
          details: { messageType, deliveryStatus },
          req,
        });

        emitRealtimeEvent({
          type: 'appointment:changed',
          clinicId: ctx.clinicId,
          doctorId: row.appointment.doctorId,
        });

        const waUrl = `https://wa.me/${toDigits}?text=${encodeURIComponent(text)}`;
        res.json({
          sentViaApi: apiResult.sent,
          apiNote: apiResult.sent ? undefined : apiResult.error,
          waUrl,
          message: text,
          log: logEntry,
        });
      } catch (err) {
        console.error('Send WhatsApp appointment error:', err);
        res.status(500).json({ error: 'Impossible de traiter le message WhatsApp.' });
      }
    },
  );

  // Batch remind upcoming appointments (next 48h)
  app.post(
    '/api/whatsapp/remind-upcoming',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.json({ processedCount: 0, sentApiCount: 0, preparedLinks: [] });
          return;
        }
        const now = new Date();
        const horizon = new Date(now.getTime() + 48 * 60 * 60 * 1000);

        const conditions = [
          eq(appointments.clinicId, ctx.clinicId),
          eq(appointments.reminderSent, false),
          ne(appointments.status, 'cancelled'),
          ne(appointments.status, 'completed'),
          gte(appointments.startTime, now),
          lte(appointments.startTime, horizon),
        ];
        if (ctx.role === 'doctor' && ctx.doctor) {
          conditions.push(eq(appointments.doctorId, ctx.doctor.id));
        }

        const upcoming = await db
          .select({
            appointment: appointments,
            patient: patients,
            doctorUser: users,
            clinic: clinics,
          })
          .from(appointments)
          .innerJoin(patients, eq(appointments.patientId, patients.id))
          .innerJoin(doctors, eq(appointments.doctorId, doctors.id))
          .innerJoin(users, eq(doctors.userId, users.id))
          .innerJoin(clinics, eq(appointments.clinicId, clinics.id))
          .where(and(...conditions))
          .orderBy(asc(appointments.startTime))
          .limit(25);

        let sentApiCount = 0;
        const preparedLinks: Array<{
          appointmentId: number;
          patientName: string;
          waUrl: string;
          sentViaApi: boolean;
        }> = [];

        for (const row of upcoming) {
          const toDigits = digitsOnly(row.patient.phone || '');
          if (!toDigits || toDigits.length < 8) continue;

          const text = buildWhatsappMessage('reminder', {
            patientName: `${row.patient.firstName} ${row.patient.lastName}`,
            doctorName: `Dr. ${row.doctorUser.firstName} ${row.doctorUser.lastName}`,
            clinicName: row.clinic.name,
            startTime: new Date(row.appointment.startTime),
            reason: row.appointment.reason,
          });

          const apiResult = await sendViaMetaCloudApi(toDigits, text);
          if (apiResult.sent) sentApiCount++;

          await db.insert(whatsappLogs).values({
            clinicId: row.appointment.clinicId,
            appointmentId: row.appointment.id,
            patientId: row.patient.id,
            doctorId: row.appointment.doctorId,
            phoneNumber: `+${toDigits}`,
            direction: 'outbound',
            messageType: 'reminder',
            content: text,
            deliveryStatus: apiResult.sent ? 'sent_api' : 'prepared_link',
            externalMessageId: apiResult.messageId || '',
          });

          await db
            .update(appointments)
            .set({ reminderSent: true, updatedAt: new Date() })
            .where(eq(appointments.id, row.appointment.id));

          preparedLinks.push({
            appointmentId: row.appointment.id,
            patientName: `${row.patient.firstName} ${row.patient.lastName}`,
            waUrl: `https://wa.me/${toDigits}?text=${encodeURIComponent(text)}`,
            sentViaApi: apiResult.sent,
          });
        }

        if (preparedLinks.length > 0) {
          emitRealtimeEvent({
            type: 'appointment:changed',
            clinicId: ctx.clinicId,
            doctorId: ctx.doctor?.id ?? null,
          });
        }

        res.json({
          processedCount: preparedLinks.length,
          sentApiCount,
          preparedLinks,
        });
      } catch (err) {
        console.error('Batch WhatsApp reminder error:', err);
        res.status(500).json({ error: 'Impossible de préparer les rappels WhatsApp.' });
      }
    },
  );

  // Meta WhatsApp Cloud API Webhook Verification
  app.get('/api/webhooks/whatsapp', (req: Request, res: Response) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const verifyToken = process.env['WHATSAPP_VERIFY_TOKEN'];

    if (
      mode === 'subscribe' &&
      verifyToken &&
      typeof token === 'string' &&
      token === verifyToken
    ) {
      res.status(200).send(String(challenge || ''));
      return;
    }
    res.sendStatus(403);
  });

  // Meta WhatsApp Cloud API Incoming Message Webhook (CONFIRMER, ANNULER, MES RDV, RDV YYYY-MM-DD HH:MM)
  app.post('/api/webhooks/whatsapp', async (req: Request, res: Response) => {
    if (!verifyMetaWebhookSignature(req)) {
      res.sendStatus(403);
      return;
    }

    // Acknowledge Meta immediately
    res.sendStatus(200);

    try {
      const payload = req.body as {
        entry?: Array<{
          changes?: Array<{
            value?: {
              messages?: Array<{
                id?: string;
                from?: string;
                type?: string;
                text?: { body?: string };
              }>;
            };
          }>;
        }>;
      };

      const messagesList =
        payload.entry?.[0]?.changes?.[0]?.value?.messages || [];

      for (const msg of messagesList) {
        const fromRaw = msg.from || '';
        const textBody = (msg.text?.body || '').trim();
        if (!fromRaw || !textBody) continue;

        const fromDigits = digitsOnly(fromRaw);
        const suffix9 = fromDigits.slice(-9);

        // Find matching patient by normalized phone suffix
        const allPatients = await db.select().from(patients);
        const matchedPatient = allPatients.find((p) => {
          const d = digitsOnly(p.phone || '');
          return d.length >= 8 && (d === fromDigits || d.endsWith(suffix9));
        });

        if (!matchedPatient) {
          await sendViaMetaCloudApi(
            fromDigits,
            'Bonjour, votre numéro n’est pas encore associé à un dossier patient MediAssist AI. Veuillez contacter le secrétariat du cabinet.',
          );
          continue;
        }

        await db.insert(whatsappLogs).values({
          clinicId: matchedPatient.clinicId,
          patientId: matchedPatient.id,
          doctorId: matchedPatient.primaryDoctorId,
          phoneNumber: `+${fromDigits}`,
          direction: 'inbound',
          messageType: 'booking_reply',
          content: textBody,
          deliveryStatus: 'received',
          externalMessageId: msg.id || '',
        });

        const upper = textBody.toUpperCase();
        const now = new Date();

        // Fetch patient's next upcoming non-cancelled appointment
        const [nextAppt] = await db
          .select()
          .from(appointments)
          .where(
            and(
              eq(appointments.patientId, matchedPatient.id),
              ne(appointments.status, 'cancelled'),
              ne(appointments.status, 'completed'),
              gte(appointments.startTime, now),
            ),
          )
          .orderBy(asc(appointments.startTime))
          .limit(1);

        let reply =
          'Commandes WhatsApp MediAssist AI :\n• CONFIRMER : confirmer votre prochain RDV\n• ANNULER : annuler votre prochain RDV\n• MES RDV : consulter vos prochains RDV\n• RDV AAAA-MM-JJ HH:MM Motif : demander un nouveau créneau';

        if (/^(CONFIRMER|OUI|OK)\b/.test(upper) && nextAppt) {
          await db
            .update(appointments)
            .set({ status: 'confirmed', updatedAt: new Date() })
            .where(eq(appointments.id, nextAppt.id));

          reply = `Merci ${matchedPatient.firstName}, votre rendez-vous du ${new Date(nextAppt.startTime).toLocaleString('fr-FR')} est bien confirmé.`;
          emitRealtimeEvent({
            type: 'appointment:changed',
            clinicId: matchedPatient.clinicId,
            doctorId: nextAppt.doctorId,
            title: 'RDV confirmé via WhatsApp',
            message: `${matchedPatient.firstName} ${matchedPatient.lastName} a confirmé son rendez-vous.`,
          });
        } else if (/^(ANNULER|NON)\b/.test(upper) && nextAppt) {
          await db
            .update(appointments)
            .set({ status: 'cancelled', updatedAt: new Date() })
            .where(eq(appointments.id, nextAppt.id));

          reply = `Votre rendez-vous du ${new Date(nextAppt.startTime).toLocaleString('fr-FR')} a été annulé. Répondez RDV AAAA-MM-JJ HH:MM si vous souhaitez replanifier.`;
          emitRealtimeEvent({
            type: 'appointment:changed',
            clinicId: matchedPatient.clinicId,
            doctorId: nextAppt.doctorId,
            title: 'RDV annulé via WhatsApp',
            message: `${matchedPatient.firstName} ${matchedPatient.lastName} a annulé son rendez-vous.`,
          });
        } else if (upper.startsWith('MES RDV')) {
          if (nextAppt) {
            reply = `Prochain rendez-vous : ${new Date(nextAppt.startTime).toLocaleString('fr-FR')} — ${nextAppt.reason} (statut : ${nextAppt.status}).`;
          } else {
            reply = 'Vous n’avez aucun rendez-vous à venir pour le moment.';
          }
        } else {
          // Parse "RDV 2026-12-20 14:30 Contrôle"
          const match = textBody.match(
            /^RDV\s+(\d{4}-\d{2}-\d{2})\s+(\d{1,2})[:hH](\d{2})(?:\s+(.+))?$/i,
          );
          if (match) {
            const [, dateStr, hh, mm, reasonText] = match;
            const start = new Date(`${dateStr}T${hh!.padStart(2, '0')}:${mm}:00`);
            if (!Number.isNaN(start.getTime())) {
              const end = new Date(start.getTime() + 30 * 60 * 1000);
              let doctorId = matchedPatient.primaryDoctorId;
              if (!doctorId) {
                const [firstDoc] = await db
                  .select()
                  .from(doctors)
                  .where(eq(doctors.clinicId, matchedPatient.clinicId))
                  .limit(1);
                doctorId = firstDoc?.id ?? null;
              }
              if (doctorId) {
                const conflicts = await db
                  .select()
                  .from(appointments)
                  .where(
                    and(
                      eq(appointments.doctorId, doctorId),
                      ne(appointments.status, 'cancelled'),
                      lt(appointments.startTime, end),
                      gt(appointments.endTime, start),
                    ),
                  );
                if (conflicts.length > 0) {
                  reply = `Ce créneau (${dateStr} à ${hh}h${mm}) est déjà occupé. Veuillez proposer une autre heure (ex: RDV ${dateStr} 16:00).`;
                } else {
                  const [created] = await db
                    .insert(appointments)
                    .values({
                      clinicId: matchedPatient.clinicId,
                      patientId: matchedPatient.id,
                      doctorId,
                      startTime: start,
                      endTime: end,
                      durationMinutes: 30,
                      reason: (reasonText || 'Demande WhatsApp').trim(),
                      status: 'pending',
                      bookedOnline: true,
                    })
                    .returning();

                  const [doc] = await db
                    .select()
                    .from(doctors)
                    .where(eq(doctors.id, doctorId))
                    .limit(1);
                  if (doc) {
                    await db.insert(notifications).values({
                      clinicId: matchedPatient.clinicId,
                      userId: doc.userId,
                      title: 'Nouvelle demande de RDV via WhatsApp',
                      message: `${matchedPatient.firstName} ${matchedPatient.lastName} — ${start.toLocaleString('fr-FR')}`,
                      type: 'appointment',
                    });
                    emitRealtimeEvent({
                      type: 'appointment:changed',
                      clinicId: matchedPatient.clinicId,
                      doctorId,
                      targetUserId: doc.userId,
                      title: 'Demande de RDV WhatsApp',
                      message: `${matchedPatient.firstName} ${matchedPatient.lastName} (${start.toLocaleString('fr-FR')})`,
                    });
                  }

                  reply = `Votre demande de rendez-vous le ${start.toLocaleString('fr-FR')} (#${created!.id}) a bien été transmise au cabinet.`;
                }
              }
            }
          }
        }

        const outRes = await sendViaMetaCloudApi(fromDigits, reply);
        await db.insert(whatsappLogs).values({
          clinicId: matchedPatient.clinicId,
          appointmentId: nextAppt?.id ?? null,
          patientId: matchedPatient.id,
          doctorId: matchedPatient.primaryDoctorId,
          phoneNumber: `+${fromDigits}`,
          direction: 'outbound',
          messageType: 'booking_reply',
          content: reply,
          deliveryStatus: outRes.sent ? 'sent_api' : 'failed',
          externalMessageId: outRes.messageId || '',
        });
      }
    } catch (err) {
      console.error('WhatsApp webhook processing error:', err);
    }
  });
}
