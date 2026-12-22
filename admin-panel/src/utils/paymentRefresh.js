export function hasPendingCheckout(order) {
  // Cash orders also default to PENDING, but have no checkout expiry.
  return order?.paymentStatus === 'PENDING' && Boolean(order.paymentExpiresAt);
}

export function watchPayments(refresh) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer;
  let inFlight = false;

  function schedule() {
    if (!signal.aborted && !document.hidden) timer = setTimeout(run, 5000);
  }

  async function run() {
    if (inFlight || signal.aborted || document.hidden) return;
    inFlight = true;
    try {
      await refresh(signal);
    } catch (error) {
      // A background failure must not replace the last good order with an error screen.
      if (!signal.aborted) console.warn('Ödeme durumu yenilenemedi:', error.message);
    } finally {
      inFlight = false;
      schedule();
    }
  }

  function onVisibilityChange() {
    clearTimeout(timer);
    if (!document.hidden) run();
  }

  document.addEventListener('visibilitychange', onVisibilityChange);
  schedule();
  return () => {
    clearTimeout(timer);
    controller.abort();
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
