import { useState } from 'react';

import { Button } from './button';
import { AmountField, TextField } from './form';
import type { IconName } from './icon';
import { Failure } from './state-views';

interface ReasonButtonProps {
  readonly label: string;
  readonly icon: IconName;
  readonly busy: boolean;
  /** Also asks for an amount, for example for a refund. */
  readonly withAmount?: boolean;
  readonly onConfirm: (reason: string, amount: string) => void;
}

const MIN_LENGTH = 3;

/** A correction that others will see. It asks for a short reason before it does anything. */
export function ReasonButton({
  label,
  icon,
  busy,
  withAmount = false,
  onConfirm,
}: ReasonButtonProps) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [tooShort, setTooShort] = useState(false);

  if (!open)
    return <Button icon={icon} label={label} variant="secondary" onPress={() => setOpen(true)} />;
  return (
    <>
      {withAmount && <AmountField label="Amount" value={amount} onChangeText={setAmount} />}
      <TextField
        label={`${label}: reason`}
        hint="The others can see this."
        value={reason}
        onChangeText={setReason}
        maxLength={300}
      />
      <Failure message={tooShort ? 'Enter a short reason.' : null} />
      <Button
        label={`Confirm: ${label.toLowerCase()}`}
        variant="danger"
        busy={busy}
        onPress={() => {
          setTooShort(reason.trim().length < MIN_LENGTH);
          if (reason.trim().length >= MIN_LENGTH) onConfirm(reason.trim(), amount);
        }}
      />
      <Button label="Cancel" variant="secondary" onPress={() => setOpen(false)} />
    </>
  );
}
