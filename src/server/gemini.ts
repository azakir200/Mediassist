import { GoogleGenAI } from '@google/genai';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('La clé GEMINI_API_KEY n’est pas configurée dans Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const MEDICAL_SYSTEM_GUARDRAIL = `Tu es l'assistant IA clinique intégré à MediAssist AI, destiné exclusivement à assister les médecins et professionnels de santé en langue française.
RÈGLES IMPÉRATIVES :
1. Tu ne remplaces JAMAIS le médecin, tu ne poses JAMAIS de diagnostic définitif et tu ne prends JAMAIS de décision thérapeutique autonome.
2. Toute suggestion, analyse ou rédaction doit être présentée comme une aide préparatoire devant obligatoirement être vérifiée et validée par le médecin.
3. Reste précis, structuré, concis et clinique.`;

export async function runMedicalTextInteraction(
  prompt: string,
  systemInstruction = MEDICAL_SYSTEM_GUARDRAIL,
): Promise<string> {
  const ai = getAiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: prompt,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: 'low' },
    store: false,
  });
  return interaction.output_text?.trim() || '';
}

export async function runStructuredMedicalJson<T>(
  prompt: string,
  schema: Record<string, unknown>,
  systemInstruction = MEDICAL_SYSTEM_GUARDRAIL,
): Promise<T> {
  const ai = getAiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: prompt,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
  });
  const raw = interaction.output_text?.trim() || '{}';
  return JSON.parse(raw) as T;
}
