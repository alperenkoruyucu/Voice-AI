import { useEffect, useEffectEvent, useState } from 'react';
import api from '../utils/axios';
import { hasPendingCheckout, watchPayments } from '../utils/paymentRefresh';

const labels = { PENDING: 'Bekliyor', PAID: 'Ödendi', FAILED: 'Başarısız', REFUNDED: 'İade edildi' };

export default function OrderPayment({ order, updatingStatus, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [needsIdentity, setNeedsIdentity] = useState(false);
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const payable = order.status === 'RECEIVED' && ['PENDING', 'FAILED'].includes(order.paymentStatus);
  const active = new Date(order.paymentExpiresAt) > new Date();
  const pending = hasPendingCheckout(order);

  const applyRefresh = useEffectEvent(data => {
    if (data.id !== order.id || busy || updatingStatus || !pending) return;
    if (data.paymentStatus === order.paymentStatus && data.status === order.status &&
        data.paymentExpiresAt === order.paymentExpiresAt) return;
    setError('');
    setLink('');
    setCopied(false);
    onChange(data);
  });

  useEffect(() => {
    if (!pending || busy || updatingStatus) return;
    return watchPayments(async signal => {
      const { data } = await api.get(`/orders/${order.id}`, { signal, timeout: 10000 });
      if (!signal.aborted) applyRefresh(data);
    });
  }, [pending, busy, updatingStatus, order.id]);

  async function createLink(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const identityNumber = new FormData(form).get('identityNumber');
    form.reset();
    setBusy(true);
    setError('');
    setCopied(false);
    try {
      const { data } = await api.post('/payments/create-link', { orderId: order.id, identityNumber });
      setLink(data.paymentUrl);
      setNeedsIdentity(false);
      onChange({ id: order.id, paymentStatus: 'PENDING', paymentExpiresAt: data.expiresAt });
    } catch (err) {
      if (err.response?.data?.requiresIdentity) setNeedsIdentity(true);
      setError(err.response?.data?.error || 'Ödeme bağlantısı alınamadı.');
    } finally {
      setBusy(false);
    }
  }

  async function checkPayment() {
    setBusy(true);
    setError('');
    try {
      await api.post('/payments/check', { orderId: order.id });
      const { data } = await api.get(`/orders/${order.id}`);
      onChange(data);
    } catch (err) {
      setError(err.response?.data?.error || 'Ödeme kontrol edilemedi.');
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError('Bağlantıyı seçip elle kopyalayın.');
    }
  }

  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite">Ödeme durumu: <strong>{labels[order.paymentStatus] || 'Bilinmiyor'}</strong></p>
        {pending && (
          <button disabled={busy || updatingStatus} onClick={checkPayment} className="font-semibold text-blue-700 disabled:opacity-50">
            Ödemeyi kontrol et
          </button>
        )}
      </div>
      {pending && <p className="text-xs text-gray-600">Ödeme durumu otomatik güncellenir.</p>}
      {order.status === 'CANCELLED' && order.paymentStatus === 'PAID' && (
        <p className="text-amber-800">Ödeme alınmış. İade durumunu iyzico panelinden kontrol edin.</p>
      )}
      {payable && (
        <form onSubmit={createLink} className="flex flex-wrap items-center gap-2">
          {needsIdentity && (
            <input name="identityNumber" aria-label="Alıcının kimlik numarası" placeholder="Alıcının kimlik numarası"
              required inputMode="numeric" pattern="[0-9]{11}" maxLength={11} autoComplete="off" className="rounded border p-2" />
          )}
          {link && active ? (
            <>
              <input aria-label="Ödeme bağlantısı" readOnly value={link} onFocus={e => e.target.select()}
                className="min-w-0 flex-1 rounded border p-2" />
              <button type="button" onClick={copyLink} className="rounded-lg bg-blue-600 px-3 py-2 text-white">
                {copied ? 'Kopyalandı' : 'Kopyala'}
              </button>
            </>
          ) : (
            <button disabled={busy} className="rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white disabled:opacity-50">
              {active ? 'Ödeme bağlantısını göster' : 'iyzico ödeme bağlantısı oluştur'}
            </button>
          )}
        </form>
      )}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>
  );
}
