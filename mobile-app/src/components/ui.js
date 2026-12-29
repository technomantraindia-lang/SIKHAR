import { useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, RefreshControl,
  ScrollView, StyleSheet, Text, TextInput, View
} from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDriver } from '../context/DriverContext';
import { colors, radius, space, type } from '../theme';
import { formatShortDate } from '../utils/driverPortalUtils';

const TONES = {
  blue: [colors.blueTint, colors.blue],
  green: [colors.greenTint, colors.green],
  amber: [colors.amberTint, colors.amber],
  red: [colors.redTint, colors.red],
  gray: ['#edf1f6', colors.inkSoft]
};

export const Icon = ({ name, size = 18, color = colors.inkSoft }) => <Feather name={name} size={size} color={color} />;

/**
 * Scrolling page. Pulling down refreshes the driver data; `onRefresh` can load more on top of that.
 * `hero` is shown on navy, joined to the page header.
 */
export function Screen({ children, hero, onRefresh }) {
  const { refresh, refreshing, error } = useDriver();
  return (
    <KeyboardAvoidingView style={s.flex} behavior="padding" keyboardVerticalOffset={90}>
      <ScrollView
        style={s.screen}
        contentContainerStyle={s.screenContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { refresh(); onRefresh?.(); }} colors={[colors.blue]} tintColor={hero ? colors.faint : colors.blue} />}
      >
        {hero ? <View style={s.hero}>{hero}</View> : null}
        <View style={s.content}>
          {error ? <Notice tone="red" text={error} /> : null}
          {children}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** White panel. `right` sits beside the title: a <Pill> or a <TextButton>. */
export function Card({ title, subtitle, right, children, style }) {
  return (
    <View style={[s.card, style]}>
      {title ? (
        <View style={s.cardHead}>
          <View style={s.flex}>
            <Text style={type.heading} accessibilityRole="header">{title}</Text>
            {subtitle ? <Text style={type.small}>{subtitle}</Text> : null}
          </View>
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** Heading that sits on the page itself, above filters or a list. */
export const SectionTitle = ({ title, right }) => (
  <View style={s.section}><Text style={[type.heading, s.flex]} accessibilityRole="header">{title}</Text>{right}</View>
);

export function IconBadge({ name, tone = 'blue' }) {
  const [bg, fg] = TONES[tone];
  return <View style={[s.badge, { backgroundColor: bg }]}><Icon name={name} color={fg} /></View>;
}

export function Pill({ text, tone = 'gray' }) {
  const [bg, fg] = TONES[tone];
  return <View style={[s.pill, { backgroundColor: bg }]}><Text style={[s.pillText, { color: fg }]}>{text}</Text></View>;
}

/** Vehicle registration drawn like the car's own yellow commercial number plate. */
export const Plate = ({ number, large }) => (
  <View style={[s.plate, large && s.plateLarge]} accessible accessibilityLabel={number}>
    <Text style={[s.plateText, large && { fontSize: 24 }]} numberOfLines={1}>{number}</Text>
  </View>
);

/** Small text-only action, such as "See all" beside a card title. */
export const TextButton = ({ title, onPress, color = colors.blue }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} hitSlop={12} style={({ pressed }) => pressed && { opacity: 0.6 }}>
    <Text style={[s.textButton, { color }]}>{title}</Text>
  </Pressable>
);

/** Round icon with a label below. Place several in <ActionRow>. */
export const Action = ({ icon, label, tone = 'blue', onPress }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [s.action, pressed && { opacity: 0.6 }]}>
    <View style={[s.actionIcon, { backgroundColor: TONES[tone][0] }]}><Icon name={icon} size={21} color={TONES[tone][1]} /></View>
    <Text style={s.actionLabel} numberOfLines={2}>{label}</Text>
  </Pressable>
);
export const ActionRow = ({ children }) => <View style={[s.card, s.actions]}>{children}</View>;

/** variant: 'primary' | 'outline' | 'danger' */
export function Button({ title, onPress, icon, variant = 'primary', loading, disabled, style }) {
  const outline = variant === 'outline';
  const color = outline ? colors.ink : '#fff';
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: Boolean(off), busy: Boolean(loading) }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        s.button, outline && s.buttonOutline, variant === 'danger' && { backgroundColor: colors.red },
        (pressed || off) && { opacity: 0.6 }, style
      ]}
    >
      {loading ? <ActivityIndicator color={color} /> : icon ? <Icon name={icon} color={outline ? colors.blue : color} /> : null}
      <Text style={[s.buttonText, { color }]}>{title}</Text>
    </Pressable>
  );
}

/** One figure inside <StatGrid>, which lays them out two per row in a single panel. */
export function StatCard({ label, value, hint, valueColor = colors.ink, onPress }) {
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [s.stat, pressed && { backgroundColor: colors.bg }]}
    >
      <Text style={type.small}>{label}</Text>
      <Text style={[s.statValue, { color: valueColor }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {hint ? <Text style={type.small} numberOfLines={2}>{hint}</Text> : null}
    </Pressable>
  );
}
export const StatGrid = ({ children }) => <View style={s.grid}>{children}</View>;

/** Money line: optional icon, title and details on the left, amount and a note on the right. */
export function MoneyRow({ icon, tone, title, subtitle, amount, amountColor = colors.ink, note, noteColor = colors.muted, onPress, last }) {
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [s.item, last && s.last, pressed && { opacity: 0.6 }]}
    >
      {icon ? <IconBadge name={icon} tone={tone} /> : null}
      <View style={s.flex}>
        <Text style={type.strong}>{title}</Text>
        {subtitle ? <Text style={type.small}>{subtitle}</Text> : null}
      </View>
      <View style={s.itemRight}>
        <Text style={[type.amount, { color: amountColor }]}>{amount}</Text>
        {note ? <Text style={[type.small, { color: noteColor }]}>{note}</Text> : null}
      </View>
    </Pressable>
  );
}

/** Label on the left, value on the right. `value` can be text or an element. */
export function Row({ label, value, valueColor, last }) {
  const isText = typeof value === 'string' || typeof value === 'number';
  return (
    <View style={[s.row, last && s.last]}>
      <Text style={s.rowLabel}>{label}</Text>
      {isText || value == null
        ? <Text style={[s.rowValue, valueColor && { color: valueColor }]} selectable>{value === '' || value == null ? '—' : value}</Text>
        : value}
    </View>
  );
}

/** Tappable list line: icon, title, subtitle and something on the right (a chevron by default). */
export function ListItem({ icon, tone, title, subtitle, right, onPress, last }) {
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [s.item, last && s.last, pressed && { opacity: 0.6 }]}
    >
      {icon ? <IconBadge name={icon} tone={tone} /> : null}
      <View style={s.flex}>
        <Text style={type.strong}>{title}</Text>
        {subtitle ? <Text style={type.small}>{subtitle}</Text> : null}
      </View>
      {right || (onPress ? <Icon name="chevron-right" color={colors.faint} /> : null)}
    </Pressable>
  );
}

export function Notice({ text, tone = 'blue' }) {
  const [bg, fg] = TONES[tone];
  return (
    <View accessibilityLiveRegion="polite" style={[s.notice, { backgroundColor: bg }]}>
      <Icon name={tone === 'green' ? 'check-circle' : 'info'} color={fg} />
      <Text style={[s.noticeText, { color: fg }]}>{text}</Text>
    </View>
  );
}

export const Empty = ({ text, icon = 'inbox' }) => (
  <View style={s.empty}><Icon name={icon} size={26} color={colors.faint} /><Text style={s.emptyText}>{text}</Text></View>
);

export const Loading = () => <ActivityIndicator style={{ margin: space.xl }} size="large" color={colors.blue} />;

/** Text input with a label. `secure` adds a show/hide button. Other props go to TextInput. */
export function Field({ label, hint, secure, style, ...input }) {
  const [hidden, setHidden] = useState(true);
  const [focused, setFocused] = useState(false);
  return (
    <View style={s.field}>
      <Text style={s.label}>{label}</Text>
      <View style={s.inputWrap}>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.faint}
          secureTextEntry={Boolean(secure && hidden)}
          style={[s.input, input.multiline && s.inputMulti, secure && { paddingRight: 48 }, focused && s.inputFocused, style]}
          {...input}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        {secure ? (
          <Pressable accessibilityRole="button" accessibilityLabel={hidden ? 'Show password' : 'Hide password'} onPress={() => setHidden(!hidden)} hitSlop={8} style={s.eye}>
            <Icon name={hidden ? 'eye' : 'eye-off'} />
          </Pressable>
        ) : null}
      </View>
      {hint ? <Text style={type.small}>{hint}</Text> : null}
    </View>
  );
}

/** Row of choices. options: [{ value, label }]. Used for filters and short pick lists. */
export function Chips({ label, options, value, onChange }) {
  return (
    <View style={label ? s.field : null}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <View style={s.chips}>
        {options.map(option => {
          const active = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => onChange(option.value)}
              style={[s.chip, active && s.chipActive]}
            >
              <Text style={[s.chipText, active && { color: '#fff' }]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const toIso = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Date input. `value`, `min` and the result are YYYY-MM-DD. */
export function DateField({ label, value, onChange, min }) {
  const [open, setOpen] = useState(false);
  // The browser preview has no native date picker.
  if (Platform.OS === 'web') return <Field label={label} value={value} onChangeText={onChange} placeholder="YYYY-MM-DD" />;
  return (
    <View style={s.field}>
      <Text style={s.label}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label} ${value}`} onPress={() => setOpen(!open)} style={[s.input, s.date]}>
        <Text style={{ fontSize: 16, color: colors.ink }}>{formatShortDate(value)}</Text>
        <Icon name="calendar" />
      </Pressable>
      {open ? (
        <DateTimePicker
          mode="date"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          value={new Date(`${value}T00:00:00`)}
          minimumDate={min ? new Date(`${min}T00:00:00`) : undefined}
          onChange={(event, date) => {
            setOpen(false);
            if (event.type !== 'dismissed' && date) onChange(toIso(date));
          }}
        />
      ) : null}
    </View>
  );
}

/** Panel that slides up from the bottom. */
export function Sheet({ visible, title, onClose, children }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.sheetBack}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[s.sheet, { paddingBottom: insets.bottom + space.lg }]}>
          <View style={s.grab} />
          <View style={s.sheetHead}>
            <Text style={[type.heading, s.flex]}>{title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={12}><Icon name="x" size={22} /></Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** Asks before an action. Resolves to true or false. */
export function confirmAction(title, message, { ok = 'OK', cancel = 'Cancel' } = {}) {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise(resolve => {
    Alert.alert(title, message, [
      { text: cancel, style: 'cancel', onPress: () => resolve(false) },
      { text: ok, onPress: () => resolve(true) }
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

export const callPhone = phone => Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`)
  .catch(() => Alert.alert('Call', phone));

const s = StyleSheet.create({
  flex: { flex: 1 },
  last: { borderBottomWidth: 0 },
  screen: { flex: 1, backgroundColor: colors.bg },
  screenContent: { paddingBottom: space.xl * 2 },
  hero: { backgroundColor: colors.navy, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.xl },
  content: { padding: space.lg, gap: space.md },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.md },
  section: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.md, paddingHorizontal: space.xs },
  badge: { width: 38, height: 38, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, alignSelf: 'flex-start' },
  pillText: { fontSize: 12, fontWeight: '600' },
  plate: { alignSelf: 'flex-start', backgroundColor: colors.plate, borderRadius: 6, borderWidth: 1.5, borderColor: colors.ink, paddingHorizontal: 10, paddingVertical: 3 },
  plateLarge: { borderRadius: radius.sm, borderWidth: 2, paddingHorizontal: space.lg, paddingVertical: 6 },
  plateText: { fontSize: 15, fontWeight: '700', letterSpacing: 1.2, color: colors.ink },
  textButton: { fontSize: 14, fontWeight: '600' },
  actions: { flexDirection: 'row', paddingHorizontal: space.sm },
  action: { flex: 1, alignItems: 'center', gap: space.sm },
  actionIcon: { width: 48, height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.inkSoft, textAlign: 'center' },
  button: { minHeight: 50, borderRadius: radius.md, backgroundColor: colors.blue, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.lg },
  buttonOutline: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  buttonText: { fontSize: 15, fontWeight: '600' },
  // The 1px gaps show the grid's own colour as dividing lines.
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 1, backgroundColor: colors.line, borderRadius: radius.lg, overflow: 'hidden' },
  stat: { flexGrow: 1, flexBasis: '45%', padding: space.lg, backgroundColor: colors.card },
  statValue: { fontSize: 21, fontWeight: '700', marginVertical: 2, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.lg, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.line },
  rowLabel: { fontSize: 14, color: colors.muted, flexShrink: 0, maxWidth: '50%' },
  rowValue: { fontSize: 14, fontWeight: '600', color: colors.ink, flex: 1, textAlign: 'right' },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, minHeight: 60, borderBottomWidth: 1, borderBottomColor: colors.line },
  itemRight: { alignItems: 'flex-end', maxWidth: '45%' },
  notice: { flexDirection: 'row', gap: space.sm, alignItems: 'center', padding: space.md, borderRadius: radius.md },
  noticeText: { flex: 1, fontSize: 14, fontWeight: '500', lineHeight: 20 },
  empty: { alignItems: 'center', gap: space.sm, padding: space.xl },
  emptyText: { color: colors.muted, fontSize: 14, textAlign: 'center' },
  field: { marginBottom: space.md, gap: 6 },
  label: { fontSize: 14, fontWeight: '600', color: colors.inkSoft },
  inputWrap: { justifyContent: 'center' },
  input: { minHeight: 50, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 14, fontSize: 16, color: colors.ink, backgroundColor: '#fff' },
  inputFocused: { borderColor: colors.blue },
  inputMulti: { minHeight: 96, paddingTop: space.md, textAlignVertical: 'top' },
  date: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eye: { position: 'absolute', right: space.md, padding: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.inkSoft },
  sheetBack: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(8,22,43,0.55)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: space.lg, paddingTop: space.sm, maxHeight: '90%' },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: space.md },
  sheetHead: { flexDirection: 'row', alignItems: 'center', marginBottom: space.md }
});
