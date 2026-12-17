import type { Express, Response } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { clinicExpenses, invoices, patients, payments } from '../../db/schema.ts';
import { logAudit, requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';

function genNumber(prefix: string): string {
  return `${prefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
}

export function registerBillingRoutes(app: Express): void {
  // List invoices with patient info
  app.get(
    '/api/invoices',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.json({ invoices: [] });
          return;
        }
        const rows = await db
          .select({
            invoice: invoices,
            patientFirstName: patients.firstName,
            patientLastName: patients.lastName,
          })
          .from(invoices)
          .innerJoin(patients, eq(invoices.patientId, patients.id))
          .where(eq(invoices.clinicId, ctx.clinicId))
          .orderBy(desc(invoices.createdAt));

        res.json({
          invoices: rows.map((r) => ({
            ...r.invoice,
            patientName: `${r.patientFirstName} ${r.patientLastName}`,
          })),
        });
      } catch (err) {
        console.error('List invoices error:', err);
        res.status(500).json({ error: 'Impossible de charger les factures.' });
      }
    },
  );

  // Create invoice
  app.post(
    '/api/invoices',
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
        const amountNum = Number(b['amount'] || 0);
        const taxNum = Number(b['taxAmount'] || 0);
        if (!Number.isFinite(patientId) || amountNum <= 0) {
          res.status(400).json({ error: 'Patient et montant valide requis.' });
          return;
        }
        const total = (amountNum + taxNum).toFixed(2);
        const [created] = await db
          .insert(invoices)
          .values({
            clinicId: ctx.clinicId,
            patientId,
            doctorId: ctx.doctor?.id ?? (b['doctorId'] ? Number(b['doctorId']) : null),
            consultationId: b['consultationId'] ? Number(b['consultationId']) : null,
            invoiceNumber: genNumber('FAC'),
            amount: amountNum.toFixed(2),
            taxAmount: taxNum.toFixed(2),
            totalAmount: total,
            status: 'pending',
            description: String(b['description'] || 'Consultation médicale'),
            dueDate: String(b['dueDate'] || new Date().toISOString().slice(0, 10)),
          })
          .returning();

        await logAudit({
          clinicId: ctx.clinicId,
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: ctx.role,
          action: 'CREATE_INVOICE',
          resourceType: 'invoice',
          resourceId: created!.id,
          req,
        });

        res.status(201).json({ invoice: created });
      } catch (err) {
        console.error('Create invoice error:', err);
        res.status(500).json({ error: 'Impossible de créer la facture.' });
      }
    },
  );

  // List payments
  app.get(
    '/api/payments',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.json({ payments: [] });
          return;
        }
        const rows = await db
          .select({
            payment: payments,
            patientFirstName: patients.firstName,
            patientLastName: patients.lastName,
            invoiceNumber: invoices.invoiceNumber,
          })
          .from(payments)
          .innerJoin(patients, eq(payments.patientId, patients.id))
          .innerJoin(invoices, eq(payments.invoiceId, invoices.id))
          .where(eq(payments.clinicId, ctx.clinicId))
          .orderBy(desc(payments.paidAt));

        res.json({
          payments: rows.map((r) => ({
            ...r.payment,
            patientName: `${r.patientFirstName} ${r.patientLastName}`,
            invoiceNumber: r.invoiceNumber,
          })),
        });
      } catch (err) {
        console.error('List payments error:', err);
        res.status(500).json({ error: 'Impossible de charger les paiements.' });
      }
    },
  );

  // Record payment or refund
  app.post(
    '/api/payments',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const b = req.body as Record<string, unknown>;
        const invoiceId = Number(b['invoiceId']);
        const amountNum = Number(b['amount'] || 0);
        const method = String(b['method'] || 'card');
        const isRefund = Boolean(b['isRefund']);

        const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
        if (!inv || inv.clinicId !== ctx.clinicId) {
          res.status(404).json({ error: 'Facture introuvable.' });
          return;
        }

        if (amountNum <= 0) {
          res.status(400).json({ error: 'Montant invalide.' });
          return;
        }

        const [payment] = await db
          .insert(payments)
          .values({
            clinicId: ctx.clinicId!,
            invoiceId,
            patientId: inv.patientId,
            amount: amountNum.toFixed(2),
            method,
            status: isRefund ? 'refunded' : 'completed',
            receiptNumber: genNumber(isRefund ? 'RMB' : 'REC'),
            notes: String(b['notes'] || ''),
            createdByUserId: ctx.user.id,
          })
          .returning();

        // Recalculate invoice status
        const allPayments = await db.select().from(payments).where(eq(payments.invoiceId, invoiceId));
        const netPaid = allPayments.reduce((acc, p) => {
          const val = Number(p.amount);
          return p.status === 'refunded' ? acc - val : acc + val;
        }, 0);
        const totalInv = Number(inv.totalAmount);
        let newStatus = 'pending';
        if (isRefund && netPaid <= 0) newStatus = 'refunded';
        else if (netPaid >= totalInv) newStatus = 'paid';
        else if (netPaid > 0) newStatus = 'partial';

        await db.update(invoices).set({ status: newStatus }).where(eq(invoices.id, invoiceId));

        await logAudit({
          clinicId: ctx.clinicId,
          actorUserId: ctx.user.id,
          actorEmail: ctx.user.email,
          actorRole: ctx.role,
          action: isRefund ? 'RECORD_REFUND' : 'RECORD_PAYMENT',
          resourceType: 'payment',
          resourceId: payment!.id,
          req,
        });

        res.status(201).json({ payment, invoiceStatus: newStatus });
      } catch (err) {
        console.error('Create payment error:', err);
        res.status(500).json({ error: 'Impossible d’enregistrer le paiement.' });
      }
    },
  );

  // Clinic Expenses
  app.get(
    '/api/expenses',
    requireAuth,
    requireRoles('doctor', 'staff', 'clinic_admin'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        if (!ctx.clinicId) {
          res.json({ expenses: [] });
          return;
        }
        const rows = await db
          .select()
          .from(clinicExpenses)
          .where(eq(clinicExpenses.clinicId, ctx.clinicId))
          .orderBy(desc(clinicExpenses.expenseDate));
        res.json({ expenses: rows });
      } catch (err) {
        console.error('List expenses error:', err);
        res.status(500).json({ error: 'Impossible de charger les dépenses.' });
      }
    },
  );

  app.post(
    '/api/expenses',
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
        const amount = Number(b['amount'] || 0);
        const description = String(b['description'] || '').trim();
        if (amount <= 0 || !description) {
          res.status(400).json({ error: 'Description et montant requis.' });
          return;
        }
        const [created] = await db
          .insert(clinicExpenses)
          .values({
            clinicId: ctx.clinicId,
            category: String(b['category'] || 'Fournitures'),
            description,
            amount: amount.toFixed(2),
            expenseDate: String(b['expenseDate'] || new Date().toISOString().slice(0, 10)),
            recordedByUserId: ctx.user.id,
          })
          .returning();
        res.status(201).json({ expense: created });
      } catch (err) {
        console.error('Create expense error:', err);
        res.status(500).json({ error: 'Impossible d’enregistrer la dépense.' });
      }
    },
  );
}
