import { getStore } from '@netlify/blobs';
import webpush from 'web-push';

function pickTopTask(tasks) {
  const open = (tasks || []).filter((t) => !t.done);
  if (!open.length) return null;
  const now = Date.now();
  return open
    .map((t) => {
      let score = 10;
      if (t.deadlineTs) {
        const hrsLeft = (t.deadlineTs - now) / 3600000;
        if (hrsLeft <= 0) score += 120;
        else if (hrsLeft <= 24) score += 85;
        else if (hrsLeft <= 48) score += 55;
        else score += Math.max(10, 40 - hrsLeft / 12);
      }
      if (t.minutes <= 10) score += 18;
      if (t.effort === 'low') score += 12;
      score += Math.min(20, (now - (t.createdAt || now)) / 3600000);
      return { ...t, score };
    })
    .sort((a, b) => b.score - a.score)[0];
}

export default async () => {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return;

  const store = getStore('one-focus-state');
  const state = await store.get('user-data', { type: 'json' });
  if (!state || !state.subscription) return;

  const settings = state.settings || {
    baseHours: 1.5,
    backoffHours: 0.75,
    overwhelmLimit: 3,
    paused: false
  };

  if (settings.paused) return;

  const ignored = state.ignoredCount || 0;
  if (ignored >= settings.overwhelmLimit) return;

  const topTask = pickTopTask(state.tasks);
  if (!topTask) return;

  const now = Date.now();
  const requiredWaitMs = (settings.baseHours + ignored * settings.backoffHours) * 3600000;
  const lastSent = state.lastNotifAt || 0;

  if (now - lastSent < requiredWaitMs) return;

  webpush.setVapidDetails('mailto:admin@one-focus.app', pub, priv);

  try {
    await webpush.sendNotification(
      state.subscription,
      JSON.stringify({
        title: `one. · ${topTask.minutes}m focus`,
        body: topTask.title,
        tag: 'one-nudge'
      })
    );

    state.lastNotifAt = now;
    state.ignoredCount = ignored + 1;
    await store.setJSON('user-data', state);
  } catch (err) {
    if (err.statusCode === 410 || err.statusCode === 404) {
      delete state.subscription;
      await store.setJSON('user-data', state);
    }
  }
};
