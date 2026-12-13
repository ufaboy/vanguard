# Contract 04: Black Box

> *"No coordinates, no satellite lock—just broken pines, frozen tracks, and a dying beacon in the whiteout. Find the wreck before the Consortium does, or hunt down the carrier that takes it."*

## 1. Contract Header & Overview

| Field | Value |
| --- | --- |
| **Contract ID** | `contract-black-box` |
| **Location** | Snowbound Forest in Norway (Finnskogen / Telemark) |
| **Client** | Ghost Division |
| **Grid & Scale** | 40×40 (`GRID_SIZE = 40`, `TILE_SIZE = 2`) |
| **Environment Theme** | Nordic winter blizzard (deep snow, dense boreal pine forest, frozen creeks, timber cabins) |
| **Difficulty** | Medium–Hard |
| **Suggested Role** | Recon & dynamic search-to-chase contract |

**Elevator Pitch:** An experimental Consortium reconnaissance aircraft has crashed somewhere in a blizzard-swept Norwegian forest. With zero minimap marker for the crash site, Vanguard must read physical clues in the terrain—sheared pines, scattered wreckage, rival snow tracks, and an intermittent emergency beacon—while Consortium search teams hunt the same wreck. Reach it first to escape with the flight recorder; arrive second and the mission seamlessly flips into a high-speed intercept before the enemy Recovery Carrier leaves the forest.

---

## 2. Narrative & Mission Briefing

### Situation
Twenty minutes ago, an experimental Consortium stealth aircraft suffered catastrophic mid-air failure over eastern Norway and went down inside a storm-locked valley. Its **Flight Data Recorder (Black Box)** carries prototype telemetry and Consortium encryption keys that Ghost Division wants intact.

Whiteout conditions have blinded orbital recon, and Consortium `JAMMER` patrols are already sweeping the valley. The wreck could be in any of several forest clearings. Both sides are hunting blind—reading the forest floor and triangulation pings.

### Client Dossier (Ghost Division)
> *"Vanguard, our satellite feed is snowed out. We don't have a grid pin for the crash, only a faint emergency pulse every few seconds. Follow the broken tree line, watch for smoke plumes, and read the snow—if you cross fresh tank treads, someone's already on the scent. Beat the Consortium Recovery Carrier to the wreck and haul the Black Box back to your LZ. If they load it first, don't let that carrier reach the northern highway."*

### The Core Twist
There is **no scripted phase change or cutscene**. The mission runs a single unified simulation:
- **Branch A (First to Wreck):** You find the crash site first, recover the Black Box, and fight your way back to the southern Extraction LZ.
- **Branch B (Rival Arrives First):** If the Consortium Recovery Carrier reaches the wreck first, it loads the Black Box and pivots toward a northern/eastern exfil road—the same beacon signal you were tracking suddenly starts *moving* across the map, turning the search into an urgent forest chase.

---

## 3. Map Concept & 40×40 Layout

### Real-World Inspiration
| Kept from Norway | Simplified for 40×40 Arena |
| --- | --- |
| **Dense boreal spruce/pine forest** with logging clearings | Large `forest` stealth canopy clusters cut by narrow `road` logging trails |
| **Frozen streams and forest ponds** | Winding `ice` bands (`SURFACE_CONFIGS` low-traction ice; `CH4`/`CH5` negate slip) |
| **Timber ranger cabins & sawmills** | Scattered `house1` / `house2`, `boxes`, `barrel` caches along logging junctions |
| **Blizzard whiteout** | Dense cool-blue fog (`fogColor`), falling snow particles, reduced ambient sightlines |

### Tactical Zone Map (40×40)

```text
col:  0         10        20        30        39
row 0 +---------+---------+---------+---------+
      | [EXFIL-N]         TIMBER RIDGE  [EXFIL-E]
      |   (Consortium Recovery Exfil Points)   |
   10 |   +-----[SITE A]-----+-----[SITE B]--+ |  <- Candidate Crash Sites (randomized
      |   |  FROZEN CREEK    |   LOGGING     | |     each run from 4–5 clearings)
      |   |    (ICE)         |    CAMP       | |
   20 |   +-----[SITE C]-----+-----[SITE D]--+ |
      |   |  PINE THICKET    |  VALLEY PASS  | |  <- Jammer Patrols & Stealth Scouts
      |   |  (FOREST STEALTH)|               | |
   30 |   +------------------+---------------+ |
      |              LOGGING ROAD              |
      |   [LZ / EXTRACTION]          [HQ]      |  <- Player Spawn & Southern LZ
   39 +---------+---------+---------+---------+
```

### Diegetic Clue System (4 Clue Types)
Each run randomly selects one of **4–5 candidate crash clearings** (e.g., Sites A–D) and generates a coherent trail leading toward it:
1. **Broken Tree Swath:** A directional scar of snapped/charred `forest` stumps and `crater` cells pointing along the aircraft's final glide path.
2. **Scattered Wreckage & Smoke:** Wingtip debris, glowing embers, and rising dark smoke plumes visible above the pine canopy once within medium range.
3. **Fresh Snow Tracks:** Persistent tread-mark decals left behind by Consortium `SCOUT` teams converging on the crash site—following converging tracks leads toward the wreck.
4. **Intermittent Emergency Beacon:** Pulses every ~6–8 seconds with a directional audio ping and a faint HUD bearing arc (not an exact point). Nearby `JAMMER` units scramble the bearing arc inside their ECM radius (`public/src/sim/jammer.js`).

---

## 4. Core Gameplay Loop & Mechanics

### Core Loop: Track, Recover, Extract (or Intercept)
1. **Triangulate & Track:** Vanguard leaves the southern LZ, using the beacon arc and terrain clues to narrow down the crash quadrant while fighting or evading `SCOUT`, `STEALTH`, and `JAMMER` patrols.
2. **Branch A — Player Reaches Wreck First:**
   - Drive adjacent to the smoking fuselage and hold position briefly (or press `[E]`) to secure the **Black Box** (mounted onto Vanguard's hull, or towed as a light high-value pod).
   - Consortium patrols immediately receive the player's last-known bearing and attempt to cut off the southern LZ.
   - Return to the LZ and extract.
3. **Branch B — Consortium Carrier Reaches Wreck First:**
   - An armored **Recovery Carrier** (`ARMOR` variant with distinct beacon/escort flag) loads the Black Box and begins driving toward `EXFIL-N` or `EXFIL-E`.
   - The HUD beacon indicator shifts from static/intermittent to **MOVING TARGET** (`CARRIER EN ROUTE TO EXFIL`).
   - Vanguard must cut across frozen `ice` creeks and `forest` trails, intercept and destroy the Carrier before it exits the map, pick up the dropped Black Box, and return to the southern LZ.

### Engine Reuse vs. New Mechanics

| Category | Systems / Modules |
| --- | --- |
| **Reused As-Is** | • `FOREST` stealth canopy & `ICE` low-traction surface rules (`public/src/game/terrains/surfaces.js`, `CH4`/`CH5` chassis benefits)<br>• `JAMMER` passive ECM interference (`public/src/sim/jammer.js`)<br>• `SCOUT`, `STEALTH`, `ARMOR` enemy classes (`vehicles/tanks.js`)<br>• Extraction & victory cinematics (`sim/contract.js`, `victory-cinematics.js`) |
| **New Mechanics Needed** | • **Randomized crash-site generator:** Picks 1 of 4–5 authored clearings on match start and spawns the directional broken-tree/debris trail.<br>• **Intermittent beacon HUD/audio:** Periodic bearing arc that degrades inside `JAMMER` radius.<br>• **Snow-track decal trails:** Short-lived directional tread marks behind moving vehicles.<br>• **Carrier Search-and-Exfil AI state:** Rival `ARMOR` unit that searches candidate clearings, picks up the Black Box on arrival, and pathfinds to an exfil gate. |

---

## 5. Enemy Roster, AI & Escalation

- **Search Phase:**
  - `SCOUT` pairs sweep logging roads looking for the crash site; when one spots smoke/wreckage, it radios the **Recovery Carrier** (reusing radio alert mechanics).
  - `JAMMER` patrols operate in the central forest, hiding radar contacts and scrambling the player's beacon bearing until destroyed.
  - `STEALTH` snipers (`ambush` behavior in `FOREST` cells) guard frozen creek crossings.
- **Chase / Escape Phase:**
  - Once the Black Box is picked up (by either side), `HOVER` or `SCOUT` flankers spawn from northern/eastern entrances to either escort the Recovery Carrier or box Vanguard out of the southern LZ.

---

## 6. Beat-by-Beat Flow & Emergent Moments

1. **Opening (0:00–1:15):** Blizzard wind howls. First beacon pulse pings north-east. Player spots a `JAMMER` distorting the compass, hunts it down in the pines, and sees a trail of snapped trees crossing a frozen creek.
2. **Mid-Game (1:15–2:30):** Either you burst into the clearing ahead of the enemy and snatch the Black Box under `STEALTH` fire, **or** you hear the radio call—*"They've got the recorder!"*—and see the beacon start racing north.
3. **Climax (2:30–4:00):** Cutting diagonally across a slippery `ice` pond (`CH4`/`CH5` paying off hugely here) to T-bone the Recovery Carrier 4 cells shy of `EXFIL-N`, shattering its escorts, scooping the Black Box out of the snow, and sprinting south to the LZ.

**Signature Moments:**
- Realizing the snow tracks you've been following belong to an enemy `SCOUT` heading straight for the wreck—and using it as an unwitting guide before ambushing it.
- Driving blindly through a `JAMMER` zone on pure audio cues and broken tree stumps until the ECM clears and the smoking fuselage looms out of the fog.

---

## 7. Objectives, Economy & Medals

### Objectives
- **Primary:** Recover the Black Box (from the crash site or the Consortium Recovery Carrier) and extract at the southern LZ.
- **Optional:** Reach the crash site **before** the Consortium Recovery Carrier arrives.

### Medals
| Medal | Rating | Requirement |
| --- | --- | --- |
| **Bronze** | Completed | Recover the Black Box and extract alive. |
| **Silver** | Professional | Reach the crash site first and extract with the Black Box. |
| **Gold** | Legendary | Reach the crash site first, extract within the blizzard time limit (e.g. under 4:00), and finish with **≥75% hull integrity** (or destroy all `JAMMER` units on the map). |

---

## 8. HUD, Audio & Radio Callouts

### HUD Elements
- **Beacon Bearing Arc:** Subtle perimeter arc that flashes on each 6–8s pulse (flickers/fuzzes when inside `JAMMER` ECM).
- **Search Status:** `SIGNAL: STATIC (CRASH SITE)` -> `WARNING: RIVAL CARRIER EN ROUTE TO EXFIL` -> `BLACK BOX SECURED — RETURN TO LZ`.

### Radio Callouts (English Source)
- *Start:* `"Whiteout's total. Listen for the emergency pulse, watch the tree line, and clear any Jammers muddying your bearing."`
- *Rival Reaches Wreck First:* `"Damn it—Consortium carrier just loaded the Black Box! Beacon's moving north! Cut them off before they hit the highway!"`
- *Player Secures Black Box:* `"Recorder's aboard. Get back to the southern LZ before they seal the valley!"`

### Audio Cues
- Crisp, haunting *sonar-like emergency ELT ping* every few seconds that grows louder and cleaner as distance to the wreck shrinks.
- Howling Nordic blizzard wind, crunching snow, and cracking pine timber.

---

## 9. Edge Cases & Anti-Softlock Safeguards

- **Fair Search Floor:** The Consortium Recovery Carrier searches candidate clearings in a deterministic/weighted sweep with a minimum search duration (e.g., ~90–110s) so bad RNG never lets the enemy spawn right on top of the wreck in the first 20 seconds.
- **Fair Intercept Window:** If the Carrier secures the Black Box, it pauses briefly (~5s) to load and then takes a telegraphed logging road toward the farthest `EXFIL` gate from its current position, giving Vanguard a fair intercept window.
- **Carrier Destroyed Over Water/Obstacle:** The Black Box drops onto the nearest passable road/snow cell so it can never become unreachable.
