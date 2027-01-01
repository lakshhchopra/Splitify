import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, TextInput, View, type TextInputProps } from 'react-native';

import { formatDate, toIsoDate } from '@/domain/dates';
import { MIN_TOUCH_SIZE, radius, spacing, typography } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';

interface TextFieldProps extends TextInputProps {
  readonly label: string;
  readonly hint?: string;
}

export function TextField({ label, hint, style, ...props }: TextFieldProps) {
  const palette = usePalette();
  return (
    <View style={styles.field}>
      <AppText variant="caption" color="textMuted">
        {label}
      </AppText>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={palette.textMuted}
        {...props}
        style={[
          styles.input,
          typography.body,
          { color: palette.text, backgroundColor: palette.surface, borderColor: palette.border },
          style,
        ]}
      />
      {hint !== undefined && (
        <AppText variant="caption" color="textMuted">
          {hint}
        </AppText>
      )}
    </View>
  );
}

export const AmountField = (props: TextFieldProps) => (
  <TextField keyboardType="decimal-pad" placeholder="0.00" {...props} />
);

export interface Option<T extends string> {
  readonly value: T;
  readonly label: string;
}

interface ChipsProps<T extends string> {
  readonly label: string;
  readonly options: readonly Option<T>[];
  readonly selected: readonly T[];
  readonly onPress: (value: T) => void;
  /** Several options can be on at the same time. */
  readonly multiple?: boolean;
}

export function Chips<T extends string>({
  label,
  options,
  selected,
  onPress,
  multiple = false,
}: ChipsProps<T>) {
  const palette = usePalette();
  return (
    <View style={styles.field}>
      <AppText variant="caption" color="textMuted">
        {label}
      </AppText>
      <View style={styles.chips} accessibilityRole={multiple ? undefined : 'radiogroup'}>
        {options.map((option) => {
          const on = selected.includes(option.value);
          return (
            <Pressable
              key={option.value}
              accessibilityRole={multiple ? 'checkbox' : 'radio'}
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${label}: ${option.label}`}
              onPress={() => onPress(option.value)}
              style={[
                styles.chip,
                {
                  backgroundColor: on ? palette.primary : palette.surface,
                  borderColor: on ? palette.primary : palette.border,
                },
              ]}
            >
              <AppText variant="caption" color={on ? 'onPrimary' : 'text'}>
                {option.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

interface ToggleProps {
  readonly label: string;
  readonly value: boolean;
  readonly onChange: (value: boolean) => void;
}

export function Toggle({ label, value, onChange }: ToggleProps) {
  const palette = usePalette();
  return (
    <View style={styles.toggle}>
      <AppText style={styles.fill}>{label}</AppText>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: palette.primary, false: palette.border }}
      />
    </View>
  );
}

interface DateFieldProps {
  readonly label: string;
  /** `YYYY-MM-DD` */
  readonly value: string;
  readonly onChange: (date: string) => void;
}

/** Noon in India falls on the same calendar day in every time zone that a phone is likely to use. */
const toPickerDate = (date: string) => new Date(`${date}T12:00:00+05:30`);

export function DateField({ label, value, onChange }: DateFieldProps) {
  const palette = usePalette();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.field}>
      <AppText variant="caption" color="textMuted">
        {label}
      </AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${formatDate(value)}`}
        onPress={() => setOpen(true)}
        style={[styles.input, { backgroundColor: palette.surface, borderColor: palette.border }]}
      >
        <AppText>{formatDate(value)}</AppText>
      </Pressable>
      {open && (
        <DateTimePicker
          mode="date"
          timeZoneName="Asia/Kolkata"
          value={toPickerDate(value)}
          onChange={(event, date) => {
            setOpen(false);
            if (event.type === 'set' && date) onChange(toIsoDate(date));
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  field: { gap: spacing.xs },
  input: {
    minHeight: MIN_TOUCH_SIZE,
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: MIN_TOUCH_SIZE,
    minWidth: MIN_TOUCH_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
  },
  toggle: { minHeight: MIN_TOUCH_SIZE, flexDirection: 'row', alignItems: 'center' },
});
