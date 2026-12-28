import { StyleSheet, View } from 'react-native';

import { color, space } from '@/theme';

import { AppText } from './AppText';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';

type Props = {
  message: string;
  action?: string;
  onAction?: () => void | Promise<unknown>;
};

function State({ icon, message, action, onAction }: Props & { icon: IconName }) {
  return (
    <View style={styles.state}>
      <View style={styles.circle}>
        <Icon name={icon} size={30} />
      </View>
      <AppText style={styles.message}>{message}</AppText>
      {action && onAction && (
        <View style={styles.button}>
          <Button title={action} variant="grey" onPress={onAction} />
        </View>
      )}
    </View>
  );
}

/** It worked, but there is nothing to show yet. */
export function EmptyState({ icon = 'list', ...props }: Props & { icon?: IconName }) {
  return <State icon={icon} {...props} />;
}

/** It did not work. Say what happened, and let them try again. */
export function ErrorState({ action = 'Try again', ...props }: Props) {
  return <State icon="alert" action={action} {...props} />;
}

const styles = StyleSheet.create({
  state: { alignItems: 'center', gap: space.lg, paddingVertical: space.xxl },
  circle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.raised,
  },
  message: { textAlign: 'center' },
  button: { alignSelf: 'stretch' },
});
