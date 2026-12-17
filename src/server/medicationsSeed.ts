import { count } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { medications, platformConfig } from '../db/schema.ts';

const CLINICAL_MEDICATION_CATALOG = [
  {
    name: 'Amoxicilline 1g',
    genericName: 'Amoxicilline',
    category: 'Antibiotique (Bêta-lactamine)',
    dosageForms: 'Comprimé dispersible / Gélule',
    standardDosage: '1 g matin et soir (ou 3x/jour selon indication)',
    contraindications: 'Allergie aux pénicillines ou bêta-lactamines, mononucléose infectieuse',
    interactions: ['Méthotrexate', 'Allopurinol', 'Anticoagulants oraux (AVK)'],
    allergenClass: 'Pénicilline',
  },
  {
    name: 'Augmentin 1g/125mg',
    genericName: 'Amoxicilline / Acide clavulanique',
    category: 'Antibiotique (Bêta-lactamine)',
    dosageForms: 'Comprimé pelliculé / Sachet',
    standardDosage: '1 comprimé 2 à 3 fois par jour au début des repas',
    contraindications: 'Allergie aux pénicillines, antécédent d’atteinte hépatique liée à l’amoxicilline/acide clavulanique',
    interactions: ['Méthotrexate', 'Warfarine', 'Allopurinol'],
    allergenClass: 'Pénicilline',
  },
  {
    name: 'Paracétamol 1000mg',
    genericName: 'Paracétamol',
    category: 'Antalgique / Antipyrétique',
    dosageForms: 'Comprimé / Gélule / Effervescent',
    standardDosage: '1 g toutes les 6 à 8 heures (max 4 g/24h)',
    contraindications: 'Insuffisance hépatocellulaire sévère',
    interactions: ['Warfarine (à forte dose prolongée)'],
    allergenClass: 'Paracétamol',
  },
  {
    name: 'Ibuprofène 400mg',
    genericName: 'Ibuprofène',
    category: 'Anti-inflammatoire non stéroïdien (AINS)',
    dosageForms: 'Comprimé pelliculé',
    standardDosage: '400 mg toutes les 6 à 8 heures au cours des repas',
    contraindications: 'Ulcère gastroduodénal évolutif, insuffisance rénale/cardiaque/hépatique sévère, grossesse > 24 SA, allergie AINS/aspirine',
    interactions: ['Aspégic', 'Acide acétylsalicylique', 'Warfarine', 'Ramipril', 'Lithium', 'Méthotrexate'],
    allergenClass: 'AINS',
  },
  {
    name: 'Oméprazole 20mg',
    genericName: 'Oméprazole',
    category: 'Inhibiteur de la pompe à protons (IPP)',
    dosageForms: 'Gélule gastro-résistante',
    standardDosage: '20 mg 1 fois par jour le matin à jeun',
    contraindications: 'Hypersensibilité aux benzimidazoles substitués',
    interactions: ['Clopidogrel', 'Méthotrexate', 'Atazanavir'],
    allergenClass: 'IPP',
  },
  {
    name: 'Metformine 850mg',
    genericName: 'Chlorhydrate de metformine',
    category: 'Antidiabétique oral (Biguanide)',
    dosageForms: 'Comprimé pelliculé',
    standardDosage: '850 mg 2 à 3 fois par jour pendant ou après les repas',
    contraindications: 'Insuffisance rénale sévère (DFG < 30 mL/min), acidose métabolique, injection de produit de contraste iodé',
    interactions: ['Produits de contraste iodés', 'Alcool', 'Corticoïdes'],
    allergenClass: 'Biguanide',
  },
  {
    name: 'Amlodipine 5mg',
    genericName: 'Amlodipine',
    category: 'Antihypertenseur (Inhibiteur calcique)',
    dosageForms: 'Gélule / Comprimé',
    standardDosage: '5 mg à 10 mg 1 fois par jour',
    contraindications: 'Hypotension sévère, choc cardiogénique, rétrécissement aortique serré',
    interactions: ['Simvastatine', 'Inhibiteurs CYP3A4', 'Ramipril (surveillance TA)'],
    allergenClass: 'Dihydropyridine',
  },
  {
    name: 'Ramipril 5mg',
    genericName: 'Ramipril',
    category: 'Antihypertenseur (IEC)',
    dosageForms: 'Comprimé sécable',
    standardDosage: '2,5 mg à 10 mg 1 fois par jour',
    contraindications: 'Antécédent d’angiœdème, grossesse, sténose bilatérale des artères rénales',
    interactions: ['Ibuprofène', 'AINS', 'Potassium / Diurétiques épargneurs', 'Lithium'],
    allergenClass: 'IEC',
  },
  {
    name: 'Atorvastatine 20mg',
    genericName: 'Atorvastatine',
    category: 'Hypolipémiant (Statine)',
    dosageForms: 'Comprimé pelliculé',
    standardDosage: '10 mg à 40 mg 1 fois par jour le soir',
    contraindications: 'Affection hépatique évolutive, grossesse et allaitement',
    interactions: ['Clarithromycine', 'Azithromycine', 'Ciclosporine'],
    allergenClass: 'Statine',
  },
  {
    name: 'Azithromycine 250mg',
    genericName: 'Azithromycine',
    category: 'Antibiotique (Macrolide)',
    dosageForms: 'Comprimé pelliculé',
    standardDosage: '500 mg J1 puis 250 mg/jour pendant 4 jours (ou 500 mg/j x 3j)',
    contraindications: 'Allergie aux macrolides, allongement du QT connu',
    interactions: ['Atorvastatine', 'Warfarine', 'Médicaments allongeant le QT'],
    allergenClass: 'Macrolide',
  },
  {
    name: 'Prednisolone 20mg',
    genericName: 'Prednisolone',
    category: 'Corticoïde systémique',
    dosageForms: 'Comprimé orodispersible / effervescent',
    standardDosage: '0,5 à 1 mg/kg/jour le matin en cure courte',
    contraindications: 'Infections virales en évolution, psychose non contrôlée, vaccins vivants',
    interactions: ['Ibuprofène', 'Aspégic', 'Metformine (risque hyperglycémie)', 'Warfarine'],
    allergenClass: 'Corticoïde',
  },
  {
    name: 'Ventoline 100µg',
    genericName: 'Salbutamol',
    category: 'Bronchodilatateur bêta-2 mimétique',
    dosageForms: 'Suspension pour inhalation en flacon pressurisé',
    standardDosage: '1 à 2 bouffées en cas de crise (max 8 bouffées/24h)',
    contraindications: 'Hypersensibilité au salbutamol',
    interactions: ['Bêta-bloquants non sélectifs (Bisoprolol à surveiller)'],
    allergenClass: 'Bêta-2 mimétique',
  },
  {
    name: 'Cétirizine 10mg',
    genericName: 'Dichlorhydrate de cétirizine',
    category: 'Antihistaminique H1',
    dosageForms: 'Comprimé pelliculé sécable',
    standardDosage: '10 mg 1 fois par jour le soir',
    contraindications: 'Insuffisance rénale sévère (clairance < 10 mL/min)',
    interactions: ['Alcool', 'Sédatifs'],
    allergenClass: 'Antihistaminique',
  },
  {
    name: 'Aspégic 100mg',
    genericName: 'Acétylsalicylate de DL-lysine',
    category: 'Antiagrégant plaquettaire',
    dosageForms: 'Poudre pour solution buvable en sachet',
    standardDosage: '1 sachet par jour',
    contraindications: 'Allergie aux salicylés/AINS, ulcère gastroduodénal, hémorragie active',
    interactions: ['Ibuprofène', 'Warfarine', 'Prednisolone', 'Méthotrexate'],
    allergenClass: 'AINS / Salicylé',
  },
  {
    name: 'Bisoprolol 2,5mg',
    genericName: 'Fumarate de bisoprolol',
    category: 'Bêta-bloquant cardiosélectif',
    dosageForms: 'Comprimé pelliculé',
    standardDosage: '2,5 mg à 10 mg 1 fois par jour le matin',
    contraindications: 'Bradycardie < 50 bpm, bloc auriculo-ventriculaire du 2e/3e degré, asthme sévère',
    interactions: ['Ventoline', 'Vérapamil', 'Diltiazem'],
    allergenClass: 'Bêta-bloquant',
  },
  {
    name: 'Lévothyroxine 50µg',
    genericName: 'Lévothyroxine sodique',
    category: 'Hormone thyroïdienne',
    dosageForms: 'Comprimé sécable',
    standardDosage: '1 comprimé par jour le matin à jeun 30 min avant le petit-déjeuner',
    contraindications: 'Hyperthyroïdie non traitée, infarctus aigu du myocarde',
    interactions: ['Fer', 'Calcium', 'Oméprazole (espacer la prise)', 'Warfarine'],
    allergenClass: 'Hormone thyroïdienne',
  },
];

let catalogEnsured = false;

export async function ensureReferenceCatalog(): Promise<void> {
  if (catalogEnsured) return;
  try {
    const [{ total }] = await db.select({ total: count() }).from(medications);
    if (total === 0) {
      await db.insert(medications).values(CLINICAL_MEDICATION_CATALOG);
    }

    const [{ cfgCount }] = await db.select({ cfgCount: count() }).from(platformConfig);
    if (cfgCount === 0) {
      await db
        .insert(platformConfig)
        .values({
          key: 'platform_general',
          valueJson: {
            platformName: 'MediAssist AI',
            maintenanceMode: false,
            allowPatientSelfRegistration: true,
            allowDoctorRegistration: true,
            defaultRetentionYears: 20,
            enforceMfaForSuperAdmin: true,
            sessionTimeoutHours: 24,
          },
        })
        .onConflictDoNothing();
    }
    catalogEnsured = true;
  } catch (err) {
    console.error('Failed to ensure reference catalog:', err);
  }
}
