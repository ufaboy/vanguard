/** Each plant owns its production clock and a separate live-unit allowance. */
const LIVE_LIMIT = 4;
const FIRST_DELAY = 15;
const OPEN_SECONDS = .8;
const RETRY_SECONDS = .5;

export function runFactories(ctx) {
  const factories = ctx.factories.list();
  for (const factory of factories) {
    const deployed = new Set();
    let due = ctx.time.now() + Math.min(FIRST_DELAY, factory.interval);
    let open = 0;
    let pending = null;
    let retry = 0;
    const stop = ctx.onUpdate((_, dt) => {
      if (!factory.alive) return stop();
      const now = ctx.time.now();
      for (const unit of deployed) if (!unit.alive) deployed.delete(unit);
      if (!pending && deployed.size < LIVE_LIMIT && now >= due - OPEN_SECONDS) {
        pending = factory.tanks[Math.floor(ctx.random() * factory.tanks.length)];
      }
      const opening = pending !== null || factory.busy;
      if (!opening && !open) return;
      open = Math.min(1, Math.max(0, open + (opening ? dt : -dt) / OPEN_SECONDS));
      factory.gate(open, open > 0 && Math.floor(now * 5) % 2 === 0);
      if (!pending || open < 1 || now < due || now < retry || factory.busy) return;
      const unit = factory.deploy(pending);
      if (!unit) {
        retry = now + RETRY_SECONDS;
        return;
      }
      deployed.add(unit);
      pending = null;
      due = now + factory.interval;
    });
  }
  return factories;
}
