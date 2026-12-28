import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AccountCard } from '@/components/AccountCard';
import { Amount } from '@/components/Amount';
import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { Card, DetailRow } from '@/components/Card';
import { GlowBackground } from '@/components/GlowBackground';
import { Keypad, PinDots } from '@/components/Keypad';
import { Logo } from '@/components/Logo';
import { PaymentRow } from '@/components/PaymentRow';
import { RoundAction } from '@/components/RoundAction';
import { Screen } from '@/components/Screen';
import { EmptyState, ErrorState } from '@/components/States';
import { StatusLabel } from '@/components/StatusLabel';
import { TabBar } from '@/components/TabBar';
import { TextField } from '@/components/TextField';
import { color, radius, space } from '@/theme';

const tabs = [
  { key: 'home', label: 'Home', icon: 'home' },
  { key: 'sell', label: 'Sell', icon: 'plus' },
  { key: 'payments', label: 'Payments', icon: 'list' },
  { key: 'shop', label: 'Shop', icon: 'shop' },
] as const;

const wait = () => new Promise((resolve) => setTimeout(resolve, 2000));
const nothing = () => {};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <AppText variant="heading" tone="muted">
        {title}
      </AppText>
      {children}
    </View>
  );
}

/** Every component in every state. Development only: see app/kit.tsx. */
export default function KitScreen() {
  const [tab, setTab] = useState<(typeof tabs)[number]['key']>('home');
  const [taps, setTaps] = useState(0);
  const [phone, setPhone] = useState('0803 555 0142');
  const [kobo, setKobo] = useState(500000);
  const [pin, setPin] = useState('12');

  // Typing 5 after ₦500 gives ₦5,005. Capped so the number stays exact.
  function typeAmount(digits: string) {
    const next = Number(`${kobo / 100}${digits}`) * 100;
    if (next <= 99_999_999_900) setKobo(next);
  }

  return (
    <Screen footer={<TabBar tabs={tabs} current={tab} onChange={setTab} />}>
      <View style={styles.page}>
        <Button title="Close" variant="grey" icon="back" onPress={() => router.back()} />
        <AppText variant="title">Component kit</AppText>

        <Section title="Logo">
          <Logo />
        </Section>

        <Section title="AppText">
          <AppText variant="hero">Hero</AppText>
          <AppText variant="amount">Amount</AppText>
          <AppText variant="title">Title</AppText>
          <AppText variant="heading">Heading</AppText>
          <AppText>Body text for sentences, with a ₦ sign.</AppText>
          <AppText variant="label">Label</AppText>
          <AppText variant="small" tone="muted">
            Small and muted
          </AppText>
        </Section>

        <Section title="Button">
          <Button
            title={`Tap twice, fast. Fired: ${taps}`}
            onPress={() => {
              setTaps((count) => count + 1);
              return wait();
            }}
          />
          <Button title="Yellow" onPress={nothing} />
          <Button title="Grey" variant="grey" icon="share" onPress={nothing} />
          <Button title="Text" variant="text" onPress={nothing} />
          <Button title="Loading" loading onPress={nothing} />
          <Button title="Disabled" disabled onPress={nothing} />
          <View style={styles.bright}>
            <Button title="Black" variant="black" icon="share" onPress={nothing} />
            <Button title="Text on bright" variant="text" onBright onPress={nothing} />
          </View>
        </Section>

        <Section title="TextField">
          <TextField
            label="Phone number"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
          />
          <TextField label="Empty" placeholder="Mama Chidi Provisions" />
          <TextField
            label="Code from the text"
            defaultValue="482 100"
            error="That code is not right. Check the text and try again."
          />
          <TextField label="Not editable" value="Test Bank" editable={false} />
        </Section>

        <Section title="Amount">
          <Amount kobo={500000} variant="hero" />
          <Amount kobo={3600050} />
          <Amount kobo={99_999_999_900} variant="hero" />
          <Amount kobo={0} variant="title" tone="muted" />
        </Section>

        <Section title="Card and DetailRow">
          <Card>
            <DetailRow label="Bank" value="OPay" />
            <DetailRow label="Time" value="Today, 2:14 PM" />
            <DetailRow label="Reference" value="CHK-7K2Q-0024" />
          </Card>
        </Section>

        <Section title="StatusLabel">
          <StatusLabel status="paid" />
          <StatusLabel status="partPaid" />
          <StatusLabel status="notMatched" />
        </Section>

        <Section title="Avatar">
          <View style={styles.row}>
            <Avatar name="Tunde Bakare" />
            <Avatar name="Aisha Bello" />
            <Avatar name="Emeka Obi" />
            <Avatar name="Blessing" />
            <Avatar name="Tunde Bakare" size={84} />
          </View>
        </Section>

        <Section title="RoundAction">
          <View style={styles.actions}>
            <RoundAction icon="plus" label="New sale" onPress={nothing} />
            <RoundAction icon="down" label="Withdraw" onPress={nothing} />
            <RoundAction icon="share" label="My number" onPress={nothing} />
            <RoundAction icon="chart" label="Report" onPress={nothing} />
          </View>
        </Section>

        <Section title="GlowBackground">
          <View style={styles.glow}>
            <GlowBackground />
            <View style={styles.actions}>
              <RoundAction onGlow icon="plus" label="New sale" onPress={nothing} />
              <RoundAction onGlow icon="down" label="Withdraw" onPress={nothing} />
            </View>
          </View>
        </Section>

        <Section title="PaymentRow">
          <Card>
            <PaymentRow
              name="Tunde Bakare"
              time="2:14 PM"
              bank="OPay"
              kobo={500000}
              status="paid"
              onPress={nothing}
            />
            <PaymentRow
              name="Emeka Obi"
              time="1:20 PM"
              bank="Kuda"
              kobo={300000}
              status="partPaid"
              onPress={nothing}
            />
            <PaymentRow
              name="Oluwafunmilayo Adebayo-Williams"
              time="12:57 PM"
              bank="Zenith"
              kobo={123456789}
              status="notMatched"
              onPress={nothing}
            />
          </Card>
        </Section>

        <Section title="AccountCard">
          <AccountCard accountNumber="9012345678" bank="Test Bank" shop="Mama Chidi Provisions" />
        </Section>

        <Section title="Keypad for amounts">
          <View style={styles.center}>
            <Amount kobo={kobo} variant="hero" />
          </View>
          <Keypad
            corner="00"
            onDigits={typeAmount}
            onDelete={() => setKobo(Math.floor(kobo / 1000) * 100)}
          />
        </Section>

        <Section title="Keypad and PinDots">
          <PinDots filled={pin.length} />
          <Keypad
            corner={nothing}
            onDigits={(digit) => setPin((pin + digit).slice(0, 4))}
            onDelete={() => setPin(pin.slice(0, -1))}
          />
        </Section>

        <Section title="EmptyState">
          <EmptyState
            message="No payments yet. They show here as soon as the money lands."
            action="Show my number"
            onAction={nothing}
          />
        </Section>

        <Section title="ErrorState">
          <ErrorState message="We couldn’t load your payments." onAction={wait} />
        </Section>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { gap: space.xxl },
  section: { gap: space.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md },
  // Lines up the circles when one label needs two lines.
  actions: { flexDirection: 'row', alignItems: 'flex-start' },
  center: { alignItems: 'center' },
  bright: { padding: space.lg, borderRadius: radius.panel, backgroundColor: color.yellow },
  glow: { padding: space.xxl, borderRadius: radius.panel, overflow: 'hidden' },
});
