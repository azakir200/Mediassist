import type { Express, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { allergies, consultations, medicalHistory, patients } from '../../db/schema.ts';
import { runMedicalTextInteraction, runStructuredMedicalJson } from '../gemini.ts';
import { requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';

export function registerAiRoutes(app: Express): void {
  // 1. Organize consultation info, suggest questions, flag missing info, draft report
  app.post(
    '/api/ai/consultation-assist',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const b = req.body as Record<string, unknown>;
        const patientId = b['patientId'] ? Number(b['patientId']) : null;
        let patientContext = '';

        if (patientId) {
          const [pat] = await db.select().from(patients).where(eq(patients.id, patientId)).limit(1);
          const patAllergies = await db
            .select()
            .from(allergies)
            .where(eq(allergies.patientId, patientId));
          if (pat) {
            patientContext = `Patient: ${pat.firstName} ${pat.lastName}, Né(e) le: ${pat.dateOfBirth}, Sexe: ${pat.gender}.
Allergies connues: ${patAllergies.map((a) => `${a.allergen} (${a.severity})`).join(', ') || 'Aucune déclarée'}.
Maladies chroniques: ${pat.chronicConditions || 'Aucune'}.
Traitements habituels: ${pat.regularMedications || 'Aucun'}.`;
          }
        }

        const prompt = `Analyse les notes cliniques ci-dessous communiquées par le médecin et aide-le à structurer la consultation.
${patientContext}
Motif: ${String(b['chiefComplaint'] || '')}
Symptômes: ${String(b['symptoms'] || '')}
Durée: ${String(b['symptomDuration'] || '')}
Constantes: TA=${String(b['bloodPressure'] || '')}, T°=${String(b['temperatureC'] || '')}°C, FC=${String(b['heartRateBpm'] || '')} bpm, SpO2=${String(b['oxygenSaturation'] || '')}%
Observations du médecin: ${String(b['observations'] || '')}

Fournis une réponse structurée JSON (strictement à titre d'aide à vérifier par le médecin).`;

        const result = await runStructuredMedicalJson<{
          structuredSymptoms: string[];
          suggestedQuestions: string[];
          missingInformation: string[];
          draftObservation: string;
          potentialAlerts: string[];
          followUpSuggestions: string[];
        }>(prompt, {
          type: 'object',
          properties: {
            structuredSymptoms: { type: 'array', items: { type: 'string' } },
            suggestedQuestions: { type: 'array', items: { type: 'string' } },
            missingInformation: { type: 'array', items: { type: 'string' } },
            draftObservation: { type: 'string' },
            potentialAlerts: { type: 'array', items: { type: 'string' } },
            followUpSuggestions: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'structuredSymptoms',
            'suggestedQuestions',
            'missingInformation',
            'draftObservation',
            'potentialAlerts',
            'followUpSuggestions',
          ],
        });

        res.json({
          assistance: result,
          disclaimer:
            'Assistance IA préparatoire : toute proposition doit être vérifiée et validée par le médecin.',
        });
      } catch (err) {
        console.error('AI consultation assist error:', err);
        const msg = err instanceof Error ? err.message : 'Erreur de l’assistant IA.';
        res.status(500).json({ error: msg });
      }
    },
  );

  // 2. Summarize full patient medical record
  app.post(
    '/api/ai/patient-summary',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const ctx = req.authContext!;
        const patientId = Number((req.body as Record<string, unknown>)['patientId']);
        const [pat] = await db.select().from(patients).where(eq(patients.id, patientId)).limit(1);
        if (!pat || pat.clinicId !== ctx.clinicId || (pat.primaryDoctorId && pat.primaryDoctorId !== ctx.doctor?.id)) {
          res.status(403).json({ error: 'Accès patient non autorisé.' });
          return;
        }

        const [patAllergies, patHistory, patConsults] = await Promise.all([
          db.select().from(allergies).where(eq(allergies.patientId, patientId)),
          db.select().from(medicalHistory).where(eq(medicalHistory.patientId, patientId)),
          db.select().from(consultations).where(eq(consultations.patientId, patientId)),
        ]);

        const prompt = `Rédige une synthèse médicale claire et structurée pour le médecin traitant à partir de ce dossier :
Patient : ${pat.firstName} ${pat.lastName} (Né(e) le ${pat.dateOfBirth}, Sexe : ${pat.gender}, Groupe sanguin : ${pat.bloodGroup})
Allergies : ${patAllergies.map((a) => `${a.allergen} (${a.severity} - ${a.reaction})`).join('; ') || 'Aucune'}
Antécédents : ${patHistory.map((h) => `[${h.category}] ${h.title}: ${h.description}`).join('; ') || 'Aucun'}
Maladies chroniques : ${pat.chronicConditions || 'Aucune'}
Médicaments habituels : ${pat.regularMedications || 'Aucun'}
Dernières consultations (${patConsults.length}) : ${patConsults
          .slice(0, 5)
          .map((c) => `Motif: ${c.chiefComplaint} | Diag: ${c.diagnosis} | Obs: ${c.observations}`)
          .join(' || ')}

Inclure : 1) Points de vigilance (allergies/chroniques), 2) Synthèse clinique récente, 3) Informations éventuellement manquantes à compléter.`;

        const summary = await runMedicalTextInteraction(prompt);
        res.json({
          summary,
          disclaimer: 'Synthèse générée à titre d’assistance — à vérifier par le professionnel de santé.',
        });
      } catch (err) {
        console.error('AI patient summary error:', err);
        res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur IA.' });
      }
    },
  );

  // 3. Explain lab result
  app.post(
    '/api/ai/explain-lab',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const b = req.body as Record<string, unknown>;
        const prompt = `Explique de manière structurée et pédagogique ce résultat d'examen à titre d'assistance pour le médecin :
Examen : ${String(b['testName'] || '')}
Valeur : ${String(b['resultValue'] || '')} ${String(b['unit'] || '')}
Norme de référence : ${String(b['referenceRange'] || 'Non précisée')}
Contexte / notes : ${String(b['notes'] || '')}
Rappelle que l'interprétation clinique finale appartient au médecin.`;

        const explanation = await runMedicalTextInteraction(prompt);
        res.json({ explanation });
      } catch (err) {
        console.error('AI explain lab error:', err);
        res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur IA.' });
      }
    },
  );

  // 4. Assist prescription preparation (never auto-prescribes)
  app.post(
    '/api/ai/prescription-assist',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const b = req.body as Record<string, unknown>;
        const patientId = b['patientId'] ? Number(b['patientId']) : null;
        let allergyInfo = 'Aucune allergie renseignée';
        let regularMeds = 'Aucun';
        if (patientId) {
          const [pat] = await db.select().from(patients).where(eq(patients.id, patientId)).limit(1);
          const algs = await db.select().from(allergies).where(eq(allergies.patientId, patientId));
          if (algs.length > 0) allergyInfo = algs.map((a) => `${a.allergen} (${a.severity})`).join(', ');
          if (pat?.regularMedications) regularMeds = pat.regularMedications;
        }

        const prompt = `Le médecin prépare une ordonnance et te demande une aide à la vérification et rédaction des conseils.
Contexte clinique indiqué par le médecin : ${String(b['clinicalNotes'] || '')}
Médicaments envisagés : ${JSON.stringify(b['items'] || [])}
Allergies du patient : ${allergyInfo}
Traitements habituels : ${regularMeds}

RÈGLE : Ne prescris jamais automatiquement. Liste les points de vigilance (allergies, interactions potentielles à vérifier, posologies à confirmer selon fonction rénale/hépatique/âge) et propose des recommandations hygiéno-diététiques ou de suivi à valider par le médecin.`;

        const guidance = await runMedicalTextInteraction(prompt);
        res.json({
          guidance,
          disclaimer:
            'Aide préparatoire uniquement. Le médecin reste seul décisionnaire et signataire de l’ordonnance.',
        });
      } catch (err) {
        console.error('AI prescription assist error:', err);
        res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur IA.' });
      }
    },
  );

  // 5. Draft medical document
  app.post(
    '/api/ai/draft-document',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const b = req.body as Record<string, unknown>;
        const prompt = `Rédige un projet de document médical professionnel en français prêt à être relu, modifié et validé par le médecin.
Type de document : ${String(b['docType'] || 'Certificat médical')}
Patient : ${String(b['patientName'] || '[Nom du patient]')}
Informations / consignes du médecin : ${String(b['instructions'] || '')}
N'invente aucune donnée médicale non fournie (utilise des crochets [à compléter] si une donnée manque).`;

        const draft = await runMedicalTextInteraction(prompt);
        res.json({ draft });
      } catch (err) {
        console.error('AI draft document error:', err);
        res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur IA.' });
      }
    },
  );

  // 6. General medical AI assistant chat
  app.post(
    '/api/ai/chat',
    requireAuth,
    requireRoles('doctor'),
    async (req: AuthRequest, res: Response) => {
      try {
        const b = req.body as Record<string, unknown>;
        const message = String(b['message'] || '').trim();
        const context = String(b['context'] || '').trim();
        if (!message) {
          res.status(400).json({ error: 'Message requis.' });
          return;
        }
        const prompt = context
          ? `Contexte clinique anonymisé fourni par le médecin :\n${context}\n\nDemande du médecin :\n${message}`
          : message;

        const reply = await runMedicalTextInteraction(prompt);
        res.json({ reply });
      } catch (err) {
        console.error('AI chat error:', err);
        res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur IA.' });
      }
    },
  );
}
