import { getStore } from '@netlify/blobs';
import webpush from 'web-push';

function configureVapid() {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (pub && priv) {
    webpush.setVapidDetails('mailto:admin@one-focus.app', pub, priv);
    return true;
  }
  return false;
}

export default async (req) => {
  const store = getStore('one-focus-state');
  const url = new URL(req.url);

  if (req.method === 'GET') {
    const action = url.searchParams.get('action');
    if (action === 'vapid') {
      return Response.json({ publicKey: process.env.VAPID_PUBLIC_KEY || null });
    }
    const saved = await store.get('user-data', { type: 'json' });
    return Response.json({ data: saved || null });
  }

  if (req.method === 'POST') {
    const body = await req.json();

    if (body.action === 'save') {
      const existing = (await store.get('user-data', { type: 'json' })) || {};
      const merged = {
        ...existing,
        ...body.state,
        subscription: body.subscription !== undefined ? body.subscription : existing.subscription,
        updatedAt: Date.now()
      };
      await store.setJSON('user-data', merged);
      return Response.json({ ok: true });
    }

    if (body.action === 'test-push') {
      const saved = await store.get('user-data', { type: 'json' });
      const sub = body.subscription || saved?.subscription;
      if (!sub) {
        return Response.json({ ok: false, error: 'No push subscription registered yet.' }, { status: 400 });
      }
      if (!configureVapid()) {
        return Response.json({ ok: false, error: 'Missing VAPID keys in Netlify Environment Variables.' }, { status: 500 });
      }
      await webpush.sendNotification(
        sub,
        JSON.stringify({
          title: 'one. — Signal verified',
          body: body.taskTitle ? `Next up (${body.minutes}m): ${body.taskTitle}` : 'Lock-screen push delivery is live.',
          tag: 'one-nudge'
        })
      );
      return Response.json({ ok: true });
    }
  }

  return new Response('Method not allowed', { status: 405 });
};

export const config = {
  path: '/api/sync'
};
