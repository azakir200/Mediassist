import { jsPDF } from 'jspdf';
import type { ClinicInfo, DoctorProfile, InvoiceRecord, MedicalDocRecord, PrescriptionRecord } from '../types/index.ts';

function addHeader(
  doc: jsPDF,
  title: string,
  clinic: ClinicInfo | null,
  doctorName: string,
  doctorSpecialty: string,
  rpps?: string | null,
) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(0, 90, 158);
  doc.text(clinic?.name || 'Cabinet Médical', 18, 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  const clinicMeta = [clinic?.address, clinic?.phone, clinic?.email].filter(Boolean).join(' · ');
  if (clinicMeta) {
    doc.text(clinicMeta, 18, 26);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(doctorName, 18, 35);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`${doctorSpecialty}${rpps ? ` · RPPS : ${rpps}` : ''}`, 18, 40);

  doc.setDrawColor(203, 213, 225);
  doc.line(18, 45, 192, 45);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(0, 90, 158);
  doc.text(title, 18, 55);
}

export function exportPrescriptionPdf(params: {
  prescription: PrescriptionRecord;
  clinic: ClinicInfo | null;
  doctor: DoctorProfile | null;
  doctorName: string;
}) {
  const { prescription, clinic, doctor, doctorName } = params;
  const doc = new jsPDF();

  addHeader(
    doc,
    'ORDONNANCE MÉDICALE',
    clinic,
    doctorName,
    doctor?.specialty || 'Médecine Générale',
    doctor?.rppsNumber,
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(51, 65, 85);
  doc.text(`Ordonnance N° : ${prescription.prescriptionNumber}`, 130, 55);
  doc.text(`Date : ${prescription.issueDate}`, 130, 61);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(`Patient : ${prescription.patientName || 'Patient'}`, 18, 68);
  if (prescription.patientDob) {
    doc.setFont('helvetica', 'normal');
    doc.text(`Date de naissance : ${prescription.patientDob}`, 18, 74);
  }

  doc.setDrawColor(226, 232, 240);
  doc.line(18, 80, 192, 80);

  let y = 92;
  prescription.items.forEach((item, index) => {
    if (y > 245) {
      doc.addPage();
      y = 24;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(`${index + 1}. ${item.medicationName} — ${item.dosage}`, 18, y);
    y += 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(51, 65, 85);
    doc.text(`Posologie : ${item.frequency} · Durée : ${item.duration}`, 24, y);
    y += 5.5;

    if (item.instructions) {
      const lines = doc.splitTextToSize(`Instructions : ${item.instructions}`, 164) as string[];
      doc.text(lines, 24, y);
      y += lines.length * 5;
    }
    y += 5;
  });

  if (prescription.recommendations) {
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('Recommandations :', 18, y);
    y += 5.5;
    doc.setFont('helvetica', 'normal');
    const recLines = doc.splitTextToSize(prescription.recommendations, 174) as string[];
    doc.text(recLines, 18, y);
    y += recLines.length * 5;
  }

  const sigY = Math.max(y + 16, 235);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Signature et validation du médecin :', 120, sigY);
  if (prescription.doctorSignatureUrl?.startsWith('data:image/')) {
    try {
      doc.addImage(prescription.doctorSignatureUrl, 'PNG', 120, sigY + 4, 55, 20);
    } catch {
      doc.setFont('helvetica', 'italic');
      doc.text(doctorName, 120, sigY + 12);
    }
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.5);
    doc.text(
      prescription.isValidated ? prescription.doctorSignatureUrl || doctorName : 'Brouillon non validé',
      120,
      sigY + 10,
    );
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Document médical édité via MediAssist AI — Validation professionnelle requise.',
    18,
    285,
  );

  doc.save(`${prescription.prescriptionNumber}.pdf`);
}

export function exportMedicalDocumentPdf(params: {
  document: MedicalDocRecord;
  clinic: ClinicInfo | null;
  doctor: DoctorProfile | null;
  doctorName: string;
}) {
  const { document: medDoc, clinic, doctor, doctorName } = params;
  const doc = new jsPDF();

  addHeader(
    doc,
    medDoc.title.toUpperCase(),
    clinic,
    doctorName,
    doctor?.specialty || 'Médecine Générale',
    doctor?.rppsNumber,
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(51, 65, 85);
  doc.text(`Patient : ${medDoc.patientName || 'Patient'}`, 18, 66);
  doc.text(`Date : ${new Date(medDoc.createdAt).toLocaleDateString('fr-FR')}`, 140, 66);

  doc.setDrawColor(226, 232, 240);
  doc.line(18, 72, 192, 72);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  const lines = doc.splitTextToSize(medDoc.content, 174) as string[];
  doc.text(lines, 18, 84);

  const sigY = 240;
  doc.setFont('helvetica', 'bold');
  doc.text(medDoc.isValidated ? `Validé par ${doctorName}` : 'Brouillon non validé', 120, sigY);
  if (doctor?.signatureDataUrl?.startsWith('data:image/') && medDoc.isValidated) {
    try {
      doc.addImage(doctor.signatureDataUrl, 'PNG', 120, sigY + 4, 55, 20);
    } catch {
      // ignore invalid image
    }
  }

  doc.save(`${medDoc.docType}_${medDoc.id}.pdf`);
}

export function exportInvoicePdf(params: {
  invoice: InvoiceRecord;
  clinic: ClinicInfo | null;
}) {
  const { invoice, clinic } = params;
  const doc = new jsPDF();
  addHeader(doc, 'FACTURE / NOTE D’HONORAIRES', clinic, clinic?.name || 'Cabinet Médical', clinic?.specialty || '');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Facture N° : ${invoice.invoiceNumber}`, 18, 68);
  doc.text(`Date d'émission : ${new Date(invoice.issuedAt).toLocaleDateString('fr-FR')}`, 18, 75);
  doc.text(`Patient : ${invoice.patientName || `Patient #${invoice.patientId}`}`, 18, 82);
  doc.text(`Statut : ${invoice.status.toUpperCase()}`, 140, 68);

  doc.setDrawColor(203, 213, 225);
  doc.line(18, 92, 192, 92);

  doc.setFont('helvetica', 'bold');
  doc.text('Description', 18, 102);
  doc.text('Montant', 165, 102);
  doc.line(18, 106, 192, 106);

  doc.setFont('helvetica', 'normal');
  doc.text(invoice.description, 18, 116);
  doc.text(`${invoice.amount} €`, 165, 116);

  doc.line(18, 132, 192, 132);
  doc.setFont('helvetica', 'bold');
  doc.text(`Total TTC : ${invoice.totalAmount} €`, 145, 142);

  doc.save(`${invoice.invoiceNumber}.pdf`);
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>) {
  const escape = (v: unknown) => {
    const s = String(v ?? '').replace(/"/g, '""');
    return `"${s}"`;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escape).join(';'), ...rows.map((r) => r.map(escape).join(';'))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
