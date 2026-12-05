// Tests de l'API : un vrai serveur sur un dossier de données temporaire, sans accès réseau externe.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
let proc: ChildProcess;
let dir: string;
let cookie = '';

async function req(method: string, p: string, body?: unknown) {
  const r = await fetch(BASE + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const t = await r.text();
  let j: unknown = t;
  try { j = JSON.parse(t); } catch { /* texte */ }
  return { status: r.status, body: j as Record<string, unknown> & unknown[] };
}

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'move-test-'));
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts'], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dir, MOVE_NO_SCHEDULER: '1', MOVE_PASSWORD: 'secret', UH_TOKEN: '', HA_URL: '', HA_TOKEN: '', ANTHROPIC_API_KEY: '' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + '/healthz')).ok) return; } catch { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('le serveur ne démarre pas');
});
after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('l’API exige la connexion', async () => {
  assert.equal((await req('GET', '/api/status')).status, 401);
  assert.equal((await req('POST', '/api/login', { password: 'non' })).status, 401);
  assert.equal((await req('POST', '/api/login', { password: 'secret' })).status, 200);
  assert.equal((await req('GET', '/api/status')).status, 200);
});

test('réglages : les secrets ne sont jamais renvoyés en clair', async () => {
  const r = await req('PUT', '/api/settings', { anthropic_key: 'sk-ant-abcdef123456', height_cm: 180 });
  assert.equal(r.status, 200);
  assert.equal(r.body.anthropic_key, '••••3456');
  assert.equal(r.body.height_cm, 180);
  // le formulaire renvoie la valeur masquée : la vraie clé est conservée
  await req('PUT', '/api/settings', { anthropic_key: '••••3456' });
  const ctx = await req('GET', '/api/settings');
  assert.equal(ctx.body.anthropic_key, '••••3456');
  assert.equal((ctx.body.configured as Record<string, boolean>).claude, true);
  assert.equal((await req('PUT', '/api/settings', { ha_person: 'pas une entité' })).status, 400);
});

test('poids : saisie, remplacement le même jour, rappel', async () => {
  const st0 = await req('GET', '/api/status');
  assert.equal((st0.body.weight as { due: boolean }).due, true);
  const today = st0.body.today as string;
  assert.equal((await req('POST', '/api/weights', { date: today, kg: 81.2 })).status, 200);
  assert.equal((await req('POST', '/api/weights', { date: today, kg: 80.9, note: 'matin' })).status, 200);
  const list = await req('GET', '/api/weights');
  assert.equal(list.body.length, 1);
  assert.equal((list.body[0] as { kg: number }).kg, 80.9);
  assert.equal(((await req('GET', '/api/status')).body.weight as { due: boolean }).due, false);
  assert.equal((await req('POST', '/api/weights', { date: '2999-01-01', kg: 80 })).status, 400);
  assert.equal((await req('POST', '/api/weights', { date: today, kg: 5 })).status, 400);
  const days = await req('GET', `/api/days?from=${today}&to=${today}`);
  assert.equal((days.body[0] as { weight: number }).weight, 80.9);
});

test('contexte envoyé à Claude', async () => {
  const r = await req('GET', '/api/ai/context?days=7');
  assert.equal(r.status, 200);
  assert.match(String(r.body), /Taille : 180 cm/);
  assert.match(String(r.body), /IMC 25/);
  assert.match(String(r.body), /date,pas,mouvement/);
});

test('synchro sans configuration : erreur lisible, pas de 401', async () => {
  const r = await req('POST', '/api/sync/ultrahuman', {});
  assert.equal(r.status, 400);
  assert.match(String(r.body.error), /Token Ultrahuman/);
});
