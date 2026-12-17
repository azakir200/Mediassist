import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const clinics = pgTable('clinics', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  address: text('address').default(''),
  phone: text('phone').default(''),
  email: text('email').default(''),
  specialty: text('specialty').default('Médecine Générale'),
  siret: text('siret').default(''),
  timezone: text('timezone').default('Europe/Paris'),
  currency: text('currency').default('EUR'),
  retentionYears: integer('retention_years').default(20),
  settingsJson: jsonb('settings_json').$type<Record<string, unknown>>().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  firstName: text('first_name').notNull().default(''),
  lastName: text('last_name').notNull().default(''),
  phone: text('phone').default(''),
  avatarUrl: text('avatar_url').default(''),
  role: text('role').notNull().default('doctor'), // doctor | staff | clinic_admin | patient | super_admin
  accountStatus: text('account_status').notNull().default('active'), // active | pending | suspended | disabled
  authProvider: text('auth_provider').notNull().default('email'), // email | google | microsoft
  emailVerified: boolean('email_verified').notNull().default(false),
  passwordHash: text('password_hash'),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  mfaSecret: text('mfa_secret'),
  professionalInfo: jsonb('professional_info').$type<Record<string, unknown>>().default({}),
  lastLoginAt: timestamp('last_login_at'),
  sessionRevokedAt: timestamp('session_revoked_at'),
  failedLoginCount: integer('failed_login_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const clinicMembers = pgTable('clinic_members', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull().default('doctor'), // doctor | staff | clinic_admin
  permissionsJson: jsonb('permissions_json').$type<string[]>().default([]),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const doctors = pgTable('doctors', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  specialty: text('specialty').notNull().default('Médecine Générale'),
  rppsNumber: text('rpps_number').default(''),
  licenseNumber: text('license_number').default(''),
  consultationFee: numeric('consultation_fee', { precision: 10, scale: 2 }).default('30.00'),
  bio: text('bio').default(''),
  signatureDataUrl: text('signature_data_url').default(''),
  workingHoursJson: jsonb('working_hours_json').$type<Record<string, unknown>>().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const staff = pgTable('staff', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  assignedDoctorId: integer('assigned_doctor_id').references(() => doctors.id, {
    onDelete: 'set null',
  }),
  position: text('position').default('Secrétaire médicale'),
  department: text('department').default('Accueil & Planification'),
  phoneExt: text('phone_ext').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const patients = pgTable('patients', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  primaryDoctorId: integer('primary_doctor_id')
    .references(() => doctors.id, { onDelete: 'set null' }),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  photoUrl: text('photo_url').default(''),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  dateOfBirth: text('date_of_birth').notNull(), // YYYY-MM-DD
  gender: text('gender').notNull().default('Non spécifié'),
  phone: text('phone').default(''),
  email: text('email').default(''),
  address: text('address').default(''),
  emergencyContactName: text('emergency_contact_name').default(''),
  emergencyContactPhone: text('emergency_contact_phone').default(''),
  emergencyContactRelation: text('emergency_contact_relation').default(''),
  bloodGroup: text('blood_group').default('Inconnu'),
  chronicConditions: text('chronic_conditions').default(''),
  regularMedications: text('regular_medications').default(''),
  doctorPrivateNotes: text('doctor_private_notes').default(''),
  consentSigned: boolean('consent_signed').notNull().default(false),
  consentDate: text('consent_date').default(''),
  retentionUntil: text('retention_until').default(''),
  archivedAt: timestamp('archived_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const allergies = pgTable('allergies', {
  id: serial('id').primaryKey(),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'cascade' })
    .notNull(),
  allergen: text('allergen').notNull(),
  reaction: text('reaction').default(''),
  severity: text('severity').notNull().default('moderate'), // mild | moderate | severe | life_threatening
  verifiedByDoctorId: integer('verified_by_doctor_id').references(() => doctors.id, {
    onDelete: 'set null',
  }),
  notes: text('notes').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const medicalHistory = pgTable('medical_history', {
  id: serial('id').primaryKey(),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'cascade' })
    .notNull(),
  category: text('category').notNull().default('chronic'), // surgical | family | chronic | hospitalization | vaccination
  title: text('title').notNull(),
  description: text('description').default(''),
  diagnosedDate: text('diagnosed_date').default(''),
  status: text('status').default('Actif'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const appointments = pgTable('appointments', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'cascade' })
    .notNull(),
  doctorId: integer('doctor_id')
    .references(() => doctors.id, { onDelete: 'cascade' })
    .notNull(),
  startTime: timestamp('start_time').notNull(),
  endTime: timestamp('end_time').notNull(),
  durationMinutes: integer('duration_minutes').notNull().default(30),
  reason: text('reason').notNull().default('Consultation'),
  notes: text('notes').default(''),
  status: text('status').notNull().default('pending'), // pending | confirmed | completed | cancelled | no_show
  isUrgent: boolean('is_urgent').notNull().default(false),
  bookedOnline: boolean('booked_online').notNull().default(false),
  reminderSent: boolean('reminder_sent').notNull().default(false),
  createdByUserId: integer('created_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const consultations = pgTable('consultations', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  appointmentId: integer('appointment_id').references(() => appointments.id, {
    onDelete: 'set null',
  }),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'cascade' })
    .notNull(),
  doctorId: integer('doctor_id')
    .references(() => doctors.id, { onDelete: 'cascade' })
    .notNull(),
  chiefComplaint: text('chief_complaint').notNull().default(''),
  symptoms: text('symptoms').default(''),
  symptomDuration: text('symptom_duration').default(''),
  heightCm: text('height_cm').default(''),
  weightKg: text('weight_kg').default(''),
  bloodPressure: text('blood_pressure').default(''),
  temperatureC: text('temperature_c').default(''),
  heartRateBpm: text('heart_rate_bpm').default(''),
  oxygenSaturation: text('oxygen_saturation').default(''),
  observations: text('observations').default(''),
  diagnosis: text('diagnosis').default(''),
  requestedExams: text('requested_exams').default(''),
  proposedTreatment: text('proposed_treatment').default(''),
  nextConsultationDate: text('next_consultation_date').default(''),
  aiSummaryJson: jsonb('ai_summary_json').$type<Record<string, unknown>>(),
  status: text('status').notNull().default('in_progress'), // in_progress | completed
  completedAt: timestamp('completed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const medicalRecords = pgTable('medical_records', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'cascade' })
    .notNull(),
  doctorId: integer('doctor_id')
    .references(() => doctors.id, { onDelete: 'set null' }),
  consultationId: integer('consultation_id').references(() => consultations.id, {
    onDelete: 'set null',
  }),
  recordType: text('record_type').notNull().default('consultation_summary'),
  title: text('title').notNull(),
  summary: text('summary').default(''),
  dataJson: jsonb('data_json').$type<Record<string, unknown>>().default({}),
  isConfidential: boolean('is_confidential').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const medications = pgTable('medications', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  genericName: text('generic_name').notNull(),
  category: text('category').notNull(),
  dosageForms: text('dosage_forms').default(''),
  standardDosage: text('standard_dosage').default(''),
  contraindications: text('contraindications').default(''),
  interactions: jsonb('interactions').$type<string[]>().default([]),
  allergenClass: text('allergen_class').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const prescriptions = pgTable('prescriptions', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'cascade' })
    .notNull(),
  doctorId: integer('doctor_id')
    .references(() => doctors.id, { onDelete: 'cascade' })
    .notNull(),
  consultationId: integer('consultation_id').references(() => consultations.id, {
    onDelete: 'set null',
  }),
  prescriptionNumber: text('prescription_number').notNull().unique(),
  issueDate: text('issue_date').notNull(),
  recommendations: text('recommendations').default(''),
  aiWarningsJson: jsonb('ai_warnings_json').$type<string[]>().default([]),
  doctorSignatureUrl: text('doctor_signature_url').default(''),
  isValidated: boolean('is_validated').notNull().default(false),
  validatedAt: timestamp('validated_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const prescriptionItems = pgTable('prescription_items', {
  id: serial('id').primaryKey(),
  prescriptionId: integer('prescription_id')
    .references(() => prescriptions.id, { onDelete: 'cascade' })
    .notNull(),
  medicationId: integer('medication_id').references(() => medications.id, {
    onDelete: 'set null',
  }),
  medicationName: text('medication_name').notNull(),
  dosage: text('dosage').notNull(),
  frequency: text('frequency').notNull(),
  duration: text('duration').notNull(),
  instructions: text('instructions').default(''),
});

export const medicalDocuments = pgTable('medical_documents', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'cascade' })
    .notNull(),
  doctorId: integer('doctor_id')
    .references(() => doctors.id, { onDelete: 'cascade' })
    .notNull(),
  consultationId: integer('consultation_id').references(() => consultations.id, {
    onDelete: 'set null',
  }),
  docType: text('doc_type').notNull(), // certificate | sick_leave | report | lab_request | radiology_request | referral | attestation | imaging
  title: text('title').notNull(),
  content: text('content').notNull(),
  metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().default({}),
  isValidated: boolean('is_validated').notNull().default(false),
  visibleToPatient: boolean('visible_to_patient').notNull().default(false),
  validatedAt: timestamp('validated_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const labResults = pgTable('lab_results', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'cascade' })
    .notNull(),
  doctorId: integer('doctor_id')
    .references(() => doctors.id, { onDelete: 'set null' }),
  testName: text('test_name').notNull(),
  category: text('category').notNull().default('biology'), // biology | radiology | cardiology | other
  resultValue: text('result_value').notNull(),
  referenceRange: text('reference_range').default(''),
  unit: text('unit').default(''),
  isAbnormal: boolean('is_abnormal').notNull().default(false),
  performedAt: text('performed_at').notNull(),
  notes: text('notes').default(''),
  aiExplanation: text('ai_explanation').default(''),
  visibleToPatient: boolean('visible_to_patient').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const invoices = pgTable('invoices', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'cascade' })
    .notNull(),
  doctorId: integer('doctor_id')
    .references(() => doctors.id, { onDelete: 'set null' }),
  consultationId: integer('consultation_id').references(() => consultations.id, {
    onDelete: 'set null',
  }),
  invoiceNumber: text('invoice_number').notNull().unique(),
  amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
  taxAmount: numeric('tax_amount', { precision: 10, scale: 2 }).notNull().default('0.00'),
  totalAmount: numeric('total_amount', { precision: 10, scale: 2 }).notNull(),
  status: text('status').notNull().default('pending'), // pending | paid | partial | refunded | cancelled
  description: text('description').notNull().default('Consultation médicale'),
  dueDate: text('due_date').notNull(),
  issuedAt: timestamp('issued_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  invoiceId: integer('invoice_id')
    .references(() => invoices.id, { onDelete: 'cascade' })
    .notNull(),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'cascade' })
    .notNull(),
  amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
  method: text('method').notNull().default('card'), // cash | card | transfer | insurance
  status: text('status').notNull().default('completed'), // completed | pending | refunded
  receiptNumber: text('receipt_number').notNull(),
  notes: text('notes').default(''),
  paidAt: timestamp('paid_at').defaultNow().notNull(),
  createdByUserId: integer('created_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const clinicExpenses = pgTable('clinic_expenses', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  category: text('category').notNull(),
  description: text('description').notNull(),
  amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
  expenseDate: text('expense_date').notNull(),
  recordedByUserId: integer('recorded_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id').references(() => clinics.id, { onDelete: 'cascade' }),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  type: text('type').notNull().default('system'), // appointment | message | document | alert | system
  isRead: boolean('is_read').notNull().default(false),
  linkPath: text('link_path').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const messages = pgTable('messages', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  senderUserId: integer('sender_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  recipientUserId: integer('recipient_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  patientId: integer('patient_id').references(() => patients.id, { onDelete: 'set null' }),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  attachmentDocId: integer('attachment_doc_id').references(() => medicalDocuments.id, {
    onDelete: 'set null',
  }),
  isEncrypted: boolean('is_encrypted').notNull().default(true),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id').references(() => clinics.id, { onDelete: 'set null' }),
  actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email').default(''),
  actorRole: text('actor_role').default(''),
  action: text('action').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id').default(''),
  detailsJson: jsonb('details_json').$type<Record<string, unknown>>().default({}),
  ipAddress: text('ip_address').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const securityAlerts = pgTable('security_alerts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  targetEmail: text('target_email').default(''),
  anomalyType: text('anomaly_type').notNull(),
  severity: text('severity').notNull().default('medium'), // low | medium | high | critical
  description: text('description').notNull(),
  aiExplanation: text('ai_explanation').default(''),
  status: text('status').notNull().default('new'), // new | investigating | resolved
  resolvedByUserId: integer('resolved_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const clinicInventory = pgTable('clinic_inventory', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  itemType: text('item_type').notNull().default('consumable'), // consumable | equipment
  quantity: integer('quantity').notNull().default(0),
  minThreshold: integer('min_threshold').notNull().default(5),
  unit: text('unit').default('unités'),
  status: text('status').notNull().default('ok'), // ok | low | maintenance
  lastCheckedAt: text('last_checked_at').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const staffLeaves = pgTable('staff_leaves', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  reason: text('reason').default(''),
  status: text('status').notNull().default('pending'), // pending | approved | rejected
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const waitlistEntries = pgTable('waitlist_entries', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'cascade' })
    .notNull(),
  doctorId: integer('doctor_id')
    .references(() => doctors.id, { onDelete: 'cascade' })
    .notNull(),
  priority: text('priority').notNull().default('normal'), // normal | urgent | emergency
  reason: text('reason').notNull().default(''),
  status: text('status').notNull().default('waiting'), // waiting | scheduled | cancelled
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const authTokens = pgTable('auth_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  tokenHash: text('token_hash').notNull(),
  tokenType: text('token_type').notNull(), // email_verify | password_reset | session
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const platformIncidents = pgTable('platform_incidents', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  serviceName: text('service_name').notNull(),
  severity: text('severity').notNull().default('minor'), // minor | major | critical
  status: text('status').notNull().default('open'), // open | investigating | resolved
  description: text('description').default(''),
  reportedByUserId: integer('reported_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const platformConfig = pgTable('platform_config', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  valueJson: jsonb('value_json').$type<Record<string, unknown>>().default({}),
  updatedByUserId: integer('updated_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const whatsappLogs = pgTable('whatsapp_logs', {
  id: serial('id').primaryKey(),
  clinicId: integer('clinic_id')
    .references(() => clinics.id, { onDelete: 'cascade' })
    .notNull(),
  appointmentId: integer('appointment_id').references(() => appointments.id, {
    onDelete: 'set null',
  }),
  patientId: integer('patient_id').references(() => patients.id, {
    onDelete: 'set null',
  }),
  doctorId: integer('doctor_id').references(() => doctors.id, {
    onDelete: 'set null',
  }),
  phoneNumber: text('phone_number').notNull(),
  direction: text('direction').notNull().default('outbound'), // outbound | inbound
  messageType: text('message_type').notNull().default('reminder'), // confirmation | reminder | cancellation | reschedule | booking_reply | custom
  content: text('content').notNull(),
  deliveryStatus: text('delivery_status').notNull().default('prepared_link'), // sent_api | prepared_link | received | failed
  externalMessageId: text('external_message_id').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Drizzle Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  doctorProfile: one(doctors, { fields: [users.id], references: [doctors.userId] }),
  staffProfile: one(staff, { fields: [users.id], references: [staff.userId] }),
  clinicMemberships: many(clinicMembers),
  notifications: many(notifications),
}));

export const clinicsRelations = relations(clinics, ({ many }) => ({
  members: many(clinicMembers),
  doctors: many(doctors),
  patients: many(patients),
  appointments: many(appointments),
}));

export const doctorsRelations = relations(doctors, ({ one, many }) => ({
  user: one(users, { fields: [doctors.userId], references: [users.id] }),
  clinic: one(clinics, { fields: [doctors.clinicId], references: [clinics.id] }),
  patients: many(patients),
  appointments: many(appointments),
  consultations: many(consultations),
  prescriptions: many(prescriptions),
}));

export const patientsRelations = relations(patients, ({ one, many }) => ({
  clinic: one(clinics, { fields: [patients.clinicId], references: [clinics.id] }),
  primaryDoctor: one(doctors, { fields: [patients.primaryDoctorId], references: [doctors.id] }),
  allergies: many(allergies),
  medicalHistory: many(medicalHistory),
  appointments: many(appointments),
  consultations: many(consultations),
  prescriptions: many(prescriptions),
  documents: many(medicalDocuments),
  labResults: many(labResults),
  invoices: many(invoices),
}));

export const prescriptionsRelations = relations(prescriptions, ({ one, many }) => ({
  patient: one(patients, { fields: [prescriptions.patientId], references: [patients.id] }),
  doctor: one(doctors, { fields: [prescriptions.doctorId], references: [doctors.id] }),
  items: many(prescriptionItems),
}));

export const prescriptionItemsRelations = relations(prescriptionItems, ({ one }) => ({
  prescription: one(prescriptions, {
    fields: [prescriptionItems.prescriptionId],
    references: [prescriptions.id],
  }),
  medication: one(medications, {
    fields: [prescriptionItems.medicationId],
    references: [medications.id],
  }),
}));

export const invoicesRelations = relations(invoices, ({ one, many }) => ({
  patient: one(patients, { fields: [invoices.patientId], references: [patients.id] }),
  payments: many(payments),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  invoice: one(invoices, { fields: [payments.invoiceId], references: [invoices.id] }),
  patient: one(patients, { fields: [payments.patientId], references: [patients.id] }),
}));
