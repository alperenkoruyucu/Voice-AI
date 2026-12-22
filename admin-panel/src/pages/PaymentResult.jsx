import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { API_BASE_URL } from '../utils/axios';

const messages = {
  LOADING: ['Ödeme kontrol ediliyor', 'Lütfen bekleyin.'],
  SUCCESS: ['Ödemeniz alındı', 'Teşekkürler. Bu pencereyi kapatabilirsiniz.'],
  FAILED: ['Ödeme başarısız', 'Yeni bir ödeme bağlantısı için restoranla iletişime geçin.'],
  REVIEW: ['Siparişinizi kontrol edin', 'Bu sipariş iptal edildi veya iade edildi. Tekrar ödeme yapmadan restoranla iletişime geçin.'],
  PENDING: ['Ödeme henüz doğrulanmadı', 'Tekrar ödeme yapmayın. Biraz sonra sonucu yeniden kontrol edin.'],
  INVALID: ['Sonuç bulunamadı', 'Ödeme sayfasından yönlendirildiğiniz bağlantıyı kontrol edin.'],
  ERROR: ['Sonuca ulaşılamadı', 'Tekrar ödeme yapmadan önce bağlantınızı kontrol edip sonucu yenileyin.'],
};

function Receipt({ id }) {
  const [status, setStatus] = useState('LOADING');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch(`${API_BASE_URL}/payments/result/${encodeURIComponent(id)}`, {
          method: attempt ? 'POST' : 'GET',
          signal: controller.signal,
          referrerPolicy: 'no-referrer',
        });
        if (res.status === 400 || res.status === 404) return setStatus('INVALID');
        if (!res.ok) return setStatus('ERROR');
        const data = await res.json();
        setStatus(Object.hasOwn(messages, data.status) ? data.status : 'ERROR');
      } catch {
        if (!controller.signal.aborted) setStatus('ERROR');
      }
    }
    load();
    return () => controller.abort();
  }, [id, attempt]);

  const [title, description] = messages[status];
  return (
    <section aria-live="polite" className="w-full max-w-md rounded-2xl bg-white p-8 shadow-lg">
      <p className="text-xs font-bold tracking-widest text-slate-500">VOICE AI · ÖDEME</p>
      <h1 className={`mt-5 text-2xl font-bold ${status === 'SUCCESS' ? 'text-emerald-700' : 'text-slate-900'}`}>{title}</h1>
      <p className="mt-3 text-slate-600">{description}</p>
      {['PENDING', 'ERROR'].includes(status) && (
        <button onClick={() => { setStatus('LOADING'); setAttempt(n => n + 1); }}
          className="mt-6 w-full rounded-lg bg-blue-700 px-4 py-3 font-semibold text-white hover:bg-blue-800">
          Sonucu yeniden kontrol et
        </button>
      )}
    </section>
  );
}

export default function PaymentResult() {
  const [params] = useSearchParams();
  const id = params.get('receipt');
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-5">
      {id && /^[a-f0-9-]{36}$/i.test(id)
        ? <Receipt key={id} id={id} />
        : <h1 className="text-xl font-bold text-slate-800">Geçersiz ödeme bağlantısı</h1>}
    </main>
  );
}
