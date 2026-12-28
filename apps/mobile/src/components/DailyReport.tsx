import { firstName, formatNaira, speakNaira, type DailyReport as Report } from '@chakam/shared';
import type { Ref } from 'react';
import { StyleSheet, View } from 'react-native';

import { color, font, radius, space } from '@/theme';

import { Amount } from './Amount';
import { AppText } from './AppText';
import { Avatar, colorFor } from './Avatar';
import { Card } from './Card';
import { Logo } from './Logo';
import type { PosterView } from './Poster';

type Tone = 'landed' | 'warn' | 'text';

/** The same numbers on the screen and in the picture, so the two can never disagree. */
export function DailyReport({ report }: { report: Report }) {
  const parts: { label: string; kobo: number; tone: Tone }[] = [
    { label: 'Matched to a sale', kobo: report.matchedKobo, tone: 'landed' },
    { label: 'Part paid', kobo: report.partPaidKobo, tone: 'warn' },
    { label: 'Not matched yet', kobo: report.notMatchedKobo, tone: 'text' },
  ];
  const confirmed = report.people.reduce((total, person) => total + person.totalKobo, 0);

  return (
    <View style={styles.report}>
      <View style={styles.total}>
        <Amount kobo={report.totalKobo} />
        <AppText tone="muted">
          from {report.count} {report.count === 1 ? 'payment' : 'payments'}
        </AppText>
      </View>

      <View
        style={styles.bar}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {parts
          .filter(({ kobo }) => kobo > 0)
          .map(({ label, kobo, tone }) => (
            <View
              key={label}
              style={[styles.part, { flexGrow: kobo, backgroundColor: color[tone] }]}
            />
          ))}
      </View>

      <Card>
        {parts.map(({ label, kobo, tone }) => (
          <View
            key={label}
            style={styles.row}
            accessible
            accessibilityLabel={`${label}: ${speakNaira(kobo)}`}
          >
            <View style={[styles.dot, { backgroundColor: color[tone] }]} />
            <AppText style={styles.flex}>{label}</AppText>
            <AppText style={styles.bold}>{formatNaira(kobo)}</AppText>
          </View>
        ))}
      </Card>

      {report.people.length > 0 && (
        <View style={styles.section}>
          <AppText variant="heading">Who confirmed payments</AppText>
          <Card>
            {report.people.map(({ id, name, totalKobo }) => (
              <View
                key={id}
                style={styles.row}
                accessible
                accessibilityLabel={`${name}: ${speakNaira(totalKobo)}`}
              >
                <Avatar name={name} />
                <View style={styles.person}>
                  <View style={styles.names}>
                    <AppText variant="label" style={styles.flex}>
                      {firstName(name)}
                    </AppText>
                    <AppText style={styles.bold}>{formatNaira(totalKobo)}</AppText>
                  </View>
                  <View style={styles.track}>
                    <View
                      style={[
                        styles.share,
                        {
                          width: `${(totalKobo / confirmed) * 100}%`,
                          backgroundColor: colorFor(name),
                        },
                      ]}
                    />
                  </View>
                </View>
              </View>
            ))}
          </Card>
        </View>
      )}
      {report.notMatchedKobo > 0 && (
        <AppText tone="muted" style={styles.note}>
          {formatNaira(report.notMatchedKobo)} has not been matched to anyone.
        </AppText>
      )}
    </View>
  );
}

type PictureProps = { ref: Ref<PosterView>; report: Report; shop: string; date: string };

/** What "Share report" sends. It has the shop and the full date, because it may be read later. */
export function ReportPicture({ ref, report, shop, date }: PictureProps) {
  return (
    <View ref={ref} collapsable={false} style={styles.picture}>
      <Logo height={26} />
      <View>
        <AppText variant="heading">{shop}</AppText>
        <AppText tone="muted">{date}</AppText>
      </View>
      <DailyReport report={report} />
      <View style={styles.test}>
        <AppText tone="ground" style={styles.testText}>
          Test money. No real payment was made.
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  report: { gap: space.xl },
  total: { gap: space.xs },
  bar: { flexDirection: 'row', gap: 4, height: 18 },
  // Wide enough to see, however small its share is.
  part: { flexBasis: 0, minWidth: 10, borderRadius: 9 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 11 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  flex: { flex: 1 },
  bold: { fontFamily: font.bold },
  section: { gap: space.md },
  person: { flex: 1, gap: space.sm },
  names: { flexDirection: 'row', gap: space.sm },
  track: { height: 8, borderRadius: 4, backgroundColor: color.raised },
  share: { height: 8, minWidth: 8, borderRadius: 4 },
  note: { textAlign: 'center' },
  picture: { gap: space.xl, padding: space.xxl, backgroundColor: color.ground },
  test: { padding: space.md, borderRadius: radius.input, backgroundColor: color.yellow },
  testText: { fontFamily: font.semibold, textAlign: 'center' },
});
