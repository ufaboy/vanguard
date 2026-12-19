# Ship behavior and Scenario API plan

**Status** — Implemented. See the [Scenario API reference](api.md#ships) for current signatures, events and examples.

## Scope and current state

The game already loads `BARGE` and `CORVETTE` from [ships.glb](../../public/models/ships.glb). The [vehicle catalog](../../public/src/game/vehicles/ships.js) defines their footprints. The [renderer](../../public/src/game/render/ship-models.js) exposes the barge's `CargoDeck` and the corvette's `BowYaw` and `SalvoYaw` pivots. The editor supports placement, rotation and map serialization. The sector loader places stationary ships and tank collision checks account for their hulls.

The runtime exposes ship behavior through `ctx.ships`. The editor owns initial position, orientation and stable IDs. **Only scenarios assign cargo and behavior.** A map without a controlling scenario must keep its ships stationary, neutral and passive.

Use the existing placements in Nice (campaign mission 32), The Italian Job and Last Cargo as regression references. Preserve their positions and mission objectives. Keep the existing contract towing system separate from deck attachments.

## Agreed behavior

### Identity and ownership

- Generate a unique ID on placement, such as `barge-1` or `corvette-1`. Allow renaming through **Pick**. Reject duplicate IDs. Moving or rotating a vessel must preserve its ID.
- Preserve IDs through project JSON, workshop import and export, undo and redo. Assign deterministic IDs to older entries that lack them. Avoid changing existing IDs when a different ship is removed.
- Support `NEUTRAL`, `ALLY` and `ENEMY`. Scenarios can change a ship's faction during play. Each attachment inherits the current faction unless it has an explicit override.
- On mission restart, discard all ship state and start again from the map and scenario. No checkpoint persistence is planned.

### Dimensions and starting balance

| Entity | Length × width in cells | HP | Uniform armor |
| --- | --- | ---: | --- |
| Barge hull | 9 × 3 | 100 | 0 |
| Corvette hull | 12 × 2 | 500 | Same as STANDARD |
| Corvette bow turret | Independent component | 100 | 8 |
| Corvette aft turret | Independent component | 80 | 8 |

Use the assembled STANDARD tank armor for the corvette hull, currently 8. Do not read the tank's unmodified base armor. Use one armor value for all hull aspects. Keep ship tuning in the vehicle catalog. Runtime configuration remains authoritative as balance changes.

### Movement and convoys

Keep movement state separate from the active route. A blocked ship still owns its route.

| Mode | Behavior |
| --- | --- |
| `ROUTE` | Travel through ordered waypoints and stop at the destination. A single point is valid. |
| `PATROL` | Repeat a closed route until the scenario changes it. |
| `FOLLOW` | Follow a designated leader without duplicating the leader's route in the scenario. |

- Use `IDLE`, `MOVING`, `STOPPING`, `BLOCKED` and `SINKING`. Apply per-type speed, acceleration, braking and turning parameters. Turn along smooth arcs with inertia. The barge is slower and less agile than the corvette.
- Check the full rotated footprint throughout movement and turns. Keep the map anchor at the top-left occupied cell and use the hull center for runtime motion. Preserve the existing map rotation convention.
- Stop at shores, impassable bridges and other ships. Keep the route and resume automatically when clear. A scenario may replace the route while blocked.
- Barges may pass under bridges with their cargo if the passage is wide enough. Bridges block corvettes. Check visual clearance for the loaded barge.
- Ships have priority over water-capable tanks of every faction. Push tanks aside smoothly. Do not move them through solid terrain or outside the arena.
- If the leader is lost, notify the scenario once, brake smoothly and enter `IDLE`. Wait for a new command.
- Support initial map placement, spawning in clear water, entering from outside the map and leaving it. Treat a complete exit as departure, never as destruction.

### Barge deck

Use one coordinate system for all scenario cargo. Local `x` and `z` are fractional **cell** offsets from the center of the usable cargo deck. Positive X points to starboard and negative Z toward the bow. Rotation is relative to the ship in degrees. Convert to world units once at the simulation/rendering boundary.

- Support `PROPS`, `VEHICLES`, `TURRETS`, `STRUCTURES` and `CARGO`. Exclude `POWERUPS`. Validate each rotated footprint against the usable deck, the cabin and other occupied spaces.
- Keep each object fixed to its local position and orientation. Vehicles cannot drive on the deck. Preserve independent health, effects, faction overrides and behavior.
- Derive the world poses of attached models, collision shapes and gameplay objects from the same ship transform. Update them during movement, turns and sinking.
- Allow scenarios to add, remove and replace cargo. Support unloading onto a free, compatible map footprint. Preserve identity, HP, faction and current state. Restore normal movement for unloaded vehicles. A failed unload must leave the attachment intact.
- Reuse the existing wreck system for destroyed equipment. A wreck follows the deck and occupies its space until it disappears. Release the space on removal.

### Corvette behavior

- Separate the bow turret into a rotating model part during asset export. Preserve the existing independent aft pivot. Both turrets rotate independently of the hull and each other.
- Each turret starts enabled and fires autonomously when its faction has a valid target. Neutral ships never fire. Scenarios can disable each turret independently. Disable a destroyed turret and show its damaged model. Losing both turrets leaves a mobile hull.
- The bow turret uses the existing ARMOR-style single-attack behavior. The aft turret uses a sequence of marked area attacks. Show warnings before impacts so the player can evade. Keep timing and other gameplay tuning configurable.
- Give the hull, both turrets and attached objects independent hit regions and HP pools. A direct hit affects the component hit. Area damage may affect multiple components once each. Damage to a turret or cargo does not automatically transfer to the hull.

### Effects, destruction and visibility

| Effect | Ship response |
| --- | --- |
| EMP | Temporarily disable motion and active modules. |
| Slow | Ignore. |
| Fire | Apply damage over time. |
| Knockback | Ignore. |
| Stun | Temporarily disable active modules. |
| Repair | Restore hull HP. |

Attached vehicles retain their own effect rules. When hull HP reaches zero, **credit destruction immediately**. Stop movement and disable all attached activity. Sink the vessel with its remaining attachments and wrecks, using gradual roll, smoke and visual effects. Start with four seconds for the barge and seven for the corvette. Release collision occupancy after submersion. Never award destruction twice.

Reveal the entire ship and its cargo when any part of the hull is detected. Allow scenarios to force visibility and later restore normal detection. Show one faction-colored minimap silhouette with the actual footprint and heading. Suppress separate cargo markers.

A corvette is an ordinary ship by default. Scenarios can designate it a boss, set a display name, show hull HP and both turret states in the HUD, and define the victory condition independently.

## Scenario API

Expose attempt-scoped operations through the [scenario runtime](api.md). Keep simulation state in the controller. Return read-only snapshots to scripts and keep Three.js objects private.

| Area | Operations on `ctx.ships` |
| --- | --- |
| Lifecycle | `get`, `spawn`, `exit` |
| Movement | `moveTo`, `route`, `patrol`, `follow`, `stop` |
| Deck | `addCargo`, `removeCargo`, `replaceCargo`, `unloadCargo` |
| Behavior and presentation | `setFaction`, `setTurretEnabled`, `setVisible`, `setBoss` |

This example uses two ships with IDs assigned in the editor.

```js
ctx.ships.setFaction('barge-1', 'ALLY');
ctx.ships.addCargo('barge-1', {
  id: 'cargo-01',
  kind: 'CONTAINER',
  x: 0,
  z: 1.5,
  rotation: 90,
});
ctx.ships.follow('corvette-1', 'barge-1');
ctx.ships.moveTo('barge-1', { row: 20, col: 15 });
```

Emit events through `ctx.events` with the ship ID. Emit each transition once. A repeated blockage after the route clears is a new transition.

| Event | Trigger |
| --- | --- |
| `ship:spawned` | A ship instance is created. |
| `ship:entered` | An incoming vessel enters the playable area. |
| `ship:exited` | The entire vessel leaves the map. |
| `ship:blocked` | An obstruction prevents further travel. |
| `ship:unblocked` | The obstruction clears. |
| `ship:arrived` | A finite route completes. |
| `ship:leaderLost` | The designated leader is lost. Include the leader ID. |
| `ship:destroyed` | Hull HP reaches zero. Count the mission outcome now. |
| `ship:sinking` | The sinking animation begins. |
| `ship:sunk` | Submersion and cleanup finish. |

## Implementation sequence

1. **Foundation** — Extend `ships.js`, add `ShipController`, stable editor IDs, faction handling and the `ctx.ships` bridge. Preserve existing map placements and passive defaults. Audit legacy JSON fields for visual cargo and turret pose before migration.
2. **Movement** — Implement `ShipMovement`, routes, patrols, following, collision checks, bridge rules and map-boundary events. Verify an interrupted convoy resumes without duplicate events.
3. **Deck** — Implement `ShipDeck`, attachment validation, transform updates, independent state, unloading and deck-relative wrecks. Verify a loaded barge through a turn.
4. **Corvette** — Update the Blender export and `ShipModels`. Implement `ShipCombat` with independent turret behavior and scenario overrides. Verify that disabling one turret leaves the other and the hull unaffected.
5. **Damage** — Implement `ShipDamage`, effects, component destruction and sinking. Verify immediate mission credit, delayed collision cleanup and restart during sinking.
6. **Presentation** — Integrate visibility, minimap silhouettes and optional boss HUD. Check hardware and software WebGL. Localize all new UI text.
7. **Documentation and verification** — Document final signatures, payloads and scenario examples in the Scenario API reference. Review the three existing maps, editor round-trips and mission restarts. Run `pnpm run build`.

## Implementation decisions

- A pinned tank blocks movement until there is room for safe displacement.
- The convoy follows the leader's trail with a nominal 1.5-cell gap. Each follower checks its own clearance and waits at an impassable bridge.
- The usable deck is 18 × 50.5 model metres. The [catalog](../../public/src/game/vehicles/ships.js) defines rotated item footprints. A rejected placement returns false without changing the deck.
- Register map spawn listeners synchronously in setup. Removed ships return null. IDs are reserved until the attempt ends. See the [API reference](api.md#ships) for all signatures and event ordering.
