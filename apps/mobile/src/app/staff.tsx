import { firstName, formatDay, formatTime, lagosDay, type StaffMember } from '@chakam/shared';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ErrorText } from '@/components/ErrorText';
import { Icon } from '@/components/Icon';
import { LoadingState } from '@/components/LoadingState';
import { Screen } from '@/components/Screen';
import { EmptyState, ErrorState } from '@/components/States';
import { cancelInvite, removeStaff, useStaff } from '@/queries';
import { color, font, space } from '@/theme';

function seen({ activeNow, lastSeenAt }: StaffMember) {
  if (activeNow) return 'Active now';
  if (!lastSeenAt) return 'Not seen yet';
  const day = formatDay(lagosDay(lastSeenAt));
  return `Last seen ${day === 'Today' ? '' : `${day}, `}${formatTime(lastSeenAt)}`;
}

/** Screen 21 */
export default function Staff() {
  const { data, error, refetch } = useStaff();
  const [removing, setRemoving] = useState<{ id: string; name: string }>();
  const [problem, setProblem] = useState<string>();

  async function attempt(work: () => Promise<unknown>) {
    setProblem(undefined);
    try {
      await work();
    } catch (failure) {
      setProblem(messageFor(failure));
    }
    setRemoving(undefined);
  }

  const nobody = data?.staff.length === 0 && data.invites.length === 0;
  return (
    <Screen
      footer={
        <View style={styles.footer}>
          {problem && <ErrorText>{problem}</ErrorText>}
          {removing ? (
            <>
              <View accessibilityLiveRegion="polite" style={styles.question}>
                <AppText variant="heading">Remove {firstName(removing.name)}?</AppText>
                <AppText tone="muted">
                  They’ll be signed out at once, and won’t be able to see your shop.
                </AppText>
              </View>
              <Button
                title={`Yes, remove ${firstName(removing.name)}`}
                onPress={() => attempt(() => removeStaff(removing.id))}
              />
              <Button title="Keep them" variant="text" onPress={() => setRemoving(undefined)} />
            </>
          ) : (
            <Button title="Invite staff" onPress={() => router.push('/invite-staff')} />
          )}
        </View>
      }
    >
      <BackButton onPress={() => router.back()} />
      <AppText variant="title" style={styles.title}>
        Staff
      </AppText>
      {data ? (
        <View style={styles.body}>
          {nobody ? (
            <EmptyState icon="person" message="Nobody yet. Invite someone to sell with you." />
          ) : (
            <Card>
              {data.staff.map((person) => {
                const name = person.name ?? person.phone;
                return (
                  <Person
                    key={person.id}
                    name={name}
                    detail={seen(person)}
                    action="Remove"
                    onPress={() => {
                      setProblem(undefined);
                      setRemoving({ id: person.id, name });
                    }}
                  />
                );
              })}
              {data.invites.map(({ id, name }) => (
                <Person
                  key={id}
                  name={name}
                  detail="Invite sent"
                  action="Cancel"
                  onPress={() => attempt(() => cancelInvite(id))}
                />
              ))}
            </Card>
          )}
          {data.invites.length > 0 && (
            <AppText tone="muted">
              People you invite join by signing in to Chakam with their own number, within 48 hours.
            </AppText>
          )}
          <View style={styles.rules}>
            <Rule icon="check" background={color.text}>
              <AppText variant="label">Staff can: </AppText>
              Start sales, see payments and match them.
            </Rule>
            <Rule icon="alert" background={color.warn}>
              <AppText variant="label">Staff can’t: </AppText>
              See your balance, withdraw, or change your bank account.
            </Rule>
          </View>
        </View>
      ) : error ? (
        <ErrorState message={messageFor(error)} onAction={refetch} />
      ) : (
        <LoadingState message="Finding your staff" />
      )}
    </Screen>
  );
}

type PersonProps = { name: string; detail: string; action: string; onPress: () => void };

function Person({ name, detail, action, onPress }: PersonProps) {
  return (
    <View style={styles.person}>
      <Avatar name={name} size={48} />
      <View style={styles.flex}>
        <AppText variant="label">{name}</AppText>
        <AppText variant="small" tone="muted">
          {detail}
        </AppText>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${action} ${name}`}
        onPress={onPress}
        style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
      >
        <AppText style={styles.pillText}>{action}</AppText>
      </Pressable>
    </View>
  );
}

type RuleProps = { icon: 'check' | 'alert'; background: string; children: ReactNode };

function Rule({ icon, background, children }: RuleProps) {
  return (
    <View style={styles.rule}>
      <View style={[styles.badge, { backgroundColor: background }]}>
        <Icon name={icon} size={18} tone="ground" weight={3} />
      </View>
      <AppText style={styles.flex}>{children}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  title: { marginTop: 18, marginBottom: space.xl },
  body: { gap: space.xl },
  person: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10 },
  pill: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 22,
    backgroundColor: color.raised,
  },
  pillText: { fontFamily: font.semibold, fontSize: 15, lineHeight: 21 },
  pressed: { opacity: 0.75 },
  rules: { gap: space.lg },
  rule: { flexDirection: 'row', gap: space.md },
  badge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: { gap: 10 },
  question: { gap: space.xs, marginBottom: space.sm },
});
