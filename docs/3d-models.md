# 3D Models & Rendering Rules

Moved out of `AGENTS.md`; read this before touching `public/src/game/render/`, `assets/blender/`, or terrain rendering.

## Rendering Discipline

- **Flat ground layers** (roads, markings, sand/mud, water, ice, decals, scorch marks) separate by height plus at most a small `polygonOffsetUnits`. **Never use `polygonOffsetFactor`**: steep isometric depth slope pulls the layer over objects above it. Tracked tanks render at `TANK_RIDE_HEIGHT` (`constants.js`), above the highest flat ground layer.
- **Static procedural props from many primitives** (bridges, HQ workshop) use `mergeStaticMeshes` (`public/src/game/render/static-merge.js`): one draw per material for shadow casters. Do not merge props spread across the map (e.g., perimeter ring) or frustum culling breaks.

## Tank Models

- **Visibly Distinct 3D Tank Upgrades**: Every tier `1..5` across all 5 tracks (cannon, chassis, frame, engine, armor) and active modules (`APS`, `MISSILE`) must have a clearly visible 3D representation on the player tank rig in `public/src/game/render/models.js`.
- For 3D models and textures (`render/models.js` and `assets/blender/`), component descriptions are **recommendations, not strict specs**; visual details may be interpreted, simplified, or omitted as long as the tank stays recognizable and stats are untouched.
- **Bolt-on attachments are standalone modules, not part of a core component** (e.g. `DOZER_BLADE` belongs in `OPTIONAL_EQUIPMENT` and appears only when listed in the loadout).

## Single-Mesh 3D Assets with Runtime Color Tinting (Default Rule)

- Do not duplicate 3D models differing only by color. Build **one** base model with a neutral-white/light-grey paintable slot (keeping steel, matte, and accent parts separate) and tint at runtime in Three.js via a cached material map with deterministic `userData.batchKey`. Export separate meshes only when physical geometry differs.

## Blender Builds

- See `assets/README.md`. Track only sources (`*.py`, `*.mjs`, `*.md`); never commit build outputs in `assets/`. Always pass an **absolute** output dir inside `assets/blender/<model>/` after `--`.
