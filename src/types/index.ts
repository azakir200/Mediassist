export type UserRole = 'doctor' | 'staff' | 'clinic_admin' | 'patient' | 'super_admin';

export interface AppUser {
  id: number;
  uid: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  avatarUrl: string | null;
  role: UserRole;
  accountStatus: string;
  authProvider: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  professionalInfo?: Record<string, unknown>;
  lastLoginAt?: string | null;
  createdAt?: string;
}

export interface DoctorProfile {
  id: number;
  userId: number;
  clinicId: number;
  specialty: string;
  rppsNumber: string | null;
  licenseNumber: string | null;
  consultationFee: string | null;
  bio: string | null;
  signatureDataUrl: string | null;
  workingHoursJson?: Record<string, unknown>;
}

export interface ClinicInfo {
  id: number;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  specialty: string | null;
  siret: string | null;
  timezone: string | null;
  currency: string | null;
  retentionYears: number | null;
}

export interface PatientRecord {
  id: number;
  clinicId: number;
  primaryDoctorId: number | null;
  userId: number | null;
  photoUrl: string | null;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  age?: number;
  gender: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  emergencyContactRelation: string | null;
  bloodGroup: string | null;
  chronicConditions: string | null;
  regularMedications: string | null;
  doctorPrivateNotes: string | null;
  consentSigned: boolean;
  consentDate: string | null;
  retentionUntil: string | null;
  archivedAt: string | null;
  createdAt: string;
}

export interface AppointmentItem {
  id: number;
  clinicId: number;
  patientId: number;
  doctorId: number;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  reason: string;
  notes: string | null;
  status: 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';
  isUrgent: boolean;
  bookedOnline: boolean;
  reminderSent: boolean;
  patientName?: string;
  patientPhone?: string;
  patientEmail?: string;
  doctorName?: string;
  doctorSpecialty?: string;
}

export interface MedicationItem {
  id: number;
  name: string;
  genericName: string;
  category: string;
  dosageForms: string;
  standardDosage: string;
  contraindications: string;
  interactions: string[];
  allergenClass: string;
}

export interface PrescriptionItemInput {
  medicationId?: number | null;
  medicationName: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
}

export interface PrescriptionRecord {
  id: number;
  patientId: number;
  doctorId: number;
  prescriptionNumber: string;
  issueDate: string;
  recommendations: string | null;
  aiWarningsJson: string[];
  doctorSignatureUrl: string | null;
  isValidated: boolean;
  validatedAt: string | null;
  patientName?: string;
  patientDob?: string;
  items: PrescriptionItemInput[];
}

export interface MedicalDocRecord {
  id: number;
  patientId: number;
  doctorId: number;
  docType: string;
  title: string;
  content: string;
  isValidated: boolean;
  visibleToPatient: boolean;
  validatedAt: string | null;
  createdAt: string;
  patientName?: string;
  patientDob?: string;
}

export interface InvoiceRecord {
  id: number;
  patientId: number;
  invoiceNumber: string;
  amount: string;
  taxAmount: string;
  totalAmount: string;
  status: string;
  description: string;
  dueDate: string;
  issuedAt: string;
  patientName?: string;
}

export interface PaymentRecord {
  id: number;
  invoiceId: number;
  patientId: number;
  amount: string;
  method: string;
  status: string;
  receiptNumber: string;
  notes: string | null;
  paidAt: string;
  patientName?: string;
  invoiceNumber?: string;
}

export type NavSection =
  | 'dashboard'
  | 'patients'
  | 'appointments'
  | 'consultations'
  | 'prescriptions'
  | 'ai'
  | 'documents'
  | 'billing'
  | 'messages'
  | 'staff'
  | 'settings'
  | 'profile'
  | 'help'
  | 'superadmin';
