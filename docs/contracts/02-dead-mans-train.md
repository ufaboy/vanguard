# Contract 02: Dead Man's Train

> *"Brakes are gone, throttle's welded open, and the passenger terminal is three valleys down. Keep that iron monster on the high loop until our engineers cut the fuel line."*

## 1. Contract Header & Overview

| Field | Value |
| --- | --- |
| **Contract ID** | `contract-dead-mans-train` |
| **Location** | Swiss Alps |
| **Client** | Rescue International / European Command |
| **Grid & Scale** | 40×40 (`GRID_SIZE = 40`, `TILE_SIZE = 2`) |
| **Environment Theme** | Alpine mountain valley (granite cliffs, pine forests, snow patches, stone viaducts) |
| **Difficulty** | Hard |
| **Suggested Role** | Dynamic rail-routing follow-up to [Vltava Rail Escort](../../public/maps/contracts/vltava-rail-escort.json) |

**Elevator Pitch:** A runaway allied armored train is hurtling around an alpine mountain rail loop with jammed brakes and Consortium saboteurs swarming the track switches. Race between junctions to divert the train away from the passenger station spur, send it through a long mountain tunnel to buy repair time, or route it through a service depot to patch its hull—while rival crews try to flip the switches back.

---

## 2. Narrative & Mission Briefing

### Situation
During an evacuation through the Swiss Alps, Consortium commandos sabotaged the throttle and air-brakes of **Eisenbahn-04**, an allied armored train carrying civilian refugees and munitions. A small engineering crew aboard the locomotive is cutting through the armoured bulkhead to reach the manual fuel shutoff, but they need time.

The train is currently trapped on an interconnected mountain rail loop. One spur leads straight down to the **Brig-Süd Passenger Station**—if the train takes that switch, it will plow into the terminal and detonate. Two other branches offer tactical relief: a **2-kilometer Gotthard-style Mountain Tunnel** that shields the train from enemy fire and slows its circuit, and an **Alpine Service Depot** equipped with automated gantry welders.

### Client Dossier (Rescue International)
> *"Vanguard, Eisenbahn-04 is doing eighty kilometers an hour with zero brakes. Our crew aboard the engine can shut her down, but they need roughly three and a half minutes. Consortium scouts are already on the switches trying to dump the train onto the Station Spur. You're the switchman now: keep the junctions set to the safe loop, use the tunnel to buy breathing room, and if the hull starts buckling, route them through the Service Depot. Don't let that train touch the station buffers."*

### The Core Twist
Every routing choice changes **where Vanguard needs to be 30 seconds later**. Sending the train through the long tunnel hides and protects it while the repair crew works unimpeded, but shifts where it exits; routing through the depot repairs HP at the cost of exposing the train to slower, ambush-prone yard tracks. Meanwhile, enemy units actively travel to switches to flip them back toward the Station Spur.

---

## 3. Map Concept & 40×40 Layout

### Real-World Inspiration
| Kept from the Swiss Alps | Simplified for 40×40 Arena |
| --- | --- |
| **Landwasser / Gotthard stone viaducts** spanning deep gorges | Elevated `rail_bridge` spans over `deep_water` / gorge strips |
| **Spiral mountain tunnel** bored through granite ridge | Northern `tunnel` portal pair (train enters west portal, vanishes from surface, exits east portal after transit delay) |
| **Alpine railyard & maintenance shed** | East-side Service Depot siding with repair gantries |
| **Valley passenger terminal** at the lower pass | South-east **Station Spur** dead-end (`defeat` trigger if train enters) |

### Tactical Zone Map (40×40)

```text
col:  0         10        20        30        39
row 0 +---------+---------+---------+---------+
      | [E1] NW   ===[ MOUNTAIN TUNNEL ]===   |  <- North ridge: Tunnel (rows 2–5)
      |  Pass    /  (Safe, +Repair Time)   \  |     Bypass Viaduct (rows 7–9)
   10 |    [SW-1]---------------------------+ |
      |     |         ALPINE PINE           | |  <- SW-1: Tunnel vs. Viaduct
      |     |         FOREST &              | |     SW-2 (col 31): Main Loop vs. Depot
   20 |   [HQ]        SWITCHBACK            | |
      |  Vanguard     ROADS             [DEPOT]  <- Service Depot Siding (repairs train)
      |  Spawn                              | |
   30 |     \-----[SW-3]-----------------[SW-2]
      |             \                         |
      |              ===> [PASSENGER STATION] |  <- DANGER SPUR (SE): Instant defeat!
   39 +---------+---------+---------+---------+
```

### Track Network & Switches
- **Main Outer Loop:** Continuous closed circuit running counter-clockwise (or clockwise, configurable via `direction`) across the West Viaduct, North Bypass/Tunnel, East Ridge, and South Valley.
- **3 Interactive Track Switches (`SW-1`, `SW-2`, `SW-3`):**
  - **`SW-1` (North-West Junction):** Toggles between **Bypass Viaduct** (fast, exposed to `HOWITZER` and `STRIKER` fire) and **Mountain Tunnel** (shields train from all fire for ~18–22 seconds and accelerates repair crew progress slightly, but has a cooldown before consecutive tunnel entries or forces a longer eastern approach).
  - **`SW-2` (East Yard Junction):** Toggles between **Main East Track** and **Service Depot Siding** (restores a chunk of train HP per pass when the depot gantry is powered, at slower yard speed).
  - **`SW-3` (South Valley Junction — Critical):** Toggles between **Safe Return Loop** (back to West Viaduct) and **Station Spur** (leads straight to the Passenger Station buffers). **Enemy saboteurs prioritize flipping `SW-3` to the Station Spur.**

### Terrain & Shortcuts
- Central mountain ridge has winding `road` switchbacks, `forest` cover, `ice` patches on shaded passes (where `CH4`/`CH5` shine), and **2 destructible `brick`/rockslide `breaches`** allowing Vanguard to cut straight across the valley between `SW-1`, `SW-2`, and `SW-3` instead of following the outer road.

---

## 4. Core Gameplay Loop & Mechanics

### Core Loop: Route, Defend, Intercept
1. **Monitor the Train & Switches:** The runaway train (`ARMORED_LOCOMOTIVE` + `ARMORED_TURRET_CAR` + `ARMORED_ROCKET_CAR` from `public/src/game/vehicles/trains.js`) moves continuously around the loop. Its allied turret/rocket cars still fire at nearby enemies automatically!
2. **Flip Switches (`[E]` or Drive-Through / Shot-Toggle):** Vanguard drives within interaction radius of a switch box (or interacts via `[E]`) to toggle its branch. A clear holographic rail arrow and color-coded signal lamp (Green = Safe/Loop, Blue = Tunnel/Depot, Red = Danger Station Spur) show the active route.
3. **Counter Enemy Saboteurs:** Consortium `SCOUT` and `ENGINEER` teams rush switches—especially `SW-3`—and channel a brief 2.5–3s sabotage action to flip the switch toward the Station Spur or disable the Service Depot gantry.
4. **Survive Until 100% Repair:** The onboard repair crew's progress bar climbs steadily from 0% to 100% (design target: ~3.5–4 minutes total). If the train enters the Mountain Tunnel, the crew gains a temporary speed boost to repairs; if the train takes heavy hits, repairs briefly stall or slow. Once repairs hit 100%, the brakes lock, the train halts safely, and the mission succeeds.

### Engine Reuse vs. New Mechanics

| Category | Systems / Modules |
| --- | --- |
| **Reused As-Is** | • Moving multi-car armored trains, turret/rocket cars, ram knockback, and `defeatOnLoss` (`public/src/game/engine/trains-controller.js`, `public/src/game/vehicles/trains.js`)<br>• Track polyline & loop sampling (`public/src/game/terrains/rail-paths.js`)<br>• `rail_bridge`, `rail_t_junction`, `ice`, `forest`, `brick` terrain layers |
| **New Mechanics Needed** | • **Dynamic `rail_switch` branching:** Junction nodes that swap the next track segment when toggled, with a safety lock while the train is within ~2 cells.<br>• **Tunnel transit state:** Hides train meshes and pauses external damage while traversing the north tunnel segment.<br>• **Service Depot repair zone:** Restores train HP when passing through the siding (with per-pass or cooldown limit).<br>• **Saboteur AI objective:** Enemy units targeting switch coordinates and channeling a visible flip timer.<br>• **Repair progress timer:** Mission win condition driven by onboard crew reaching 100%. |

---

## 5. Enemy Roster, AI & Escalation

| Wave / Phase | Enemy Focus | Tactical Pressure |
| --- | --- | --- |
| **0%–35% Repair (Opening)** | `SCOUT`, `STANDARD`, `ENGINEER` | Fast `SCOUT` and `ENGINEER` units rush `SW-3` to test the player's awareness of the Station Spur. |
| **35%–70% Repair (Mid-Game)** | `HOVER`, `SAPPER`, `HOWITZER` | `SAPPER` lays mines on the valley roads between switches; `HOWITZER` shells the exposed Bypass Viaduct—rewarding players who route the train into the Mountain Tunnel. |
| **70%–100% Repair (Climax)** | `ARMOR`, `STRIKER`, `ENGINEER`, `SCOUT` | Coordinated dual-prong push: heavy `ARMOR` escorts an `ENGINEER` to `SW-3` while `STRIKER`s focus fire on the locomotive's hull. |

---

## 6. Beat-by-Beat Flow & Emergent Moments

1. **Opening (0:00–1:00):** Eisenbahn-04 thunders past Vanguard at spawn, horn blaring, turrets barking at a `SCOUT` squad. `SW-3` is initially safe, but the first saboteur warning pings on the east ridge.
2. **Mid-Game (1:00–2:30):** Train HP drops to ~65% under `HOWITZER` fire on the viaduct. Player blasts a rockslide shortcut, flips `SW-2` to route the train through the Service Depot, then races south to intercept an `ENGINEER` halfway through flipping `SW-3`.
3. **Climax (2:30–3:45):** At 85% repair, two saboteurs hit `SW-3` while the train is rounding the east bend. Player slams `SW-1` into the Mountain Tunnel first to buy extra seconds, then sprints south to clear `SW-3` just before the locomotive emerges from the tunnel!

**Signature Moments:**
- Watching `SW-3` turn red on the minimap while the train is 6 seconds away, boosting across an `ice` shortcut and flipping the switch with the locomotive's headlight already illuminating the junction.
- Using the train's own `ARMORED_TURRET_CAR` and `ARMORED_ROCKET_CAR` fire to help clear enemies chasing Vanguard alongside the tracks.

---

## 7. Objectives, Economy & Medals

### Objectives
- **Primary:** Keep Eisenbahn-04 alive and off the Station Spur until the onboard repair crew reaches **100%**.
- **Optional:** Keep Eisenbahn-04 above **50% HP** at mission end.

### Medals
| Medal | Rating | Requirement |
| --- | --- | --- |
| **Bronze** | Completed | Reach 100% brake repair with Eisenbahn-04 alive. |
| **Silver** | Professional | Finish with Eisenbahn-04 at **≥50% HP** and zero depot-gantry failures. |
| **Gold** | Legendary | Finish with Eisenbahn-04 at **≥85% HP**, **never** allow an enemy saboteur to complete a switch flip (interrupt all sabotage), and complete the run **without using the Service Depot**. |

---

## 8. HUD, Audio & Radio Callouts

### HUD Elements
- **Train Status Bar:** `EISENBAHN-04 HULL` (HP bar) + `BRAKE REPAIR: XX%` progress bar (highlights green/accelerated when in Tunnel).
- **Switch Telemetry Widget:** Compact 3-icon indicator (`SW-1`, `SW-2`, `SW-3`) showing current branch and flashing amber if an enemy is channeling a flip.
- **Train Proximity / Spur Warning:** Flashing red alert (`DANGER: SW-3 SET TO STATION SPUR!`) whenever `SW-3` points to the terminal.

### Radio Callouts (English Source)
- *Start:* `"Brakes are gone, Vanguard! Keep SW-3 clear of the station spur while we cut through to the fuel cutoff!"`
- *Saboteur on SW-3:* `"Someone's at the valley switch! Don't let them throw SW-3 toward Brig-Süd!"`
- *Entering Tunnel:* `"Entering Gotthard Tunnel—firing stopped, crew's making good time!"`
- *90% Repair:* `"Almost through the bulkhead—one more clean loop and we can kill the engine!"`

---

## 9. Edge Cases & Anti-Softlock Safeguards

- **Switch Lock Window:** Once the front of the train is within ~2 cells of a junction, that switch locks until the entire train consist clears the frog—preventing split-train derailment bugs or cheap last-millisecond glitches.
- **Train Ramming Player:** Existing `trains-controller.js` ram knockback pushes Vanguard clear of the rails with damage rather than trapping the player inside the locomotive collider.
- **Depot Over-Repair Abuse:** Service Depot heals a fixed amount per pass with a short cooldown so players cannot park the train in an infinite repair loop.
- **Clear Failure State:** If `SW-3` is set to Station Spur as the train locks onto the junction, a dramatic 4-second horn/brake-spark warning plays as the train barrels down the spur into the buffers.
