/** Launch a crewed barge, unload surviving vehicles in order and steer them ashore. */
const ORDER_INTERVAL = 0.2;

export function startLanding(ctx, plan, complete) {
  const { ships } = ctx;
  const { id, start, rotation, berth, shoreHeading = 0 } = plan;
  if (!ships.spawn({ id, kind: 'BARGE', faction: 'ENEMY', ...start, rotation })) {
    throw new Error(`Cannot launch ${id}`);
  }
  const troops = plan.tanks.map(({ type, route, x = 0, z }, i) => {
    const cargoId = `${id}-tank-${i}`;
    if (!ships.addCargo(id, { id: cargoId, kind: 'TANK', tankType: type,
      x, z: z ?? (i ? 1.6 : -1.6), rotation: shoreHeading - rotation })) {
      throw new Error(`Cannot load ${cargoId}`);
    }
    return { cargoId, route, enemy: null };
  });

  let entered = false;
  let docked = false;
  let departing = false;
  let lost = false;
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
      if (troop.enemy) {
        if (troop.enemy.alive) alive++;
        continue;
      }
      const { cargoId, route } = troop;
      const tank = ships.getCargo(cargoId);
      if (!tank?.hp || (tank.shipId && lost)) continue;
      alive++;
      // Keep the barge docked and the ramp clear until the previous tank reaches land.
      if (tank.shipId) {
        if (!aboard && docked) ships.unloadCargo(id, cargoId, { ...route[0], rotation: shoreHeading });
        aboard++;
        continue;
      }
      troop.enemy = ships.releaseTank(cargoId, { patrolRoute: route.slice(1) });
      if (!troop.enemy) aboard++;
    }
    if (entered && !lost && !aboard && !departing) departing = ships.exit(id, start);
    if (!alive) {
      ctx.close();
      complete?.();
    }
  });
}
