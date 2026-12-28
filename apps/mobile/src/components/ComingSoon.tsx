import { AppText } from './AppText';
import { EmptyState } from './States';

/** Stands in for a screen that a later step builds. */
export function ComingSoon({ title }: { title: string }) {
  return (
    <>
      <AppText variant="title">{title}</AppText>
      <EmptyState icon="clock" message="We’re still building this part." />
    </>
  );
}
