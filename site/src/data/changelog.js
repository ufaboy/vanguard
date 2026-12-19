/**
 * Structured release history for BATTLE TANK (/changelog).
 * Newest entries come first.
 *
 * Entry shape:
 * - id: anchor slug ("v4.36.2")
 * - version: SemVer string or null
 * - label: short badge shown in the timeline rail ("v4.36.2")
 * - series: major series bucket ("6" | "5" | "4" | "3" | "2" | "1")
 * - kind: "major" | "feature" | "patch"
 * - date: ISO YYYY-MM-DD release date or null
 * - tag: uppercase area label
 * - title: concise release headline
 * - paragraphs: array of HTML paragraph strings (supports <code>, <em>, <a>)
 */
export const CHANGELOG_ENTRIES = [
  {
    "id": "v6.15.0",
    "version": "6.15.0",
    "label": "v6.15.0",
    "series": "6",
    "kind": "feature",
    "date": "2026-12-19",
    "tag": "COMBAT",
    "title": "Corvettes fire three-round bursts and six-shell barrages",
    "paragraphs": [
      "Corvettes in Hoek van Holland and Nice open fire with both turrets, intercept incoming missiles and reload faster as their hull takes damage. The boss panel shows the current phase and remaining APS charges.",
      "Tank bosses and corvettes keep their defensive systems and combat phases even when a scenario hides the boss panel."
    ]
  },
  {
    "id": "v6.14.2",
    "version": "6.14.2",
    "label": "v6.14.2",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-18",
    "tag": "GAMEPLAY",
    "title": "Barge landings, tank navigation and garage clicks",
    "paragraphs": [
      "Tanks leaving barges in Linz and Hoek van Holland keep their damage and use their usual combat roles. Destroying tanks aboard a barge now earns kill credit, including when the barge sinks.",
      "Enemy tanks yield in narrow passages and reroute around blocked patrol points without teleporting. Units ordered to attack HQ choose firing positions based on their role and the current HQ location.",
      "Garage purchases respond during repairs. The Japanese and Korean walkthroughs now reflect all 40 campaign missions."
    ]
  },
  {
    "id": "v6.14.1",
    "version": "6.14.1",
    "label": "v6.14.1",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-18",
    "tag": "CAMPAIGN",
    "title": "New starting position in Linz",
    "paragraphs": [
      "Mission 9 moves the player spawn, HQ and repair station to the southeast corner of the steelworks. The rail line now extends farther west, and the approaches to HQ have new brick walls and crates."
    ]
  },
  {
    "id": "v6.14.0",
    "version": "6.14.0",
    "label": "v6.14.0",
    "series": "6",
    "kind": "feature",
    "date": "2026-12-18",
    "tag": "CAMPAIGN",
    "title": "The Iron Road expands to 40 missions",
    "paragraphs": [
      "Defend the Linz steelworks against two barge landings in Mission 09. In Mission 25, storm Fort 1881 at Hoek van Holland and intercept the corvette before it escapes into the North Sea.",
      "Existing saves carry completed missions and Hard Mode victories over to the new numbering. Water now extends beyond the battlefield with softer ripples and fading wakes behind moving ships."
    ]
  },
  {
    "id": "v6.13.0",
    "version": "6.13.0",
    "label": "v6.13.0",
    "series": "6",
    "kind": "feature",
    "date": "2026-12-18",
    "tag": "GAMEPLAY",
    "title": "Component Durability for Every Tank",
    "paragraphs": [
      "Every component and module now has durability from 0 to 100. Each 20% lost drops the component one tier: a damaged cannon hits softer and reloads slower, a damaged engine or chassis slows the tank, damaged armour stops less. A damaged frame slows the turret and spreads shots fired on the move.",
      "At 0 a part fails: the cannon cannot fire, a dead engine or chassis immobilises the tank, and a module switches off. Each hit damages exactly one part, chosen by where it lands; mines always hit the chassis.",
      "Repair stations restore all parts for free, the repair drone restores 20 / 35 / 50% of hull and every part by HQ level, and the garage offers paid repairs per item or <em>Repair all</em>. Damaged parts must be repaired before they can be upgraded. The HUD shows module durability next to the tank silhouette.",
      "Enemy tanks follow the same rules: knock out a cannon and the tank retreats to cover, knock out a jammer or cloak and it stops working. Enemy engineers repair their allies. The hidden emergency auto-repair kit has been removed."
    ]
  },
  {
    "id": "v6.12.1",
    "version": "6.12.1",
    "label": "v6.12.1",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-17",
    "tag": "FIX",
    "title": "HQ Stays Visible Next to the Repair Station",
    "paragraphs": [
      "The allied HQ no longer turns translucent while your tank is parked on a nearby repair station."
    ]
  },
  {
    "id": "v6.12.0",
    "version": "6.12.0",
    "label": "v6.12.0",
    "series": "6",
    "kind": "feature",
    "date": "2026-12-17",
    "tag": "GAMEPLAY",
    "title": "Repair Stations Replace the HQ Repair Zone",
    "paragraphs": [
      "Every map now has a two-cell repair station near HQ. Park on its deck to repair and rearm at the same time, and press <code>G</code> there to open the garage. Service starts after a short deployment, and the tank can move between both cells without interrupting it.",
      "Stations can be damaged by blasts on the deck, hits to their raised arms and friendly fire. After 30 seconds without damage they slowly recover. A destroyed station stays passable and can be rebuilt for 500 credits in five seconds. HQ destruction and reconstruction work independently.",
      "The map editor can place repair stations with orientation, durability and destructible settings. The map check now reports coordinates, and map labels got their missing translations."
    ]
  },
  {
    "id": "v6.11.0",
    "version": "6.11.0",
    "label": "v6.11.0",
    "series": "6",
    "kind": "feature",
    "date": "2026-12-17",
    "tag": "BALANCE",
    "title": "Full Ammo Refills at Base and Balanced Campaign Rewards",
    "paragraphs": [
      "Return to base to refill your cannon for free at four shells per second, all the way to full capacity. The garage no longer sells shells. Field pickups and paid supply drops remain available.",
      "Hard and Brutal campaign missions now pay less per regular tank to account for larger waves. Clearing a sector earns roughly the same total across difficulties. Boss rewards and upgrade prices stay the same."
    ]
  },
  {
    "id": "v6.10.1",
    "version": "6.10.1",
    "label": "v6.10.1",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-17",
    "tag": "TOOLING",
    "title": "Release Checks Enforced on Every Commit to Main",
    "paragraphs": [
      "Direct commits to <code>main</code> are now rejected by the pre-commit hook unless they include a version bump and a matching changelog entry; the silent auto-bump was removed, and <code>pnpm run check:release</code> verifies the same rules before opening a PR."
    ]
  },
  {
    "id": "v6.10.0",
    "version": "6.10.0",
    "label": "v6.10.0",
    "series": "6",
    "kind": "feature",
    "date": "2026-12-17",
    "tag": "COMBAT",
    "title": "Gravitational Shell Ballistics & Caliber-Scaled Impact VFX",
    "paragraphs": [
      "Added gravitational ballistic arcs for all direct-fire cannon projectiles (player cannons, enemies, bosses, defense turrets, armored trains, and ships) with automatic zeroing to target distance, low-angle apex capping so cover remains intact, bridge elevation support, out-of-range reticle feedback, and directional heavy-shell ground splash.",
      "Upgraded impact visuals across surfaces and destructibles with a caliber-scaled detonation core (<code>light</code>, <code>normal</code>, and <code>heavy</code> with <code>RAMP_HOT_SMOKE</code>), water geysers, wood splinters, metal sparks, water-tower spray, forest foliage rustle, deflected ricochet tracers, lingering smoke wisps, and a short hull rock impulse on penetrating tank hits.",
      "Disabled Tactical PiP tracking for ammo air drops, centered enemy-clear HQ/factory resupply drops on player-reachable open terrain, and cut in-battle shader and PiP render overhead."
    ]
  },
  {
    "id": "v6.9.2",
    "version": "6.9.2",
    "label": "v6.9.2",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-16",
    "tag": "COMBAT",
    "title": "Expanded ATGM Targeting & Always-Visible Ships",
    "paragraphs": [
      "Expanded player ATGM acquisition and in-flight guidance to target all hostile combat entities in strict tier priority: enemy helicopters, tanks, armored trains &amp; warships, defense turrets, Iron Factories, and the enemy HQ (with Hard Mode LoS/radar visibility checks for trains, turrets, and factories).",
      "Fixed player ATGMs failing to damage Iron Factories on high-altitude top-attack impacts, updated landmark avoidance to ignore the locked factory, and applied full ATGM armor penetration (<code>80%</code>) and missile detonation FX/splash on defense turret hits.",
      "Made barges and corvettes always visible while inside the arena (in 3D, on the minimap, and for ATGM lock-on) so large naval vessels no longer flicker with visibility changes."
    ]
  },
  {
    "id": "v6.9.1",
    "version": "6.9.1",
    "label": "v6.9.1",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-16",
    "tag": "COMBAT",
    "title": "Straight-Line Victory FPV Cannon Shells",
    "paragraphs": [
      "Removed in-flight homing/steering from victory FPV cannon shells so all player cannon shells fly strictly straight — if a shot misses, it misses.",
      "Tightened victory-shot trajectory prediction to use the actual enemy hit radius (<code>hitR</code>) instead of the previous inflated <code>1.15x</code> / <code>1.25x</code> radii."
    ]
  },
  {
    "id": "v6.9.0",
    "version": "6.9.0",
    "label": "v6.9.0",
    "series": "6",
    "kind": "feature",
    "date": "2026-12-16",
    "tag": "AIR SUPPORT",
    "title": "Unified Helicopter Behaviors, Ammo Limits & Thermobaric Dive FPV",
    "paragraphs": [
      "Unified allied and enemy attack helicopters onto a shared <code>HelicopterUnit</code> runtime with pluggable <code>AlliedHelicopterBehavior</code> and <code>EnemyHelicopterBehavior</code> rulesets and a canonical <code>HELICOPTER_BASE</code> profile.",
      "Added finite ammunition to both helicopters (<code>2 / 3 / 4</code> rocket salvos of 4 rockets, <code>20 / 30 / 40</code> autocannon rounds, and <code>0 / 1 / 2</code> APS charges across HQ tiers; enemy helicopters deploy with Tier 2 specs) and rebalanced patrol/engagement radii for both <code>STRIKE_HELI</code> (<code>6.5 / 8.0 / 9.5</code>) and <code>STRIKE_AC130</code> (<code>8.0 / 9.5 / 11.0</code>, tighter orbit and recon radius). Allied gunships no longer fire during approach, prioritize <code>[T]</code> targets, enemy clusters, and heavy armor for rocket salvos with velocity lead and center-ring spread, and fire a final RTB shot at a nearby destructible structure if the patrol timer expires with ammo remaining.",
      "Raised the thermobaric missile (<code>STRIKE_THERMO</code>) cruise altitude to <code>24</code> above map landmarks with a smooth terminal dive onto the target, and updated its Tactical FPV Display feed to track the cruise and dive using the same nose-camera principle as ATGMs."
    ]
  },
  {
    "id": "v6.8.0",
    "version": "6.8.0",
    "label": "v6.8.0",
    "series": "6",
    "kind": "feature",
    "date": "2026-12-16",
    "tag": "SMOKE & MAPS",
    "title": "Visible Tucha-S Smoke Launchers & Realistic Smoke Screen",
    "paragraphs": [
      "Installing the Smoke module now mounts a Tucha-S grenade discharger bank of four tubes on each turret flank of the Vanguard, both on the battlefield and in the garage.",
      "The smoke screen is rebuilt: deploying it fires a salvo of grenades along ballistic arcs that airburst into white aerosol clouds with burning fragments, then a dense billowing cloud drifts with the wind and thins out at the end of its 8-second cover. Gameplay rules (radius, duration, broken enemy locks) are unchanged.",
      "Mobile enemy HQs may now be placed on road tiles, and map validation no longer flags them as road obstructions."
    ]
  },
  {
    "id": "v6.7.1",
    "version": "6.7.1",
    "label": "v6.7.1",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-16",
    "tag": "COMBAT & CAMPAIGN",
    "title": "Destructible Loot Containers & Campaign Map Refinements",
    "paragraphs": [
      "Shipping containers (<code>TileType.CONTAINER</code>) now have <code>2 HP</code> (2 hits from standard <code>Mk1–Mk3</code> cannons, 4 rounds from rapid autocannons, or 1 hit from heavy <code>Mk4–Mk5</code> shells and blasts) and can be crushed on contact by standard/heavy tanks (mass &ge; 90, non-hover), <code>DOZER_BLADE</code> carriers, and bosses with a brief impact slowdown for non-dozer tanks. Destroyed containers clear cleanly with steel sparks, drop one field Power-Up from the supply cache pool at the container center, and are recognized as breachable obstacles by enemy AI and pathfinding.",
      "Updated terrain, cover, and layout details across 22 campaign sectors (Sectors 1–15, 28–29, and 33–37)."
    ]
  },
  {
    "id": "v6.7.0",
    "version": "6.7.0",
    "label": "v6.7.0",
    "series": "6",
    "kind": "feature",
    "date": "2026-12-15",
    "tag": "DRONES & HQ SUPPORT",
    "title": "Recon Drone Overhaul, Turret Drone Bay & Automatic HQ Repair Drone",
    "paragraphs": [
      "Rebalanced the <strong>Tactical Recon Drone</strong> to 3x smaller scale, slower flight speeds, doubled altitude, and a 16s battery timer starting at launch with full-flight enemy reveal across approach, orbit, and return. The FPV monitor now holds a steady view of the target zone center, highlights detected targets with sky-blue corner brackets, and displays a live battery bar.",
      "Added a turret-mounted recon drone bay and docked drone mesh to the player tank (automatically hidden while the drone is deployed), alongside conditional ATGM pod visibility in both combat and the Garage.",
      "Added an automatic <strong>HQ Repair Drone</strong> that launches from the living allied HQ when you enter the base repair zone to restore hull HP, subsystems, armor panels, and base ammo at standard base rates while keeping serious component breakdowns for the Garage or <code>[1]</code>. Pressing <code>[1]</code> near HQ promotes the hovering base drone in-place instead of spawning a second drone."
    ]
  },
  {
    "id": "v6.6.0",
    "version": "6.6.0",
    "label": "v6.6.0",
    "series": "6",
    "kind": "feature",
    "date": "2026-12-15",
    "tag": "GARAGE & AIR SUPPORT",
    "title": "Garage Service Bay Redesign, Live Tank Blueprint & AC-130 Target Lock",
    "paragraphs": [
      "The Garage sidebar now looks like a vehicle service bay instead of a dashboard: component plates with icons and stamped tiers sit around a hazard-taped schematic, consumables live in a compact five-slot ammo rack with a large stock readout and a one-line buy button, and HQ Command upgrades are listed as single-column equipment bays without section headers. Both tabs fit without scrolling on landscape desktop screens.",
      "The tank schematic is now drawn from your installed components: every Cannon, Armor, Chassis, Radar, Frame and Engine tier changes its part of the blueprint (longer and twin barrels, ERA and slat armor, articulated tracks, truss frames, turbine engine decks, radar domes), installed APS, ATGM and smoke modules appear on the hull, and the selected component is highlighted.",
      "The <strong>AC-130 Spooky</strong> now locks a target inside its loiter zone, slews its gun toward it at a limited rate (<code>gunSlewRate</code>) and only fires once on target; the tactical PiP feed marks visible enemies, enemy trains, ships and defense turrets in the zone and highlights the locked one."
    ]
  },
  {
    "id": "v6.5.0",
    "version": "6.5.0",
    "label": "v6.5.0",
    "series": "6",
    "kind": "feature",
    "date": "2026-12-15",
    "tag": "NAVAL COMBAT & CAMPAIGN",
    "title": "Patrolling Corvette Boss on Sector 32 & Mammoth Relocation",
    "paragraphs": [
      "Sector 32 (<em>Nice: Côte d'Azur</em>) now features a patrolling enemy <strong>Corvette</strong> boss cruising along the eastern sea lane from mission start with both bow direct-fire cannon (line-of-sight targeting) and aft indirect artillery salvo battery enabled; victory requires clearing all waves and sinking the Corvette (<code>requiredShips</code> in <code>skirmish.js</code>), alongside updated map layout and spawn/HQ positions.",
      "Relocated the rebuilt <strong>Mammoth MK-V</strong> sector boss to Sector 31 (<em>Provence Lavender</em>), updated campaign briefings and rosters across all locales, and removed the rigid <code>gameplay_hq_cover</code> map-validation check."
    ]
  },
  {
    "id": "v6.4.1",
    "version": "6.4.1",
    "label": "v6.4.1",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-15",
    "tag": "COMBAT & TERRAIN",
    "title": "Defense Turret Tile Occupancy & HQ Projectile Fix",
    "paragraphs": [
      "Assigned live defense turrets their own <code>TileType.TURRET</code> object-layer tile so pathfinding, projectile line-of-sight, minimap rendering, and engineer fortifications treat turret cells as occupied and never build brick walls over active turrets.",
      "Fixed 3D tall-obstacle collision in <code>projectiles.js</code> intercepting ground-level shells (<code>flightY &lt;= 2.2</code>) on <code>ENEMY_BASE</code> and <code>BASE</code> cells without dealing damage, and added damage handling for elevated/diving ordnance hitting HQ cells."
    ]
  },
  {
    "id": "v6.4.0",
    "version": "6.4.0",
    "label": "v6.4.0",
    "series": "6",
    "kind": "feature",
    "date": "2026-12-15",
    "tag": "AIR SUPPORT",
    "title": "Allied Attack Helicopter, FPV Display & 3D Landmark Collisions",
    "paragraphs": [
      "Added the <strong>Attack Helicopter</strong> allied air support (unlocked at Sergeant rank): deploys straight to your tank's sector, patrols around you (20s/25s/30s across an 8/10/12-cell radius), engages ground targets and enemy gunships with its chin autocannon and unguided rocket salvos, and upgrades through a 3-tier HQ Tree node. Enemy Strikers, MLRS turrets, and Jammers counter it with SAMs and ECM, while AC-130 Spooky keeps its invulnerable high-altitude orbit with an expanded 10/12/14-cell radius.",
      "Reordered Air Recon Optics cards and hotkeys <code>1</code>–<code>5</code> to match rank unlock order, unified the side monitor under <strong>FPV Display</strong> with steady nose-cam optics for the allied gunship, increased helicopter turn speed by ~15%, and added 3D landmark and tall-building collisions for ordnance, missiles, and low-flying aircraft."
    ]
  },
  {
    "id": "v6.3.1",
    "version": "6.3.1",
    "label": "v6.3.1",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-15",
    "tag": "VISUALS",
    "title": "Service-Worn Bridges and Defense Turrets",
    "paragraphs": [
      "Road bridges now use their own weathered, grime-darkened stone, so parapets and coping no longer glare over the river; other landmarks keep their palette.",
      "The railway bridge and all three defense turrets (cannon, howitzer, MLRS) get a darker, low-metallic service finish that no longer mirrors the bright sky, darker concrete barbettes, and baked vertex ambient occlusion."
    ]
  },
  {
    "id": "v6.3.0",
    "version": "6.3.0",
    "label": "v6.3.0",
    "series": "6",
    "kind": "feature",
    "date": "2026-12-15",
    "tag": "COMBAT & HUD",
    "title": "Universal Tactical PiP Monitor & Mine Proximity Detector",
    "paragraphs": [
      "Upgraded the desktop-only PiP side monitor (25% viewport width) into a unified <strong>Tactical Feed</strong> supporting ATGM, Thermobaric Missiles, Bomber and Air Drop runs, the AC-130 Gunship (port-side cannon camera with phosphor-green FLIR styling and firing recoil), and the Recon Drone gimbal, complete with priority conflict resolution, smooth coast-to-stop braking, and a 1-second post-impact hold.",
      "Added a 3-tier <strong>Mine Proximity Detector</strong> HUD and audio alert (<code>FAR</code> / <code>NEAR</code> / <code>DANGER</code>) with expanded 5-cell hidden mine detection and approximate mine-zone overlays on the minimap."
    ]
  },
  {
    "id": "v6.2.2",
    "version": "6.2.2",
    "label": "v6.2.2",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-15",
    "tag": "COMBAT",
    "title": "ATGM Vertical Cold Launch & Steep Top-Attack Dive",
    "paragraphs": [
      "Reduced ATGM flight speeds by ~20% (player ATGM to <code>9</code>, enemy ATGM to <code>10</code>) for clearer missile tracking and counterplay while keeping lifetimes unchanged.",
      "Player ATGMs now perform a VLS-style vertical cold launch above the turret, smoothly transition to a higher cruise altitude of <code>5</code>, and execute a steep ~70&deg; terminal top-attack dive at constant 3D speed, with matching 3D exhaust FX and PiP/FPV camera pitch tracking."
    ]
  },
  {
    "id": "v6.2.1",
    "version": "6.2.1",
    "label": "v6.2.1",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-15",
    "tag": "VISUALS",
    "title": "Service-Worn Ship Paint",
    "paragraphs": [
      "Repainted the barge and corvette in darker, in-service colours: the corvette now wears one matte haze grey on hull and superstructure, while the barge gets grimy cream, faded deck green and brown oxide.",
      "Baked vertex ambient occlusion into the ship paint, with a light darkening at the waterline, so seams, superstructure bases and deck fittings read without any runtime cost."
    ]
  },
  {
    "id": "v6.2.0",
    "version": "6.2.0",
    "label": "v6.2.0",
    "series": "6",
    "kind": "feature",
    "date": "2026-12-15",
    "tag": "COMBAT & HUD",
    "title": "ATGM Seeker Picture-in-Picture Camera Monitor",
    "paragraphs": [
      "Replaced the fullscreen ATGM chase camera with a nose-mounted 16:9 Picture-in-Picture seeker monitor on the right side of the battlefield HUD, allowing players to watch the missile's flight while keeping full tank control at normal <code>1.0x</code> combat speed.",
      "Enabled the ATGM seeker feed by default (toggleable with <code>[V]</code> or in Settings), styled with a tactical reticle, scanlines, vignette, <code>LIVE</code> / <code>ECM JAMMED</code> status badges, and instant close on impact, while preserving the fullscreen slow-motion chase camera for the final victory cannon shell.",
      "Added translations for all new seeker monitor and settings strings across all 7 extra locales (<code>de</code>, <code>es</code>, <code>fr</code>, <code>ja</code>, <code>ko</code>, <code>pl</code>, <code>pt-BR</code>)."
    ]
  },
  {
    "id": "v6.1.8",
    "version": "6.1.8",
    "label": "v6.1.8",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-15",
    "tag": "COMBAT & CODEX",
    "title": "AC-130 Mine Detonation, Boss Spawning, Air Support Models, and Codex Fixes",
    "paragraphs": [
      "Updated <code>ExplosionsController</code> (<code>detonateExplosionAt</code> and <code>detonateThermobaricAt</code>) and air-to-ground impact clamping in <code>projectiles.js</code> so AC-130 shells and other explosive impacts reliably detonate land mines in range.",
      "Unblocked sector boss spawning in <code>skirmish.js</code> when all encounter waves are cleared while an Iron Factory is still intact (destroying remaining factories is still required for victory).",
      "Fixed the producer Codex crash caused by stale <code>SURFACE_TYPES.WATER</code> references after renaming to <code>DEEP_WATER</code>, added air support previews in Codex, and refined the AC-130, bomber, and repair drone 3D models (fixed cylinder axes for horizontal engine nacelles, propeller discs, and drone parts; replaced the bomber cockpit box with a low tinted canopy, dark intake faces, and recessed nozzle glow; and added framed C-130 flight-deck glazing on the AC-130)."
    ]
  },
  {
    "id": "v6.1.7",
    "version": "6.1.7",
    "label": "v6.1.7",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-15",
    "tag": "COMBAT FIX",
    "title": "Fix Thermobaric Detonation Crash",
    "paragraphs": [
      "Removed an unused <code>sourceWeapon</code> reference accidentally introduced in <code>ExplosionsController.detonateThermobaricAt</code> that threw a <code>ReferenceError</code> and froze the game loop whenever a thermobaric shell detonated."
    ]
  },
  {
    "id": "v6.1.6",
    "version": "6.1.6",
    "label": "v6.1.6",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-15",
    "tag": "AIR SUPPORT",
    "title": "AC-130 Targeting for Enemy Armored Trains and Ships",
    "paragraphs": [
      "Updated <code>AirSupportController.pickAc130Target</code> so AC-130 Spooky now targets live enemy armored train units and enemy ships (including Corvettes, prioritizing live ship turrets in range before falling back to the hull) alongside ground enemies."
    ]
  },
  {
    "id": "v6.1.5",
    "version": "6.1.5",
    "label": "v6.1.5",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-15",
    "tag": "MAPS & VALIDATION",
    "title": "Unified Map Validator, Battlefield Map Fixes, and Vltava Supply Crates",
    "paragraphs": [
      "Added a unified map validation suite (<code>scripts/validate-maps.mjs</code> and <code>scripts/map-validation/</code>) covering terrain schema, layer compatibility, road/rail/bridge geometry, prop and decal placement rules, gameplay connectivity, and cross-file manifest consistency, wired into <code>pnpm run check:maps</code> and <code>pnpm run lint</code>.",
      "Fixed layer compatibility, road stubs and rail crossings, prop/decal overlaps, lamp orientations, blocked spawn/patrol waypoints, and removed the unused <code>fortifyPerimeter</code> flag across campaign, contract, and survival maps.",
      "Replaced fixed power-up drops with standard supply crates (<code>boxes</code>) on the <code>Vltava Rail Escort</code> contract map."
    ]
  },
  {
    "id": "v6.1.4",
    "version": "6.1.4",
    "label": "v6.1.4",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-15",
    "tag": "GARAGE & CAMPAIGN",
    "title": "Post-Battle Garage Lock, HQ Upgrade Persistence, and Campaign Map Polish",
    "paragraphs": [
      "Blocked opening the field garage during victory, defeat, and pause screens (and closed it automatically if a mission ends) so players can no longer open the garage outside the allied base repair zone after a battle finishes.",
      "Fixed <code>upgradeHqNode</code> outside active combat so HQ upgrades persist to <code>playerSave.hqTree</code> instead of deducting credits without saving the upgrade.",
      "Polished terrain, structures, and decals across 8 campaign maps (Missions 18, 20–23, 25–26, and 28 Versailles) and updated the Mission 28 objective text and localizations."
    ]
  },
  {
    "id": "v6.1.3",
    "version": "6.1.3",
    "label": "v6.1.3",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-14",
    "tag": "CAMPAIGN",
    "title": "Defense Turret Line-of-Sight Map Fixes and Editor Guardrails",
    "paragraphs": [
      "Cleared overlapping wall and prop tiles beneath authored defense turrets across 10 campaign maps (including Mission 5 Dolomites Pass) so <code>Cannon Bastion</code> and <code>Hydra MLRS Battery</code> turrets acquire line of sight and fire properly.",
      "Updated the 3D Map Editor so placing a defense turret clears any underlying grid object and painting an object removes any turret on that cell, preserved <code>turret</code> entries in <code>bake-map.mjs</code>, and added a lint check rejecting turret/object overlaps.",
      "Fixed <code>Hydra MLRS Battery</code> rocket spawn offset to prevent diagonal self-detonation and kept shared surface meshes intact when initializing defense turrets."
    ]
  },
  {
    "id": "v6.1.2",
    "version": "6.1.2",
    "label": "v6.1.2",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-14",
    "tag": "AIR SUPPORT",
    "title": "AC-130 Factory Targeting and Air Strike Damage Against Structures",
    "paragraphs": [
      "Added live <code>Iron Factory</code> structures to AC-130 Spooky target selection at Priority 3 (after enemy tanks and defense turrets, alongside Enemy HQs).",
      "Increased <code>AIR_BOMB</code> and <code>Thermobaric Missile</code> damage against <code>Iron Factory</code> structures (24 / ~45) and Enemy HQs (8 / ~16)."
    ]
  },
  {
    "id": "v6.1.1",
    "version": "6.1.1",
    "label": "v6.1.1",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-14",
    "tag": "CAMPAIGN",
    "title": "Resupply Air Drop Near Standing Iron Factories",
    "paragraphs": [
      "Fixed the clear-field resupply Air Drop failing to trigger on industrial campaign missions where Enemy HQs were replaced by <code>Iron Factory</code> structures; the drop now lands near a standing factory once all enemy tanks are eliminated."
    ]
  },
  {
    "id": "v6.1.0",
    "version": "6.1.0",
    "label": "v6.1.0",
    "series": "6",
    "kind": "feature",
    "date": "2026-12-14",
    "tag": "CAMPAIGN & EDITOR",
    "title": "Iron Factories, Wave Routing, and Editor-Authored Defense Turrets",
    "paragraphs": [
      "Added destructible <code>Iron Factory</code> structures across all seven industrial campaign missions (replacing former Enemy HQs on industrial maps) with animated gates, configurable editor production, and wave routing that deploys 1–3 tanks per wave directly from live factories.",
      "Made all three defense turret types (<code>Cannon Bastion</code>, <code>Howitzer Redoubt</code>, and <code>Hydra MLRS Battery</code>) first-class placeable, movable, and rotatable objects in the 3D Map Editor (<code>terrain.turret</code>), and removed automatic HQ turret and perimeter concrete generation.",
      "Updated the Enemy HQ with the Overlord model, varied barge container colors, and refined campaign maps."
    ]
  },
  {
    "id": "v6.0.3",
    "version": "6.0.3",
    "label": "v6.0.3",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-14",
    "tag": "MAPS",
    "title": "Smooth Gravel Roads, Ground Under Buildings, and Lake Garda Barge Traffic",
    "paragraphs": [
      "Smoothed <code>gravel_road</code> overlay curves to follow wheel ruts without square inner corners, and extended gravel roads across map boundaries in both the game and map editor.",
      "Standardized underlying terrain to <code>GROUND</code> beneath all houses and 3D landmark footprints across campaign, contract, and survival maps.",
      "Added periodic container barge traffic along the Lake Garda channel in Campaign Mission 4."
    ]
  },
  {
    "id": "v6.0.2",
    "version": "6.0.2",
    "label": "v6.0.2",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-14",
    "tag": "PROGRESSION",
    "title": "Rebalanced Rank Progression and Air Support Unlocks",
    "paragraphs": [
      "Increased Service XP thresholds across the 10-rank ladder so reaching the top rank (<em>Vanguard Marshal</em>, 27,500 XP) paces through roughly 30 missions on Brutal difficulty instead of ~16.",
      "Moved the <code>AC-130 Spooky</code> air support unlock from Major to Captain (9,000 XP) so all air strike variants unlock by around Mission 11–12 on Brutal."
    ]
  },
  {
    "id": "v6.0.1",
    "version": "6.0.1",
    "label": "v6.0.1",
    "series": "6",
    "kind": "patch",
    "date": "2026-12-13",
    "tag": "WORKSHOP",
    "title": "Workshop Page Fix and Localized Layout",
    "paragraphs": [
      "Fixed the Workshop page failing to load after terrain format validation pulled in a <code>three</code> import without an import map, by moving pure roof-neighbor layout logic into a standalone module.",
      "Moved Workshop onto the shared localized site layout with the language switcher, standard footer, and a centered empty-state prompt when no custom maps are saved yet."
    ]
  },
  {
    "id": "v6.0.0",
    "version": "6.0.0",
    "label": "v6.0.0",
    "series": "6",
    "kind": "major",
    "date": "2026-12-13",
    "tag": "CONTRACTS",
    "title": "Four New Contracts, Ships and a Redesigned Contracts Page",
    "paragraphs": [
      "Four new contracts each have their own map. Lure the Mammoth into breaking open a vault in <em>The Italian Job</em>, switch tracks for a runaway train in <em>Dead Man’s Train</em>, operate pumps and sluices to save cargo in <em>The Flood</em>, and recover a flight recorder before the enemy carrier escapes in <em>Black Box</em>.",
      "The redesigned Contracts page shows each operation’s briefing, objective and progress. <em>Last Cargo</em> and <em>Vltava Rail Escort</em> return alongside the four new missions. Five unused contract maps were retired.",
      "Map authors can place 3D barges and corvettes on water. Both can back through narrow channels, reverse on patrol and follow a convoy in reverse. Barges can carry cargo.",
      "The Producer Editor now lets you edit waves on custom maps, Campaign maps and <em>Vltava Rail Escort</em> while preserving patrol routes, starting positions and spawn order. Workshop saves retain individual entrances and unit order. Workshop maps without waves start with a scout again. Gravel is back in the editor palette.",
      "Every mode now runs on the scenario system. Combat waits for setup to finish, and Survival waves can no longer skip a pending boss. Contract enemy totals account for difficulty, bosses, the carrier and reinforcements.",
      "The victory camera now catches the final enemy’s explosion. In <em>Vltava Rail Escort</em>, the defeat screen correctly reports the loss of the allied train.",
      "Tanks are less likely to snag on tile boundaries. The tank engine is quieter, and objects without a dedicated impact sound now use the armor hit sound."
    ]
  },
  {
    "id": "v5.9.2",
    "version": "5.9.2",
    "label": "v5.9.2",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-12",
    "tag": "TERRAIN",
    "title": "Road Junctions Beside Level Crossings",
    "paragraphs": [
      "A road junction right next to a railroad crossing no longer rounds its corner as if the road turned there: the road that continues across the tracks now counts as connected, so the junction draws as a proper T. Fixed on every map with such crossings and in the map editor's 3D view."
    ]
  },
  {
    "id": "v5.9.1",
    "version": "5.9.1",
    "label": "v5.9.1",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-12",
    "tag": "SITE",
    "title": "Workshop Link in the Site Footer",
    "paragraphs": [
      "The site footer now links to the <em>Workshop</em>, next to the other game modes, on every page and in every language."
    ]
  },
  {
    "id": "v5.9.0",
    "version": "5.9.0",
    "label": "v5.9.0",
    "series": "5",
    "kind": "feature",
    "date": "2026-12-12",
    "tag": "WORKSHOP",
    "title": "Workshop: Create, Share and Play Custom Maps",
    "paragraphs": [
      "The main menu has a new <em>Workshop</em>: a library of your own maps with previews, kept in your browser. Create a map in the editor, then play it straight from the library without touching your campaign progress.",
      "Share maps as a link or a <em>.btmap</em> file. Opening a shared link adds the map to your library, and opening it again reuses the saved copy instead of making a duplicate.",
      "The map editor now opens on its own page with a floating cell inspector and an enemy waves panel. Custom battles currently use extermination rules."
    ]
  },
  {
    "id": "v5.8.1",
    "version": "5.8.1",
    "label": "v5.8.1",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-12",
    "tag": "AUDIO",
    "title": "Quieter Player Tank Driving Sound",
    "paragraphs": [
      "The engine-and-tracks sound of your tank is now about 50% quieter so it no longer drowns out combat audio."
    ]
  },
  {
    "id": "v5.8.0",
    "version": "5.8.0",
    "label": "v5.8.0",
    "series": "5",
    "kind": "feature",
    "date": "2026-12-12",
    "tag": "AUDIO",
    "title": "New Combat Sounds and Boss Approach Warning",
    "paragraphs": [
      "Most battlefield audio has been replaced with new recordings: cannon and heavy cannon shots, a dedicated howitzer blast, ATGM launch and in-flight motor, flamethrower, armour and masonry impacts, explosions, tank destruction with debris, and a new building collapse sound when houses and walls come down.",
      "Your tank now has an engine-and-tracks sound that stays silent at a standstill and rises with speed. Attack helicopters, the strategic bomber and the AC-130 gunship have their own engine and flyby sounds; the bomber's flyby peaks right as it passes over you.",
      "Objects without a dedicated sound — crates, rolling stock, containers, water towers, hedgehogs — share a new generic impact, and armour ricochets no longer sound like explosions. The APS intercept and the out-of-ammo click are new as well.",
      "Bosses no longer appear out of nowhere: a 9-second <em>boss approaching</em> countdown warns you first, backed by new boss intro music that peaks as the boss enters."
    ]
  },
  {
    "id": "v5.7.13",
    "version": "5.7.13",
    "label": "v5.7.13",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-12",
    "tag": "TOOLING",
    "title": "Slimmer Agent Guide and Tracked Developer Docs",
    "paragraphs": [
      "Trimmed <code>AGENTS.md</code> to the rules most tasks need and moved release/versioning and 3D-model rules into <code>docs/release-workflow.md</code> and <code>docs/3d-models.md</code>.",
      "The <code>docs/</code> folder is no longer ignored, so architecture, gameplay reference, and workflow guides now ship with the repository."
    ]
  },
  {
    "id": "v5.7.11",
    "version": "5.7.11",
    "label": "v5.7.11",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-11",
    "tag": "GAMEPLAY",
    "title": "Increase Default Player HQ Durability to 100 HP",
    "paragraphs": [
      "Raised the default <code>baseMaxHp</code> for vulnerable player Command Bases from <code>1</code> to <code>100</code> (<code>DEFAULT_BASE_MAX_HP</code> in <code>public/src/game/levels.js</code>) across Campaign missions and Contracts.",
      "The <code>HQ_FORTIFICATION</code> upgrade now scales HQ durability meaningfully (<code>100</code> / <code>125</code> / <code>150</code> HP), while Survival mode retains its invulnerable Command Base."
    ]
  },
  {
    "id": "v5.7.10",
    "version": "5.7.10",
    "label": "v5.7.10",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-11",
    "tag": "GAMEPLAY",
    "title": "Fix Paris Survivor & Sky Hammer Medals and Instant Medal Persistence",
    "paragraphs": [
      "Fixed <strong>Paris Survivor</strong> (<code>survival_veteran</code>) and Survival/Contract medal progression by persisting career medals, <code>medalProgress</code>, Service XP, and achievements to <code>campaignSaveRepo</code> instead of ephemeral mode saves.",
      "Fixed <strong>Sky Hammer</strong> (<code>sky_hammer</code>) for AC-130 Gunship strikes by propagating <code>isAirSupport</code> and <code>airStrikeId</code> in <code>spawnProjectile()</code> and ground-impact <code>detonateExplosionAt()</code>.",
      "Added live mid-battle medal evaluation (<code>createLiveMedalSession()</code>) so medals, tier-ups, and Service XP are saved immediately when earned (with an in-battle banner and no double-counting at debriefing), and removed the victory gate from <strong>Exploit the Gap</strong>."
    ]
  },
  {
    "id": "v5.7.9",
    "version": "5.7.9",
    "label": "v5.7.9",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-11",
    "tag": "UI",
    "title": "Fix Survival Garage Prompt & Wave Bar Overlap",
    "paragraphs": [
      "Grouped <code>#garage-prompt</code> and <code>#contract-action-bar</code> inside a shared <code>#bottom-prompt-stack</code> flex-column container in <code>public/battlefield.html</code> and <code>public/src/main.js</code>.",
      "When standing near HQ during Survival intermission (or when both contextual bars are visible), the garage prompt and wave action bar now stack vertically without overlapping."
    ]
  },
  {
    "id": "v5.7.8",
    "version": "5.7.8",
    "label": "v5.7.8",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-11",
    "tag": "GAMEPLAY",
    "title": "Persistent Land Mines Without Expiration Timer",
    "paragraphs": [
      "Removed the 45-second expiration timer (<code>LAND_MINE.LIFE_SEC</code>) from land mines so air-dropped, sapper, boss, and map mines remain active until detonated or the sector ends.",
      "Cleaned up mine lifetime tracking in <code>ExplosionsController</code> and removed the redundant <code>life: Infinity</code> override for map mines in <code>sector-loader.js</code>."
    ]
  },
  {
    "id": "v5.7.7",
    "version": "5.7.7",
    "label": "v5.7.7",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-11",
    "tag": "UI",
    "title": "Prominent Top-Right Language Switcher",
    "paragraphs": [
      "Moved the language selector (<code>details.lang-menu</code>) out of the footer into a prominent top-right position across all localized pages.",
      "Enlarged the switcher button and dropdown menu, added high-contrast dark styling with amber accents, and displayed the full active language name for immediate visibility."
    ]
  },
  {
    "id": "v5.7.6",
    "version": "5.7.6",
    "label": "v5.7.6",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-11",
    "tag": "TOOLING",
    "title": "Automated Rule & Catalog Linting and Streamlined Agent Docs",
    "paragraphs": [
      "Moved enforceable engineering rules (i18n completeness, English-only source, zero-bundler/Astro checks, visual/terrain invariants, UTF-8/BOM safety, tracked assets, and catalog invariants) into <code>scripts/lint-rules.mjs</code> and <code>scripts/lint-catalog.mjs</code>.",
      "Added <code>scripts/release.mjs</code> and production release guards in <code>scripts/deploy.mjs</code>, and split <code>AGENTS.md</code> into concise core rules with dedicated architecture and gameplay reference docs."
    ]
  },
  {
    "id": "v5.7.5",
    "version": "5.7.5",
    "label": "v5.7.5",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-11",
    "tag": "AIR SUPPORT",
    "title": "HQ Repair Drone Launch & Survival Air Drop Charges",
    "paragraphs": [
      "Updated the Air Repair Drone to launch from and return to the player's live Command HQ instead of spawning off-map, and blocked deployment when no live Allied HQ is present.",
      "Updated player-called Supply Air Drops in Survival mode to also restore <code>+1</code> Repair Drone charge alongside shells and Smoke Screen charges."
    ]
  },
  {
    "id": "v5.7.4",
    "version": "5.7.4",
    "label": "v5.7.4",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-11",
    "tag": "RADAR",
    "title": "Extended Player Radar & Cover Penetration",
    "paragraphs": [
      "Increased player radar detection ranges across all five tiers (<code>R1</code>–<code>R5</code>) to <code>16</code>, <code>20</code>, <code>24</code>, <code>28</code>, and <code>32</code> cells, and boosted through-obstacle cover penetration on <code>R2</code>–<code>R5</code> to <code>3</code>, <code>6</code>, <code>9</code>, and <code>12</code> cells."
    ]
  },
  {
    "id": "v5.7.3",
    "version": "5.7.3",
    "label": "v5.7.3",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-11",
    "tag": "SURVIVAL",
    "title": "Survival Wave Clear Bonus & Larger Timer",
    "paragraphs": [
      "Moved the Survival bonus from pressing the early wave call button to clearing the current wave before the next wave timer expires, scaled to <code>$500 + $75 × wave</code>, while keeping <code>[N]</code> available to skip the intermission countdown.",
      "Made the Survival next-wave countdown larger and easier to read in both the main HUD badge and the intermission action ring."
    ]
  },
  {
    "id": "v5.7.2",
    "version": "5.7.2",
    "label": "v5.7.2",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-10",
    "tag": "SURVIVAL",
    "title": "Invulnerable Survival HQ",
    "paragraphs": [
      "Removed HQ durability from Survival mode: the allied Field Garage in central Paris is now invulnerable, its HP bar and auto-repair mechanics are removed, and the <code>HQ_FORTIFICATION</code> upgrade is hidden in Survival."
    ]
  },
  {
    "id": "v5.7.1",
    "version": "5.7.1",
    "label": "v5.7.1",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-10",
    "tag": "SURVIVAL",
    "title": "Survival HQ APS Rearm",
    "paragraphs": [
      "In Survival mode, the allied Command Base HQ repair zone now replenishes up to <code>2</code> APS intercept charges at the same interval as ATGM resupply (<code>3.0s</code> per charge) when the APS module is installed."
    ]
  },
  {
    "id": "v5.7.0",
    "version": "5.7.0",
    "label": "v5.7.0",
    "series": "5",
    "kind": "feature",
    "date": "2026-12-10",
    "tag": "SEO & LOCALIZATION",
    "title": "Mission & Boss SEO Pages, Auto-Sitemap & Polish (pl)",
    "paragraphs": [
      "Added dedicated localized pages for all 38 Campaign missions (<code>/campaign/&lt;slug&gt;</code>) and all 4 Sector Bosses (<code>/enemies/mammoth</code>, <code>hydra</code>, <code>inferno</code>, <code>titan</code>) with live stats, component loadouts, enemy rosters, and cross-links from <code>/campaign</code>, <code>/campaign/walkthrough</code>, and <code>/enemies</code>.",
      "Replaced the static <code>sitemap.xml</code> with build-time generation (<code>457</code> URLs with <code>hreflang</code> alternates and git-derived <code>lastmod</code> dates), removed <code>Placeholder Mission</code> stubs from the Campaign page, and added descriptive <code>alt</code> text on Contract cards.",
      "Added full Polish (<code>pl</code>) localization across the battlefield UI and all static pages under <code>/pl/</code>, plus a non-intrusive browser-language suggestion banner on static pages that preserves automatic browser-language detection for the battlefield."
    ]
  },
  {
    "id": "v5.6.3",
    "version": "5.6.3",
    "label": "v5.6.3",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-10",
    "tag": "SURVIVAL",
    "title": "Survival Wave Size Tuning",
    "paragraphs": [
      "Reduced enemy count by <code>2</code> across every Survival wave — including preset waves, endless escalation waves, and boss escort squads — to smooth out wave pacing."
    ]
  },
  {
    "id": "v5.6.2",
    "version": "5.6.2",
    "label": "v5.6.2",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-10",
    "tag": "SURVIVAL",
    "title": "Survival HQ Durability & Auto-Repair",
    "paragraphs": [
      "Gave the Survival Field Garage HQ a <code>120 HP</code> base durability pool (scaling up to <code>180 HP</code> with <code>HQ Fortification</code>) and continuous <code>1 HP/s</code> auto-repair while intact.",
      "Added a live <code>+1/s</code> repair indicator to the <code>FIELD GARAGE</code> HUD bar along with subtle green repair sparks on the HQ while regenerating."
    ]
  },
  {
    "id": "v5.6.1",
    "version": "5.6.1",
    "label": "v5.6.1",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-10",
    "tag": "GAMEPLAY",
    "title": "Enemy-Destroyed Supply Crates Drop Loot",
    "paragraphs": [
      "Supply crates (<code>BOXES</code>) now drop tactical power-ups whenever they are destroyed by enemies — via gunfire, explosions, or tank/boss crushing — matching the behavior when destroyed by the player.",
      "Centralized box loot spawning inside <code>destroyTileCell()</code> so every destruction path produces consistent drops."
    ]
  },
  {
    "id": "v5.6.0",
    "version": "5.6.0",
    "label": "v5.6.0",
    "series": "5",
    "kind": "feature",
    "date": "2026-12-10",
    "tag": "SURVIVAL",
    "title": "Pure Endless Survival & Revised Boss Schedule",
    "paragraphs": [
      "Removed the 20-minute holdout cutoff, victory pause, and Overtime split so Survival runs as a pure endless mode from <code>00:00</code> with an elapsed survival timer and updated HUD, modals, and static guide pages across all locales.",
      "Moved the first Sector Boss to <code>Wave 14</code> (<code>15:10</code> at the 70s wave pace) with subsequent bosses every <code>5</code> waves (<code>MAMMOTH</code> → <code>HYDRA</code> → <code>INFERNO</code> → <code>TITAN</code>, at least <code>5m 50s</code> apart at normal pace), replaced Wave 8 with a regular wave, set post-Wave-15 regular wave growth to <code>+1</code> tank per wave, and removed <code>ARMOR</code>, <code>STRIKER</code>, and <code>JAMMER</code> from base boss escorts."
    ]
  },
  {
    "id": "v5.5.8",
    "version": "5.5.8",
    "label": "v5.5.8",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-10",
    "tag": "RENDERING",
    "title": "Fix Discovered Land Mine 3D Mesh Visibility",
    "paragraphs": [
      "Fixed a material-sharing bug in <code>createLandMineMesh()</code> where hidden land mines zeroed out the opacity of shared <code>PropModels</code> materials, leaving already discovered mines visible only as a red ring without their 3D mine body.",
      "Cloned <code>LAND_MINE</code> materials per mine instance with proper resource ownership and added a procedural fallback mesh when <code>PropModels</code> is not yet loaded."
    ]
  },
  {
    "id": "v5.5.7",
    "version": "5.5.7",
    "label": "v5.5.7",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-09",
    "tag": "SURVIVAL",
    "title": "Survival Mode Pacing, Wave Curve & Reward Rebalance",
    "paragraphs": [
      "Increased Survival wave interval from <code>60s</code> to <code>70s</code> and added an overlap guard so the next timed wave waits while a Sector Boss is alive or more than <code>8</code> enemies remain active on the field.",
      "Smoothed early wave compositions (Waves 3–7), pushed the first Attack Helicopter raid back from <code>4:00</code> to <code>6:00</code>, and increased wave completion rewards from <code>250 + 50×wave</code> to <code>400 + 75×wave</code> credits."
    ]
  },
  {
    "id": "v5.5.6",
    "version": "5.5.6",
    "label": "v5.5.6",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-09",
    "tag": "GARAGE",
    "title": "Garage Smoke Charge Resupply & Frame Capacity Scaling",
    "paragraphs": [
      "Updated the <code>Smoke Screen</code> module in the Garage so individual smoke charges can be purchased after installation (<code>300 Cr</code> per charge, with <code>1</code> starting charge included upon installing the module) and refilled via Buy Max.",
      "Scaled maximum Smoke Screen capacity by Frame tier (<code>1</code> to <code>5</code> charges across Frame Tiers 1–5), added <code>+1</code> Smoke Screen charge to Supply Air Drops when the module is installed, added Smoke capacity to the Frame upgrade comparison, and updated all 6 UI locales."
    ]
  },
  {
    "id": "v5.5.5",
    "version": "5.5.5",
    "label": "v5.5.5",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-09",
    "tag": "DIFFICULTY",
    "title": "Brutal Difficulty Gunship Raids (M8+)",
    "paragraphs": [
      "Enabled enemy Attack Helicopter raids on <code>brutal</code> difficulty across all 26 non-boss Campaign missions from Mission 8 onward (excluding boss sectors 15, 21, 26, 32, and 38), with 1 raid per mission arriving after a 25-second delay.",
      "Updated the Brutal difficulty summary and all 6 UI locales (<code>de</code>, <code>es</code>, <code>fr</code>, <code>ja</code>, <code>ko</code>, <code>pt-BR</code>) to reflect the M8+ gunship raids."
    ]
  },
  {
    "id": "v5.5.4",
    "version": "5.5.4",
    "label": "v5.5.4",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-09",
    "tag": "AIR SUPPORT",
    "title": "Checkerboard Air Mine Drop Pattern",
    "paragraphs": [
      "Replaced the single-ring Carpet Air Mines (<code>STRIKE_MINES</code>) drop layout with a staggered checkerboard grid inside the drop zone so adjacent mines always stay safely outside chain-detonation range (<code>LAND_MINE.CHAIN_RADIUS_RATIO</code>), preventing an entire upgraded minefield from chain-detonating from a single trigger.",
      "Adjusted the square air-mine targeting reticle to <code>radius * Math.SQRT2</code> so its footprint accurately matches the full drop zone."
    ]
  },
  {
    "id": "v5.5.3",
    "version": "5.5.3",
    "label": "v5.5.3",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-09",
    "tag": "RENDER",
    "title": "Mirrored Rail T-Junction Batching Fix",
    "paragraphs": [
      "Fixed an instanced batching key collision in <code>TileBatcher</code> where non-parameterized GLB geometries stamped <code>geometry.uuid</code> into <code>userData.batchGeometryKey</code>, causing cloned mirrored geometries such as <code>RAIL_CURVE_LEFT_3X3</code> to inherit the original key and render as un-mirrored <code>RAIL_CURVE_3X3</code> in-game.",
      "Updated <code>ensureMirroredRailCurveTemplate</code> to clear any inherited <code>batchGeometryKey</code> on cloned geometries, resolving misplaced <code>rail_t_junction_left</code> turnouts on Mission 31 and other rail maps."
    ]
  },
  {
    "id": "v5.5.2",
    "version": "5.5.2",
    "label": "v5.5.2",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-08",
    "tag": "AI",
    "title": "Enemy Unstuck Watchdog & Last-Unit Hunt",
    "paragraphs": [
      "Added a two-stage long-term stuck watchdog and border-ingress timeout for autonomous enemy tanks so units wedged between buildings, corners, or map edges automatically recenter, replan, or relocate to the nearest clear passable cell instead of stalling wave progression.",
      "Added last-unit hunt behavior when 1–2 enemies remain in an exhausted wave and stay unengaged: passive ambush and patrol states are cleared and the remaining units actively converge toward the player."
    ]
  },
  {
    "id": "v5.5.1",
    "version": "5.5.1",
    "label": "v5.5.1",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-08",
    "tag": "COMBAT",
    "title": "Unified Screen Visibility & ATGM Target Lock",
    "paragraphs": [
      "Unified 3D screen visibility and Hard/Brutal ATGM target acquisition under a single sensor-visibility state so any enemy tank visible on screen—via line of sight, R2–R5 through-wall radar, recon drone, HQ radar, or while fading out—can be locked consistently without false <code>NO VISIBLE TARGET</code> blocks.",
      "Extended R2–R5 through-wall radar detection to reveal the Enemy HQ for ATGM lock, kept unrevealed <code>STEALTH</code> silhouettes untargetable until detected, and wired through-wall radar suppression to the active 5-cell close ECM/EMP disruption radius."
    ]
  },
  {
    "id": "v5.5.0",
    "version": "5.5.0",
    "label": "v5.5.0",
    "series": "5",
    "kind": "feature",
    "date": "2026-12-08",
    "tag": "ARENA & EDITOR",
    "title": "Destructible World Structures, Urban Decals & Ambient City Life",
    "paragraphs": [
      "Added 8 reusable destructible 3D world structures (<code>port_crane</code>, <code>lighthouse</code>, <code>windmill</code>, <code>field_radar</code>, <code>smokestack</code>, <code>pumpjack</code>, <code>city_fountain</code>, and <code>obelisk_monument</code>) in <code>world_objects.glb</code> and placed them across 31 campaign and contract maps. Structures feature procedural damage stages, 45° diagonal safe toppling onto destructible terrain and tanks, exploding pumpjacks, fire-extinguishing water bursts, and crane collapse animations.",
      "Moved <code>RUBBLE</code> from the surface layer to the object layer so fallen debris sits cleanly over <code>ROAD</code> and <code>PAVERS</code> without deleting the underlying pavement, and added flat urban decals (<code>tram_track</code>, <code>roundabout</code>), streetlamp ground glow pools, and ambient circling bird flocks.",
      "Refactored the 3D Map Editor with generic whole-state Undo/Redo (<code>structuredClone</code> + <code>rebuildOverlays</code>) and a unified <code>ENTITY_LAYERS</code> registry for priority-ordered Move, Select, Rotate, Delete, and Eraser tools."
    ]
  },
  {
    "id": "v5.4.0",
    "version": "5.4.0",
    "label": "v5.4.0",
    "series": "5",
    "kind": "feature",
    "date": "2026-12-07",
    "tag": "LOCALIZATION",
    "title": "Japanese and Korean Localization",
    "paragraphs": [
      "Added full Japanese (<code>ja</code>) and Korean (<code>ko</code>) support across the battlefield interface (HUD, Garage, medals, settings, banners, and mission briefings) and all 15 localized static pages under <code>/ja/</code> and <code>/ko/</code>, with <code>hreflang</code> links, <code>og:locale</code> tags, and sitemap entries.",
      "Japanese and Korean text now wraps by CJK line-breaking rules, and the obsolete <code>/walkthrough</code> redirects were removed."
    ]
  },
  {
    "id": "v5.3.0",
    "version": "5.3.0",
    "label": "v5.3.0",
    "series": "5",
    "kind": "feature",
    "date": "2026-12-07",
    "tag": "GAMEPLAY & UI",
    "title": "4-Tier Difficulty System & Compact Settings Modal",
    "paragraphs": [
      "Replaced the binary Hard Mode toggle with a 4-tier difficulty selector (<code>Easy</code>, <code>Normal</code> default, <code>Hard</code>, and <code>Brutal</code>) mounted on the pre-battle Campaign, Contracts, and Survival screens as well as Settings. Difficulty is locked once combat begins and shown as a badge in the tactical pause menu.",
      "<code>Easy</code> keeps 100% of each mission's enemy roster while lowering the active concurrent cap to 6 and slowing spawns; <code>Hard</code> and <code>Brutal</code> scale regular enemy counts (~120% / ~140% without duplicating bosses), raise active caps, accelerate spawns, and enable line-of-sight fog and manual ATGM targeting. Hard Mode medals count on both <code>Hard</code> and <code>Brutal</code>, mission credit rewards remain flat (1.0x) across all tiers, and legacy <code>hardMode</code> preferences migrate automatically.",
      "Redesigned the Settings modal into a compact, uniformly aligned layout with concise labels, value-only controls, hover tooltips, and a renamed <code>Reset all data</code> action that clears both saved progress and user preferences."
    ]
  },
  {
    "id": "v5.2.1",
    "version": "5.2.1",
    "label": "v5.2.1",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-07",
    "tag": "GAMEPLAY",
    "title": "Crushable Car Wrecks with Tank Slowdown",
    "paragraphs": [
      "Fixed <code>car_wreck</code> props so any tank driving over them crushes the burnt-out car with debris/spark FX and takes a brief wreck slowdown (<code>WRECK_SLOW_DURATION</code>), while bosses and tanks equipped with a <code>DOZER_BLADE</code> crush them without losing speed.",
      "Blasts continue to leave <code>car_wreck</code> props intact, and newly flung car wrecks finish their flight arc before they can be crushed."
    ]
  },
  {
    "id": "v5.2.0",
    "version": "5.2.0",
    "label": "v5.2.0",
    "series": "5",
    "kind": "feature",
    "date": "2026-12-07",
    "tag": "TERRAIN & EDITOR",
    "title": "Deep/Shallow Water Split, Rail T-Junctions & Map Decorations",
    "paragraphs": [
      "Split water into impassable <code>DEEP_WATER</code> across all 37 maps and a translucent <code>SHALLOW_WATER</code> puddle overlay so ruptured water towers and melted ice no longer erase underlying roads, markings, or district labels. Porous ground turns into <code>MUD</code> while paved surfaces and decorative roads receive shallow water.",
      "Updated the map decoration catalog (added <code>shallow_water</code>, removed <code>chevron</code>, <code>manhole</code>, and <code>drain_grate</code>), decorated Mission 1, and updated mission maps 20 and 22–26.",
      "Fixed 3×3 <code>Rail T-Junction</code> rendering in the editor and battlefield by composing curved and straight GLB segments, and matched straight railroad steel color and 1.76m ballast width to the GLB track pieces."
    ]
  },
  {
    "id": "v5.1.3",
    "version": "5.1.3",
    "label": "v5.1.3",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-07",
    "tag": "3D MODELS",
    "title": "Match Curved Rail Track Colors to Straight Railroad",
    "paragraphs": [
      "Fixed double sRGB-to-linear vertex color conversion on <code>RAIL_CURVE_3X3</code> (and sibling rail models) in <code>tactical.glb</code> so curved track ballast (<code>0x57534E</code>), sleepers (<code>0x451A03</code>), and rail heads (<code>0x94A3B8</code>) match the straight procedural railroad."
    ]
  },
  {
    "id": "v5.1.2",
    "version": "5.1.2",
    "label": "v5.1.2",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-07",
    "tag": "MAPS",
    "title": "Clean Legacy Decorations and Pre-Placed Rubble From All Maps",
    "paragraphs": [
      "Removed legacy procedural <code>decoration</code> blocks (old <code>paths</code> such as <code>asphalt</code> and <code>exclusions</code>) from 43 map files so only editor-authored decals remain.",
      "Cleared pre-placed <code>RUBBLE</code> surface tiles from 37 maps so rubble appears only dynamically during combat or when explicitly placed in the editor."
    ]
  },
  {
    "id": "v5.1.1",
    "version": "5.1.1",
    "label": "v5.1.1",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-07",
    "tag": "3D MODELS",
    "title": "A4 Front Glacis Plate Graphite Finish",
    "paragraphs": [
      "Removed the polished metallic <code>trim</code> cap on the player tank's <code>A4_Hull</code> front glacis plate in <code>tank_player.glb</code> so it renders in dark-grey graphite (<code>era</code>) matching the A4 turret cheeks and side skirts instead of appearing black."
    ]
  },
  {
    "id": "v5.1.0",
    "version": "5.1.0",
    "label": "v5.1.0",
    "series": "5",
    "kind": "feature",
    "date": "2026-12-06",
    "tag": "GARAGE UI",
    "title": "Interactive Tank Blueprint Schematic & Armory Grid",
    "paragraphs": [
      "Replaced the plain component list in the Garage with a 3-column interactive top-down tank blueprint schematic featuring hover-based component inspection, direct upgrade/repair buttons, and canonical 5-tier rarity colors (grey, green, blue, purple, gold) via <code>UPGRADE_TIERS</code>.",
      "Redesigned the Ammunition &amp; Charges panel into a 1 + 2×2 tactical armory grid with large multi-tone 64×64 SVG icons, clear role descriptions, inline charge counters without layout shift, horizontal HQ upgrade comparison rows, and larger readable typography across the Garage."
    ]
  },
  {
    "id": "v5.0.2",
    "version": "5.0.2",
    "label": "v5.0.2",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-06",
    "tag": "3D MODELS",
    "title": "Scaled Down Czech Hedgehog 3D Model",
    "paragraphs": [
      "Scaled down the anti-tank Czech hedgehog (<code>HEDGEHOG</code>) in <code>props.glb</code> to ~72% of its previous size (0.93m × 0.93m × 1.04m) so it fits cleanly inside arena cells and sits visibly lower beside tank hulls."
    ]
  },
  {
    "id": "v5.0.1",
    "version": "5.0.1",
    "label": "v5.0.1",
    "series": "5",
    "kind": "patch",
    "date": "2026-12-06",
    "tag": "COMBAT",
    "title": "Realistic Player ATGM Seeker Lock Loss at Close Range",
    "paragraphs": [
      "Player ATGM missiles now enforce a forward seeker cone and post-acquisition turn limit, dropping lock on overshoot or close-range misses instead of endlessly orbiting enemy tanks.",
      "After losing guidance lock, the missile smoothly descends to impact altitude and flies ballistically into whatever lies ahead."
    ]
  },
  {
    "id": "v5.0.0",
    "version": "5.0.0",
    "label": "v5.0.0",
    "series": "5",
    "kind": "major",
    "date": "2026-12-06",
    "tag": "GRAPHICS &amp; PERFORMANCE",
    "title": "Blender Garage, HQ &amp; Props Models, New Forests and Low-Preset Optimizations",
    "paragraphs": [
      "The Garage workshop (<code>garage_stage.glb</code>), both HQ bases (<code>hq_bases.glb</code>), and small arena props (<code>props.glb</code>) have been migrated to Draco- and KTX2-compressed Blender models with baked textures and ambient occlusion, removing bloated procedural fallbacks and 7 obsolete runtime canvas texture generators.",
      "Forests are now made of realistic Norway spruces with drooping branch tiers and Scots pines with a bare orange-barked stem and a flat, clumped crown. Each tree draws with just two materials, so the map editor renders large forests faster than before.",
      "Computers without a hardware GPU (software WebGL) now show the real HQ bases, arena props and rail stock instead of grey placeholder boxes, and destroying one prop no longer forces every copy of it to be re-uploaded to the GPU.",
      "The rubble left by destroyed buildings is now a 3D pile of fractured slabs, masonry chunks, gravel and rebar that sits cleanly on any ground.",
      "The Low graphics preset is now lighter and brighter on weak GPUs without image-based lighting, and black frames when dynamic resolution changes scale have been fixed.",
      "Touch taps now fire shots accurately at the tapped point.",
      "The SCOUT recon tank now carries a visible 30mm autocannon with a perforated muzzle brake and a turret-side ammunition box, matching its rapid-fire <code>AUTOCANNON</code> weapon."
    ]
  },
  {
    "id": "v4.37.0",
    "version": "4.37.0",
    "label": "v4.37.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-12-06",
    "tag": "VISUALS &amp; AI",
    "title": "New ATGM Models, Armoured Launcher &amp; Smarter Enemy Missiles",
    "paragraphs": [
      "Player and enemy anti-tank missiles have new detailed 3D models with animated motor flames. Player missiles burn clean and bright; older enemy missiles leave a thick, dark smoke trail.",
      "The player tank's ATGM launcher is now an armoured twin-tube box on the turret roof, modelled after real infantry fighting vehicle launchers. The missile seeker heads in its tubes disappear as you fire.",
      "Enemy missiles now steer around walls and buildings and can keep homing on a tank hiding in a forest at close range. <code>STRIKER</code> tanks fire ATGMs on a cooldown between cannon shots. Lighter enemy tanks now path around wrecks they cannot crush."
    ]
  },
  {
    "id": "v4.36.13",
    "version": "4.36.13",
    "label": "v4.36.13",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-05",
    "tag": "GAMEPLAY &amp; MOBILITY",
    "title": "CH5 &amp; Bosses Crush Czech Hedgehogs",
    "paragraphs": [
      "<code>CH5 Articulated Quad-Tracks</code> and all four Sector Bosses (including hover Hydra) can now crush steel Czech hedgehogs on contact with a brief 0.5s slowdown, leaving no debris behind, and boss pathfinding now routes through hedgehogs when needed."
    ]
  },
  {
    "id": "v4.36.12",
    "version": "4.36.12",
    "label": "v4.36.12",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-05",
    "tag": "PERFORMANCE",
    "title": "Compressed Power-Up Models",
    "paragraphs": [
      "The field power-up models now ship with compressed geometry and GPU textures, cutting their download from 1.3 MB to 0.33 MB. A new build check stops any uncompressed 3D model from reaching the game."
    ]
  },
  {
    "id": "v4.36.11",
    "version": "4.36.11",
    "label": "v4.36.11",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-05",
    "tag": "3D MODELS",
    "title": "Removed Last Sandbag Remnants",
    "paragraphs": [
      "Removed the leftover sandbag bunkers from the Élysée Palace landmark model, the last sandbag geometry in the game assets."
    ]
  },
  {
    "id": "v4.36.10",
    "version": "4.36.10",
    "label": "v4.36.10",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-05",
    "tag": "3D MODELS",
    "title": "Hipped House Roofs, Freight Train Wrecks & Weathered Containers",
    "paragraphs": [
      "One-story houses now get a single hipped roof that follows the whole building footprint, so 2–6-cell houses no longer show a row of separate roofs. Chimneys sit on the roof slopes, and when a house is shot down to its heavier damage stages its roof drops away and the neighbouring roofs close with attic gables.",
      "All roofs and chimneys of a map are drawn as one merged mesh, so the new roofs cost no extra frame time.",
      "Destroyed freight wagons and locomotives now leave burnt wrecks that block movement, shells and line of sight, like the armored train.",
      "Shipping containers have paler, weathered paint and a matte frame on every edge."
    ]
  },
  {
    "id": "v4.36.9",
    "version": "4.36.9",
    "label": "v4.36.9",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-05",
    "tag": "3D MODELS",
    "title": "Rebuilt Czech Hedgehog 3D Model",
    "paragraphs": [
      "Rebuilt the anti-tank Czech hedgehog (<code>createHedgehogBlock</code>) with three mutually orthogonal steel I-beams in a symmetric 3-way lap joint, bolted gusset plates, and three grounded tripod legs resting flat on the terrain."
    ]
  },
  {
    "id": "v4.36.8",
    "version": "4.36.8",
    "label": "v4.36.8",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-05",
    "tag": "CAMPAIGN MAPS",
    "title": "Campaign Terrain, Road & Prop Layout Refinements",
    "paragraphs": [
      "Refined terrain, road, rubble, and prop layouts across Campaign missions 01–04, 06–08, 12, 14–15, 24, 30, 34, and 37–38."
    ]
  },
  {
    "id": "v4.36.7",
    "version": "4.36.7",
    "label": "v4.36.7",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-05",
    "tag": "CAMPAIGN MAPS",
    "title": "Sector 21–24 Terrain, Building & Landmark Layout Refinements",
    "paragraphs": [
      "Updated terrain, road, building, landmark, and decal layouts across Campaign missions 21–24 (Ruhr Coal &amp; Steel, Amsterdam Canals, Rotterdam Europoort, and Brussels Cinquantenaire)."
    ]
  },
  {
    "id": "v4.36.6",
    "version": "4.36.6",
    "label": "v4.36.6",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-05",
    "tag": "ARMORED TRAINS & MEDALS",
    "title": "Armored Train Credit Bounties, Railbreaker Medal & Random Rail Encounters",
    "paragraphs": [
      "Added credit bounties for destroying enemy armored train sections with player-delivered finishing blows: <code>+150</code> credits per armored turret or rocket rail car and <code>+300</code> credits per armored assault locomotive.",
      "Added the tiered <strong>Railbreaker</strong> career medal (Bronze 3 / Silver 10 / Gold 25) tracking enemy armored train cars and locomotives destroyed by the player, and updated railroad maps without explicit train overrides to randomly spawn either an enemy armored train or a regular freight train."
    ]
  },
  {
    "id": "v4.36.5",
    "version": "4.36.5",
    "label": "v4.36.5",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-05",
    "tag": "COMBAT BALANCE",
    "title": "Cannon Shells No Longer Destroy Landmines",
    "paragraphs": [
      "Removed the ability to detonate or destroy landmines with main cannon shots; cannon shells now fly cleanly over mines. Homing ATGM missiles still trigger and clear mines within their proximity radius."
    ]
  },
  {
    "id": "v4.36.4",
    "version": "4.36.4",
    "label": "v4.36.4",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-05",
    "tag": "DESTRUCTIBLE TERRAIN GUIDE",
    "title": "3D In-Engine Previews for All Terrain Surfaces & Objects",
    "paragraphs": [
      "Replaced the generic battle screenshot on /destructible-terrain with 23 dedicated 3D in-engine WebP previews rendered directly from the game's models and surface builders (brick, concrete, buildings, shipping containers, rail stock, strongholds, explosive barrels, civilian vehicles, burnt tank wrecks, water towers, supply caches, crushable props, bridges, grass, swamp, anti-tank trenches, ice, rubble, burning oil slicks, blast craters, forest, hedgehogs, and landmarks)."
    ]
  },
  {
    "id": "v4.36.3",
    "version": "4.36.3",
    "label": "v4.36.3",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-05",
    "tag": "SITE GUIDES & CHANGELOG",
    "title": "Timeline Changelog Redesign & Complete Destructible Terrain Guide",
    "paragraphs": [
      "Redesigned the /changelog page as a vertical typographic release timeline grouped by major series with sticky version rails, release dates, anchor links, and a full-width release telemetry header backed by a structured data module.",
      "Expanded the /destructible-terrain guide across all five locales (EN, ES, PT-BR, DE, FR) to cover all ground surfaces, destructible structures and objects (shipping containers, parked rail cars and locomotives, explosive civilian vehicles, burnt tank wrecks, crushable street props), and mid-battle surface transformations (concrete rubble clearing, oil fires, water-tower flooding, and scorched ash)."
    ]
  },
  {
    "id": "v4.36.2",
    "version": "4.36.2",
    "label": "v4.36.2",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-05",
    "tag": "ECM VISUALS & TERRAIN SHADER",
    "title": "Military Tactical ECM Interference & Ground Splat Mipmap Fix",
    "paragraphs": [
      "Redesigned ECM jamming feedback in a strict military tactical style: animated grey-white radar snow, rolling scan/sync-loss bands, uniform contact flicker, two-stage amber/red HUD alerts, JAM state on both APS and ATGM tiles, a subtle peripheral screen-edge vignette during close-range disruption, and brief procedural radio-static cues on zone entry.",
      "Visible JAMMER units now emit segmented electromagnetic waves expanding to half ECM radius with a double capacitor pre-pulse, edge lightning spikes, and induced static discharges on the player tank, while jammed ATGMs burst with lock-break sparks and sputtering smoke; JAMMER units are also immune to EMP stun by design. Fixed ground-surface splat atlas mipmap bleeding at wrap boundaries using explicit textureGrad derivatives."
    ]
  },
  {
    "id": "v4.36.1",
    "version": "4.36.1",
    "label": "v4.36.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-05",
    "tag": "BATTLEFIELD HUD",
    "title": "Larger Top-Right HUD Controls & Cleaner Header",
    "paragraphs": [
      "Removed the redundant GARAGE [G] button from the top-right battlefield header (keeping the [G] hotkey and base garage prompt) and redesigned the remaining 6 controls (Camera Rotate Q/E, Camera Angle C, Missile FPV V, Audio, and Pause P) into a unified chamfered HUD toolbar with large 48×48px buttons, crisp 24px SVG icons, and corner hotkey badges."
    ]
  },
  {
    "id": "v4.36.0",
    "version": "4.36.0",
    "label": "v4.36.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-12-05",
    "tag": "CAMPAIGN THEATER MAP",
    "title": "Unified Natural Earth Europe Campaign Map",
    "paragraphs": [
      "Replaced the 7 disconnected hand-drawn region schematics with a single interactive vector map of Western & Central Europe built from Natural Earth 1:50m coastlines, country borders, rivers, and lakes. Added a smooth Region / Europe zoom toggle displaying the continuous Rome-to-Barcelona Iron Road route, mission-type and Sector Boss markers, status-colored progression (highlighting only completed sectors and the active frontier), and a compact tactical readout bar."
    ]
  },
  {
    "id": "v4.35.1",
    "version": "4.35.1",
    "label": "v4.35.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-05",
    "tag": "TANK WRECK ARCHETYPES",
    "title": "4 Distinct Burnt Tank Wreck Archetypes",
    "paragraphs": [
      "Upgraded tank_wreck.glb to include 4 distinct destruction silhouettes packed into a single KTX2/Draco texture atlas: Wreck_Light (turretless blown-out hull for Scout and Stealth), Wreck_Medium (MBT hull with skewed turret), Wreck_Heavy (wide armored hull with shattered side skirts and broken twin barrels for heavy tanks and bosses), and Wreck_Hover (deflated hover skirt with ripped-out rear turbines and no tracks for Hover and Hydra)."
    ]
  },
  {
    "id": "v4.35.0",
    "version": "4.35.0",
    "label": "v4.35.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-12-04",
    "tag": "COMBAT VISUALS & PHYSICS",
    "title": "Burnt Tank Wrecks & Mass-Based Crushing",
    "paragraphs": [
      "Destroyed player, enemy, and boss tanks (excluding Kamikaze units and tanks destroyed over water) now leave behind a charred, torn-apart 3D tank wreck scaled to each tank class, burning with fading fire and smoke before cooling down.",
      "Projectiles pass through wrecks while tank movement interacts by mass: medium, heavy, and boss tanks as well as DOZER_BLADE carriers crush wrecks into sparks and debris on contact (with a brief slowdown for standard tanks and none for bosses or dozer blades), whereas light tanks below 90t are blocked and must maneuver around."
    ]
  },
  {
    "id": "v4.34.5",
    "version": "4.34.5",
    "label": "v4.34.5",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-04",
    "tag": "SPAWN & GARAGE HUD",
    "title": "Garage-Adjacent Player Spawn & Prominent [G] Prompt",
    "paragraphs": [
      "Moved player spawn cells inside the Allied Base repair and garage perimeter across all 46 Campaign, Contract, and Survival maps so players can open the Garage immediately at mission start.",
      "Added a large, high-visibility centered [G] PRESS [G] TO OPEN GARAGE prompt above the bottom HUD whenever the tank is inside the base repair zone."
    ]
  },
  {
    "id": "v4.34.4",
    "version": "4.34.4",
    "label": "v4.34.4",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-04",
    "tag": "AIR SUPPORT FLIGHT MODEL",
    "title": "Smooth AC-130 Tangent Approach & Departure",
    "paragraphs": [
      "Replaced the AC-130 Spooky's abrupt 90-degree turn on orbit entry with a clockwise tangent approach, rate-limited fixed-wing steering, vector-field orbit guidance, and smooth bank transitions.",
      "Updated departure to exit smoothly along the current tangent with wings leveling off-map, and restricted firing to the active orbit phase."
    ]
  },
  {
    "id": "v4.34.3",
    "version": "4.34.3",
    "label": "v4.34.3",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-04",
    "tag": "HUD CSS CLEANUP",
    "title": "Remove Duplicate Top Compass Media Queries",
    "paragraphs": [
      "Removed redundant max-width: 1280px top-compass CSS overrides from the stylesheet."
    ]
  },
  {
    "id": "v4.34.2",
    "version": "4.34.2",
    "label": "v4.34.2",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-04",
    "tag": "VISUALS, BRIDGES & TOUCH HUD",
    "title": "Grounded 3D Field Power-Ups, Smooth Bridge Ride Height & Touch HUD",
    "paragraphs": [
      "Replaced floating power-up badges, light beams, and ground rings with grounded 3D military field devices (EMP emitter, repair chest, open ammo crate, ATGM launch tube, APS cassette rack, and HQ comms-relay unit) featuring subtle diegetic LED, coil, beacon, and dish animations.",
      "Added smooth surface height interpolation across elevated stone bridges so tank tracks no longer sink into bridge decks and cross the bank seam without snapping, while placing land mines and blast scorch decals cleanly on top of bridge decks. Compacted the landscape touch-controls HUD layout for cleaner bottom-bar and silhouette alignment."
    ]
  },
  {
    "id": "v4.34.1",
    "version": "4.34.1",
    "label": "v4.34.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-04",
    "tag": "TEXTURES & VISUALS",
    "title": "Low-Cost Procedural Texture Upgrades & Prop Micro-Finish",
    "paragraphs": [
      "Enabled anisotropic filtering and seamless wrap-around tiling across urban ground, bump maps, and the garage floor; upgraded the GPU ground splatmap with soft radial blending, periodic mud ruts, and 8px-gutter hardware mipmaps; and raised perimeter building facades, rock strata, and industrial silos to 256px.",
      "Added weathering and surface detail to trenches, crosswalks, gravel roads, command/enemy base props, and 128×256 wrapped bark with a bump map; applied an object-space micro-roughness shader finish to untextured tactical, bridge, and turret GLB props; and removed low-poly perimeter cone trees from forest and alpine maps."
    ]
  },
  {
    "id": "v4.34.0",
    "version": "4.34.0",
    "label": "v4.34.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-12-04",
    "tag": "TERRAIN SPLATMAP & VISUALS",
    "title": "GPU Ground Splatmap, Scorched Ash, Road & Landmark Visuals",
    "paragraphs": [
      "Replaced overlapping organic ground patches with a single GPU splatmap shader with height-blending, preventing grass, stone, mud, snow, gravel, swamp, and sand from bleeding onto roads and curbs. Added a new Scorched Ash surface for burned forests, thermobaric strikes, and destroyed turrets.",
      "Added procedural asphalt, curb, marking, and beveled paver textures; removed the outer perimeter gap and front curb markers; fixed the landmark shader so untextured stone monuments show masonry and grounded tone; filled the shell crater center; and fixed WASD movement direction when rotating the camera."
    ]
  },
  {
    "id": "v4.33.0",
    "version": "4.33.0",
    "label": "v4.33.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-12-03",
    "tag": "TERRAIN & QUALITY",
    "title": "Triplanar PBR Mountain Textures & Quality Scaling",
    "paragraphs": [
      "Added tileable WebP rock and gravel textures to the mountain perimeter, outer ground apron and rubble, scaled by the Graphics Quality setting.",
      "Low quality (and software WebGL) keeps vertex colors with zero extra texture downloads; Medium loads 512px albedo maps; High enables 1024px triplanar PBR with normal and roughness maps blended by slope and elevation."
    ]
  },
  {
    "id": "v4.32.0",
    "version": "4.32.0",
    "label": "v4.32.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-12-03",
    "tag": "CONTRACTS PAGE",
    "title": "Rebuilt Contracts Page with New Last Cargo Key Art",
    "paragraphs": [
      "The Contracts page is rebuilt around Last Cargo: a new in-game dusk render of the VANGUARD towing a container off a Speicherstadt bridge, the contract's numbers and a direct deploy button up front, followed by a step-by-step guide to scanning, hooking and delivering cargo, the payout breakdown, how the garrison responds, the battlefield and a contracts FAQ. Operation contracts such as Vltava Rail Escort now sit in a compact Operations row, and completed contracts are marked on the board.",
      "Updated the page title, description and structured data (breadcrumbs, contract list and FAQ) for search, with Spanish, Portuguese, German and French translations."
    ]
  },
  {
    "id": "v4.31.0",
    "version": "4.31.0",
    "label": "v4.31.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-12-03",
    "tag": "LAST CARGO REWORK",
    "title": "Last Cargo Rebuilt: Hamburg Tow Raid with Booby-Trapped Decoys",
    "paragraphs": [
      "Rebuilt the Last Cargo contract in Hamburg's Speicherstadt: warehouse blocks between three canals with eight bridges, the Wasserschloss and a barge at the Sandtorhafen quay. Seven containers stand in the district, but only three hold real cargo and the rest are booby-trapped decoys that explode and raise the alarm when hooked. Scan containers with a pulse [T], take the manifest from the flagged harbour master, hook a container on a tow cable [F] and drag it to the barge while it slows you down; heavy fire or a blast snaps the cable and enemies converge on the dropped container. The contract ends when all three real containers are on the barge, and pays ,500 per container, 00 for the manifest and a ,000 completion bonus.",
      "Blackout Protocol is withdrawn from the Contracts board until it is rebuilt."
    ]
  },
  {
    "id": "v4.30.1",
    "version": "4.30.1",
    "label": "v4.30.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-03",
    "tag": "RAILWAY MODELS",
    "title": "Rebuilt Armored Trains, Wrecks & Freight Rolling Stock",
    "paragraphs": [
      "Replaced the boxy railway models with detailed ones. The armored locomotive now has a sloped armor casing, a cab with vision slits, armored radiator louvres and a commander cupola; the artillery car carries MG sponsons and a tank-style turret with a long gun; the rocket car gets armored radar cabins with four APS launchers and an 8-tube launch container. Destroyed armored cars leave charred, rusted hulks with shell holes, peeled plates, smouldering embers and a blown-off turret or launcher. The civilian locomotive is now a European double-cab freight diesel, joined by a sliding-wall covered wagon and a high-sided open wagon loaded with crushed stone."
    ]
  },
  {
    "id": "v4.30.0",
    "version": "4.30.0",
    "label": "v4.30.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-12-03",
    "tag": "PARIS: LAST STAND REWORK",
    "title": "Survival Rebuilt: 20-Minute Holdout, Field Garage & Air Supply",
    "paragraphs": [
      "Rebuilt the Paris: Last Stand Survival map around a field garage in the city centre, with Montmartre and the Sacré-Cœur, the Arc de Triomphe, the Champs-Élysées, the Concorde, the Tuileries and the Louvre, five Seine bridges, the Île de la Cité and the Eiffel Tower on the left bank. Survival now ends only when your tank is destroyed: losing the garage takes repairs and upgrades offline, and victory comes after 20:00. Every cleared wave brings a free max-level supply air drop instead of random crates and barrels, and the HQ Guardian achievement is replaced by Paris Holdout for surviving the full Survival timer.",
      "Reworked the Survival waves for the 20-minute hold: there is no cap on how many enemies take the field (only a 30-tank performance guard) and every enemy that sees you may fire. On the regular wave timer Sector Bosses lead the waves at 7:00 (MAMMOTH MK-V), 13:00 (HYDRA MLRS-X) and 19:00 (SUPREME DREADNOUGHT), calling waves early brings them sooner, and attack helicopters strike at 4:00, 10:00 and 16:00 unless a Sector Boss is on the field, wave names drop the Overtime prefix, and runs now start with $1,500. Overtime grows by one tank per wave with a Sector Boss every fifth wave, starting with CERBERUS-T."
    ]
  },
  {
    "id": "v4.29.6",
    "version": "4.29.6",
    "label": "v4.29.6",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-03",
    "tag": "ATTACK HELICOPTER BUFF",
    "title": "Deadlier Gunship: Predictive Fire, Tracking Telegraph & Faster Raids",
    "paragraphs": [
      "Upgraded the Enemy Attack Helicopter into a relentless hunter-gunship: its chin autocannon now fires faster 5-round bursts with predictive lead and higher damage/penetration, rocket salvos fire 6 faster, heavier rockets with center coverage, and the rocket telegraph now tracks the player in amber for 0.55s before locking red. Also increased flight agility, extended raids to 5 cycles (up to 65s), and fixed projectile bullet power classification."
    ]
  },
  {
    "id": "v4.29.5",
    "version": "4.29.5",
    "label": "v4.29.5",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-03",
    "tag": "MEDALS REWORK",
    "title": "4 New Tactical Medals & Chain Reaction Blasts",
    "paragraphs": [
      "Removed four obsolete or broken medals (Iron Dome, Amphibious Assault, Apex Vanguard, and Saboteur) and replaced them with four new honors: three tiered career medals — Longshot (cannon kills from 16+ cells), Unbroken (5-kill no-damage streaks), and Forest Stalker (direct cannon kills from forest cover) — plus the Gold Chain Reaction medal for destroying an enemy with a detonated enemy mine or destroyed Kamikaze blast. Shooting an enemy mine now also deals splash damage to nearby enemies."
    ]
  },
  {
    "id": "v4.29.4",
    "version": "4.29.4",
    "label": "v4.29.4",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-03",
    "tag": "KAMIKAZE REWORK",
    "title": "Deadlier Kamikaze Warhead, Chassis Damage & AI Pathing Fix",
    "paragraphs": [
      "Reworked the Kamikaze Demolition Tank into a lethal close-range threat: increased warhead damage (60), armor penetration (65%), blast radius (2.5 cells), and contact trigger range, guaranteed a persistent chassis component fault on hit, and added a dead-man's switch detonation on death that damages both the player and nearby enemies. Also removed the early red-spark charge telegraph and fixed two AI pathing bugs that caused unarmed Kamikaze units to stall in front of destructible walls or when the player broke line of sight."
    ]
  },
  {
    "id": "v4.29.3",
    "version": "4.29.3",
    "label": "v4.29.3",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-02",
    "tag": "OIL SURFACE & EDITOR",
    "title": "Oil Slicks Moved to Surfaces & Sorted Editor Palettes",
    "paragraphs": [
      "Moved oil slicks from object decorations to terrain surfaces across the engine, map format, and 14 campaign maps, so craters and barrels on oil work cleanly and explosions or flames ignite oil surfaces directly. Also sorted the map editor's surface, object, landmark, and decoration palettes alphabetically."
    ]
  },
  {
    "id": "v4.29.2",
    "version": "4.29.2",
    "label": "v4.29.2",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-02",
    "tag": "SHARE PREVIEW MARGINS",
    "title": "Link Preview Fits Cropped Cards",
    "paragraphs": [
      "The share image keeps its title, buttons and gameplay inset clear of the edges, so link cards that crop the sides of the image no longer cut off the text."
    ]
  },
  {
    "id": "v4.29.1",
    "version": "4.29.1",
    "label": "v4.29.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-02",
    "tag": "SHARE PREVIEW",
    "title": "New Link Preview Image",
    "paragraphs": [
      "Links to the site now show a new share image on social networks and messengers: BATTLE TANK key art with the title, a Play Free button and an inset of real gameplay from a boss duel. The image alt text is updated in every language."
    ]
  },
  {
    "id": "v4.29.0",
    "version": "4.29.0",
    "label": "v4.29.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-12-02",
    "tag": "SHOWCASE REEL",
    "title": "Gunship & Armored Train Showcase Scenes",
    "paragraphs": [
      "The promo showcase reel now has nine scenes: Gunship Hunt, an Armored Train duel on a new railway along the north edge of the showcase map, and an Air-Land Assault with a gunship covering a tank push. Showcase tanks now carry the ATGM pod and APS module whenever a scene gives them missiles or APS charges, the Oil Depot Raid jammer hides in the trees instead of a closed courtyard, and the showcase map no longer has landmarks."
    ]
  },
  {
    "id": "v4.28.0",
    "version": "4.28.0",
    "label": "v4.28.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-12-02",
    "tag": "ENEMY ATTACK HELICOPTER",
    "title": "Enemy Attack Helicopter Raider, Gravel Road Junctions & Map Cleanup",
    "paragraphs": [
      "Added the Enemy Attack Helicopter miniboss as an optional aerial raider across mid/late Campaign sectors, Contracts, and Survival waves (4, 7, 10...). The gunship flies over terrain, telegraphs unguided rocket salvos and autocannon bursts, carries 2 onboard APS charges, and requires 4 player ATGMs (with automatic priority lock-on) to shoot down. Also fixed seamless 90-degree corners and T-junctions on gravel roads, allowed Clear Object in the map editor to remove props, removed legacy path:pavers decorations, and re-baked audited Campaign maps."
    ]
  },
  {
    "id": "v4.27.0",
    "version": "4.27.0",
    "label": "v4.27.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-12-01",
    "tag": "CHASSIS & WATER MOBILITY",
    "title": "Hover-Only Water Crossing & CH4/CH5 All-Terrain Rework",
    "paragraphs": [
      "Removed water traversal from CH4 Active All-Terrain Tracks and CH5 (now CH5 Articulated Quad-Tracks), restricting water crossing exclusively to true hover units (Hover Raiders and Sector Boss Hydra). CH4 now prevents slip on ice and oil and softens off-road slowdowns to 80% speed, while CH5 traverses difficult terrain at 100% speed with zero penalty."
    ]
  },
  {
    "id": "v4.26.1",
    "version": "4.26.1",
    "label": "v4.26.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-01",
    "tag": "REPAIR POWER-UP CLEANUP",
    "title": "Removed Bonus HP / Overheal Mechanic",
    "paragraphs": [
      "Removed the 140% overheal (bonus durability) mechanic from REPAIR power-ups, HUD indicators, and stat recalculation. REPAIR power-ups now restore up to 100% Max HP or grant an Air Repair Drone charge when at full hull integrity."
    ]
  },
  {
    "id": "v4.26.0",
    "version": "4.26.0",
    "label": "v4.26.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-12-01",
    "tag": "TERRAINS & MAP EDITOR",
    "title": "New Tactical Surfaces, Editor Rework & Map Cleanup",
    "paragraphs": [
      "Replaced legacy ground decoration zones with dedicated GROUND, TRENCH (anti-tank ditch), SNOW, GRAVEL, MUD, and PAVERS surfaces, moved RUBBLE to surfaces and OIL_SLICK to decorations, added 3D overlays for gravel roads, crosswalks, and 2×2 helipads, stripped pre-authored craters and 1-cell road/crosswalk defects across all maps, and added direct disk saving via the local producer server."
    ]
  },
  {
    "id": "v4.25.3",
    "version": "4.25.3",
    "label": "v4.25.3",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-01",
    "tag": "AIR MINE DROP FIX",
    "title": "Fixed Air Mine Landing Crash",
    "paragraphs": [
      "Fixed a ReferenceError crash when Carpet Mines air support mines landed by passing the airStrikeId parameter into resolveAirMineLanding instead of referencing an undefined variable."
    ]
  },
  {
    "id": "v4.25.2",
    "version": "4.25.2",
    "label": "v4.25.2",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-01",
    "tag": "ENGINE & TECH PAGE",
    "title": "Moved & Updated Engine & Tech Page to /tech",
    "paragraphs": [
      "Moved the legacy /webgl-tank-game page to /tech to match the footer navigation, updated its copy to cover the Three.js zero-bundler runtime and Astro static site architecture, and synchronized links, sitemap, llms.txt, and all localized dictionaries."
    ]
  },
  {
    "id": "v4.25.1",
    "version": "4.25.1",
    "label": "v4.25.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-12-01",
    "tag": "AIR STRIKE BALANCE",
    "title": "Air Strike Splash vs. Defense Turrets & Reduced Enemy HQ Blast Damage",
    "paragraphs": [
      "Updated Air Strike and Thermobaric explosions so bombs and fuel-air blasts weakly damage fortified defense turrets within their blast radius instead of dealing zero damage, while reducing explosion damage against the Enemy HQ so direct tank fire remains essential to destroy fortified strongholds."
    ]
  },
  {
    "id": "v4.25.0",
    "version": "4.25.0",
    "label": "v4.25.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-12-01",
    "tag": "AIR SUPPORT & GARAGE MODULES",
    "title": "Cooldown-Based Air Strikes, Shell-Only Air Drops, Drone Repairs & Garage-Only Modules",
    "paragraphs": [
      "Reworked Air Support so all Air Strike variants (Bombs, Carpet Mines, Thermobaric, AC-130) are free to call on a unified 60s cooldown instead of competing with tank component upgrades. Converted Supply Air Drops to shell-only packages scaled by HQ level (15/30/50 shells) priced dynamically at shell cost plus a 500-credit delivery fee, and replaced RM-1 repair kits with the 3D Air Repair Drone using HQ-scaled mission charges (2/3/4 drones), a 20s cooldown, and a 2,000-credit emergency call when depleted. Made Smoke Screen ($500) and Recon Drone Garage-only to install, removed the redundant HUD HQ shortcut button, updated campaign missions 34, 36, and 38, and synchronized German, French, Portuguese, and Spanish game translations."
    ]
  },
  {
    "id": "v4.24.1",
    "version": "4.24.1",
    "label": "v4.24.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-30",
    "tag": "ARMORED TRAINS FIXES",
    "title": "Armored Train Targeting, LOS, Real Missiles, Solid Wrecks & Editor Controls",
    "paragraphs": [
      "Fixed enemy tank and artillery targeting against allied armored trains, eliminated train LOS self-blocking, and enforced line-of-sight checks for armored train turrets. Wired Armored Rocket & APS Rail Cars to fire real homing missiles, kept destroyed armored train wrecks solid against projectiles and LOS, hardened startDist and respawnSec parsing, added defeatOnLoss, direction, and startDist controls to the 3D Map Editor, and completed German, French, and Portuguese game translations."
    ]
  },
  {
    "id": "v4.24.0",
    "version": "4.24.0",
    "label": "v4.24.0",
    "series": "4",
    "kind": "feature",
    "date": null,
    "tag": "ARMORED TRAINS & EDITOR",
    "title": "Faction Armored Trains, Turret & APS Rail Cars, and Train Editor Controls",
    "paragraphs": [
      "Introduced faction-aware Armored Trains (enemy, allied, and neutral) featuring Armored Assault Locomotives, rotating 360° Artillery Turret Cars, and Rocket & Active Protection System (APS) Rail Cars with per-car modular destruction, armor penetration scaling, EMP stun vulnerability, and configurable victory/defeat rules. Built 8 new high-detail Blender models (5 combat units plus 3 burnt wreck variants) in tactical.glb, added a Trains configuration section to the 3D Map Editor, redesigned the Prague rail operation into Vltava Rail Escort, and deployed an enemy armored train to Campaign Mission 18 (East Berlin Rail Yards)."
    ]
  },
  {
    "id": "v4.23.0",
    "version": "4.23.0",
    "label": "v4.23.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-30",
    "tag": "RAILROAD INFRASTRUCTURE & EDITOR",
    "title": "3×3 Rail T-Junctions (Left & Right), Thicker Rails & Random Train Routing",
    "paragraphs": [
      "Added left and right 3×3 railway T-junction turnouts (rail_t_junction and rail_t_junction_left) with smooth curved branches, 4-way rotation in the 3D Map Editor, and unified ballast and thicker steel rails across straight tracks, curves, and turnouts. Updated moving trains to share a route pool per connected rail network and randomly pick straight or curved branches at T-junctions, and updated campaign missions 30, 31, 32, and 35."
    ]
  },
  {
    "id": "v4.22.1",
    "version": "4.22.1",
    "label": "v4.22.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-30",
    "tag": "REPOSITORY MAINTENANCE",
    "title": "Build Pipeline & Lint Cleanup",
    "paragraphs": [
      "Removed legacy unit test suites, updated the deployment pipeline to skip empty test runs, and cleaned up unused module exports."
    ]
  },
  {
    "id": "v4.22.0",
    "version": "4.22.0",
    "label": "v4.22.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-30",
    "tag": "VEHICLES, PHYSICS & ATGM VISIBILITY",
    "title": "Explosive Civilian Vehicles, Realistic 3D Car Models & ATGM Visibility Sync",
    "paragraphs": [
      "Civilian vehicles (Sedan, SUV, Van) now detonate on tank contact, direct shell/missile hits, or nearby blasts—dealing area damage equal to half of a SCOUT tank's HP. On tank impact, the matching burnt wreck (CAR_SEDAN_WRECK, CAR_SUV_WRECK, CAR_VAN_WRECK) is tossed sideways onto an adjacent free cell (or omitted if blocked) and persists as battlefield debris. Rebuilt all three civilian cars and wrecks in Blender with sculpted automotive proportions, wheel arches, 5-spoke alloys, and flush pillars. Unified Hard Mode ATGM target visibility with player visibility, including radar through-obstacle detection and preventing seeker re-acquisition onto hidden tanks."
    ]
  },
  {
    "id": "v4.21.2",
    "version": "4.21.2",
    "label": "v4.21.2",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-30",
    "tag": "3D ASSETS & CODEX POLISH",
    "title": "Civilian Vehicle Proportions, Tactical Asset Z-Fighting Fixes & Codex Organization",
    "paragraphs": [
      "Rescaled civilian car and wreck GLB models so sedans and SUVs sit realistically smaller than tanks while commercial vans remain larger. Halved container corner-frame thickness and eliminated coplanar z-fighting on sandbag rows, open rail car corners/chassis, and 2×2 Codex building showcases. Fixed the missing jammerPulse ECM effect in Codex, reorganized Surfaces, Objects & Infrastructure (including Stone River Bridge), and Decorations & Props tabs, darkened wooden fences, and upgraded shrubs and road barricades with realistic multi-part geometry."
    ]
  },
  {
    "id": "v4.21.1",
    "version": "4.21.1",
    "label": "v4.21.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-30",
    "tag": "LOGISTICS & UI FIX",
    "title": "Fixed-Count Supply Air Drops & Compact HQ Upgrade Buttons",
    "paragraphs": [
      "Switched Supply Air Drop replenishment to exact fixed counts aligned with Frame 5 capacities (25/35/50 shells, 4/8/12 APS, 2/4/6 ATGMs, and 1/2/3 repair kits across HQ levels 1–3) instead of applying percentage scaling that caused APS and ATGM drops to under-deliver. Kept disabled HQ upgrade buttons compact on a single line by showing the upgrade cost while keeping the full reason in the tooltip."
    ]
  },
  {
    "id": "v4.21.0",
    "version": "4.21.0",
    "label": "v4.21.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-30",
    "tag": "DEPLOYMENT TERMINAL",
    "title": "Fullscreen Tactical Deployment Terminal & Live Progress",
    "paragraphs": [
      "Replaced the compact loading spinner with a fullscreen military deployment terminal featuring a 40×40 tactical sector minimap, sector recon and boss threat readout, Vanguard loadout telemetry, 4-stage loading progress (Engine, 3D Assets, Terrain, Shaders), and a live crew & HQ radio log. Embedded critical styles and early boot scripts directly in battlefield.html for instant first-frame rendering without layout shift."
    ]
  },
  {
    "id": "v4.20.5",
    "version": "4.20.5",
    "label": "v4.20.5",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-30",
    "tag": "RENDERING FIX",
    "title": "Swamp & Oil Ground Layer Z-Fighting Fix",
    "paragraphs": [
      "Eliminated texture flickering where swamp or oil slick edges overlap adjacent road curbs and lane markings by raising swamp and oil ground patch heights strictly above the road surface layers while keeping them below tank tracks."
    ]
  },
  {
    "id": "v4.20.4",
    "version": "4.20.4",
    "label": "v4.20.4",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-29",
    "tag": "MAPS & EDITOR",
    "title": "Longer Rail Consists & Campaign Map Refinements",
    "paragraphs": [
      "Extended rail train consists to 2–5 cars across campaign and contract maps (Milan Industrial, East Berlin Rail Yards, Remagen Bridgehead, Ruhr Coal & Steel, Rotterdam Europoort, and Barcelona Port), refined terrain and prop layouts in five campaign missions, and fixed map editor asset paths."
    ]
  },
  {
    "id": "v4.20.3",
    "version": "4.20.3",
    "label": "v4.20.3",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-29",
    "tag": "STABILITY FIX",
    "title": "ATGM Minefield Chain-Detonation Crash Fix",
    "paragraphs": [
      "Fixed a crash and game freeze when launching an ATGM over clustered landmines. The projectile loop now clamps the mine index and guards against removed entries when a chain detonation shrinks the active mine list mid-pass."
    ]
  },
  {
    "id": "v4.20.2",
    "version": "4.20.2",
    "label": "v4.20.2",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-28",
    "tag": "VISUAL FIX",
    "title": "Damaged Enemy Tank Visibility & Material Sync Fix",
    "paragraphs": [
      "Fixed a bug where enemy tanks damaged while out of line of sight or cloaked became permanently invisible (leaving only smoke and fire visible) once they entered the player's view. Per-rig tank materials now update damage charring in place without detaching visibility fade/stealth references or dropping track and glow shader hooks, and async GLB swaps immediately resync damage and opacity."
    ]
  },
  {
    "id": "v4.20.1",
    "version": "4.20.1",
    "label": "v4.20.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-28",
    "tag": "STABILITY FIX",
    "title": "Battlefield Module Preload & Import Map Ordering Fix",
    "paragraphs": [
      "Injected Battlefield modulepreload links synchronously after the Three.js import map is registered instead of declaring static modulepreload tags in HTML, preventing Chromium's preload scanner from intermittently failing to resolve \"three\" on page reload."
    ]
  },
  {
    "id": "v4.20.0",
    "version": "4.20.0",
    "label": "v4.20.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-28",
    "tag": "SHOWCASE DEMO",
    "title": "Interactive Showcase Demo on the Berlin Map",
    "paragraphs": [
      "Added an interactive 6-scene Berlin showcase demo with player control. Enemy tanks can now be scripted as actors by a scenario director and handed back to their own AI mid-scene, while keeping real weapons, abilities, damage and boss phases.",
      "Fixed mouse clicks on the air strike variant cards, the air support Abort button and the contract action buttons, which previously passed through to the battlefield."
    ]
  },
  {
    "id": "v4.19.0",
    "version": "4.19.0",
    "label": "v4.19.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-28",
    "tag": "DAMAGE STATES, DIRECTIONAL HITS & KAMIKAZE AI",
    "title": "4-Tier Tank Damage FX, Subsystem Hits & Aggressive Kamikaze",
    "paragraphs": [
      "Added 4-tier visual damage states (light smoke and scuffing below 100%, dark smoke and short-circuit sparks at 75%, thick soot and ember motes at 50%, and flames with heavy charring at 25%) with reversible repair recovery. Side and rear hits on regular enemies now damage tracks and engine subsystems, slowing or immobilizing them until repaired by an Engineer, while damaged enemy archetypes adapt their tactics. Overhauled Kamikaze AI to prevent wall-stuck stalls, boost interception priority, add a +25% nitro charge from 7 cells, and expand warhead proximity detonation."
    ]
  },
  {
    "id": "v4.18.1",
    "version": "4.18.1",
    "label": "v4.18.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-28",
    "tag": "APS HUD & PICKUP FIX",
    "title": "Accurate Unowned APS Status & Pickup Filtering",
    "paragraphs": [
      "Fixed the battle HUD so the APS tile displays OFF instead of active intercept charges when the 4-Corner APS module is not installed, and prevented APS and ATGM field pickups or air drops from granting charges without owning the corresponding module."
    ]
  },
  {
    "id": "v4.18.0",
    "version": "4.18.0",
    "label": "v4.18.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-28",
    "tag": "MEDAL SPRITES & CLEANER SAVE STORAGE",
    "title": "SVG Medal Icons & Streamlined Tank Config Storage",
    "paragraphs": [
      "Updated the Service Medals modal with custom SVG medal sprites and improved styling. Cleaned up browser storage keys by removing legacy version suffixes and unused parts inventory data, and separated persistent tank configuration (battle_tank_tank_config) from campaign profile saves so every mission starts with full ammo and intact components."
    ]
  },
  {
    "id": "v4.17.1",
    "version": "4.17.1",
    "label": "v4.17.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-28",
    "tag": "ROAD DEAD-ENDS & CAMPAIGN POLISH",
    "title": "Square Road Dead-Ends & Campaign Map Updates",
    "paragraphs": [
      "Kept 2-lane road dead-ends square instead of rounding them like turns, so rounded corners only appear on actual 1-lane and 2-lane bends. Updated Campaign missions 11 (Moravian Karst) and 13 (Prague Charles Bridge)."
    ]
  },
  {
    "id": "v4.17.0",
    "version": "4.17.0",
    "label": "v4.17.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-27",
    "tag": "HARD MODE REWARDS & TIERED MEDALS",
    "title": "Tiered Career Medals, Hard Mode Bonuses & Air Support Honors",
    "paragraphs": [
      "Added +25% bonus victory credits in Hard Mode and the new Vanguard-grade Iron Will medal for clearing the entire Campaign in Hard Mode. Reworked the Service Medal system into a 29-medal hybrid with progressive Bronze, Silver, and Gold tiers (Tank Ace, Double Strike, Air Support Ace, Mine Sweeper, Demolition Crew, Flank Master, Counter-Battery, Ghost Hunter, Amphibious Assault, Fortress Guardian, Hard Mode Veteran, and Paris Survivor) alongside new single-battle honors including Sky Hammer, Inferno Tamer, and Perfect Extraction."
    ]
  },
  {
    "id": "v4.16.0",
    "version": "4.16.0",
    "label": "v4.16.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-27",
    "tag": "ROUNDED ROADS, BUILDING ROOFS & CAMPAIGN POLISH",
    "title": "Rounded Road Turns, Unified Industrial Roofs & Campaign Map Fixes",
    "paragraphs": [
      "Added smooth rounded corners, curved curbs, and arc lane markings to 1-lane and 2-lane road turns while keeping map-edge road exits straight. Fixed directional roofs on 1-story industrial building styles so multi-tile blocks unite cleanly, updated campaign maps, and improved map editor rubble rendering and decoration clearing. Trains now also run on dead-end railroads that start at the map edge: they pull in, wait at the buffer stop and back out. Maps with several railroads send trains down each of them in turn, one at a time."
    ]
  },
  {
    "id": "v4.15.1",
    "version": "4.15.1",
    "label": "v4.15.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-27",
    "tag": "FASTER RENDERING & LIGHTER DOWNLOADS",
    "title": "Fewer Draw Calls on Bridge Maps & Compressed Models",
    "paragraphs": [
      "Merged the many small parts of procedural bridges and the Command Base into a few meshes, cutting draw calls by up to 77% on bridge-heavy maps like Amsterdam, Paris and Remagen. Compressed the Radar, battlefield props, railway bridge and defense turret models, shrinking them by about 90% with no visible change."
    ]
  },
  {
    "id": "v4.15.0",
    "version": "4.15.0",
    "label": "v4.15.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-27",
    "tag": "SMOOTHER COMBAT & TRACK FIX",
    "title": "Shader Prewarm, Lighter Tank Models & Visible Tracks on Roads",
    "paragraphs": [
      "Removed combat freezes by compiling every map, effect and tank shader behind the loading screen, loading Survival waves and air support models between fights instead of mid-battle, and simplifying all tank models 3-5x with no visible loss of detail. Tank tracks no longer sink into roads, sand and other ground layers."
    ]
  },
  {
    "id": "v4.14.0",
    "version": "4.14.0",
    "label": "v4.14.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-27",
    "tag": "3D RADAR TIERS, BOMBER AIR DROP & GARAGE",
    "title": "Blender Radar R1-R5 Models, Bomber Supply Drops & Garage Layout Fix",
    "paragraphs": [
      "Added five distinct Blender-modeled 3D Radar tiers (R1-R5) with baked PBR textures mounted on the player tank turret, cleared overlapping turret mast and center antenna geometry while preserving the left-rear antenna, updated Supply Air Drop to deploy from a strategic bomber flyby, and stabilized Garage supply card heights and MAX button sizing."
    ]
  },
  {
    "id": "v4.13.0",
    "version": "4.13.0",
    "label": "v4.13.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-27",
    "tag": "HQ COMMAND, RECON HUD & GARAGE",
    "title": "HQ Skill Tree, Recon Targeting Optics, Radar R1-R5 & Garage Redesign",
    "paragraphs": [
      "Added rank-gated air strike unlocks in Campaign, a full-screen recon plane targeting HUD with large aircraft silhouettes, a 3-branch HQ Command skill tree upgrading air support and passive radar/optics/base HP, a new 5-tier Radar component (R1-R5) enabling through-cover enemy detection up to 10 cells, purchasable APS and ATGM modules, and a redesigned Garage with inline component upgrades, 3D stage callout lines, right-side Tank Summary telemetry, and Buy Max resupply."
    ]
  },
  {
    "id": "v4.12.2",
    "version": "4.12.2",
    "label": "v4.12.2",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-26",
    "tag": "BATTLEFIELD PROPS & 3D VEHICLES",
    "title": "Realistic Civilian Cars, Burnt Wrecks & Larger Sandbags",
    "paragraphs": [
      "Replaced the placeholder car prop with three detailed Blender models (C-class sedan, SUV, and full-size commercial van) with a 20-color runtime paint pool, added three matching burnt-out car wreck props (car_wreck) weathered with soot, ash, and rust patches, and scaled up sandbag barricades for clearer battlefield visibility."
    ]
  },
  {
    "id": "v4.12.1",
    "version": "4.12.1",
    "label": "v4.12.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-26",
    "tag": "MOBILE EDITION & HOME LAYOUT",
    "title": "Mobile Edition Cross-Links & Responsive Home View",
    "paragraphs": [
      "Added direct links to BATTLE TANK Mobile (mobile.battletank.online) in the site footer across all locales and redesigned the mobile home hero to present a clean, centered mobile launch button while preserving desktop and landscape tablet layouts."
    ]
  },
  {
    "id": "v4.12.0",
    "version": "4.12.0",
    "label": "v4.12.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-26",
    "tag": "BATTLEFIELD OBJECTS & EDITOR",
    "title": "Railroad Infrastructure, Tactical Props & 3D Map Editor Upgrades",
    "paragraphs": [
      "Added railroad tracks, 3×3 rail curves, steel through-truss railroad bridges, animated moving railway trains with horn warnings and ramming physics, diesel locomotives, freight rail cars, shipping containers, EMP transformers with outgoing shockwave FX, sandbags, and crushable 3D props across campaign missions, backed by single-mesh GLB models, static-page clean-URL routing fixes, fuel-barrel building damage fixes, and an upgraded 3D Map Editor with 4-way rotation, fixed-footprint placement, and defense turret previews."
    ]
  },
  {
    "id": "v4.11.7",
    "version": "4.11.7",
    "label": "v4.11.7",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-26",
    "tag": "CAMPAIGN MAPS",
    "title": "Campaign Missions 01–07 Terrain & Layout Refinements",
    "paragraphs": [
      "Refined road networks, bridge crossings, modular building footprints, and tactical cover across Campaign Missions 01 through 07 (Rome Forum & Colosseum, Apennine Gorge, Milan Industrial, Lake Garda Verona, Dolomites Pass, Füssen Neuschwanstein, and Innsbruck Rail Tunnel)."
    ]
  },
  {
    "id": "v4.11.6",
    "version": "4.11.6",
    "label": "v4.11.6",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-26",
    "tag": "CAMPAIGN MAPS",
    "title": "Campaign Missions 28–38 Terrain & Layout Polish",
    "paragraphs": [
      "Refined terrain layouts, bridge alignments, building styles, and shoreline coverage across Campaign Missions 28 through 38 (Versailles, Lyon Industrial, Mont Blanc, Provence Lavender, Nice Côte d'Azur, Andorra Pas de la Casa, Bardenas Reales Range, Montserrat, Barcelona Gothic & Sagrada Família, Barcelona Montjuïc, and Barcelona Port)."
    ]
  },
  {
    "id": "v4.11.3",
    "version": "4.11.3",
    "label": "v4.11.3",
    "series": "4",
    "kind": "patch",
    "date": null,
    "tag": "CAMPAIGN MAPS & EDITOR",
    "title": "Campaign Missions 24–27 Polish & Map Editor Eraser Fix",
    "paragraphs": [
      "Refined Missions 24–27 (Brussels Cinquantenaire, Antwerp Docks, Scheldt Delta Dams, and Paris Champs-Élysées) and fixed the 3D Map Editor eraser tool so it properly removes landmarks and powerup markers on their respective tabs."
    ]
  },
  {
    "id": "v4.11.2",
    "version": "4.11.2",
    "label": "v4.11.2",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-25",
    "tag": "MAP EDITOR & LANDMARKS",
    "title": "3D Landmark Rotation, Real Editor Previews & Rotterdam Fix",
    "paragraphs": [
      "Added 90-degree rotation support for 3D map landmarks and aligned the Erasmus Bridge along the canal crossing on Mission 23 (Rotterdam Europoort). The 3D Map Editor now loads real GLB landmark models, supports rotating landmarks in place, and renders real ground textures, zones, paths, and decals matching the live battlefield."
    ]
  },
  {
    "id": "v4.11.0",
    "version": "4.11.0",
    "label": "v4.11.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-25",
    "tag": "MAP ARCHITECTURE & EDITOR",
    "title": "Unified Compact Terrain Format & Map Editor Improvements",
    "paragraphs": [
      "Migrated all 47 battlefield maps to a unified compact terrain array of rectangular regions and point entities, offloading bridge orientation and building style layout from runtime loading into a parallel bake-map validation tool. The 3D Map Editor now synchronizes modular building styles in real time, merges and auto-orients bridges across water, ice, stone, swamp, and rubble, and moves objects independently of ground surfaces and decals."
    ]
  },
  {
    "id": "v4.10.0",
    "version": "4.10.0",
    "label": "v4.10.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-24",
    "tag": "TACTICAL MECHANICS",
    "title": "Proximity Mine Detection & Radar Markers",
    "paragraphs": [
      "Map-placed and enemy mines now remain hidden until detected within a 3-cell radius of the player tank (through obstacles) or revealed by the Recon Drone, fading smoothly into view with a mine-detector audio ping and staying marked permanently once discovered. Player air-dropped mines remain visible immediately, and all discovered mines within radar range appear as distinct amber markers on the tactical minimap unaffected by Jammer ECM."
    ]
  },
  {
    "id": "v4.9.4",
    "version": "4.9.4",
    "label": "v4.9.4",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-24",
    "tag": "PERFORMANCE",
    "title": "Combat Frame-Pacing, AI Pathfinding & Rendering Optimizations",
    "paragraphs": [
      "Eliminated mid-combat frame spikes by removing redundant TileBatcher syncs during multi-tile explosions, pre-warming procedural rubble/crater/sand/swamp assets at sector load, staggering AI alert replanning with pooled typed-array A* pathfinding, optimizing continuous water/ice surface generation, deferring mid-combat storage writes, coalescing per-frame HUD and pointer aim updates, batching oil slick tiles with lazy fire rigs, and removing per-frame material cloning and array allocations."
    ]
  },
  {
    "id": "v4.9.3",
    "version": "4.9.3",
    "label": "v4.9.3",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-24",
    "tag": "CAMPAIGN MAPS & EDITOR",
    "title": "Campaign Mission 03–14 Map Refinements & 3D Editor Cursor",
    "paragraphs": [
      "Refined surface roads, tactical cover, and encounter placements across Campaign Missions 03 through 14 (Milan, Lake Garda, Dolomites, Füssen, Innsbruck, Hohensalzburg, Wachau, Vienna Hofburg, Moravian Karst, Prague Charles Bridge, and Bohemian Forest), and elevated the 3D editor tile cursor render order."
    ]
  },
  {
    "id": "v4.9.2",
    "version": "4.9.2",
    "label": "v4.9.2",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-24",
    "tag": "HOTFIX",
    "title": "Fix Import Map Ordering on Battlefield Reload",
    "paragraphs": [
      "Moved the Three.js import map in battlefield.html ahead of render-blocking stylesheets and scripts so modulepreload links never resolve \"three\" before the import map is registered on page reload."
    ]
  },
  {
    "id": "v4.9.1",
    "version": "4.9.1",
    "label": "v4.9.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-24",
    "tag": "ENGINE & MAP CLEANUP",
    "title": "Frame Spike PerfMonitor & Encounter Roster Derivation",
    "paragraphs": [
      "Added an opt-in ?perf frame-spike profiler (with __perfReport() console summary) to TankGameEngine, and updated map normalization to derive enemyPool and enemyCount directly from enemies.encounters across all 38 campaign missions and 5 contract maps."
    ]
  },
  {
    "id": "v4.9.0",
    "version": "4.9.0",
    "label": "v4.9.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-24",
    "tag": "THE IRON ROAD",
    "title": "Iron Road Campaign Story, Briefing UI & /campaign/walkthrough",
    "paragraphs": [
      "Integrated The Iron Road narrative and recon texts across all 38 missions and 5 locales, refined the Campaign briefing layout and HOSTILE FORCES roster, moved the walkthrough guide to /campaign/walkthrough with full 7-region and 38-mission coverage, and replaced legacy region thumbnails with mission renders."
    ]
  },
  {
    "id": "v4.8.0",
    "version": "4.8.0",
    "label": "v4.8.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-24",
    "tag": "BATTLE ECONOMY",
    "title": "Deferred Battle Credits & Loss Protection",
    "paragraphs": [
      "Battle earnings and expenses (air support, repair drones, recon drone, and in-battle garage purchases) now use temporary battle credits and are committed to your persistent balance only on victory. Defeat, aborting a mission, or reloading restores your pre-battle balance intact."
    ]
  },
  {
    "id": "v4.7.0",
    "version": "4.7.0",
    "label": "v4.7.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-23",
    "tag": "CAMERA & FPV",
    "title": "Discrete 90° Camera Rotation & Victory Shell FPV",
    "paragraphs": [
      "Added discrete 90-degree isometric camera rotation via Q/E keys and top HUD buttons with a synchronized camera-up radar minimap, moved Contract interactions to F, upgraded cannon shells to a 3D armor-piercing model, and enabled FPV chase camera tracking for predicted final victory shells."
    ]
  },
  {
    "id": "v4.6.8",
    "version": "4.6.8",
    "label": "v4.6.8",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-23",
    "tag": "HARD MODE FIX",
    "title": "Fix Hard Mode ATGM Lock on Enemy HQ",
    "paragraphs": [
      "Fixed an issue where Enemy HQ tiles blocked line-of-sight checks to themselves, preventing ATGM launches at the Enemy HQ after clearing all enemy tanks in Hard Mode."
    ]
  },
  {
    "id": "v4.6.7",
    "version": "4.6.7",
    "label": "v4.6.7",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-23",
    "tag": "BALANCE TUNING",
    "title": "Tier 3–5 Chassis Mass & Speed Rebalance",
    "paragraphs": [
      "Reduced chassis mass and increased speed multipliers for CH3 Heavy Torsion, CH4 Active All-Terrain, and CH5 Grav-Hover tracks."
    ]
  },
  {
    "id": "v4.6.6",
    "version": "4.6.6",
    "label": "v4.6.6",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-23",
    "tag": "REPOSITORY CLEANUP",
    "title": "Isolate Experimental Showcase Reel to Feature Branch",
    "paragraphs": [
      "Moved the experimental showcase reel and scripted engine hooks out of main into a dedicated feature branch."
    ]
  },
  {
    "id": "v4.6.5",
    "version": "4.6.5",
    "label": "v4.6.5",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-22",
    "tag": "96PX ICON PADDING",
    "title": "Full-Width 96x96 Tank Icon",
    "paragraphs": [
      "Removed horizontal inner padding from icon-96.png so the tank emblem fills the full 96x96 frame for sharper visibility in Google Search results."
    ]
  },
  {
    "id": "v4.6.4",
    "version": "4.6.4",
    "label": "v4.6.4",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-22",
    "tag": "FAVICON & APP ICONS",
    "title": "Hybrid Tank Favicons, Transparent Search Icon & Touch Icons",
    "paragraphs": [
      "Replaced the rounded-box favicon with a transparent, high-contrast tank silhouette for browser tabs (icon.svg, favicon.ico, 48x48) and a detailed transparent tank emblem for Google Search and PWA (96x96, 192x192, 512x512), plus full-bleed maskable and Apple touch icons."
    ]
  },
  {
    "id": "v4.6.3",
    "version": "4.6.3",
    "label": "v4.6.3",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-22",
    "tag": "GAME DESCRIPTIONS & DOCS CLEANUP",
    "title": "38-Mission Campaign, Survival & Contracts Copy Alignment",
    "paragraphs": [
      "Updated remaining outdated game descriptions (35 missions, 36x36 grid references) across the Battle City comparison page and its translations, README, demo, map registry, and achievement defaults to reflect the 38-mission 7-region campaign, 40x40 arenas, Survival modes, and all 7 Contracts."
    ]
  },
  {
    "id": "v4.6.0",
    "version": "4.6.0",
    "label": "v4.6.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-22",
    "tag": "AIR STRIKES, GARAGE & TEST ARCHITECTURE",
    "title": "Air Strike Concurrency, Garage Rename & Contract-Based Test Suite",
    "paragraphs": [
      "Limited concurrent air strikes while keeping air drops and field repairs independent, slowed aircraft flybys, and decoupled the Tactical Recon Drone module. Renamed Hangar to Garage across the game, UI, static pages, and scripts, and refactored the test suite to verify formulas, mechanics, and invariants rather than hardcoded balance numbers or engine internals."
    ]
  },
  {
    "id": "v4.5.2",
    "version": "4.5.2",
    "label": "v4.5.2",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-22",
    "tag": "Z-FIGHTING & SHIMMER FIX",
    "title": "3D Landmarks, Terrain GLBs, HQ & Bridge Z-Fighting Elimination",
    "paragraphs": [
      "Eliminated coplanar z-fighting and camera-motion shimmering across all 12 landmark GLB packs (including St. Stephen's Cathedral, Verona Arena, Colosseum, Eiffel Tower, and Barcelona Cathedral), terrain GLBs (brick, concrete, and modular buildings), procedural structures (Allied HQ, Enemy Stronghold, Concrete, Crates, Barrels, and Bridges), and landmark masonry mortar lines via fwidth antialiasing. Added scripts/check-zfighting.mjs to verify zero coplanar geometry conflicts across elements and surface combinations."
    ]
  },
  {
    "id": "v4.5.1",
    "version": "4.5.1",
    "label": "v4.5.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-22",
    "tag": "HARD MODE ATGM & HQ RECON",
    "title": "Hard Mode ATGM Seeker, 10-Cell HQ Recon & Campaign Layout Polish",
    "paragraphs": [
      "Fixed Hard Mode ATGM targeting so missiles require a visible target at launch, fly to the target's last known position if sight is lost, re-acquire non-cloaked enemies within a 4-cell seeker radius (MISSILE.SEEK_RADIUS_CELLS), and detonate at the last known point if none are found. Added a 10-cell recon perimeter around the player's living HQ (ENEMY_VISIBILITY.HQ_RECON_RADIUS_CELLS) and refined the 3-column Campaign workspace flex sizing."
    ]
  },
  {
    "id": "v4.5.0",
    "version": "4.5.0",
    "label": "v4.5.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-22",
    "tag": "CAMPAIGN REGION MAPS & HUD FIX",
    "title": "3-Column Campaign Theater Maps & Tank Silhouette Sync Fix",
    "paragraphs": [
      "Redesigned the Campaign page into a 3-column layout with pre-rendered tactical SVG region maps for all 7 European sectors (Italy, Alps, Bohemia & Saxony, Germany, Low Countries, France, and Pyrenees & Catalonia), interactive mission markers at real geographic coordinates, and dashed route lines alongside the mission briefing and recon photo. Fixed the bottom-left tank damage silhouette cache in the battle HUD so repaired component faults and armor panels update immediately."
    ]
  },
  {
    "id": "v4.4.2",
    "version": "4.4.2",
    "label": "v4.4.2",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-22",
    "tag": "SITE GUIDES & CAMPAIGN DOCS",
    "title": "Hard Mode, Tactical Recon Drone & 38-Mission Campaign Docs",
    "paragraphs": [
      "Updated the How to Play, Destructible Terrain, Arsenal, Campaign, Walkthrough, About, and Home pages (plus all 4 localized editions) to document Hard Mode line-of-sight visibility, the Tactical Recon Drone (Key R, $1,200), and the full 38-mission Iron Road campaign."
    ]
  },
  {
    "id": "v4.4.1",
    "version": "4.4.1",
    "label": "v4.4.1",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-22",
    "tag": "EXTENDED PRELOADING & MODULEPRELOAD",
    "title": "Three.js Addons, Map JSONs, Priority Audio & Engine Modulepreload",
    "paragraphs": [
      "Extended background HTTP-cache preloading on menu pages to include the Three.js GLTF/Draco/KTX2 addon module chain, all 46 map JSON files (prioritizing the selected mission), fortified enemy base defense turret GLBs, and priority combat audio files. Aligned SoundManager priority keys with actual audio assets and added modulepreload links in battlefield.html for critical engine modules."
    ]
  },
  {
    "id": "v4.4.0",
    "version": "4.4.0",
    "label": "v4.4.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-22",
    "tag": "PERFORMANCE & FASTER BATTLEFIELD LOADING",
    "title": "Background Asset Preloading, Performance Audit Fixes & Clean Mission URLs",
    "paragraphs": [
      "Added silent low-priority HTTP-cache preloading on menu pages (Home, Campaign, Survival, and Contracts) after page load and idle to warm Three.js/Draco/Basis decoders, the player tank, terrain, and mission-specific enemy and landmark GLBs before entering Battlefield. Fixed memory leaks, reduced draw calls and CPU overhead, compressed world GLBs, and simplified Battlefield URLs to a single ?mission=campaign-01 parameter."
    ]
  },
  {
    "id": "v4.3.0",
    "version": "4.3.0",
    "label": "v4.3.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-22",
    "tag": "3D CODEX LANDMARKS & VISUAL OVERHAUL",
    "title": "3D Codex Landmarks Tab, Realistic Monument Lighting & Unified Fallback",
    "paragraphs": [
      "Added a dedicated LANDMARKS tab to the 3D Codex studio showcasing all 43 battlefield monuments with footprint, height, collision, and GLB pack telemetry, plus copyable text across Codex panels. Darkened overly bright stone/limestone/sandstone materials across Paris, Berlin, Versailles, Brussels, Rome, Vienna, Amsterdam, Alps, Italy, and Germany landmark packs, fixed water z-fighting on Manneken Pis, rebuilt ELYSEE_RUINED, SAGRADA_FAMILIA, BARCELONA_CATHEDRAL, MONTJUIC_CASTLE, NEUSCHWANSTEIN, and VERONA_ARENA with richer architectural detail, and replaced 40+ per-landmark code fallbacks with a single unified procedural fallback."
    ]
  },
  {
    "id": "v4.2.0",
    "version": "4.2.0",
    "label": "v4.2.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-22",
    "tag": "HARD MODE & RECON DRONE",
    "title": "Hard Mode Line-of-Sight Visibility & Tactical Recon Drone",
    "paragraphs": [
      "Added a Hard Mode setting where enemy tanks outside your direct line of sight smoothly fade out behind obstacles while radar continues tracking nearby contacts unless jammed. Audited all terrain and structure types with an explicit blocksLineOfSight flag (structures like brick, concrete, houses, landmarks, and bases block vision; water towers, crates, barrels, and hedgehogs do not; forest limits visibility beyond 7.5m). Added the purchasable Tactical Recon Drone module (Key R / HUD button) that flies to the cursor and orbits in a 4-cell radius for 12s, revealing hidden and camouflaged enemies within 6 cells."
    ]
  },
  {
    "id": "v4.1.6",
    "version": "4.1.6",
    "label": "v4.1.6",
    "series": "4",
    "kind": "patch",
    "date": "2026-11-21",
    "tag": "HOWITZER SHELLS & MAP SUPPLY BOXES",
    "title": "155mm Howitzer Shell 3D Model & 8 Supply Crates Per Map",
    "paragraphs": [
      "Rebuilt the HOWITZER indirect-fire artillery shell with a detailed 155mm 3D model (ogive nose, brass fuze, HE warning band, copper driving band, boat-tail, and tracer glow) with parabolic arc pitch and rifled spin in both battlefield combat and the 3D Codex. Distributed 8 accessible supply BOX crates across all 39 campaign, contract, and survival maps that previously had fewer."
    ]
  },
  {
    "id": "v4.1.0",
    "version": "4.1.0",
    "label": "v4.1.0",
    "series": "4",
    "kind": "feature",
    "date": "2026-11-21",
    "tag": "IRON ROAD CAMPAIGN & LANDMARKS",
    "title": "38-Mission Campaign Maps, 3D Landmark Packs, Recon UI & ATGM Steering",
    "paragraphs": [
      "Authored all 37 new Rome-to-Barcelona (The Iron Road) campaign maps, added 38 mission recon preview images, and built 7 Blender 3D landmark packs (Vienna, Amsterdam, Barcelona, Alps, Italy, Germany, and Rotterdam). Redesigned the Campaign page with an operation goal banner, clean 600×600 ISR recon view with EO-IR reticle, and larger briefing typography. Added ATGM landmark-avoidance steering and dynamic climb/dive FPV camera pitch."
    ]
  },
  {
    "id": "v3.4.0",
    "version": "3.4.0",
    "label": "v3.4.0",
    "series": "3",
    "kind": "feature",
    "date": null,
    "tag": "MAP TOOLING",
    "title": "Theme-Based Map Creation Workflow & Editor Map Links",
    "paragraphs": [
      "Added a map creation workflow that turns a theme or a real place into a realistic, playable 40x40 battlefield draft with rules for road networks, buildings, water, vegetation, the war layer, and tactical routes. The dev map editor can now open any map file directly from its URL. The game no longer adds walls around the allied HQ on its own: every map now draws its HQ cover itself. Five new real-place maps are now operation contracts on the Contracts board: Charles Bridge in Prague, Brandenburg Gate in Berlin, Versailles, an assault on an enemy HQ in Brussels (with the Atomium, the Cinquantenaire arch, the Town Hall and Manneken Pis) and Remagen Bridgehead. Their story is still a placeholder, and campaign missions 1-5 are temporary placeholder fields until the campaign is rewritten."
    ]
  },
  {
    "id": "v3.3.0",
    "version": "3.3.0",
    "label": "v3.3.0",
    "series": "3",
    "kind": "feature",
    "date": "2026-11-21",
    "tag": "MAP EDITOR & TERRAIN POLISH",
    "title": "3D Dev Map Editor, Oil Chain-Ignition & Terrain Fixes",
    "paragraphs": [
      "Added a standalone 3D map editor outside the deployed game bundle for authoring 40x40 terrain layers, buildings, landmarks, decorations, and spawns. Fixed grass-to-road edge z-fighting, enabled burning oil slicks to chain-ignite adjacent layered oil cells and detonate barrels on burnout, and normalized empty ground tokens across all sector maps."
    ]
  },
  {
    "id": "v3.2.0",
    "version": "3.2.0",
    "label": "v3.2.0",
    "series": "3",
    "kind": "feature",
    "date": "2026-11-20",
    "tag": "RADAR & AIR SUPPORT",
    "title": "Tactical Satellite Radar & Off-Map Aircraft Approaches",
    "paragraphs": [
      "Redesigned the bottom-right radar with a live tactical terrain map, compass degree bezel, N/E/S/W badges, 500 m scale bar, turret FOV cone, and diamond-chevron contact markers. Strategic Bomber and AC-130 Spooky air support now fly in from outside the map perimeter and depart off-map after completing their mission."
    ]
  },
  {
    "id": "v3.1.0",
    "version": "3.1.0",
    "label": "v3.1.0",
    "series": "3",
    "kind": "feature",
    "date": "2026-11-20",
    "tag": "CINEMATICS & FPV",
    "title": "Victory Orbit Camera & Missile FPV Chase Cam",
    "paragraphs": [
      "Added a 3.2s victory cinematics sequence that zooms in on the final destroyed tank or Enemy HQ, orbits 360° around it, and triggers its explosion ~1s into the orbit before showing the results modal. Added an optional Missile FPV chase camera (HUD button and V key) with 0.75× slow motion, a 1s post-explosion hold, and tuned matte missile airframes with a bluish-scarlet nozzle exhaust."
    ]
  },
  {
    "id": "v3.0.4",
    "version": "3.0.4",
    "label": "v3.0.4",
    "series": "3",
    "kind": "patch",
    "date": "2026-11-20",
    "tag": "MAP FIX",
    "title": "Oil Surface Under Barrels Fixed",
    "paragraphs": [
      "Updated 26 barrel cells across 5 campaign and survival maps so barrels next to oil slicks now sit directly on oil instead of clean ground, and added a map-check script."
    ]
  },
  {
    "id": "v3.0.3",
    "version": "3.0.3",
    "label": "v3.0.3",
    "series": "3",
    "kind": "patch",
    "date": "2026-11-20",
    "tag": "BALANCE",
    "title": "Air Support Credit Costs Rebalanced",
    "paragraphs": [
      "Increased Air Support call costs to $3,000 for Air Strikes and Carpet Air Mines and $2,000 for Air Repair Drone and Supply Air Drop, and updated the Arsenal guide accordingly."
    ]
  },
  {
    "id": "v3.0.2",
    "version": "3.0.2",
    "label": "v3.0.2",
    "series": "3",
    "kind": "patch",
    "date": "2026-11-20",
    "tag": "ARCHITECTURE",
    "title": "Vehicles & Air Ordnance Separation",
    "paragraphs": [
      "Organized all vehicle configs (tanks, aircraft, and repair drone) under public/src/game/vehicles/ and extracted air-dropped bombs, thermobaric missiles, and air mines into public/src/game/components/ordnance.js."
    ]
  },
  {
    "id": "v3.0.1",
    "version": "3.0.1",
    "label": "v3.0.1",
    "series": "3",
    "kind": "patch",
    "date": "2026-11-20",
    "tag": "DOCS",
    "title": "Air Support & Thermobaric Guide Updates",
    "paragraphs": [
      "Updated the How to Play, Arsenal, Destructible Terrain, and Enemies pages (across all 5 locales) with Air Support hotkeys (5–8), call specs, and the reworked 3.5-cell thermobaric ice-melting and swamp effects."
    ]
  },
  {
    "id": "v3.0.0",
    "version": "3.0.0",
    "label": "v3.0.0",
    "series": "3",
    "kind": "major",
    "date": "2026-11-20",
    "tag": "AIR SUPPORT",
    "title": "Tactical Air Support System",
    "paragraphs": [
      "Added a permanent Air Support HUD bar with four credit-purchased combat calls: Air Strike (high-altitude 3-bomb flyby, thermobaric missile, or 15s AC-130 Spooky orbit), Air Repair drone (+20 HP and full module restoration), Carpet Air Mines (3x3 neutral mine drop), and targeted Supply Air Drop, complete with tactical pause map panning."
    ]
  },
  {
    "id": "v2.3.10",
    "version": "2.3.10",
    "label": "v2.3.10",
    "series": "2",
    "kind": "patch",
    "date": "2026-11-20",
    "tag": "CONTRACTS",
    "title": "Isolated Contracts Session Economy",
    "paragraphs": [
      "Isolated <code>Contracts</code> credits from the Campaign profile: every contract now deploys with a stock Tier I tank and <code>$500</code> in session credits (<code>CONTRACT_CONFIG.STARTING_CREDITS</code>), matching Survival mode."
    ]
  },
  {
    "id": "v2.3.9",
    "version": "2.3.9",
    "label": "v2.3.9",
    "series": "2",
    "kind": "patch",
    "date": "2026-11-20",
    "tag": "BUGFIX",
    "title": "Forest Canopy Flicker Fix",
    "paragraphs": [
      "Removed unnecessary <code>transparent: true</code> and <code>opacity: 0.9</code> from batched <code>FOREST</code> foliage materials to eliminate instanced depth-sorting flicker across dense forest clusters."
    ]
  },
  {
    "id": "v2.3.8",
    "version": "2.3.8",
    "label": "v2.3.8",
    "series": "2",
    "kind": "patch",
    "date": "2026-11-20",
    "tag": "SEO",
    "title": "Expanded Multilingual About Page & FAQ Schema",
    "paragraphs": [
      "Expanded the <code>/about</code> page across all five locales (<code>en</code>, <code>es</code>, <code>pt-br</code>, <code>de</code>, <code>fr</code>) with game mode breakdowns, zero-friction browser play copy, a 4-question FAQ section, and <code>FAQPage</code> JSON-LD."
    ]
  },
  {
    "id": "v2.3.7",
    "version": "2.3.7",
    "label": "v2.3.7",
    "series": "2",
    "kind": "patch",
    "date": "2026-11-20",
    "tag": "BUGFIX",
    "title": "Flamethrower Pathing & Medal Accuracy Fixes",
    "paragraphs": [
      "Prevented <code>FLAMETHROWER</code> tanks from stalling on <code>breachTarget</code> obstacles when the player is beyond flame range, restricted their breaching to <code>BOXES</code>, passed explosion hit aspect for <code>flank_master</code> and <code>exploit_the_gap</code>, fixed <code>STEALTH</code> stationary detection for <code>ghost_hunter</code>, and aligned <code>hydra_dodger</code> and <code>titan_breaker</code> with <code>mammoth_slayer</code>."
    ]
  },
  {
    "id": "v2.3.6",
    "version": "2.3.6",
    "label": "v2.3.6",
    "series": "2",
    "kind": "patch",
    "date": "2026-11-20",
    "tag": "BUGFIX",
    "title": "Enemy Class Normalization in Medal Tracker",
    "paragraphs": [
      "Fixed an <code>enemyClass</code> case mismatch in <code>createBattleMedalTracker</code> where runtime <code>EnemyClass</code> identifiers (such as <code>bossMammoth</code>, <code>bossHydra</code>, <code>bossTitan</code>, and <code>sapper</code>) did not match uppercase medal keys, blocking boss and class-specific medals and kill XP."
    ]
  },
  {
    "id": "v2.3.5",
    "version": "2.3.5",
    "label": "v2.3.5",
    "series": "2",
    "kind": "patch",
    "date": "2026-11-20",
    "tag": "BUGFIX",
    "title": "Mammoth Slayer Medal Fix",
    "paragraphs": [
      "Removed the <code>isVictory</code> requirement from the <code>mammoth_slayer</code> medal so defeating <code>BOSS_MAMMOTH</code> awards the medal regardless of battle outcome, and updated its description across all locales."
    ]
  },
  {
    "id": "v2.3.4",
    "version": "2.3.4",
    "label": "v2.3.4",
    "series": "2",
    "kind": "patch",
    "date": "2026-11-20",
    "tag": "TOOLING",
    "title": "Migration to pnpm",
    "paragraphs": [
      "Migrated repository package management from npm to pnpm (v12.21.0) with <code>pnpm-lock.yaml</code>, <code>pnpm-workspace.yaml</code>, and updated build, deploy, and git hook scripts."
    ]
  },
  {
    "id": "v2.3.3",
    "version": "2.3.3",
    "label": "v2.3.3",
    "series": "2",
    "kind": "patch",
    "date": "2026-11-20",
    "tag": "BALANCE",
    "title": "Frame-Scaled Repair Kits & Mission 35 Air Drops",
    "paragraphs": [
      "Scaled maximum RM-1 Field Repair Kit and emergency repair kit charges from 1 to 5 based on Frame tier (F1–F5), reduced RM-1 cooldown by ~30% (45s to 32s), and added 5 repair kit charges to Mission 35 air drops."
    ]
  },
  {
    "id": "v2.3.2",
    "version": "2.3.2",
    "label": "v2.3.2",
    "series": "2",
    "kind": "patch",
    "date": "2026-11-19",
    "tag": "BUGFIX",
    "title": "JAMMER ECM Fix",
    "paragraphs": [
      "Fixed an enemy class case mismatch in <code>hasJammerModule</code> that prevented <code>JAMMER</code> tanks from triggering 20-cell radar interference and 5-cell APS / ATGM disruption in live battles, preserved enemy <code>loadout</code> on spawn, and fixed the same class comparison in battle medal tracking."
    ]
  },
  {
    "id": "v2.3.1",
    "version": "2.3.1",
    "label": "v2.3.1",
    "series": "2",
    "kind": "patch",
    "date": "2026-11-19",
    "tag": "SEO",
    "title": "Search-Friendly Page Copy",
    "paragraphs": [
      "Reworded the home page and the Battle City comparison page in all five languages to match how players search for free online tank games, added a Chromebook answer to the FAQ and a short tagline under the home page title."
    ]
  },
  {
    "id": "v2.3.0",
    "version": "2.3.0",
    "label": "v2.3.0",
    "series": "2",
    "kind": "feature",
    "date": "2026-11-19",
    "tag": "FRANÇAIS",
    "title": "French (fr) Localization",
    "paragraphs": [
      "Added full French (fr) support across the battlefield interface (HUD, Garage, medals, settings, banners, and mission briefings) and all 15 localized static pages under <code>/fr/</code> with <code>hreflang</code> links and sitemap entries."
    ]
  },
  {
    "id": "v2.2.0",
    "version": "2.2.0",
    "label": "v2.2.0",
    "series": "2",
    "kind": "feature",
    "date": "2026-11-19",
    "tag": "DEUTSCH",
    "title": "German (de) Localization",
    "paragraphs": [
      "Added full German (de) support across the battlefield interface (HUD, Garage, medals, settings, banners, and mission briefings) and all 15 localized static pages under <code>/de/</code> with <code>hreflang</code> links and sitemap entries."
    ]
  },
  {
    "id": "v2.1.0",
    "version": "2.1.0",
    "label": "v2.1.0",
    "series": "2",
    "kind": "feature",
    "date": "2026-11-19",
    "tag": "PORTUGUÊS (BRASIL)",
    "title": "Brazilian Portuguese (pt-BR) Localization",
    "paragraphs": [
      "Added full Brazilian Portuguese (pt-BR) support across the battlefield interface (HUD, Garage, medals, settings, banners, and mission briefings) and all 15 localized static pages under <code>/pt-br/</code> with BCP 47 <code>pt-BR</code> hreflang links and sitemap entries."
    ]
  },
  {
    "id": "v2.0.0",
    "version": "2.0.0",
    "label": "v2.0.0",
    "series": "2",
    "kind": "major",
    "date": "2026-11-19",
    "tag": "ASTRO SITE",
    "title": "Static Pages Built with Astro",
    "paragraphs": [
      "All guide, mode and info pages, in English and Spanish, are now rendered at build time by Astro from one shared layout, footer and page source per page. URLs, text, meta tags and structured data stay the same, and the game itself still runs as plain ES modules with no bundler."
    ]
  },
  {
    "id": "v1.31.0",
    "version": "1.31.0",
    "label": "v1.31.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-19",
    "tag": "LANGUAGE MENU",
    "title": "EN / ES Language Dropdown",
    "paragraphs": [
      "The footer language switcher is now a dropdown menu with English and Spanish options that opens the same page in the chosen language and highlights the current one. The Language setting in Settings is now a select list instead of a cycle button."
    ]
  },
  {
    "id": "v1.30.0",
    "version": "1.30.0",
    "label": "v1.30.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-19",
    "tag": "FULL SPANISH SITE",
    "title": "All Game Modes, Guides & Info Pages in Spanish",
    "paragraphs": [
      "Added Spanish versions under <code>/es/</code> for 13 more pages: <a href=./es/campaign>Campaign</a>, <a href=./es/survival>Survival</a>, <a href=./es/contracts>Contracts</a>, <a href=./es/how-to-play>How to Play</a>, <a href=./es/campaign/walkthrough>Walkthrough</a>, <a href=./es/arsenal>Arsenal</a>, <a href=./es/destructible-terrain>Destructible Terrain</a>, <a href=./es/games-like-battle-city>Games Like Battle City</a>, <a href=./es/tech>Under the Hood</a>, <a href=./es/about>About</a>, <a href=./es/privacy-policy>Privacy Policy</a>, <a href=./es/terms>Terms</a> and <a href=./es/contact>Contact</a>, complete with <code>hreflang</code> links and sitemap entries."
    ]
  },
  {
    "id": "v1.29.2",
    "version": "1.29.2",
    "label": "v1.29.2",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-19",
    "tag": "LANGUAGE SWITCHER & SITEMAP",
    "title": "Highlighted Footer Language Toggle & Sitemap Hreflang Links",
    "paragraphs": [
      "Styled the footer language switcher with an amber tactical badge and globe icon so it stands out from regular links, and added <code>xhtml:link</code> <code>hreflang</code> alternates for the English and Spanish page pairs in <code>sitemap.xml</code>."
    ]
  },
  {
    "id": "v1.29.1",
    "version": "1.29.1",
    "label": "v1.29.1",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-19",
    "tag": "FOOTER CLEANUP",
    "title": "Removed Armored Footer Bracket Decoration",
    "paragraphs": [
      "Removed the decorative <code>.armored-footer-bracket</code> element and its CSS rules across all public pages for a cleaner footer bar."
    ]
  },
  {
    "id": "v1.29.0",
    "version": "1.29.0",
    "label": "v1.29.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-19",
    "tag": "SPANISH LANGUAGE",
    "title": "Play BATTLE TANK in Spanish",
    "paragraphs": [
      "The whole battlefield interface is now available in Spanish: HUD, Garage, pause and result screens, medals, status banners, tank and component names, and mission briefings shown in battle. Choose the language in Settings, or open the new Spanish <a href=./es/>home page</a> and <a href=./es/enemies>enemy guide</a>. The game remembers your choice, and every other page stays in English."
    ]
  },
  {
    "id": "v1.28.0",
    "version": "1.28.0",
    "label": "v1.28.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-19",
    "tag": "MARKDOWN FOR AI AGENTS",
    "title": "Markdown Copies of Every Page & Full-Site llms-full.txt",
    "paragraphs": [
      "Every public page now has a clean Markdown copy for AI assistants and agents: add <code>.md</code> to its address (the home page is <code>/index.md</code>). Each page links its copy, <code>llms.txt</code> now points to the Markdown versions, and the new <code>llms-full.txt</code> holds the whole site in one file. The copies are generated from the pages on every release, so they always match the site."
    ]
  },
  {
    "id": "v1.27.0",
    "version": "1.27.0",
    "label": "v1.27.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-19",
    "tag": "NEW GUIDES & TERMS OF SERVICE",
    "title": "Destructible Terrain Guide, Battle City Comparison, Tech Page & Terms",
    "paragraphs": [
      "Added four new pages: a <a href=./destructible-terrain>Destructible Terrain guide</a> covering every wall, surface and explosive object; <a href=./games-like-battle-city>Games Like Battle City</a>, comparing BATTLE TANK with the 1985 arcade classic; <a href=./tech>Under the Hood</a>, explaining the Three.js and WebGL engine; and <a href=./terms>Terms of Service</a>. Every page footer now links to all guides. The game is now described as \"inspired by Battle City\" instead of a remake, and between-mission ad breaks are limited to one every 120 seconds."
    ]
  },
  {
    "id": "v1.26.2",
    "version": "1.26.2",
    "label": "v1.26.2",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-19",
    "tag": "SEO PAGE METADATA & HOME FAQ",
    "title": "Search-Friendly Page Titles, Home Page FAQ & Richer Structured Data",
    "paragraphs": [
      "Rewrote the home page title, description and social cards around 3D isometric Battle City-style tank combat, co-typed its JSON-LD as <code>VideoGame</code> + <code>WebApplication</code>, and added an 8-question FAQ with matching <code>FAQPage</code> markup. Campaign, Survival, Contracts, Arsenal, Enemies and How to Play now each have their own focused title, description, heading, intro line and image descriptions."
    ]
  },
  {
    "id": "v1.26.0",
    "version": "1.26.0",
    "label": "v1.26.0",
    "series": "1",
    "kind": "feature",
    "date": null,
    "tag": "PASSIVE JAMMER ECM REWORK",
    "title": "Continuous 20-Cell Radar Interference & 5-Cell APS / ATGM Disruption",
    "paragraphs": [
      "Reworked the <code>JAMMER</code> module into a continuously active passive ECM system: within 20 cells it scrambles the player's radar (hiding 50% of real contacts and injecting 50% false blips), and within 5 cells it disables player APS interception, blocks ATGM launch, and makes in-flight player ATGMs lose lock and fly straight to a random impact point up to 3 cells ahead. The Jammer now screens allies from 3-5 cells in timed runs and withdraws out of sight between them. Removed the legacy periodic jammer pulse ability."
    ]
  },
  {
    "id": "v1.25.2",
    "version": "1.25.2",
    "label": "v1.25.2",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-19",
    "tag": "AIRDROP LANDING VALIDATION & MID-FLIGHT DRIFT",
    "title": "Prevent AirDrop Crates from Landing on Occupied Cells & Shift Target Mid-Flight",
    "paragraphs": [
      "Updated <code>PowerupsController</code> and <code>engineerSupport</code> so parachute AirDrops avoid live turrets, burning tiles, mines, pickups, tanks, and newly built <code>BRICK</code> walls, allow landing on <code>GRASS</code> and <code>STONE</code>, and smoothly drift to the nearest clear cell if their target becomes occupied during descent."
    ]
  },
  {
    "id": "v1.25.1",
    "version": "1.25.1",
    "label": "v1.25.1",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-18",
    "tag": "FOREST GROUND ZONE DECORATION FIX",
    "title": "Paint Zone Surfaces Under FOREST & Decoration Tiles on GROUND",
    "paragraphs": [
      "Fixed <code>decorationCellAllowed</code> and <code>paintDecoration</code> in <code>decoration.js</code> and <code>urban-ground.js</code> to check <code>surfaceGrid</code> instead of the top-layer <code>grid</code>, preventing light-gray unmasked squares from appearing beneath <code>FOREST</code> clusters inside asphalt, concrete, and gravel decoration zones."
    ]
  },
  {
    "id": "v1.25.0",
    "version": "1.25.0",
    "label": "v1.25.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-18",
    "tag": "LAYERED TERRAIN, SURFACE & OBJECT ARCHITECTURE",
    "title": "Separated Surface, Decoration, Facility & Wall Layers, Removed SPAWNER & Migrated All Maps",
    "paragraphs": [
      "Reworked arena cells into explicit <code>surface</code> (<code>GROUND</code>, <code>ROAD</code>, <code>GRASS</code>, <code>STONE</code>, <code>SAND</code>, <code>WATER</code>, <code>ICE</code>, <code>SWAMP</code>, <code>OIL_SLICK</code>) and primary object (<code>decoration</code>, <code>facility</code>, <code>wall</code>) layers with placement compatibility checks (<code>layers.js</code>, <code>surfaces.js</code>). New <code>STONE</code> rocky ground caps tracked hulls at 1.5 cells/s (CH4 / CH5 / hover immune). Removed hardcoded soil decals under <code>FOREST</code> trees (grass and stone patches are instanced), completely removed legacy <code>SPAWNER</code> pads (enemies enter through each map's <code>enemies.entrances</code>), enabled wave-like forest fire spread, and migrated all 39 maps to dual <code>surfaceLayout</code> + <code>objectLayout</code> grids. Tank traction now combines both layers from the surface catalog for the player and enemies (a crater on a road keeps part of the road bonus); craters keep the road or grass beneath them, and exploded barrels no longer leave invisible obstacles."
    ]
  },
  {
    "id": "v1.24.1",
    "version": "1.24.1",
    "label": "v1.24.1",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-18",
    "tag": "BURNING OIL SPREAD TO FOREST & BUILDING DAMAGE",
    "title": "Burning Oil Slicks Ignite Adjacent Forests & Damage Neighboring Buildings",
    "paragraphs": [
      "Updated <code>TerrainDestructionController.updateBurningOil</code> so burning <code>OIL_SLICK</code> tiles ignite orthogonally adjacent <code>FOREST</code> cells after flashover and deal periodic fire damage (4 HP/s) to neighboring <code>HOUSE_1</code> and <code>HOUSE_2</code> buildings."
    ]
  },
  {
    "id": "v1.24.0",
    "version": "1.24.0",
    "label": "v1.24.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-18",
    "tag": "VOLATILE OIL SLICK INFERNO, IGNITION & MAP DISTRIBUTION",
    "title": "3D Burning Oil Slick Inferno, Full Ignition Triggers & Map-Wide Oil Placement",
    "paragraphs": [
      "Overhauled burning <code>OIL_SLICK</code> visuals with a 3D animated fire-bed, 6 flickering flame tongues, boiling oil rings, and multi-layered fire, spark, and black smoke particles (<code>models.js</code>, <code>fx-system.js</code>, and 3D Codex). Added chain ignition across adjacent oil tiles, ignition from destroyed tanks, thermobaric blasts, burning forests, and tank-hitting shells, fixed per-frame fire DoT screen-shake/audio spam, and placed 290 new <code>OIL_SLICK</code> tiles across all 39 campaign, contract, and survival maps."
    ]
  },
  {
    "id": "v1.23.8",
    "version": "1.23.8",
    "label": "v1.23.8",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-18",
    "tag": "TABLET TOUCH CONTROLS AUTO-DETECTION REFINEMENT",
    "title": "Prevent Tablet Touch Controls from Auto-Activating on Desktop Resolutions & Mouse Input",
    "paragraphs": [
      "Refined <code>isTouchCapable()</code> and <code>isMobileOrTabletDevice()</code> to exclude desktop viewports wider than 1366px and desktop touch/stylus laptops with a fine primary pointer, and updated <code>main.js</code> to sync touch controls on viewport resize and hide them on mouse interaction in <code>auto</code> mode."
    ]
  },
  {
    "id": "v1.23.7",
    "version": "1.23.7",
    "label": "v1.23.7",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-18",
    "tag": "PRODUCTION HOSTNAME GATE FOR GTM & ADSENSE",
    "title": "Gate Google Tag Manager & AdSense Script Loading to Production Domain Only",
    "paragraphs": [
      "Restricted Google Tag Manager (<code>gtm.js</code>) and Google AdSense (<code>adsbygoogle.js</code>) script loading across all HTML pages strictly to the production hostname (<code>battletank.online</code>), preventing analytics and ad requests on preview deployments and localhost, and simplified the Itch.io build script in <code>scripts/build-itch.mjs</code>."
    ]
  },
  {
    "id": "v1.23.6",
    "version": "1.23.6",
    "label": "v1.23.6",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-18",
    "tag": "ANALYTICS TELEMETRY, INTERNAL TRAFFIC FLAG & FPS SAMPLING",
    "title": "Refined GA4 Telemetry, Internal Traffic Filter, Average FPS Sampling & Campaign Progress Property",
    "paragraphs": [
      "Added <code>?internal=1</code> developer traffic tagging across all HTML pages, removed duplicate manual <code>page_view</code> dispatches in favor of native Google Tag tracking, and added <code>game_ready</code> load timing, combat <code>fps_avg</code> sampling, <code>max_mission</code> user properties, and pre-navigation <code>mission_abort</code> settlement."
    ]
  },
  {
    "id": "v1.23.5",
    "version": "1.23.5",
    "label": "v1.23.5",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-18",
    "tag": "SEO METADATA & DEPLOY SITEMAP REFRESH",
    "title": "Updated Home Page SEO Metadata & Automated Sitemap / JSON-LD Version Sync on Deploy",
    "paragraphs": [
      "Refined the home page title, meta description, Open Graph, Twitter Card, and JSON-LD metadata in <code>index.html</code>, and updated <code>scripts/deploy.mjs</code> to automatically sync each sitemap URL's <code><lastmod></code> date from Git history and the home page JSON-LD <code>softwareVersion</code> from <code>package.json</code> during deployment."
    ]
  },
  {
    "id": "v1.23.4",
    "version": "1.23.4",
    "label": "v1.23.4",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-18",
    "tag": "HOME, CAMPAIGN, CONTRACTS & SURVIVAL BRIEFING SECTIONS",
    "title": "Scrollable Mode Briefings & Overview Sections on Home, Campaign, Contracts & Survival Pages",
    "paragraphs": [
      "Added scrollable mode overview and rules briefings to <code>index.html</code>, <code>campaign.html</code>, <code>contracts.html</code>, and <code>survival.html</code> along with responsive <code>.page-briefing</code> layout rules in <code>src/index.css</code>."
    ]
  },
  {
    "id": "v1.23.3",
    "version": "1.23.3",
    "label": "v1.23.3",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-18",
    "tag": "BURNING FOREST ENEMY KILL FIX",
    "title": "Fix Enemy Tank Freezing & Becoming Invulnerable When Killed by Burning Forest",
    "paragraphs": [
      "Fixed a bug in <code>ForestFireController.update</code> where direct subtraction from <code>enemy.hp</code> before calling <code>damageEnemy</code> caused enemies killed by burning forest to hit the <code>enemy.hp <= DURABILITY.ZERO_HP</code> early return in <code>damageEnemy</code>, leaving an immobile, invulnerable wreck on the burned-out <code>SAND</code> tile."
    ]
  },
  {
    "id": "v1.23.2",
    "version": "1.23.2",
    "label": "v1.23.2",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-18",
    "tag": "ENEMY HQ SIEGE RESUPPLY AIR DROP",
    "title": "Automatic Air Drop Near Enemy HQ After All Enemy Tanks Are Cleared",
    "paragraphs": [
      "On maps with a fortified Enemy Base (<code>ENEMY_BASE</code>), eliminating all enemy tanks while the Enemy HQ is still standing now automatically dispatches a parachute resupply Air Drop onto a passable cell 2–6 tiles from the Enemy HQ so the player can finish demolishing the stronghold without driving back to the Allied Base."
    ]
  },
  {
    "id": "v1.23.1",
    "version": "1.23.1",
    "label": "v1.23.1",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-18",
    "tag": "3D CODEX BUILDING & RUBBLE INSPECTOR",
    "title": "1-Story & 2-Story Modular Buildings & Rubble Added to 3D Codex",
    "paragraphs": [
      "Added <code>HOUSE_1</code> (1-Story Modular Building), <code>HOUSE_2</code> (2-Story Modular Building), and <code>RUBBLE</code> (Concrete Building Rubble) to <code>SURFACE_CATALOG</code> and the 3D Codex studio. Includes an interactive Building Configurator to inspect all 8 residential styles (Iteration 1), all 4 industrial/warehouse/office styles (Iteration 2), and every progressive destruction stage down to collapsed rubble, plus live <code>SPACE</code> / Test Fire demolition effects."
    ]
  },
  {
    "id": "v1.23.0",
    "version": "1.23.0",
    "label": "v1.23.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-18",
    "tag": "INDUSTRIAL, WAREHOUSE & OFFICE BUILDINGS ACROSS ALL THEMES",
    "title": "New 1–2 Story Industrial, Warehouse & Office Buildings & Theme-Based Map Distribution",
    "paragraphs": [
      "Expanded the modular building system (<code>public/models/terrain/buildings.glb</code>) with 4 new 1-story and 4 new 2-story industrial, warehouse, and office building styles (windowless corrugated steel warehouses, sawtooth brick factories, barrel-arch supply depots, heavy industrial plants, and high-bay logistics hubs alongside windowed site, curtain-wall, and administrative offices). Added buildings across all sector themes with theme-specific residential vs. industrial/office proportions: <code>forest</code> (50%/50%), <code>desert</code> (25%/75%), <code>coast</code> (75%/25%), <code>alpine</code> (50%/50%), <code>industrial</code> (25%/75%), and <code>capital</code> (75%/25%)."
    ]
  },
  {
    "id": "v1.22.5",
    "version": "1.22.5",
    "label": "v1.22.5",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-17",
    "tag": "CONCRETE DAMAGE TINT FIX",
    "title": "Darkened Concrete Damage Ramp Matching Intact Concrete Tint",
    "paragraphs": [
      "Aligned the per-hit damage darkening ramp in <code>updateConcreteBlockDamage</code> and procedural concrete materials with the intact <code>CONCRETE</code> base color (<code>0x8c96a3</code>) so damaged concrete blocks progressively darken on hit instead of jumping to a legacy lighter shade."
    ]
  },
  {
    "id": "v1.22.4",
    "version": "1.22.4",
    "label": "v1.22.4",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-17",
    "tag": "ENEMY UPDATE LOOP CRASH FIX & AUDIO AUTOPLAY GUARD",
    "title": "Multi-Kill Enemy Iteration Fix & User-Gesture AudioContext Unlock",
    "paragraphs": [
      "Fixed a runtime freeze in <code>EnemyAiController.updateEnemies</code> and explosion/hazard damage loops when a barrel detonation or contact warhead eliminated multiple enemies during a single iteration. Deferred <code>AudioContext</code> initialization until the first user gesture on the page to prevent browser autoplay console warnings while automatically starting the diesel engine loop on first input."
    ]
  },
  {
    "id": "v1.22.3",
    "version": "1.22.3",
    "label": "v1.22.3",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-17",
    "tag": "CH4 & CH5 WATER TRAVERSAL BALANCE",
    "title": "CH4 Water Speed Penalty & CH5 Full-Speed Amphibious Hover",
    "paragraphs": [
      "Differentiated amphibious chassis water traversal: <code>CH4 Active All-Terrain Tracks</code> now crosses deep <code>WATER</code> at 60% speed while retaining full-speed traction across ice, sand, swamp, craters, and oil slicks, whereas <code>CH5 Grav-Hover Hybrid</code> glides across water at full speed with zero penalty."
    ]
  },
  {
    "id": "v1.22.2",
    "version": "1.22.2",
    "label": "v1.22.2",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-17",
    "tag": "CONTINUOUS BASE REPAIR & REARM IN GARAGE",
    "title": "Base Repair & Ammo Rearming Continue Inside Garage",
    "paragraphs": [
      "Allied base hull, subsystem, and armor panel repairs as well as cannon shell rearming (up to <code>BASE_REARM_CAP</code>) now continue at their normal pace while the player is inside the base garage, keeping combat units and projectiles paused."
    ]
  },
  {
    "id": "v1.22.1",
    "version": "1.22.1",
    "label": "v1.22.1",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-17",
    "tag": "COMBAT HUD READABILITY & URBAN BLOCKS",
    "title": "Larger Tactical HUD Panels & Split Oversized City Buildings",
    "paragraphs": [
      "Redesigned the top-left sector telemetry card (<code>HOSTILES</code>, <code>CREDITS</code>, <code>CITADEL</code>) and bottom HUD panels (<code>HULL HP</code>, weapon reload, and uniform <code>REPAIR</code> / <code>SMOKE</code> / <code>ATGM</code> / <code>APS</code> module tiles) with larger typography, progress bars, and high-contrast pure-CSS state styling. Rewrote 22 campaign, contract, and survival maps to split 143 oversized building clusters into smaller houses (≤ 3×3) separated by 1-cell alleys."
    ]
  },
  {
    "id": "v1.22.0",
    "version": "1.22.0",
    "label": "v1.22.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-17",
    "tag": "HYBRID 1–2 STORY BUILDINGS, RUBBLE & LOFTED MISSILES",
    "title": "Modular 1–2 Story City Buildings, Persistent Rubble & Top-Attack Missiles",
    "paragraphs": [
      "Added a Blender-built modular building system (<code>public/models/terrain/buildings.glb</code>) with 8 1-story and 8 2-story facade styles sharing a single 1024×1024 atlas and ORM map; 2×2+ <code>BRICK</code> and <code>CONCRETE</code> clusters form cohesive multi-tile buildings with 5 (1-story) and 7 (2-story) destruction stages while 1-tile walls remain classic blocks. Destroyed buildings leave persistent <code>RUBBLE</code> that slows all non-boss tanks until cleared by <code>DOZER_BLADE</code> or heavy HE blasts, and player ATGMs now climb above rooftops before diving steeply onto targets."
    ]
  },
  {
    "id": "v1.21.4",
    "version": "1.21.4",
    "label": "v1.21.4",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-16",
    "tag": "MISSION 35 SUPPLY CRATES",
    "title": "More Destructible Supply Crates in Mission 35",
    "paragraphs": [
      "Increased destructible supply crate (<code>BOXES</code>) count in Mission 35 (<code>Vanguard Dawn</code>) by over 30% (from 8 to 11 crates) across balanced courtyard positions."
    ]
  },
  {
    "id": "v1.21.3",
    "version": "1.21.3",
    "label": "v1.21.3",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-16",
    "tag": "MISSION 35 AIR DROP TIMING",
    "title": "Progress-Triggered Air Drops Before Boss Waves",
    "paragraphs": [
      "Added optional battle-progress triggers (<code>progress</code>) to Air Drop configurations and updated Mission 35 to deploy 5 Air Drops — an early opening drop plus one ahead of each of the 4 Sector Boss stages."
    ]
  },
  {
    "id": "v1.21.2",
    "version": "1.21.2",
    "label": "v1.21.2",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-16",
    "tag": "ENGINE DISPOSAL, UI, OIL VFX & CODEX FIXES",
    "title": "Memory Leak Fixes, Multi-Layered Oil Fire VFX & HUD Optimization",
    "paragraphs": [
      "Disposed remaining Three.js GPU buffers, ground decals, aim reticle, FX pools, turret fallback rigs, and ModelFactory caches on teardown; prevented duplicate modal listeners and stuck touch controls; restored SPA top compass mounting and Codex UI styles; removed dead achievement modal code and unused CSS; eliminated per-tick reload DOM thrashing in the battle HUD; and upgraded burning oil slicks with multi-layered fire, soot smoke, and embers."
    ]
  },
  {
    "id": "v1.21.1",
    "version": "1.21.1",
    "label": "v1.21.1",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-16",
    "tag": "AIR DROP GROUNDING & MISSION 35 BOSS PACING",
    "title": "Grounded Air Drop Crates & 4-Stage Boss Sequence",
    "paragraphs": [
      "Grounded landed Air Drop supply crates so they sit stationary on the terrain instead of hovering and spinning, fixed <code>bossSequence</code> progression to count destroyed enemies rather than merely spawned ones, and split Mission 35's boss sequence into 4 separate single-boss stages (<code>BOSS_MAMMOTH</code>, <code>BOSS_HYDRA</code>, <code>BOSS_INFERNO</code>, <code>BOSS_TITAN</code>)."
    ]
  },
  {
    "id": "v1.21.0",
    "version": "1.21.0",
    "label": "v1.21.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-16",
    "tag": "PARACHUTE AIR DROPS & MISSION 35 BALANCE",
    "title": "Configurable Parachute Air Drops, Boss Drops & Pacing",
    "paragraphs": [
      "Added a Blender-built 3D parachute Air Drop supply crate (<code>public/models/air_drop.glb</code>) with per-drop percentage configuration (<code>airDrop</code> array in map JSONs), increased Sector Boss kill bounties, guaranteed 3 power-up drops per defeated boss, and distributed <code>bossSequence</code> stages evenly across the enemy pool in Mission 35."
    ]
  },
  {
    "id": "v1.20.0",
    "version": "1.20.0",
    "label": "v1.20.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-16",
    "tag": "MEDALS & MILITARY RANKS",
    "title": "Graded Service Medals, Rank Ladder & Medal Case",
    "paragraphs": [
      "Introduced a 20-medal tactical honors system across four grades (<strong>Bronze</strong>, <strong>Silver</strong>, <strong>Gold</strong>, and <strong>Vanguard</strong>), a 10-tier military rank progression driven by Service XP and medal gates, live battle telemetry tracking, an updated debriefing Service Medals & Rank summary, and a <strong>Medal Case</strong> modal accessible from the site menu."
    ]
  },
  {
    "id": "v1.19.0",
    "version": "1.19.0",
    "label": "v1.19.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-16",
    "tag": "SETTINGS PROGRESS RESET",
    "title": "Reset Progress Option in Settings",
    "paragraphs": [
      "Added a two-step <strong>Reset Progress</strong> control inside the Settings modal to clear campaign missions, credits, tank upgrades, survival records, contracts, and medals on the device while preserving audio, graphics, camera, and touch preferences."
    ]
  },
  {
    "id": "v1.18.6",
    "version": "1.18.6",
    "label": "v1.18.6",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-16",
    "tag": "HOME MODE CARDS REDESIGN",
    "title": "Cleaner Mode Deck & Crisp Bordered Plates",
    "paragraphs": [
      "Streamlined the home page <code>command-modes-deck</code> cards with concise copy, distinct per-mode accent stripes, and clean rounded borders without <code>clip-path</code> border clipping."
    ]
  },
  {
    "id": "v1.18.5",
    "version": "1.18.5",
    "label": "v1.18.5",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-16",
    "tag": "LEGACY CLASS CLEANUP",
    "title": "Finalized Removal of <code>bg-[#0B1120]</code> & Tailwind Leftovers",
    "paragraphs": [
      "Removed remaining <code>bg-[#0B1120]</code> and legacy Tailwind utility classes across all <code>public/*.html</code> pages, <code>codex/index.html</code>, and <code>demo.html</code>, and trimmed <code>.p-6</code> and <code>.font-semibold</code> from <code>public/src/index.css</code>."
    ]
  },
  {
    "id": "v1.18.4",
    "version": "1.18.4",
    "label": "v1.18.4",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-16",
    "tag": "CSS & MARKUP CLEANUP",
    "title": "Removed Unused CSS Rules & Legacy HTML Classes",
    "paragraphs": [
      "Cleaned up unused Tailwind utility classes and legacy component styles across <code>public/src/index.css</code> (384 lines removed) and <code>public/*.html</code>, and updated <code>404.html</code> to use the native <code>menu-page</code> design system."
    ]
  },
  {
    "id": "v1.18.3",
    "version": "1.18.3",
    "label": "v1.18.3",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-16",
    "tag": "LLM DISCOVERABILITY & 404 PAGE",
    "title": "Added <code>llms.txt</code> & Dedicated <code>404.html</code>",
    "paragraphs": [
      "Added <code>public/llms.txt</code> with structured game documentation and canonical links for AI crawlers and LLMs, and added a themed <code>public/404.html</code> so missing routes (including <code>/.well-known/ard.json</code>) return a proper HTTP <code>404</code> instead of falling back to <code>index.html</code>."
    ]
  },
  {
    "id": "v1.18.2",
    "version": "1.18.2",
    "label": "v1.18.2",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-16",
    "tag": "SEO CLEAN URLS & GUIDE LAYOUT FIX",
    "title": "Clean Internal Links, Local Clean URLs & Compact Guide Cards",
    "paragraphs": [
      "Updated all internal navigation and footer links to canonical clean URLs without <code>.html</code> (while preserving <code>.html</code> links in itch.io builds), enabled <code>cleanUrls</code> in <code>public/serve.json</code> for local dev, and fixed scrollable guide page centering, padding, hero banner height, and compact 3-column card sizing."
    ]
  },
  {
    "id": "v1.18.1",
    "version": "1.18.1",
    "label": "v1.18.1",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-16",
    "tag": "SCOUT TUNING & TERRAIN POLISH",
    "title": "Scout Speed Tuning, Darker Concrete & Grounded Explosive Barrels",
    "paragraphs": [
      "Tuned <code>SCOUT</code> base mass (<code>11</code>, total <code>74</code>) to reduce movement speed by ~10% and smooth hull turning, darkened the <code>CONCRETE</code> block base tint to <code>0x8c96a3</code>, and removed the square pad under explosive barrels so they sit directly on the underlying ground surface."
    ]
  },
  {
    "id": "v1.18.0",
    "version": "1.18.0",
    "label": "v1.18.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-16",
    "tag": "SURVIVAL FORTIFICATION & DIRECTIONAL WAVES",
    "title": "Chicane HQ Fortress, Clockwise Wave Assaults, Border Spawning & Full HQ Rearm",
    "paragraphs": [
      "Upgraded <em>Paris: Last Stand</em> with a double-ring concrete chicane fortress around the Élysée HQ that blocks direct external fire, moved nearby mines to outer approaches, removed in-map spawner pads so enemies enter from outside map bounds, rotated wave assaults clockwise (<code>north</code> → <code>east</code> → <code>south</code> → <code>west</code>) with HUD direction indicators, and enabled Survival HQ shell replenishment up to full ammo capacity at 2× speed."
    ]
  },
  {
    "id": "v1.17.2",
    "version": "1.17.2",
    "label": "v1.17.2",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-15",
    "tag": "UNIFIED SEINE STONE BRIDGES",
    "title": "Continuous Procedural Stone Bridges in Paris Survival",
    "paragraphs": [
      "Replaced per-cell <code>BRIDGE_DECK</code> segments with unified procedural stone bridges (<code>LandmarkModels.createBridge</code>) spanning each rectangular run of bridge cells over the Seine in <em>Paris: Last Stand</em>."
    ]
  },
  {
    "id": "v1.17.1",
    "version": "1.17.1",
    "label": "v1.17.1",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-15",
    "tag": "SURVIVAL WAVE BANNER FIX",
    "title": "Opaque Background & Bottom Positioning for Next-Wave Banner",
    "paragraphs": [
      "Added the missing <code>.bottom-24</code> and <code>.bg-slate-950/95</code> CSS rules in <code>index.css</code> and aligned the Survival intermission <code>NEXT: WAVE</code> banner in <code>contract-hud.js</code> with <code>bg-[#0B0F17]/95</code> so it renders with an opaque backdrop above the bottom HUD without overlapping the top compass."
    ]
  },
  {
    "id": "v1.17.0",
    "version": "1.17.0",
    "label": "v1.17.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-15",
    "tag": "REINFORCED CONCRETE BREACHES",
    "title": "Directional Concrete Wall Damage Models & Exposed Rebar",
    "paragraphs": [
      "Added <code>concrete.glb</code> and shared directional breach rendering (<code>breach-models.js</code>, <code>concrete-models.js</code>) so reinforced concrete walls open craters on the specific faces hit by shells and blasts, exposing internal steel rebar."
    ]
  },
  {
    "id": "v1.16.3",
    "version": "1.16.3",
    "label": "v1.16.3",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-15",
    "tag": "CLEANER BRICK BREACHES",
    "title": "No Stray Slabs Beside Breached Brick Walls",
    "paragraphs": [
      "Rebuilt <code>brick.glb</code> so corner and two-face breach states keep only connected masonry; bricks cut off by two craters no longer remain as a loose slab next to the wall."
    ]
  },
  {
    "id": "v1.16.2",
    "version": "1.16.2",
    "label": "v1.16.2",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-15",
    "tag": "DIRECTIONAL BRICK BREACHES",
    "title": "Multi-Face Brick Damage Models & Updated Brick Asset",
    "paragraphs": [
      "Updated <code>brick.glb</code> and brick damage state rendering in <code>brick-models.js</code>, <code>brick-finish.js</code>, <code>terrain-destruction.js</code>, and <code>projectiles.js</code> so brick walls reflect directional, corner, and multi-face shell breaches."
    ]
  },
  {
    "id": "v1.16.1",
    "version": "1.16.1",
    "label": "v1.16.1",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-15",
    "tag": "BATTLE HUD LAYOUT & CONTROLS",
    "title": "Relocated Hull HP & APS Indicators, Clearer Camera Toggle Button",
    "paragraphs": [
      "Moved the <code>HULL HP</code> card to the bottom-left corner next to the tank component damage silhouette, integrated the passive <code>AUTO APS</code> status tile into the bottom module bar alongside <code>RM-1</code>, <code>SMOKE</code>, and <code>ATGM</code>, and replaced the ambiguous top-right camera glyph with a crisp camera SVG icon and <code>[C]</code> preset label."
    ]
  },
  {
    "id": "v1.16.0",
    "version": "1.16.0",
    "label": "v1.16.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-15",
    "tag": "DETAILED GROUND DECORATIONS",
    "title": "World-Space Ground Shader, Procedural Surface Patterns & Campaign Import Map Fix",
    "paragraphs": [
      "Upgraded battlefield ground rendering with a world-space GLSL surface finish (multi-scale mineral grain, weathering, and micro-roughness variation) paired with procedural tileable surface patterns for asphalt, concrete, pavers, dirt, gravel, and snow, 2048px high-quality ground textures, and richer decals and road/railway markings. Also added the missing Three.js import map to <code>campaign.html</code> so campaign missions launch cleanly."
    ]
  },
  {
    "id": "v1.15.0",
    "version": "1.15.0",
    "label": "v1.15.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-15",
    "tag": "PARIS: LAST STAND & CINEMATIC DEFEAT",
    "title": "Paris Survival Rework, Textured 3D Landmarks, Turret-Pop Destruction & On-Demand Model Loading",
    "paragraphs": [
      "Reworked Survival mode into <em>Paris: Last Stand</em>—a 40×40 fortified central Paris arena with a 120 HP Élysée Palace HQ, timed 60-second waves, 7:00 Victory & Overtime mode, neutral map mines, Seine bridges, and PBR-textured 3D Paris landmarks (Eiffel Tower, Arc de Triomphe, Notre-Dame, Louvre Pyramid, Sacré-Cœur, Concorde Obelisk). Added catastrophic player tank destruction with 3D turret blow-off, secondary cook-off blasts, and a 2.8 s defeat camera delay, fixed HQ projectile/LOS blocking, and implemented per-map lazy loading and unloading of landmark and enemy tank GLB models."
    ]
  },
  {
    "id": "v1.14.0",
    "version": "1.14.0",
    "label": "v1.14.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-15",
    "tag": "TACTICAL SURFACES & CODEX",
    "title": "New Battlefield Surfaces, Water Towers & 3D Codex Fixes",
    "paragraphs": [
      "Added five tactical arena surfaces and interactive hazards—<code>ROAD</code>, <code>SWAMP</code>, <code>OIL_SLICK</code> (ignites on fire/blast), <code>CRATER</code> (3D blast funnel with scorched debris), and destructible <code>WATER_TOWER</code> (floods nearby tiles to swamp and extinguishes fires)—along with urban perimeter buildings, campaign/contract/survival map updates, darker weathered wooden crates, and standalone 3D Codex studio fixes."
    ]
  },
  {
    "id": "v1.13.3",
    "version": "1.13.3",
    "label": "v1.13.3",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-15",
    "tag": "SENSOR RADAR",
    "title": "Player-Centered Tactical Radar",
    "paragraphs": [
      "Centered the battlefield sensor radar on the player tank with a 16-cell tactical radius, dynamically positioning HQ, enemy contacts, loot, and contract objectives relative to the player and clamping distant bearings to the outer ring."
    ]
  },
  {
    "id": "v1.13.2",
    "version": "1.13.2",
    "label": "v1.13.2",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-15",
    "tag": "ENEMY AGILITY",
    "title": "Enemy Hull Turn Rate Tuning",
    "paragraphs": [
      "Increased enemy tank hull turn rate by 10% across movement speed tiers for more responsive maneuvering."
    ]
  },
  {
    "id": "v1.13.1",
    "version": "1.13.1",
    "label": "v1.13.1",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-15",
    "tag": "UI POLISH & HUD CLARITY",
    "title": "Button Redesign & Tank Damage Silhouette Fix",
    "paragraphs": [
      "Redesigned menu, modal, share, and drawer-handle buttons with crisp borders and steady glow-ring hover states, centered the contract quick-deploy chevron icon, and updated the battlefield tank silhouette so red highlights persistent component faults requiring paid garage repair while combat damage displays in yellow."
    ]
  },
  {
    "id": "v1.13.0",
    "version": "1.13.0",
    "label": "v1.13.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-15",
    "tag": "PWA & BRAND ICONS",
    "title": "Web App Manifest & Custom Tank Icon Suite",
    "paragraphs": [
      "Added <code>manifest.webmanifest</code> with standalone landscape PWA configuration, a flat-color dark-mode-aware SVG tank icon (<code>icon.svg</code>), and regenerated <code>favicon.ico</code>, <code>apple-touch-icon.png</code>, <code>icon-192.png</code>, <code>icon-512.png</code>, and maskable <code>icon-mask.png</code>."
    ]
  },
  {
    "id": "v1.12.1",
    "version": "1.12.1",
    "label": "v1.12.1",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-14",
    "tag": "TABLET PERFORMANCE",
    "title": "Battlefield Optimization for Tablets",
    "paragraphs": [
      "Auto-selects the <code>Low</code> graphics preset on mobile and tablet devices by default, disables heavy <code>RoomEnvironment</code> IBL and dynamic explosion lights on <code>Low</code>, and reduces HUD/compass DOM rebuild frequency during combat."
    ]
  },
  {
    "id": "v1.12.0",
    "version": "1.12.0",
    "label": "v1.12.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-14",
    "tag": "TABLET CONTROLS & HUD",
    "title": "Landscape Touch Controls & Compact Battle HUD",
    "paragraphs": [
      "Added an on-screen virtual joystick, Fire button, and enlarged combat module buttons for landscape tablets (with Auto/On/Off in Settings), fixed campaign mission URL parameter routing, and streamlined the top-left mission HUD strip."
    ]
  },
  {
    "id": "v1.11.0",
    "version": "1.11.0",
    "label": "v1.11.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-14",
    "tag": "DISTRIBUTION & HOME UI",
    "title": "Home Overview & Distribution Polish",
    "paragraphs": [
      "Refined the home hero briefing and overview strip layout, improved desktop/tablet viewport scaling, and added HTML5 distribution support."
    ]
  },
  {
    "id": "v1.10",
    "version": "1.10",
    "label": "v1.10",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-14",
    "tag": "FIELD GUIDES & SEO",
    "title": "Walkthrough, Enemy & Arsenal Guides",
    "paragraphs": [
      "Added dedicated field guides for all 12 enemy classes and 4 Sector Bosses (<code>/enemies</code>), VANGUARD modular upgrades and APS rules (<code>/arsenal</code>), 35-mission region walkthrough (<code>/walkthrough</code>), and structured FAQ/Schema metadata."
    ]
  },
  {
    "id": "v1.9.2",
    "version": "1.9.2",
    "label": "v1.9.2",
    "series": "1",
    "kind": "patch",
    "date": "2026-11-14",
    "tag": "COMBAT AI",
    "title": "Tracked Movement & Flank Reaction Tuning",
    "paragraphs": [
      "Capped enemy hull turn rates, aligned tracked movement physics, and added realistic flank reaction delays for smoother tactical engagements."
    ]
  },
  {
    "id": "v1.9.0",
    "version": "1.9.0",
    "label": "v1.9.0",
    "series": "1",
    "kind": "feature",
    "date": "2026-11-14",
    "tag": "TELEMETRY & SUPPLIES",
    "title": "BOX Power-Up Balance & Mission Victory Restore",
    "paragraphs": [
      "Updated BOX power-up drop probabilities and AMMO pickup range; full ammo, hull HP, and components now restore cleanly on mission victory; added battle achievement highlights."
    ]
  },
  {
    "id": "garage-update",
    "version": null,
    "label": "GARAGE",
    "series": "1",
    "kind": "feature",
    "date": null,
    "tag": "UI REWORK",
    "title": "Garage Layout & Component Diagnostics",
    "paragraphs": [
      "Reworked the in-mission Garage UI layout (<code>U</code> key) with clearer component condition indicators, repair pricing by tier, and APS/ATGM magazine capacity scaling."
    ]
  }
];
