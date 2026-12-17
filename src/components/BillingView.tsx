import { useCallback, useEffect, useState } from 'react';
import { CreditCard, Download, Euro, Plus, Receipt, RotateCcw } from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { downloadCsv, exportInvoicePdf } from '../lib/pdfExport.ts';
import type { ClinicInfo, InvoiceRecord, PatientRecord, PaymentRecord } from '../types/index.ts';

export function BillingView({ clinic }: { clinic: ClinicInfo | null }) {
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [expenses, setExpenses] = useState<Array<{ id: number; category: string; description: string; amount: string; expenseDate: string }>>([]);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [tab, setTab] = useState<'invoices' | 'payments' | 'expenses'>('invoices');

  const [invForm, setInvForm] = useState({ patientId: '', amount: '30.00', description: 'Consultation médicale' });
  const [payForm, setPayForm] = useState({ invoiceId: '', amount: '', method: 'card', isRefund: false, notes: '' });
  const [expForm, setExpForm] = useState({ category: 'Fournitures médicales', description: '', amount: '', expenseDate: new Date().toISOString().slice(0, 10) });
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [iRes, pRes, eRes, patRes] = await Promise.all([
      apiFetch('/api/invoices'),
      apiFetch('/api/payments'),
      apiFetch('/api/expenses'),
      apiFetch('/api/patients'),
    ]);
    if (iRes.ok) setInvoices((await iRes.json()).invoices || []);
    if (pRes.ok) setPayments((await pRes.json()).payments || []);
    if (eRes.ok) setExpenses((await eRes.json()).expenses || []);
    if (patRes.ok) setPatients((await patRes.json()).patients || []);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const totalPaid = payments.reduce(
    (s, p) => (p.status === 'refunded' ? s - Number(p.amount) : s + Number(p.amount)),
    0,
  );
  const totalPending = invoices
    .filter((i) => i.status === 'pending' || i.status === 'partial')
    .reduce((s, i) => s + Number(i.totalAmount), 0);
  const totalExpenses = expenses.reduce((s, e) => s + Number(e.amount), 0);

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await apiFetch('/api/invoices', {
      method: 'POST',
      body: JSON.stringify({
        patientId: Number(invForm.patientId),
        amount: Number(invForm.amount),
        description: invForm.description,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Erreur');
      return;
    }
    loadData();
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await apiFetch('/api/payments', {
      method: 'POST',
      body: JSON.stringify({
        invoiceId: Number(payForm.invoiceId),
        amount: Number(payForm.amount),
        method: payForm.method,
        isRefund: payForm.isRefund,
        notes: payForm.notes,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Erreur');
      return;
    }
    setPayForm({ invoiceId: '', amount: '', method: 'card', isRefund: false, notes: '' });
    loadData();
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/expenses', {
      method: 'POST',
      body: JSON.stringify({ ...expForm, amount: Number(expForm.amount) }),
    });
    if (res.ok) {
      setExpForm({ category: 'Fournitures médicales', description: '', amount: '', expenseDate: new Date().toISOString().slice(0, 10) });
      loadData();
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Gestion financière & Facturation</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Factures, paiements espèces/carte, remboursements, reçus et dépenses du cabinet
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            downloadCsv(
              'factures_mediassist.csv',
              ['Numéro', 'Patient', 'Description', 'Total', 'Statut', 'Date'],
              invoices.map((i) => [i.invoiceNumber, i.patientName, i.description, i.totalAmount, i.status, i.issuedAt]),
            )
          }
          className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Exporter CSV</span>
        </button>
      </div>

      {error && <div className="p-3 rounded bg-red-50 text-red-700 text-xs">{error}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <p className="text-xs text-slate-500 flex items-center justify-between">
            <span>Recettes encaissées</span>
            <Euro className="w-4 h-4 text-emerald-600" />
          </p>
          <p className="text-2xl font-bold tabular-nums mt-1">{totalPaid.toFixed(2)} €</p>
        </div>
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <p className="text-xs text-slate-500 flex items-center justify-between">
            <span>Paiements en attente</span>
            <Receipt className="w-4 h-4 text-amber-600" />
          </p>
          <p className="text-2xl font-bold tabular-nums mt-1">{totalPending.toFixed(2)} €</p>
        </div>
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <p className="text-xs text-slate-500 flex items-center justify-between">
            <span>Dépenses du cabinet</span>
            <CreditCard className="w-4 h-4 text-[#0078d4]" />
          </p>
          <p className="text-2xl font-bold tabular-nums mt-1">{totalExpenses.toFixed(2)} €</p>
        </div>
      </div>

      <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md w-fit">
        {[
          { id: 'invoices', label: `Factures (${invoices.length})` },
          { id: 'payments', label: `Paiements & Reçus (${payments.length})` },
          { id: 'expenses', label: `Dépenses (${expenses.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3 py-1.5 text-xs font-medium rounded ${
              tab === t.id ? 'bg-white dark:bg-slate-700 shadow-xs' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'invoices' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleCreateInvoice}
            className="lg:col-span-4 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 text-xs h-fit"
          >
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-[#0078d4]" />
              <span>Émettre une facture</span>
            </h2>
            <select
              required
              value={invForm.patientId}
              onChange={(e) => setInvForm({ ...invForm, patientId: e.target.value })}
              className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">Sélectionner un patient...</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.lastName} {p.firstName}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={invForm.description}
              onChange={(e) => setInvForm({ ...invForm, description: e.target.value })}
              placeholder="Description"
              className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <input
              type="number"
              step="0.01"
              required
              value={invForm.amount}
              onChange={(e) => setInvForm({ ...invForm, amount: e.target.value })}
              placeholder="Montant (€)"
              className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
            />
            <button type="submit" className="w-full py-2 text-white bg-[#0078d4] rounded font-medium">
              Créer la facture
            </button>
          </form>

          <div className="lg:col-span-8 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 pr-3">Numéro</th>
                  <th className="py-2 pr-3">Patient</th>
                  <th className="py-2 pr-3">Motif</th>
                  <th className="py-2 pr-3 text-right">Montant</th>
                  <th className="py-2 pr-3">Statut</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-2.5 pr-3 font-mono">{inv.invoiceNumber}</td>
                    <td className="py-2.5 pr-3 font-medium">{inv.patientName}</td>
                    <td className="py-2.5 pr-3 text-slate-500">{inv.description}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums font-semibold">{inv.totalAmount} €</td>
                    <td className="py-2.5 pr-3">{inv.status}</td>
                    <td className="py-2.5 text-right space-x-2">
                      {inv.status !== 'paid' && (
                        <button
                          type="button"
                          onClick={() => {
                            setPayForm({
                              invoiceId: String(inv.id),
                              amount: inv.totalAmount,
                              method: 'card',
                              isRefund: false,
                              notes: '',
                            });
                            setTab('payments');
                          }}
                          className="text-[#0078d4] hover:underline"
                        >
                          Encaisser
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => exportInvoicePdf({ invoice: inv, clinic })}
                        className="text-slate-600 dark:text-slate-300 hover:underline"
                      >
                        PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'payments' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleRecordPayment}
            className="lg:col-span-4 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 text-xs h-fit"
          >
            <h2 className="text-sm font-semibold">Enregistrer un paiement / remboursement</h2>
            <select
              required
              value={payForm.invoiceId}
              onChange={(e) => {
                const inv = invoices.find((i) => String(i.id) === e.target.value);
                setPayForm({ ...payForm, invoiceId: e.target.value, amount: inv ? inv.totalAmount : '' });
              }}
              className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">Sélectionner une facture...</option>
              {invoices.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.invoiceNumber} · {i.patientName} ({i.totalAmount} €)
                </option>
              ))}
            </select>
            <input
              type="number"
              step="0.01"
              required
              value={payForm.amount}
              onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
              placeholder="Montant (€)"
              className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
            />
            <select
              value={payForm.method}
              onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}
              className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="card">Carte bancaire</option>
              <option value="cash">Espèces</option>
              <option value="transfer">Virement</option>
              <option value="insurance">Mutuelle / Assurance</option>
            </select>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={payForm.isRefund}
                onChange={(e) => setPayForm({ ...payForm, isRefund: e.target.checked })}
              />
              <span className="flex items-center gap-1">
                <RotateCcw className="w-3.5 h-3.5" /> Il s’agit d’un remboursement
              </span>
            </label>
            <button type="submit" className="w-full py-2 text-white bg-[#0078d4] rounded font-medium">
              Valider le règlement
            </button>
          </form>

          <div className="lg:col-span-8 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 pr-3">Reçu</th>
                  <th className="py-2 pr-3">Facture</th>
                  <th className="py-2 pr-3">Patient</th>
                  <th className="py-2 pr-3">Mode</th>
                  <th className="py-2 pr-3 text-right">Montant</th>
                  <th className="py-2 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 pr-3 font-mono">{p.receiptNumber}</td>
                    <td className="py-2.5 pr-3 font-mono text-slate-500">{p.invoiceNumber}</td>
                    <td className="py-2.5 pr-3">{p.patientName}</td>
                    <td className="py-2.5 pr-3">{p.method}</td>
                    <td
                      className={`py-2.5 pr-3 text-right tabular-nums font-semibold ${
                        p.status === 'refunded' ? 'text-red-600' : 'text-emerald-600'
                      }`}
                    >
                      {p.status === 'refunded' ? `-${p.amount}` : p.amount} €
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-slate-500">
                      {new Date(p.paidAt).toLocaleDateString('fr-FR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'expenses' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleAddExpense}
            className="lg:col-span-4 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 text-xs h-fit"
          >
            <h2 className="text-sm font-semibold">Ajouter une dépense du cabinet</h2>
            <input
              type="text"
              value={expForm.category}
              onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
              placeholder="Catégorie (Loyer, Matériel, Logiciel...)"
              className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <input
              type="text"
              required
              value={expForm.description}
              onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
              placeholder="Description"
              className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <input
              type="number"
              step="0.01"
              required
              value={expForm.amount}
              onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })}
              placeholder="Montant (€)"
              className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
            />
            <input
              type="date"
              value={expForm.expenseDate}
              onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })}
              className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <button type="submit" className="w-full py-2 text-white bg-[#0078d4] rounded font-medium">
              Enregistrer la dépense
            </button>
          </form>

          <div className="lg:col-span-8 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {expenses.map((ex) => (
              <div key={ex.id} className="py-2.5 flex items-center justify-between">
                <div>
                  <p className="font-semibold">{ex.description}</p>
                  <p className="text-slate-500">
                    {ex.category} · {ex.expenseDate}
                  </p>
                </div>
                <span className="font-semibold tabular-nums">{ex.amount} €</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
