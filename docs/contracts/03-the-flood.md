# Contract 03: The Flood

> *"The main seawall just gave way. Every thirty seconds the polder takes another meter of water. Grab the cargo from the low streets first—or watch the town turn into a hunting ground for amphibious armor."*

## 1. Contract Header & Overview

| Field | Value |
| --- | --- |
| **Contract ID** | `contract-the-flood` |
| **Location** | The Netherlands (South Holland Polder) |
| **Client** | Rescue International / Mercury Logistics |
| **Grid & Scale** | 40×40 (`GRID_SIZE = 40`, `TILE_SIZE = 2`) |
| **Environment Theme** | Dutch coastal polder town (brick townhouses, windmills, canals, cobbled dikes) |
| **Difficulty** | Hard |
| **Suggested Role** | Dynamic terrain & environmental-hazard contract |

**Elevator Pitch:** A Dutch polder town is flooding in real time. Every 30 seconds the water rises, turning low-lying streets into canals and isolating neighborhoods into shrinking islands. Evacuate five high-value assets to the High Dike using Vanguard's tow cable, manage pumping stations and sluice gates to keep routes open, and survive Consortium `HOVER` raiders and `BOSS_HYDRA` as they gain freedom across the rising water.

---

## 2. Narrative & Mission Briefing

### Situation
Storm surges and a sabotaged coastal dike have breached the perimeter of **Nieuw-Lekkerland**, a reclaimed polder town sitting below sea level. Five priority cargo/medical containers are stranded across four elevation tiers—from the lowest drainage basin up to the town square.

Consortium amphibious forces (`HOVER` raiders and an approaching `BOSS_HYDRA` rocket cruiser) are exploiting the flood to loot or destroy the stranded assets. Tracked vehicles like Vanguard cannot cross deep `WATER`, meaning every 30-second surge permanently reshapes which streets exist and which bridges still connect the islands.

### Client Dossier (Mercury Logistics)
> *"Vanguard, the seawall is gone and the polder is filling fast. You've got five containers to haul up to the High Dike evacuation pier. Start in the low basin—those streets go under first. You can restart the town's Diesel Pumps to drain a district for a minute, or crack open the Sluice Gates to dump water out of one street and into another. Remember: every time the tide climbs, those Consortium Hover tanks get a brand-new highway."*

### The Core Twist
The map literally transforms from a dense urban road network into an archipelago. Decisions at **Pumps** and **Sluice Gates** create real trade-offs—draining the Southern Canal Road might flood the Eastern Market approach—while rising water actively empowers `HOVER` and `BOSS_HYDRA` enemies.

---

## 3. Map Concept & 40×40 Layout

### Real-World Inspiration
| Kept from the Netherlands | Simplified for 40×40 Arena |
| --- | --- |
| **Reclaimed polder basins** below sea level, ringed by a high dike | 4 discrete elevation tiers (`Tier 0` Basin -> `Tier 1` Streets -> `Tier 2` Market -> `Tier 3` High Dike) |
| **Windmill & diesel pumping stations** draining polder sectors | 2 interactable **Pump Stations** (North-West & South-East) |
| **Canal sluice gates** dividing districts | 2 interactable **Sluice Gates** controlling flow between West & East sectors |
| **Brick gable houses & cobblestone dikes** | `house1` / `house2`, `pavers`, `road`, `brick` garden walls, `bridge` crossings |

### Tactical Zone Map & Elevation Tiers (40×40)

```text
col:  0         10        20        30        39
row 0 +---------+---------+---------+---------+
      | [HIGH DIKE - TIER 3]   [E1]  [E2]     |  <- Always dry! Extraction Pier (NW)
      |  [EVAC PAD] [HQ]       HYDRA ENTRY    |     & Enemy Amphibious Entry (NE)
   10 |=======(RAMP)=====[SLUICE-A]===========|
      |   WEST MARKET      |   EAST WAREHOUSE |  <- Tier 2 (Floods at Stage 4)
      |   (Tier 2)         |   (Tier 2)       |     [Asset #4] & [Asset #5]
   20 |---[PUMP-1]---------+--------[PUMP-2]--|
      |   OLD TOWN         |   CANAL DISTRICT |  <- Tier 1 (Floods at Stage 2–3)
      |   (Tier 1)         |   (Tier 1)       |     [Asset #2] & [Asset #3]
   30 |              [SLUICE-B]               |
      |        SUNKEN POLDER BASIN            |  <- Tier 0 (Floods FIRST at Stage 1!)
      |             [Asset #1]                |     Lowest ground, highest urgency
   39 +---------+---------+---------+---------+
```

### Elevation & Flood Schedule (Design Target: 30s per Stage)
1. **Stage 0 (0:00–0:30):** Entire town is dry except existing drainage canals. Player spawns near the High Dike ramp and sprints straight into Tier 0 to grab **Asset #1** before the basin floods.
2. **Stage 1 (0:30):** **Tier 0 (Sunken Basin)** turns to shallow water (10s warning), then deep `WATER`.
3. **Stage 2 (1:00):** **Tier 1A (Canal District)** floods unless `PUMP-2` is active or `SLUICE-B` diverts flow.
4. **Stage 3 (1:30):** **Tier 1B (Old Town)** floods; central streets become canals, leaving Tier 2 islands connected only by high bridges.
5. **Stage 4 (2:00):** **Tier 2 (West Market & East Warehouse)** begins flooding—player must use pumps/sluices to rescue any remaining Tier 2 assets.
6. **Stage 5 (2:30+):** Maximum flood level. Only **Tier 3 (High Dike)** and elevated bridge spans remain permanently dry; `BOSS_HYDRA` arrives in the flooded basin.

---

## 4. Core Gameplay Loop & Mechanics

### Core Loop: Triage, Drain, Haul
1. **Triage by Elevation:** Because Tier 0 submerges first, the optimal opening is a fast dash to the bottom of the map for Asset #1, towing it uphill to Tier 2/3 before Stage 1 locks the basin.
2. **Water Control Interactables:**
   - **Pumping Stations (`PUMP-1`, `PUMP-2`):** Drive into the station pad and hold `[E]` (or stay 2s) to restart the generator. Temporarily lowers water in its linked district by 1 stage for ~45 seconds, reopening flooded roads for towing. Enemies (`HOVER`, `SAPPER`) can target pumps to disable them.
   - **Sluice Gates (`SLUICE-A`, `SLUICE-B`):** Toggling a sluice shifts water between two adjacent districts—draining one route (e.g., West Market) while accelerating flooding in the paired district (e.g., East Warehouse).
3. **Towing Under Rising Tide:** Uses `sim/contract.js` towing. Shallow water slows tracked tanks (`SURFACE_CONFIGS`), making `CH4` / `CH5` all-terrain tracks valuable for wading through flooded streets before they become impassable deep `WATER`.

### Engine Reuse vs. New Mechanics

| Category | Systems / Modules |
| --- | --- |
| **Reused As-Is** | • `setCellSurface` (`public/src/game/terrains/layers.js`) to convert dry cells to `WATER` at runtime<br>• `SURFACE_CONFIGS` movement penalties & `CH4`/`CH5` all-terrain rules (`public/src/game/terrains/surfaces.js`)<br>• Towing & delivery pad (`public/src/sim/contract.js`)<br>• `HOVER` & `BOSS_HYDRA` amphibious pathing (`vehicles/tanks.js`) |
| **New Mechanics Needed** | • **Per-cell elevation tier metadata:** `elevationTier` (0–3) on map cells.<br>• **Flood-stage controller & water plane:** 30s timer that transitions cells through a brief shallow-water warning surface into `WATER` and raises a translucent 3D water mesh.<br>• **Pump & Sluice interactables:** District-linked water-level overrides.<br>• **Submerged-asset grace timer:** If a container is left on a flooding cell, a 20s watertight-seal countdown starts before the asset is lost (giving time to restart a pump). |

---

## 5. Enemy Roster, AI & Escalation

- **Early Stages (Dry / Low Water):** `STANDARD`, `SCOUT`, and `SAPPER` patrol the polder roads. As Tier 0 and Tier 1 flood, surviving tracked enemies get trapped on islands or funnelled onto the few remaining bridges—creating natural chokepoints.
- **Mid-to-Late Stages (High Water):** `HOVER` raiders spawn in increasing numbers, gliding effortlessly over submerged neighborhoods to flank Vanguard at the High Dike ramps.
- **Climax Boss (`BOSS_HYDRA`):** Enters at Flood Stage 4–5 from the north-east seawall breach (`HYDRA_MLRS · CH_HYDRA · F_HYDRA · E_OMEGA · A_HYDRA + ROCKET_LAUNCHER`). As an amphibious stand-off rocket cruiser, `BOSS_HYDRA` uses the newly flooded town center as an open firing range, launching 3-rocket triangle salvos at the High Dike ramps while staying over deep `WATER` where Vanguard cannot pursue.

---

## 6. Beat-by-Beat Flow & Emergent Moments

1. **Opening (0:00–0:45):** Race downhill into the dry Sunken Basin, hook Asset #1, and haul it up the ramp just as the first 30s siren sounds and water pours over the curb.
2. **Mid-Game (0:45–2:15):** Streets vanish behind you. `PUMP-2` goes down; you flip `SLUICE-A` to drain the West Market, rescue Asset #4, and watch two pursuing `STANDARD` tanks get stranded on a shrinking roundabout behind you.
3. **Climax (2:15–4:00):** Only the High Dike and elevated bridges remain above water. `BOSS_HYDRA` cruises across what used to be the town square, lobbing MLRS salvos while you haul the final container up the dike ramp—then either extract or turn to sink the Hydra.

**Signature Moments:**
- Watching tracked enemy tanks caught in a flooded street while `HOVER` units skim right over their heads to intercept your tow line.
- Making a split-second sluice flip that floods your pursuers' road while opening a muddy shallow-water shortcut to the final asset.

---

## 7. Objectives, Economy & Medals

### Objectives
- **Primary:** Evacuate at least **3** of the 5 stranded assets to the High Dike `deliveryPad` and extract.
- **Optional:** Evacuate all **5** assets before they are lost to the flood.

### Medals
| Medal | Rating | Requirement |
| --- | --- | --- |
| **Bronze** | Completed | Evacuate at least 3 assets and extract on the High Dike. |
| **Silver** | Professional | Evacuate all 5 assets and extract. |
| **Gold** | Legendary | Evacuate all 5 assets, **defeat `BOSS_HYDRA`**, and **keep all Pumping Stations intact**. |

---

## 8. HUD, Audio & Radio Callouts

### HUD Elements
- **Flood Surge Timer:** `NEXT TIDE SURGE: 00:XX` + `WATER LEVEL: STAGE X / 5` bar.
- **Asset Elevation Indicators:** Each unrecovered container icon displays its tier (`T0`, `T1`, `T2`) and flashes amber/red if its district is about to flood or its watertight-seal timer is ticking.
- **District Control Badges:** `PUMP-1: ONLINE/OFFLINE`, `SLUICE-A: WEST/EAST`.

### Radio Callouts (English Source)
- *Start:* `"Seawall's breached! Get down into the polder basin first—that sector goes under in thirty seconds!"`
- *Stage 2:* `"Water's over the canal banks. Hover units inbound—they don't care about the tide!"`
- *Hydra Arrival:* `"Amphibious signature—it's a Hydra! Keep moving on the dike, don't let those rocket salvos pin your tow!"`

---

## 9. Edge Cases & Anti-Softlock Safeguards

- **No Instant Unfair Drowning:** Every cell transitions from dry -> **10-second Shallow Water warning** (drivable, slightly slowed, bubbling water shader) -> deep `WATER`. If Vanguard is still on a cell when it turns deep, it is nudged toward the nearest dry/shallow neighbor cell with minor hull damage instead of being deleted.
- **Preventing Island Marooning:** Every Tier 1 and Tier 2 island connects to Tier 3 via at least one permanent `bridge` or a Pump-drainable road so the player is never permanently trapped.
- **High Dike Permanently Dry:** `baseCell` (HQ), `playerSpawnCell`, and the `deliveryPad` sit on Tier 3 (High Dike), ensuring repair, Garage (`[U]`), and extraction remain accessible at all flood stages.
