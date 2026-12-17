import type { Express, Response } from 'express';
import { and, desc, eq, or } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  clinicMembers,
  medicalDocuments,
  messages,
  notifications,
  patients,
  users,
} from '../../db/schema.ts';
import { decryptSensitiveText, encryptSensitiveText } from '../crypto.ts';
import { logAudit, requireAuth, type AuthRequest } from '../middleware.ts';

export function registerCommunicationRoutes(app: Express): void {
  // List available recipients in clinic
  app.get('/api/messages/contacts', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const ctx = req.authContext!;
      if (!ctx.clinicId && ctx.role !== 'patient') {
        res.json({ contacts: [] });
        return;
      }

      if (ctx.role === 'patient') {
        const [pat] = await db
          .select()
          .from(patients)
          .where(eq(patients.userId, ctx.user.id))
          .limit(1);
        if (!pat) {
          res.json({ contacts: [] });
          return;
        }
        const members = await db
          .select({
            id: users.id,
            firstName: users.firstName,
            lastName: users.lastName,
            role: users.role,
            email: users.email,
          })
          .from(clinicMembers)
          .innerJoin(users, eq(clinicMembers.userId, users.id))
          .where(eq(clinicMembers.clinicId, pat.clinicId));
        res.json({ contacts: members });
        return;
      }

      const team = await db
        .select({
          id: users.id,
          firstName: users.firstName,
          lastName: users.lastName,
          role: users.role,
          email: users.email,
        })
        .from(clinicMembers)
        .innerJoin(users, eq(clinicMembers.userId, users.id))
        .where(eq(clinicMembers.clinicId, ctx.clinicId!));

      const clinicPatients = await db
        .select({
          id: users.id,
          firstName: users.firstName,
          lastName: users.lastName,
          role: users.role,
          email: users.email,
        })
        .from(patients)
        .innerJoin(users, eq(patients.userId, users.id))
        .where(eq(patients.clinicId, ctx.clinicId!));

      const map = new Map<number, (typeof team)[0]>();
      for (const c of [...team, ...clinicPatients]) {
        if (c.id !== ctx.user.id) map.set(c.id, c);
      }
      res.json({ contacts: Array.from(map.values()) });
    } catch (err) {
      console.error('Contacts error:', err);
      res.status(500).json({ error: 'Impossible de charger les contacts.' });
    }
  });

  // List messages (decrypted server-side for authorized sender/recipient only)
  app.get('/api/messages', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const ctx = req.authContext!;
      const rows = await db
        .select()
        .from(messages)
        .where(
          or(
            eq(messages.senderUserId, ctx.user.id),
            eq(messages.recipientUserId, ctx.user.id),
          ),
        )
        .orderBy(desc(messages.createdAt));

      const allUsers = await db
        .select({
          id: users.id,
          firstName: users.firstName,
          lastName: users.lastName,
          role: users.role,
        })
        .from(users);
      const userMap = new Map(allUsers.map((u) => [u.id, u]));

      res.json({
        messages: rows.map((m) => {
          const sender = userMap.get(m.senderUserId);
          const recipient = userMap.get(m.recipientUserId);
          return {
            ...m,
            body: decryptSensitiveText(m.body),
            senderName: sender ? `${sender.firstName} ${sender.lastName}` : 'Utilisateur',
            senderRole: sender?.role || '',
            recipientName: recipient ? `${recipient.firstName} ${recipient.lastName}` : 'Utilisateur',
            recipientRole: recipient?.role || '',
          };
        }),
      });
    } catch (err) {
      console.error('List messages error:', err);
      res.status(500).json({ error: 'Impossible de charger la messagerie sécurisée.' });
    }
  });

  // Send encrypted secure message
  app.post('/api/messages', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const ctx = req.authContext!;
      const b = req.body as Record<string, unknown>;
      const recipientUserId = Number(b['recipientUserId']);
      const subject = String(b['subject'] || 'Message sécurisé').trim();
      const bodyText = String(b['body'] || '').trim();
      const attachmentDocId = b['attachmentDocId'] ? Number(b['attachmentDocId']) : null;

      if (!Number.isFinite(recipientUserId) || !bodyText) {
        res.status(400).json({ error: 'Destinataire et message requis.' });
        return;
      }

      let clinicId = ctx.clinicId;
      if (!clinicId && ctx.role === 'patient') {
        const [pat] = await db
          .select()
          .from(patients)
          .where(eq(patients.userId, ctx.user.id))
          .limit(1);
        clinicId = pat?.clinicId ?? null;
      }
      if (!clinicId) {
        res.status(400).json({ error: 'Aucun cabinet associé.' });
        return;
      }

      // If attaching a medical document, ensure it is validated by doctor
      if (attachmentDocId) {
        const [doc] = await db
          .select()
          .from(medicalDocuments)
          .where(eq(medicalDocuments.id, attachmentDocId))
          .limit(1);
        if (!doc || !doc.isValidated) {
          res.status(400).json({
            error: 'Seuls les documents validés par un médecin peuvent être transmis.',
          });
          return;
        }
      }

      const [created] = await db
        .insert(messages)
        .values({
          clinicId,
          senderUserId: ctx.user.id,
          recipientUserId,
          patientId: b['patientId'] ? Number(b['patientId']) : null,
          subject,
          body: encryptSensitiveText(bodyText),
          attachmentDocId,
          isEncrypted: true,
        })
        .returning();

      await db.insert(notifications).values({
        clinicId,
        userId: recipientUserId,
        title: `Nouveau message sécurisé de ${ctx.user.firstName} ${ctx.user.lastName}`,
        message: subject,
        type: 'message',
      });

      await logAudit({
        clinicId,
        actorUserId: ctx.user.id,
        actorEmail: ctx.user.email,
        actorRole: ctx.role,
        action: 'SEND_SECURE_MESSAGE',
        resourceType: 'message',
        resourceId: created!.id,
        req,
      });

      res.status(201).json({
        message: { ...created, body: bodyText },
      });
    } catch (err) {
      console.error('Send message error:', err);
      res.status(500).json({ error: 'Impossible d’envoyer le message sécurisé.' });
    }
  });

  app.patch('/api/messages/:id/read', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const ctx = req.authContext!;
      const id = Number(req.params['id']);
      await db
        .update(messages)
        .set({ isRead: true })
        .where(and(eq(messages.id, id), eq(messages.recipientUserId, ctx.user.id)));
      res.json({ ok: true });
    } catch (err) {
      console.error('Mark message read error:', err);
      res.status(500).json({ error: 'Erreur.' });
    }
  });

  // Notifications
  app.get('/api/notifications', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const ctx = req.authContext!;
      const rows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, ctx.user.id))
        .orderBy(desc(notifications.createdAt));
      res.json({ notifications: rows });
    } catch (err) {
      console.error('List notifications error:', err);
      res.status(500).json({ error: 'Impossible de charger les notifications.' });
    }
  });

  app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const ctx = req.authContext!;
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(eq(notifications.userId, ctx.user.id));
      res.json({ ok: true });
    } catch (err) {
      console.error('Read all notifications error:', err);
      res.status(500).json({ error: 'Erreur.' });
    }
  });
}
