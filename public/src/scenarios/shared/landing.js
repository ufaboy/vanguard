/** Launch a crewed barge, unload surviving vehicles in order and steer them ashore. */
const UNLOAD_INTERVAL = 3;
const ORDER_INTERVAL = 0.2;

export function startLanding(ctx, plan, complete) {
  const { ships } = ctx;
  const { id, start, rotation, berth } = plan;
  if (!ships.spawn({ id, kind: 'BARGE', faction: 'ENEMY', ...start, rotation })) {
    throw new Error(`Cannot launch ${id}`);
  }
  const troops = plan.tanks.map(({ type, route }, i) => {
    const cargoId = `${id}-tank-${i}`;
    if (!ships.addCargo(id, { id: cargoId, kind: 'TANK', tankType: type, x: 0, z: i ? 1.6 : -1.6 })) {
      throw new Error(`Cannot load ${cargoId}`);
    }
    return { cargoId, route, next: 0 };
  });

  let entered = false;
  let docked = false;
  let departing = false;
  let lost = false;
  let nextUnload = 0;
  ctx.events.on('ship:entered', event => {
    if (event.id === id) entered = true;
  });
  ctx.events.on('ship:arrived', event => {
    if (event.id === id) docked = true;
  });
  ctx.events.on('ship:destroyed', event => {
    if (event.id === id) lost = true;
  });
  ships.moveTo(id, berth);

  // Deck casualties never respawn. Landed tanks retain their health and survive their ship.
  ctx.time.every(ORDER_INTERVAL, () => {
    let alive = 0;
    let aboard = 0;
    for (const troop of troops) {
      const { cargoId, route } = troop;
      const tank = ships.getCargo(cargoId);
      if (!tank?.hp || (tank.shipId && lost)) continue;
      alive++;
      if (tank.shipId) {
        if (docked && ctx.time.now() >= nextUnload && ships.unloadCargo(id, cargoId, { ...route[0], rotation: 0 })) {
          nextUnload = ctx.time.now() + UNLOAD_INTERVAL;
          troop.next = 1;
        } else {
          aboard++;
        }
        continue;
      }
      const target = route[troop.next];
      if (!target) continue;
      if (Math.hypot(target.row - tank.row, target.col - tank.col) < 0.01) troop.next++;
      else ships.moveCargo(cargoId, target);
    }
    if (entered && !lost && !aboard && !departing) departing = ships.exit(id, start);
    if (!alive) {
      ctx.close();
      complete?.();
    }
  });
}
