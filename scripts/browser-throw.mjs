// Measures how far a card travels after release for a slow drag versus a fast flick.
import { BASE, fillNick, launch, openPage, recorder, sleep, waitFor } from './lib/harness.mjs';

const OUT = process.env.PICKSIDE_SHOTS || '/tmp/pickside-phase2-throw';
const rec = recorder(OUT);
const TRIALS = Number(process.env.TRIALS || 3);

const browser = await launch(`/tmp/pickside-throw-${Date.now()}`);
const page = await openPage(browser, 'thrower');

const project = (x, y, z) => page.evaluate((a, b, c) => window.__pickside.project(a, b, c), x, y, z);

async function throwCard(id, speed) {
  const obj = await page.evaluate((cid) => window.__pickside.getRoom().objects.find((o) => o.id === cid), id);
  const startWorld = { x: -0.1, z: 0.2 };
  const endWorld = { x: -0.1, z: 0.0 };
  const from = await project(obj.position.x, obj.position.y, obj.position.z);
  const start = await project(startWorld.x, 0.82, startWorld.z);
  const end = await project(endWorld.x, 0.82, endWorld.z);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y, { steps: 12 });
  await sleep(300);
  // Headless Chrome acknowledges each CDP mouse move only after a rendered frame (~200 ms with
  // SwiftShader), so the final segment is dispatched as DOM pointer events with real timing.
  const duration = speed === 'fast' ? 30 : 1500;
  const held = await page.evaluate(
    async (a, b, ms) => {
      const canvas = document.querySelector('canvas');
      const fire = (type, x, y) =>
        canvas.dispatchEvent(
          new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 }),
        );
      const steps = ms < 100 ? 4 : 20;
      const t0 = performance.now();
      for (let i = 1; i <= steps; i += 1) {
        const due = t0 + (ms * i) / steps;
        if (ms < 100) while (performance.now() < due) { /* spin for exact timing */ }
        else await new Promise((r) => setTimeout(r, Math.max(0, due - performance.now())));
        fire('pointermove', a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
      }
      const h = window.__pickside.held();
      const elapsed = performance.now() - t0;
      fire('pointerup', b.x, b.y);
      return { ...h, elapsed };
    },
    start,
    end,
    duration,
  );
  if (!held.id) throw new Error(`nothing held for ${speed} throw`);
  id = held.id;
  if (process.env.DEBUG) {
    await page.evaluate((cid) => {
      window.__trace = [];
      const api = window.__pickside;
      if (!window.__emitWrapped) {
        const orig = api.socket.emit.bind(api.socket);
        api.socket.emit = (ev, payload, ...rest) => {
          if (ev === 'pose' && payload?.objectId === window.__traceId) window.__trace.push({ sent: true, t: Math.round(performance.now()), z: +payload.position.z.toFixed(3), y: +payload.position.y.toFixed(3) });
          return orig(ev, payload, ...rest);
        };
        window.__emitWrapped = true;
      }
      window.__traceId = cid;
      const timer = setInterval(() => {
        const p = api.readPose(cid);
        window.__trace.push({ t: Math.round(performance.now()), z: +p.position.z.toFixed(3), y: +p.position.y.toFixed(3), vz: +p.linvel.z.toFixed(2), vy: +p.linvel.y.toFixed(2) });
      }, 40);
      setTimeout(() => clearInterval(timer), 1500);
    }, id);
  }
  await page.mouse.up();
  await sleep(250);
  const releaseInfo = await page.evaluate(() => window.__pickside.lastRelease());
  const launched = await page.evaluate((cid) => window.__pickside.readPose(cid), id);
  await sleep(2600);
  const rest = await page.evaluate((cid) => window.__pickside.readPose(cid), id);
  const server = await page.evaluate((cid) => window.__pickside.getRoom().objects.find((o) => o.id === cid), id);
  const release = held.position;
  if (process.env.DEBUG) console.log(JSON.stringify(await page.evaluate(() => window.__trace)));
  const travel = Math.hypot(rest.position.x - release.x, rest.position.z - release.z);
  return {
    speed,
    id,
    dragMs: Math.round(held.elapsed),
    releaseInfo,
    release: { x: +release.x.toFixed(3), z: +release.z.toFixed(3) },
    rest: { x: +rest.position.x.toFixed(3), z: +rest.position.z.toFixed(3) },
    launchSpeed: +Math.hypot(launched.linvel.x, launched.linvel.z).toFixed(3),
    sentLinvel: server.linvel,
    travel: +travel.toFixed(3),
  };
}

try {
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await fillNick(page, '던지기');
  await page.click('[data-testid="solo-play"]');
  await waitFor(page, () => Boolean(window.__pickside?.getRoom?.()?.code), 20000, 'solo room');
  await sleep(1000);
  await page.evaluate(() => window.__pickside.socket.emit('select_pack', { packId: 'mild', selected: true }));
  await waitFor(page, () => (window.__pickside.getRoom()?.selectedPacks || []).includes('mild'), 8000, 'pack selected');
  await page.click('[data-testid="start-btn"]');
  await waitFor(page, () => window.__pickside.getRoom()?.phase === 'draw', 15000, 'draw phase');
  await sleep(1500);

  const cards = await page.evaluate(() => window.__pickside.getRoom().objects.filter((o) => o.kind === 'card' && !o.locked && !o.used).map((o) => o.id));
  const trials = [];
  for (let i = 0; i < TRIALS; i += 1) {
    for (const speed of ['slow', 'fast']) {
      const id = cards[(i * 2 + (speed === 'fast' ? 1 : 0)) % cards.length];
      const t = await throwCard(id, speed);
      trials.push(t);
      console.log(JSON.stringify(t));
      if (i === 0) await page.screenshot({ path: `${OUT}/throw-${speed}.png` });
      await page.evaluate(() => window.__pickside.socket.emit('tidy'));
      await sleep(1000);
    }
  }
  const mean = (s) => {
    const xs = trials.filter((t) => t.speed === s).map((t) => t.travel);
    return +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(3);
  };
  const slow = mean('slow');
  const fast = mean('fast');
  const everyFastBeatsEverySlow = Math.min(...trials.filter((t) => t.speed === 'fast').map((t) => t.travel)) > Math.max(...trials.filter((t) => t.speed === 'slow').map((t) => t.travel));
  rec.check('fast-throw-farther', fast > slow * 3 && fast > 0.15 && everyFastBeatsEverySlow, { meanSlow: slow, meanFast: fast, everyFastBeatsEverySlow, trials });
} catch (err) {
  rec.fail('throw-error', String(err?.message || err));
  await page.screenshot({ path: `${OUT}/error-throw.png` }).catch(() => undefined);
} finally {
  const failed = rec.save();
  await browser.close();
  process.exit(failed ? 1 : 0);
}
