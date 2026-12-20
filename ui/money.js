export const currencies = Intl.supportedValuesOf('currency');
const formats = new Map();

function format(currency) {
  if (!formats.has(currency)) formats.set(currency, new Intl.NumberFormat('en-IN', { style: 'currency', currency }));
  return formats.get(currency);
}

const digits = currency => format(currency).resolvedOptions().maximumFractionDigits;
export function parseFee(text, currency) {
  if (text === '') return null;
  const [whole, decimal = ''] = text.split('.');
  const fraction = decimal.replace(/0+$/, '');
  const places = digits(currency);
  if (!/^\d{1,9}(\.\d+)?$/.test(text) || fraction.length > places) {
    throw new Error('Enter a non-negative amount with up to ' + places + ' decimal places for ' + currency + '.');
  }
  return Number(whole + fraction.padEnd(places, '0'));
}

export function amount(value, currency) {
  if (value == null) return '';
  return (value / 10 ** digits(currency)).toFixed(digits(currency));
}

export function money(value, currency) {
  return format(currency).format(value / 10 ** digits(currency));
}

export const received = (bill, through) => bill.payments.reduce((sum, p) =>
  through && p.day > through ? sum : sum + p.amount, 0);
export const paymentMethods = ['UPI', 'Cash', 'Bank transfer', 'Card', 'Other'];

export function validateFee({ currency, fee }) {
  if (!currencies.includes(currency) || (fee !== null && (!Number.isSafeInteger(fee) || fee < 0 ||
      fee >= 1e9 * 10 ** digits(currency)))) throw new Error('Invalid fee or currency.');
  return { currency, fee };
}

export function validateBill(bill) {
  const terms = validateFee(bill);
  if (!Array.isArray(bill.payments) || bill.payments.length > 500) throw new Error('Invalid payment history.');
  const payments = bill.payments.map(({ amount, day, method,refund }) => {
    const date = new Date(day + 'T00:00:00Z');
    if (!Number.isSafeInteger(amount) || (refund===true?amount>=0:amount<=0) || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
        !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== day ||
        (method !== '' && !paymentMethods.includes(method))) throw new Error('Check the payment amount, date and method.');
    return { amount, day, method,...(refund?{refund:true}:{}) };
  });
  if (received({ payments }) > (terms.fee ?? 0)) throw new Error('Payments cannot exceed the session fee.');
  let balance=0;
  for (const p of [...payments].sort((a,b)=>a.day.localeCompare(b.day)||b.amount-a.amount)) {
    balance+=p.amount;
    if (balance<0) throw new Error('Refunds cannot exceed payments received by that date.');
  }
  if (bill.waiver!=null && (!Number.isSafeInteger(bill.waiver)||bill.waiver<0||terms.fee==null)) throw new Error('Invalid concession.');
  const result={...terms,payments};
  if (bill.waiver) result.waiver=bill.waiver;
  if (bill.audit) result.audit=bill.audit.map(({at,...old})=>({...validateBill({...old,audit:null}),at:String(at)}));
  return result;
}
