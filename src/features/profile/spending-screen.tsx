import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Hero } from '@/components/hero';
import { Row, Section } from '@/components/layout';
import { formatMonth, toIsoDate } from '@/domain/dates';
import { categoryName } from '@/domain/records';
import { monthlySpending } from '@/domain/views';
import { categoryIcon } from '@/features/category-icons';
import { useSnapshot } from '@/features/data/data-context';
import { DataScreen } from '@/features/data/data-screen';
import { rupees } from '@/features/format';
import { radius, spacing } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

function moveMonth(month: string, step: number): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, number - 1 + step, 1)).toISOString().slice(0, 7);
}

/** My own share of expenses, by category. */
export function SpendingScreen() {
  const snapshot = useSnapshot();
  const palette = usePalette();
  const [thisMonth] = useState(() => toIsoDate(Date.now()).slice(0, 7));
  const [month, setMonth] = useState(thisMonth);
  const spending = useMemo(() => [...monthlySpending(snapshot, month)], [snapshot, month]);
  const total = spending.reduce((sum, [, amount]) => sum + amount, 0);
  const largest = spending[0]?.[1] ?? 1;

  return (
    <DataScreen title="My spending">
      <Hero icon="chart-donut" label={formatMonth(month)} value={rupees(total)} />
      <AppText variant="caption" color="textMuted">
        Your share of expenses in groups that you can see. Payments and loans do not count.
      </AppText>
      <Section title="By category">
        {spending.length === 0 && <Row icon="check-circle-outline" title="Nothing this month" />}
        {spending.map(([category, amount]) => (
          <View key={category}>
            <Row
              icon={categoryIcon(category)}
              title={categoryName(category)}
              value={rupees(amount)}
            />
            <View
              style={[
                styles.bar,
                {
                  backgroundColor: palette.primary,
                  width: `${Math.max((amount / largest) * 100, 1)}%`,
                },
              ]}
            />
          </View>
        ))}
      </Section>
      <Button
        icon="chevron-left"
        label="Earlier month"
        variant="secondary"
        onPress={() => setMonth(moveMonth(month, -1))}
      />
      {month < thisMonth && (
        <Button
          icon="chevron-right"
          label="Later month"
          variant="secondary"
          onPress={() => setMonth(moveMonth(month, 1))}
        />
      )}
    </DataScreen>
  );
}

const styles = StyleSheet.create({
  bar: { height: spacing.sm, borderRadius: radius.md },
});
