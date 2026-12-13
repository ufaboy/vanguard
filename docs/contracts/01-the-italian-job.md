# Contract 01: The Italian Job

> *"Nothing we have can crack that vault. Luckily, the other side brought something bigger."*

## 1. Contract Header & Overview

| Field | Value |
| --- | --- |
| **Contract ID** | `contract-italian-job` |
| **Location** | Turin, Italy |
| **Client** | The Syndicate |
| **Grid & Scale** | 40×40 (`GRID_SIZE = 40`, `TILE_SIZE = 2`) |
| **Environment Theme** | Baroque urban heist (warm sandstone, granite pavers, riverfront quays) |
| **Difficulty** | Hard |
| **Suggested Role** | Direct follow-up to [Last Cargo](../../public/maps/contracts/last-cargo.json) |

**Elevator Pitch:** Break into a heavily fortified bank in central Turin where the vault wall is impervious to Vanguard's own ordnance. Aggro and bait a patrolling Consortium `BOSS_MAMMOTH` into shattering the vault with its siege guns, hook gold bullion containers onto the tow cable, survive escalating city lockdowns, and decide after the first delivery whether to cash out or go back for the rest of the vault.

---

## 2. Narrative & Mission Briefing

### Situation
Following the harbor raid in Hamburg, The Syndicate has located a Consortium-backed bullion reserve inside the **Banca Nazionale** in Turin's historic center. The bank's outer wings are standard reinforced masonry, but the central vault is cast from heavy naval-grade composite plate—nothing in Vanguard's arsenal (`CANNON_Mk1`–`CANNON_Mk5` or `ROCKET_LAUNCHER` ATGMs) can scratch it.

Fortunately, the Consortium's local garrison includes a `BOSS_MAMMOTH` siege dreadnought patrolling the grand boulevards around Piazza Castello. If Vanguard can draw the Mammoth's fire—or provoke a close-range salvo—onto the vault's weak seam, the boss will do the demolition work for us.

### Client Dossier (Syndicate Liaison)
> *"Listen up, Vanguard. The vault door faces Via Po, and it's thick enough to laugh off a Mk5 salvo. Don't waste your shells on it. There's a Consortium Mammoth sweeping the outer ring—get its attention, drag it up to the bank steps, and let its twin siege cannons open the safe for us. Keep the big bastard breathing until that wall comes down. Once the gold is exposed, grab what you can carry and haul it to the Po River barge. One container pays your fee. Four makes us legends."*

### The Core Twist
The player **must keep `BOSS_MAMMOTH` alive until the vault wall is breached**. Destroying the Mammoth early—or letting it die before the vault opens—immediately fails the heist because no other unit on the map can crack the vault. Keeping it alive for the *entire* heist (and leaving the bank's outer wings intact) is required for the Gold (Legendary) medal.

---

## 3. Map Concept & 40×40 Layout

### Real-World Inspiration
| Kept from Turin | Simplified for 40×40 Arena |
| --- | --- |
| **Piazza Castello & Via Po** grand axial boulevard and covered arcades | Straightened into wide north–south and east–west `road` / `pavers` corridors |
| **Banca Nazionale** monumental stone-and-brick block in the city center | Compact fortified compound (rows 8–16, cols 14–25) with a 3-cell `vault_wall` |
| **Po River embankment** along the eastern/southern edge | `deep_water` strip on the south-east with a docked extraction barge & `deliveryPad` |
| **Baroque courtyard blocks** with narrow service alleys | `house1` / `house2` blocks separated by destructible `brick` courtyard walls |

### Tactical Zone Map (40×40)

```text
col:  0         10        20        30        39
row 0 +---------+---------+---------+---------+
      | [E1] NW   PIAZZA CASTELLO   [E2] NE   |  <- Enemy entrances & Mammoth patrol ring
      |  GATE     (Mammoth Ring)     GATE     |
   10 |         +-------------------+         |
      |  West   |  BANCA NAZIONALE  |  East   |  <- Outer wings (Brick/Concrete)
      | Arcades |  [VAULT: 4 GOLD]  | Arcades |     South-facing 3-cell Vault Wall
   20 |         +-----[VAULT]-------+         |
      |                                       |
      |   VIA PO BOULEVARD & COURTYARDS       |  <- Destructible breach walls (shortcuts)
      |   (Chokepoints, Sightlines, Traps)    |
   30 |  [HQ]                                 |
      |  Vanguard             PO RIVER QUAY   |  <- Player HQ (SW) & Extraction Barge (SE)
      |  Spawn                [BARGE / PAD]   |     [E3] SE Lock-down Gate (later waves)
   39 +---------+---------+---------+---------+
```

### Key Landmarks & Terrain Layers
- **Player Spawn & Allied Base (`baseCell`):** South-west courtyard (around rows 35–39, cols 4–8), tucked behind standard 4-cell `concrete` HQ cover so Vanguard can repair or visit the Garage (`[U]`) between runs.
- **Banca Nazionale & Vault:** North-center (rows 9–16, cols 15–24). Three outer wings use `concrete` and `house2` facades; the south-facing vault facade (row 16, cols 18–20) is the special `vault_wall`. Inside sit **4 gold bullion containers**.
- **Mammoth Patrol Ring:** Wide 3-cell `road` and `pavers` loop framing the bank (rows 4–7 and cols 6–8 / 31–33), giving `BOSS_MAMMOTH` clean pathing without snagging on tight alleys.
- **Destructible Breaches (`design.breaches`):**
  1. *Arcade Garden Wall* (approx. row 24, cols 11–13): Blast this `brick` wall to create a straight diagonal tow line from the bank steps toward the SW/SE road instead of looping around Piazza San Carlo.
  2. *Quayside Customs Wall* (approx. row 28, cols 27–29): Shortcuts the final approach to the Po River `deliveryPad`, bypassing the main boulevard chokepoint.
- **Po River & Extraction Barge:** South-east corner (`deep_water` along rows 33–39, cols 32–39) with a docked barge and `deliveryPad` (rows 32–34, cols 28–31), matching `last-cargo.json` visual language.

---

## 4. Core Gameplay Loop & Mechanics

### Phase 1: Bait & Breach
1. Vanguard spawns in the south-west and locates `BOSS_MAMMOTH` patrolling the northern ring.
2. Player draws aggro and kites the Mammoth down toward the bank's south facade (row 16, cols 18–20).
3. Player positions Vanguard directly in front of the `vault_wall` (or uses the bank's stone pillars as bait cover) so the Mammoth's `BOSS_DUAL` salvoes or close-range ram/splash hit the vault wall.
4. **Breach Progress (Design Estimate):** The `vault_wall` has 3 visual crack stages (Intact -> Fractured -> Breached). Roughly 2–3 Mammoth main-gun hits (or 1 phase-2 salvo / ram) shatter the wall, revealing the 4 gold containers and triggering the **Bank Alarm**.

### Phase 2: Tow & Escape
1. Once the vault opens, the player drives inside and hooks a gold container using the tow mechanic (`sim/contract.js`).
2. Towing applies `getContractMovementModifiers` (heavier drag and turning penalty; cable strain builds if the player takes sharp corners at full throttle or eats heavy impacts).
3. Consortium lockdown units converge on intercept nodes along Via Po and the quayside. Player can drop the container temporarily (`releaseTowedContainer`) to fight off pursuers, then re-hook and continue to the `deliveryPad`.

### Phase 3: Greed Loop (Partial Cash-Out vs. Full Sweep)
- **First Delivery Unlocks Extraction:** As soon as **1 container** is delivered to the barge, the **Extract Now** option activates on the `deliveryPad` (and via HUD prompt).
- **Risk/Reward Escalation:** Each container remaining in the vault offers a substantial bonus payout, but every hooked/delivered container raises the city lockdown tier, spawning tougher hunters and tighter roadblocks.

### Engine Reuse vs. New Mechanics

| Category | Systems / Modules |
| --- | --- |
| **Reused As-Is** | • Towing, cable strain, movement modifiers, and barge delivery (`public/src/sim/contract.js`, `public/src/game/engine/mode-directors.js`)<br>• `BOSS_MAMMOTH` config & `dreadnought` brain (`vehicles/tanks.js`, `sim/behavior/brain.js`)<br>• Destructible `brick` breaches & `concrete` craters (`terrain-destruction.js`)<br>• Victory orbit cinematics (`victory-cinematics.js`) |
| **New Mechanics Needed** | • **`vault_wall` damage filter:** Special tile/object that ignores player weapons and standard enemies, taking crack damage only from `BOSS_MAMMOTH` projectiles/splash/ram.<br>• **Outer-bank integrity tracker:** Flags if any non-vault bank structure cell takes damage (for Gold medal evaluation).<br>• **Voluntary extraction trigger:** Allows the player to end the contract successfully once `deliveredCount >= 1` by parking on the extraction zone and confirming. |

---

## 5. Enemy Roster, AI & Escalation

### Persistent Anchor
- **`BOSS_MAMMOTH` (`BOSS_DUAL · CH_TITAN · F_TITAN · E_OMEGA · A_OMEGA + ROCKET_LAUNCHER`):** Patrols the northern ring until aggroed. Because `BOSS_MAMMOTH` activates a phase shield and spawns armoured escorts at its phase threshold, players who accidentally shoot it too much risk both triggering an unwanted escort wave and killing their only vault-opener.

### Escalation Tiers (Design Targets)
| Trigger State | Concurrent Cap | Enemy Composition & Behavior |
| --- | --- | --- |
| **Pre-Breach (Stealth / Bait)** | 3–4 | `SCOUT` & `STANDARD` patrols on the outer avenues; light interference so the player can focus on positioning the Mammoth. |
| **Vault Breached (Alarm)** | 5 | `STANDARD`, `SCOUT`, and `ARMOR` spawn from NW/NE gates to seal off Via Po. |
| **Container 1–2 Hooked/Delivered** | 6 | `HOVER` raiders flank across courtyards; `JAMMER` enters to disrupt radar and block player `ROCKET_LAUNCHER` locks near the barge. |
| **Container 3–4 (Full Lockdown)** | 7 | `STRIKER` standoff hunters and `HOWITZER` artillery shell the main boulevard chokepoints, forcing the player to use the `brick` breach shortcuts. |

---

## 6. Beat-by-Beat Flow & Emergent Moments

1. **Opening (0:00–1:30):** Quiet tension in sunlit Turin. Player scouts the bank, sees the immune `vault_wall` feedback ("Armour too thick — need Siege-class impact"), spots the Mammoth's heavy silhouette, and lures it down Via Po.
2. **The Breach (1:30–2:30):** Dodging twin `BOSS_DUAL` shells right against the bank steps. Cracks spiderweb across the vault door; the final hit blows the vault open in a cloud of dust and alarms.
3. **First Haul (2:30–4:00):** Towing Container #1 while dodging the Mammoth *and* incoming `SCOUT` interceptors. Reaching the barge triggers the cash-out option.
4. **The Greed Decision (4:00–7:00):** With 1–2 containers banked, the player weighs hull HP and APS charges against returning to a city now swarming with `ARMOR`, `JAMMER`, and an enraged Mammoth.

**Signature Moments:**
- Baiting a Mammoth ATGM/cannon salvo and dashing behind a colonnade at the last second so the shots slam straight into the vault.
- Blasting open the *Arcade Garden Wall* mid-chase while towing gold, cutting off two `ARMOR` tanks that committed to the main avenue.
- Reaching the barge with 15% HP on Container #3, watching the Mammoth lumber into view down the quay, and deciding whether to extract immediately or repair at HQ for Container #4.

---

## 7. Objectives, Economy & Medals

### Objectives
- **Primary:** Breach the Banca Nazionale vault, deliver at least **1** gold container to the Po River barge, and extract alive.
- **Optional:** Deliver all **4** gold containers.

### Medals (per `docs/contract-ideas.md`)
| Medal | Rating | Requirement |
| --- | --- | --- |
| **Bronze** | Completed | Deliver at least 1 gold container and extract successfully. |
| **Silver** | Professional | Deliver all 4 gold containers and extract. |
| **Gold** | Legendary | Deliver all 4 gold containers, **keep `BOSS_MAMMOTH` alive for the entire heist**, and **leave every part of the bank outside the vault undamaged**. |

### Economy & Partial Payouts
- **Per-container payout:** Each delivered container banks an immediate partial credit reward (e.g., 25% of full contract pool per container, retained even if Vanguard is destroyed on a later trip, matching `Last Cargo`'s partial-earnings philosophy).
- **Completion / Medal Bonuses:** Extracting alive adds an extraction bonus; Silver and Gold medals grant additional credit multipliers.

---

## 8. HUD, Audio & Radio Callouts

### HUD Elements
- **Vault Integrity Bar (Phase 1):** Shows `VAULT WALL: INTACT / CRACKED / BREACHED` with a hint icon indicating Mammoth siege fire is required.
- **Mammoth Status Tag:** Persistent warning badge while vault is closed: `MAMMOTH: KEEP ALIVE (BREACH ASSET)`.
- **Heist Tally:** `GOLD DELIVERED: X / 4` + `EXTRACT READY [E]` prompt once `X >= 1`.
- **Bank Wing Integrity Indicator (Gold Tracking):** Subtle status badge (`BANK EXTERIOR: INTACT` -> `DAMAGED`) so Legendary hunters know immediately if a stray shell clipped a bank wing.

### Radio Callouts (English Source)
- *Player shoots vault directly:* `"Save your ammo, Vanguard. Even Mk5 AP bounces off that alloy. Bring the Mammoth here."`
- *Mammoth HP drops below 50% pre-breach:* `"Watch your fire! If you scrap that Mammoth before the vault opens, this job is dead."`
- *Vault breaches:* `"That did it! Vault is open—four bullion pallets inside. Watch the crossfire and hook one up!"`
- *First delivery:* `"First pallet's on the barge. You can pull out now, or head back in if you've got the nerve."`

### Audio Cues
- Metallic *ricochet ping* when player shells hit the intact `vault_wall`.
- Deep concrete/steel *groan and fracture* on each Mammoth hit against the vault, culminating in a heavy alarm klaxon on breach.

---

## 9. Edge Cases & Anti-Softlock Safeguards

- **Mammoth Killed Before Breach:** Immediate mission failure (`"Breach asset lost — vault cannot be opened"`), retaining any standard combat credits earned, with clear pre-failure warnings at 50% and 25% Mammoth HP.
- **Mammoth Stuck in Narrow Alleys:** The bank approach and patrol ring must maintain at least 3-cell-wide lanes; additionally, `BOSS_MAMMOTH` can crush `brick` walls and `prop` obstacles along its path so it never gets wedged by debris.
- **Container Wedged in Vault Doorway:** Vault entrance is 3 cells wide (cols 18–20) with the 4 containers spaced cleanly inside so a towed container cannot block the remaining 3.
- **Cable Detach Mid-Pursuit:** If the player drops a container (`releaseTowedContainer`) under fire, it remains marked on the minimap/HUD and can be re-hooked at any time; enemies do not destroy gold containers.
- **Accidental Outer-Bank Splash Damage:** Only direct hits or splash on the bank's outer-wing `house2`/`concrete` cells void the Gold medal's "undamaged bank" condition—street props (`lamp`, `car`) outside the bank footprint do not penalize the player.
