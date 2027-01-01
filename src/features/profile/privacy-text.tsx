import { Row, Section } from '@/components/layout';

const PARTS = [
  [
    'database-outline',
    'What is stored',
    'Your name, your Google email address, and what you add: groups, expenses, payments, debts, comments and receipt photos.',
  ],
  [
    'eye-outline',
    'Who can see it',
    'People in a group see everything in that group. A personal debt is seen only by the two people in it. Your email address is not shown to others. The people who run this app can technically access its database.',
  ],
  [
    'map-marker-outline',
    'Where it is',
    'On a server of Supabase in Mumbai, and encrypted on your phone. There are no ads and no tracking.',
  ],
  [
    'tune-variant',
    'Your choices',
    'You can change your name, export your data and delete your account in your profile. Shared records stay for the other people, shown as "Former member". Text that you wrote in shared records also stays.',
  ],
] as const;

export function PrivacyText() {
  return (
    <Section>
      {PARTS.map(([icon, title, text]) => (
        <Row key={title} icon={icon} title={title} subtitle={text} />
      ))}
    </Section>
  );
}
