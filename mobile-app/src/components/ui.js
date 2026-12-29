import { useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, RefreshControl,
  ScrollView, StyleSheet, Text, TextInput, View
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDriver } from '../context/DriverContext';
import { centred, colors, font, onNavyTones, radius, space, type } from '../theme';
import { formatShortDate } from '../utils/driverPortalUtils';

const TONES = {
  blue: [colors.blueTint, colors.blue],
  green: [colors.greenTint, colors.green],
  amber: [colors.amberTint, colors.amber],
  red: [colors.redTint, colors.red],
  gray: [colors.bg, colors.inkSoft]
};

export const Icon = ({ name, size = 20, color = colors.inkSoft }) => <Ionicons name={name} size={size} color={color} />;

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

/** Leading icon of a list line. */
const LeadIcon = ({ name, tone = 'gray' }) => (
  <View style={s.lead}><Icon name={name} size={22} color={tone === 'gray' ? colors.ink : TONES[tone][1]} /></View>
);

/** Status: a coloured dot and a word. Set `onNavy` inside a hero. */
export function Pill({ text, tone = 'gray', onNavy }) {
  const color = onNavy ? onNavyTones[tone] : TONES[tone][1];
  return (
    <View style={s.pill}>
      <View style={[s.dot, { backgroundColor: color }]} /><Text style={[s.pillText, { color: onNavy ? colors.onNavy : color }]}>{text}</Text>
    </View>
  );
}

/** Vehicle registration drawn like the car's own yellow commercial number plate. */
export const Plate = ({ number, large }) => (
  <View style={[s.plate, large && s.plateLarge]} accessible accessibilityLabel={number}>
    <Text style={[s.plateText, large && s.plateTextLarge]} numberOfLines={1}>{number}</Text>
  </View>
);

/** Small text-only action, such as "See all" beside a card title. */
export const TextButton = ({ title, onPress, color = colors.blue }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} hitSlop={12} style={({ pressed }) => pressed && { opacity: 0.6 }}>
    <Text style={[s.textButton, { color }]}>{title}</Text>
  </Pressable>
);

/** Big menu button: icon, page name and one line of information. <Menu> lays them out two per row. */
export const MenuTile = ({ icon, label, info, tone = 'gray', onPress }) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={[label, info].filter(Boolean).join(', ')}
    onPress={onPress}
    style={({ pressed }) => [s.tile, pressed && { backgroundColor: colors.blueTint }]}
  >
    <Icon name={icon} size={28} color={colors.blue} />
    <View>
      <Text style={type.heading}>{label}</Text>
      <Text style={[type.small, tone !== 'gray' && { color: TONES[tone][1] }]} numberOfLines={2}>{info}</Text>
    </View>
  </Pressable>
);
export const Menu = ({ children }) => <View style={s.menu}>{children}</View>;

/** variant: 'primary' | 'outline' | 'danger' | 'light' (white, for navy backgrounds). `small` fits beside text. */
export function Button({ title, onPress, icon, variant = 'primary', small, loading, disabled, style }) {
  const outline = variant === 'outline';
  const color = outline ? colors.ink : variant === 'light' ? colors.navy : '#fff';
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: Boolean(off), busy: Boolean(loading) }}
      disabled={off}
      onPress={onPress}
      hitSlop={small ? 6 : undefined}
      style={({ pressed }) => [
        s.button, small && s.buttonSmall, outline && s.buttonOutline,
        variant === 'danger' && { backgroundColor: colors.red }, variant === 'light' && { backgroundColor: '#fff' },
        pressed && { opacity: 0.8 }, off && { opacity: 0.5 }, style
      ]}
    >
      {loading ? <ActivityIndicator color={color} /> : icon ? <Icon name={icon} color={outline ? colors.blue : color} /> : null}
      <Text style={[s.buttonText, small && s.buttonTextSmall, { color }]}>{title}</Text>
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

/** Money line: optional icon, title and details on the left, amount and a note on the right.
 * `right` replaces the chevron shown on tappable lines. */
export function MoneyRow({ icon, tone, title, subtitle, amount, amountColor = colors.ink, note, noteColor = colors.muted, right, onPress, last }) {
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [s.item, last && s.last, pressed && { opacity: 0.6 }]}
    >
      {icon ? <LeadIcon name={icon} tone={tone} /> : null}
      <View style={s.flex}>
        <Text style={type.strong}>{title}</Text>
        {subtitle ? <Text style={type.small}>{subtitle}</Text> : null}
      </View>
      <View style={s.itemRight}>
        <Text style={[type.amount, { color: amountColor }]}>{amount}</Text>
        {note ? <Text style={[type.small, { color: noteColor }]}>{note}</Text> : null}
      </View>
      {right || (onPress ? <Icon name="chevron-forward" size={18} color={colors.faint} /> : null)}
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
      {icon ? <LeadIcon name={icon} tone={tone} /> : null}
      <View style={s.flex}>
        <Text style={type.strong}>{title}</Text>
        {subtitle ? <Text style={type.small}>{subtitle}</Text> : null}
      </View>
      {right || (onPress ? <Icon name="chevron-forward" size={18} color={colors.faint} /> : null)}
    </Pressable>
  );
}

export function Notice({ text, tone = 'blue' }) {
  const [bg, fg] = TONES[tone];
  return (
    <View accessibilityLiveRegion="polite" style={[s.notice, { backgroundColor: bg }]}>
      <Icon name={tone === 'green' ? 'checkmark-circle' : tone === 'blue' ? 'information-circle' : 'alert-circle'} color={fg} />
      <Text style={[s.noticeText, { color: fg }]}>{text}</Text>
    </View>
  );
}

export const Empty = ({ text, icon = 'file-tray-outline' }) => (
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
            <Icon name={hidden ? 'eye-outline' : 'eye-off-outline'} />
          </Pressable>
        ) : null}
      </View>
      {hint ? <Text style={type.small}>{hint}</Text> : null}
    </View>
  );
}

/** Underlined tabs that filter a list. options: [{ value, label }]. */
export function FilterTabs({ options, value, onChange }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabs} contentContainerStyle={s.tabsContent}>
      {options.map(option => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(option.value)}
            style={[s.tab, active && s.tabActive]}
          >
            <Text style={[s.tabText, active && s.tabTextActive]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Pick one of a few choices in a form. options: [{ value, label }]. */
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
        <Text style={type.strong}>{formatShortDate(value)}</Text>
        <Icon name="calendar-outline" />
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
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={12}><Icon name="close" size={24} /></Pressable>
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
  hero: { backgroundColor: colors.navy, paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: 20 },
  content: { padding: space.lg, gap: space.lg },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, borderWidth: 1, borderColor: colors.line },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.sm },
  section: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm },
  lead: { width: 28, alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pillText: { ...centred, fontFamily: font.medium, fontSize: 14, lineHeight: 20 },
  plate: { alignSelf: 'flex-start', backgroundColor: colors.plate, borderRadius: radius.sm, borderWidth: 1.5, borderColor: colors.ink, paddingHorizontal: 10, paddingVertical: 2 },
  plateLarge: { borderWidth: 2, paddingHorizontal: space.lg, paddingVertical: space.xs },
  plateText: { ...centred, fontFamily: font.bold, fontSize: 17, lineHeight: 24, letterSpacing: 1.2, color: colors.ink },
  plateTextLarge: { fontSize: 26, lineHeight: 34 },
  textButton: { fontFamily: font.semibold, fontSize: 15, lineHeight: 22 },
  menu: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  tile: { flexGrow: 1, flexBasis: '45%', minHeight: 124, gap: space.md, padding: space.lg, backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line },
  button: { minHeight: 48, borderRadius: radius.md, backgroundColor: colors.blue, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.lg },
  buttonSmall: { minHeight: 40, paddingHorizontal: 14 },
  buttonOutline: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  buttonText: { ...centred, fontFamily: font.semibold, fontSize: 16, lineHeight: 22 },
  buttonTextSmall: { fontSize: 15, lineHeight: 22 },
  // The 1px gaps show the grid's own colour as dividing lines.
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 1, backgroundColor: colors.line, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
  stat: { flexGrow: 1, flexBasis: '45%', paddingHorizontal: space.lg, paddingVertical: space.md, backgroundColor: colors.card },
  statValue: { fontFamily: font.semibold, fontSize: 19, lineHeight: 27, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.lg, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.line },
  rowLabel: { ...type.small, flexShrink: 0, maxWidth: '50%' },
  rowValue: { fontFamily: font.medium, fontSize: 15, lineHeight: 21, color: colors.ink, flex: 1, textAlign: 'right' },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, minHeight: 60, borderBottomWidth: 1, borderBottomColor: colors.line },
  itemRight: { alignItems: 'flex-end', maxWidth: '45%' },
  notice: { flexDirection: 'row', gap: 10, alignItems: 'center', padding: space.md, borderRadius: radius.md },
  noticeText: { ...centred, flex: 1, fontFamily: font.medium, fontSize: 15, lineHeight: 21 },
  empty: { alignItems: 'center', gap: space.sm, padding: space.xl },
  emptyText: { ...type.small, fontSize: 15, textAlign: 'center' },
  field: { marginBottom: space.lg, gap: 6 },
  label: { fontFamily: font.medium, fontSize: 15, lineHeight: 21, color: colors.ink },
  inputWrap: { justifyContent: 'center' },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 14, fontFamily: font.regular, fontSize: 16, color: colors.ink, backgroundColor: '#fff' },
  inputFocused: { borderColor: colors.blue, borderWidth: 2, paddingHorizontal: 13 },
  inputMulti: { minHeight: 96, paddingTop: space.md, textAlignVertical: 'top' },
  date: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eye: { position: 'absolute', right: space.md, padding: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { ...centred, fontFamily: font.medium, fontSize: 15, lineHeight: 21, color: colors.inkSoft },
  tabs: { flexGrow: 0, borderBottomWidth: 1, borderBottomColor: colors.border },
  tabsContent: { gap: space.xl },
  tab: { minHeight: 44, justifyContent: 'center', borderBottomWidth: 3, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: colors.blue },
  tabText: { fontFamily: font.medium, fontSize: 15, lineHeight: 22, color: colors.muted },
  tabTextActive: { fontFamily: font.semibold, color: colors.ink },
  sheetBack: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(6,18,39,0.6)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: space.sm, maxHeight: '90%' },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: space.md },
  sheetHead: { flexDirection: 'row', alignItems: 'center', marginBottom: space.md }
});
