import { api } from './api';

export const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function enableWicketAlerts(token: string): Promise<string> {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked. Allow them in your browser settings.');
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) throw new Error('Alerts need the installed build (npm run build), not the dev server.');
  const { publicKey } = await api<{ publicKey: string }>('/push/key');
  const sub = (await registration.pushManager.getSubscription())
    ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey }));
  await api('/push/subscribe', { token, body: sub.toJSON() });
  return 'Wicket alerts are on.';
}
