import { useState } from 'react';

import { AmountField, Chips, DateField, TextField } from '@/components/form';
import type { IconName } from '@/components/icon';
import type { Paise } from '@/domain/accounting';
import { toIsoDate } from '@/domain/dates';
import { amountText, parseAmount, type Parsed } from '@/domain/entry';
import { PAYMENT_METHODS, type PaymentMethod } from '@/domain/records';
import { rupees } from '@/features/format';

export const METHOD_ICONS: Record<PaymentMethod, IconName> = {
  upi: 'cellphone-nfc',
  cash: 'cash-multiple',
  bank: 'bank-outline',
  other: 'dots-horizontal',
};

const METHODS = Object.entries(PAYMENT_METHODS).map(([value, label]) => ({
  value: value as PaymentMethod,
  label,
  icon: METHOD_ICONS[value as PaymentMethod],
}));

/** The part that payments in a group and payments of a personal debt share. */
export function usePaymentFields(owed: Paise) {
  const [amount, setAmount] = useState(owed > 0 ? amountText(owed) : '');
  const [method, setMethod] = useState<PaymentMethod>('upi');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState(() => toIsoDate(Date.now()));

  const read = (): Parsed<Record<string, string | number>> => {
    const parsed = parseAmount(amount);
    if (!parsed.ok) return parsed;
    if (parsed.value > owed) return { ok: false, message: `Only ${rupees(owed)} is owed.` };
    return {
      ok: true,
      value: { amount: parsed.value, method, reference: reference.trim(), occurred_on: date },
    };
  };
  const fields = (
    <>
      <AmountField label="Amount (₹)" value={amount} onChangeText={setAmount} />
      <Chips label="How" options={METHODS} selected={[method]} onPress={setMethod} />
      <DateField label="Date" value={date} onChange={setDate} />
      <TextField
        label="Reference (optional)"
        value={reference}
        onChangeText={setReference}
        maxLength={100}
      />
    </>
  );
  return { fields, read };
}
