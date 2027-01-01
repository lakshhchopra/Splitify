import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { StyleSheet, TextInput as NativeInput, View, type TextInputProps } from 'react-native';
import { Switch, TextInput, TouchableRipple } from 'react-native-paper';

import { formatDate, toIsoDate } from '@/domain/dates';
import { MIN_TOUCH_SIZE, radius, spacing, typography } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';
import { Avatar, Icon, type IconName } from './icon';

type InputProps = Pick<
  TextInputProps,
  | 'value'
  | 'onChangeText'
  | 'placeholder'
  | 'maxLength'
  | 'multiline'
  | 'keyboardType'
  | 'autoCapitalize'
  | 'autoCorrect'
  | 'autoFocus'
>;

interface TextFieldProps extends InputProps {
  readonly label: string;
  readonly hint?: string;
  readonly icon?: IconName;
}

export function TextField({ label, hint, icon, ...props }: TextFieldProps) {
  const palette = usePalette();
  return (
    <View style={styles.field}>
      <TextInput
        mode="outlined"
        label={label}
        accessibilityLabel={label}
        left={icon && <TextInput.Icon icon={icon} accessible={false} />}
        outlineStyle={styles.outline}
        placeholderTextColor={palette.textMuted}
        {...props}
        style={{ backgroundColor: palette.surface }}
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
  <TextField keyboardType="decimal-pad" icon="currency-inr" {...props} />
);

/** The amount as the main thing on the page. */
export function LargeAmountField({ label, ...props }: InputProps & { readonly label: string }) {
  const palette = usePalette();
  return (
    <View style={[styles.large, { backgroundColor: palette.surface }]}>
      <AppText variant="display" color="textMuted" accessible={false}>
        ₹
      </AppText>
      <NativeInput
        accessibilityLabel={label}
        keyboardType="decimal-pad"
        placeholder="0.00"
        placeholderTextColor={palette.textMuted}
        selectionColor={palette.primary}
        {...props}
        style={[typography.display, styles.largeInput, { color: palette.text }]}
      />
    </View>
  );
}

export interface Option<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly icon?: IconName;
  /** Shows the avatar of the person with this ID. */
  readonly personId?: string;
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
    <View style={styles.chipGroup}>
      <AppText variant="label" color="textMuted">
        {label}
      </AppText>
      <View style={styles.chips} accessibilityRole={multiple ? undefined : 'radiogroup'}>
        {options.map(({ value, label: text, icon, personId }) => {
          const on = selected.includes(value);
          return (
            <TouchableRipple
              key={value}
              borderless
              accessibilityRole={multiple ? 'checkbox' : 'radio'}
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${label}: ${text}`}
              onPress={() => onPress(value)}
              style={[
                styles.chip,
                {
                  backgroundColor: on ? palette.primaryContainer : palette.surface,
                  borderColor: on ? palette.primary : palette.border,
                },
              ]}
            >
              <View style={styles.chipContent}>
                {on && <Icon name="check" size={18} color="onPrimaryContainer" />}
                {!on && personId !== undefined && <Avatar id={personId} name={text} size={24} />}
                {!on && icon !== undefined && <Icon name={icon} size={18} color="textMuted" />}
                <AppText variant="caption" color={on ? 'onPrimaryContainer' : 'text'}>
                  {text}
                </AppText>
              </View>
            </TouchableRipple>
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
  return (
    <View style={styles.toggle}>
      <AppText style={styles.fill}>{label}</AppText>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} />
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
    <>
      <TouchableRipple
        borderless
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${formatDate(value)}`}
        onPress={() => setOpen(true)}
        style={[styles.date, { backgroundColor: palette.surface, borderColor: palette.border }]}
      >
        <View style={styles.dateContent}>
          <Icon name="calendar" color="textMuted" />
          <View style={styles.fill}>
            <AppText variant="caption" color="textMuted">
              {label}
            </AppText>
            <AppText>{formatDate(value)}</AppText>
          </View>
          <Icon name="menu-down" color="textMuted" />
        </View>
      </TouchableRipple>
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
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  field: { gap: spacing.xs },
  outline: { borderRadius: radius.md },
  large: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  largeInput: { flex: 1, minWidth: 0, minHeight: 64, padding: 0 },
  chipGroup: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: MIN_TOUCH_SIZE,
    justifyContent: 'center',
    borderRadius: radius.full,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
  },
  chipContent: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  toggle: {
    minHeight: MIN_TOUCH_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  date: { borderRadius: radius.md, borderWidth: 1, paddingHorizontal: spacing.md },
  dateContent: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
});
