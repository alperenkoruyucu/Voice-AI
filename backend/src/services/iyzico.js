const Iyzipay = require('iyzipay');

const uri = process.env.IYZICO_URI?.replace(/\/+$/, '');
const sandbox = uri === 'https://sandbox-api.iyzipay.com';
if (!sandbox && uri !== 'https://api.iyzipay.com') {
  throw new Error('Invalid IYZICO_URI');
}

function paymentUrl(key) {
  const url = new URL(process.env[key]);
  const local = sandbox && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new Error(`${key} must use HTTPS`);
  }
  return url.href;
}

const callbackUrl = paymentUrl('IYZICO_CALLBACK_URL');
const resultUrl = paymentUrl('PAYMENT_RESULT_URL');
const client = new Iyzipay({
  uri,
  apiKey: process.env.IYZICO_API_KEY,
  secretKey: process.env.IYZICO_SECRET_KEY
});

// The SDK is callback-only. Bound the wait and keep database work outside callbacks.
async function request(resource, method, payload) {
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('iyzico timeout')), 15000);
      resource[method](payload, (err, result) => err ? reject(err) : resolve(result));
    });
  } finally {
    clearTimeout(timer);
  }
}

function buildCheckout(order, ip, identityNumber) {
  const { customer, address, items } = order;
  const [name, ...surname] = customer.name?.trim().split(/\s+/) || [];
  const email = customer.email || (sandbox && process.env.IYZICO_SANDBOX_EMAIL);
  const identity = sandbox ? process.env.IYZICO_SANDBOX_IDENTITY_NUMBER : identityNumber;
  if (!email || !address.city || !ip || (!sandbox && (!name || !surname.length))) {
    return { error: 'Müşteri adı, soyadı, e-posta ve şehir bilgilerini kontrol edin.' };
  }
  if (typeof identity !== 'string' || !/^\d{11}$/.test(identity)) {
    return { error: 'Alıcının 11 haneli kimlik numarası gerekli.', requiresIdentity: !sandbox };
  }

  const price = order.totalAmount.toFixed(2);
  const total = items.reduce((sum, item) => sum + Math.round(item.subtotal * 100), 0);
  if (!items.length || total <= 0 || total !== Math.round(Number(price) * 100)) {
    return { error: 'Sipariş tutarı ve ürün toplamı geçersiz.' };
  }
  const delivery = {
    contactName: customer.name || 'Misafir Müşteri',
    city: address.city,
    country: 'Turkey',
    address: address.street
  };
  return {
    locale: Iyzipay.LOCALE.TR,
    conversationId: `ORDER-${order.id}`,
    price,
    paidPrice: price,
    currency: Iyzipay.CURRENCY.TRY,
    basketId: String(order.id),
    paymentGroup: Iyzipay.PAYMENT_GROUP.PRODUCT,
    callbackUrl,
    enabledInstallments: [1],
    buyer: {
      id: String(customer.id),
      name: name || 'Misafir',
      surname: surname.join(' ') || 'Müşteri',
      gsmNumber: customer.phoneNumber,
      email,
      identityNumber: identity,
      registrationAddress: address.street,
      ip: ip.replace(/^::ffff:/, ''),
      city: address.city,
      country: 'Turkey'
    },
    shippingAddress: delivery,
    billingAddress: delivery,
    basketItems: items.map(item => ({
      id: String(item.menuItemId),
      name: item.menuItem.name,
      category1: 'Yemek',
      itemType: Iyzipay.BASKET_ITEM_TYPE.PHYSICAL,
      price: item.subtotal.toFixed(2)
    }))
  };
}

async function initialize(payload) {
  const result = await request(client.checkoutFormInitialize, 'create', payload);
  if (result?.status !== 'success' || !validToken(result.token) ||
      new URL(result.paymentPageUrl).protocol !== 'https:') {
    throw new Error('Invalid checkout response');
  }
  const seconds = Number(result.tokenExpireTime ?? 1800);
  if (!Number.isSafeInteger(seconds) || seconds <= 0) throw new Error('Invalid checkout expiry');
  return {
    token: result.token,
    paymentUrl: result.paymentPageUrl,
    expiresAt: new Date(Date.now() + seconds * 1000)
  };
}

function validToken(token) {
  return typeof token === 'string' && /^\S{1,256}$/.test(token);
}

function retrieve(token) {
  return request(client.checkoutForm, 'retrieve', { locale: Iyzipay.LOCALE.TR, token });
}

module.exports = { buildCheckout, initialize, retrieve, resultUrl, validToken };
