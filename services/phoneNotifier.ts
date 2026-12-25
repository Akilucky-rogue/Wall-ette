/**
 * Posts the phone notifications planned in services/phoneNotifications.ts,
 * through @capacitor/local-notifications, on Android and iPhone; on the web
 * every call does nothing.
 *
 * Reminders use inexact alarms (`isExactNotification: false`): a bill
 * reminder a few minutes late is fine, and Wall-ette doesn't ask for the
 * "Alarms & reminders" permission (the app's manifest removes it). On Android
 * they go on two channels, both hidden on a locked screen: "Bills and
 * budgets", and "Your plan" for what the store will charge, so either can be
 * turned off without the other.
 */
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { AppScreen } from '../types';
import type { ScreenSection } from '../utils/screenSection';
import type { PlanDates } from './notifications';
import { planReminders, type PhoneNote } from './phoneNotifications';
import { log } from '../utils/log';

// visibility 0, private: the lock screen shows that there is one, not what it says.
const CHANNELS = {
  wallet: { id: 'bills-budgets', name: 'Bills and budgets', description: 'Bills due soon, budgets running out and your daily limit', importance: 3, visibility: 0 },
  plan: { id: 'your-plan', name: 'Your plan', description: 'Before the first charge, and before a yearly plan renews', importance: 3, visibility: 0 },
} as const;
type ChannelName = keyof typeof CHANNELS;
/** Drawable in android/app/src/main/res/drawable: a white wallet. */
const SMALL_ICON = 'ic_stat_wallette';
const ICON_COLOR = '#7D937A';

const native = (): boolean => Capacitor.isNativePlatform();

export type PhonePermission = 'granted' | 'denied' | 'prompt' | 'unavailable';

/** Whether the phone lets Wall-ette post notifications. */
export async function phonePermission(): Promise<PhonePermission> {
  if (!native()) return 'unavailable';
  try {
    const { display } = await LocalNotifications.checkPermissions();
    return display === 'granted' ? 'granted' : display === 'denied' ? 'denied' : 'prompt';
  } catch {
    return 'unavailable';
  }
}

/** Asks an iPhone, or Android 13+, for permission (earlier versions allow it). True when allowed. */
export async function askPhonePermission(): Promise<boolean> {
  if (!native()) return false;
  try {
    if ((await LocalNotifications.checkPermissions()).display === 'granted') return true;
    return (await LocalNotifications.requestPermissions()).display === 'granted';
  } catch (e) {
    log.warn('Notification permission request failed', e);
    return false;
  }
}

const channelReady = new Set<ChannelName>();
async function ensureChannel(name: ChannelName): Promise<void> {
  // Channels are Android's; on iOS the plugin rejects the call.
  if (channelReady.has(name) || Capacitor.getPlatform() !== 'android') return;
  await LocalNotifications.createChannel({ ...CHANNELS[name] });
  channelReady.add(name);
}

/** Takes back the waiting notes of `kind`, then plans or shows `notes`. Never asks for permission. */
async function replaceNotes(kind: PhoneNote['kind'], channel: ChannelName, notes: PhoneNote[]): Promise<boolean> {
  if (!native()) return false;
  try {
    if ((await LocalNotifications.checkPermissions()).display !== 'granted') return false;
    await ensureChannel(channel);
    const { notifications: pending } = await LocalNotifications.getPending();
    const stale = pending.filter(n => n.extra?.kind === kind);
    if (stale.length) await LocalNotifications.cancel({ notifications: stale.map(n => ({ id: n.id })) });
    const list = notes.map(n => ({
      id: n.id,
      title: n.title,
      body: n.body,
      largeBody: n.body,
      schedule: n.at ? { at: n.at, allowWhileIdle: true } : undefined,
      channelId: CHANNELS[channel].id,
      smallIcon: SMALL_ICON,
      iconColor: ICON_COLOR,
      autoCancel: true,
      isExactNotification: false,
      extra: { kind: n.kind, screen: n.screen, section: n.section ?? null },
    }));
    if (list.length) await LocalNotifications.schedule({ notifications: list });
    return true;
  } catch (e) {
    log.warn('Could not post phone notifications', e);
    return false;
  }
}

/** Replaces the waiting bill reminders with `bills` and shows `alerts` now, while phone notifications are switched on. */
export const postPhoneNotes = (bills: PhoneNote[], alerts: PhoneNote[]): Promise<boolean> =>
  replaceNotes('bill', 'wallet', [...bills, ...alerts]);

/**
 * Replaces the waiting reminder about the plan's money. Whenever the phone
 * allows it, whatever the switch in Account › Alerts says: that one is about
 * bills and budgets, and this is about what the store will charge.
 */
export const postPlanReminders = (notes: PhoneNote[]): Promise<boolean> => replaceNotes('plan', 'plan', notes);

/**
 * A plan has just started: asks the phone to allow notifications if it hasn't
 * been asked, and plans the reminder. The moment it will show; null when
 * there's nothing to remind about or the phone doesn't allow it.
 */
export async function startPlanReminder(plan: PlanDates | null): Promise<Date | null> {
  const [note] = planReminders(plan, new Date());
  if (!note?.at || !(await askPhonePermission())) return null;
  return (await postPlanReminders([note])) ? note.at : null;
}

/** Takes back the waiting reminders, every one at sign-out and all but the plan's when they're switched off, and clears those already shown. */
export async function clearPhoneNotes({ keepPlan = false } = {}): Promise<void> {
  if (!native()) return;
  try {
    const notifications = (await LocalNotifications.getPending()).notifications.filter(n => !(keepPlan && n.extra?.kind === 'plan'));
    if (notifications.length) await LocalNotifications.cancel({ notifications: notifications.map(n => ({ id: n.id })) });
    await LocalNotifications.removeAllDeliveredNotifications();
  } catch (e) {
    log.warn('Could not clear phone notifications', e);
  }
}

/** Calls `open` with the screen a tapped notification points to. Returns a remover. */
export function onPhoneNoteTap(open: (screen: AppScreen, section?: ScreenSection) => void): () => void {
  if (!native()) return () => {};
  const handle = LocalNotifications.addListener('localNotificationActionPerformed', action => {
    const extra = action.notification?.extra;
    if (extra?.screen) open(extra.screen as AppScreen, (extra.section ?? undefined) as ScreenSection | undefined);
  });
  return () => { void handle.then(h => h.remove()); };
}
