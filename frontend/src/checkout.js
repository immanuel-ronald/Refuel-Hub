import { API, apiFetch } from './config';

export async function orderAction(id, action, body = {}) {
  const response = await apiFetch(API + '/orders/' + encodeURIComponent(id) + '/' + action, {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Please refresh your order.');
  return result;
}

// Keep the same key if a request times out after the server commits.
export function attemptKey(ref, body) {
  if (body !== ref.current?.body) ref.current = { body, key: window.crypto.randomUUID() };
  return ref.current.key;
}

let loading;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  if (!loading) loading = new Promise((resolve,reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = resolve;
    script.onerror = () => {
      loading = null;
      reject(new Error('Cannot load Razorpay. Resume payment from My Orders.'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export async function payOnline(id) {
  await loadCheckout();
  const options = await orderAction(id,'checkout');
  return new Promise((resolve,reject) => {
    const checkout = new window.Razorpay({
      ...options,
      handler: async response => {
        try {
          const order = await orderAction(id,'verify',response);
          resolve(order.paymentStatus === 'paid' ? 'Payment confirmed.' : 'Check refund status in My Orders.');
        } catch {
          reject(new Error('Confirmation pending. Refresh My Orders before retrying payment.'));
        }
      },
      modal: {ondismiss: () => resolve('Checkout closed. Resume or cancel in My Orders.')}
    });
    checkout.open();
  });
}
