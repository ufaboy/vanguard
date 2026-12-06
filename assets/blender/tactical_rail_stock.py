"""Procedural Blender builders for the civilian rolling stock in `tactical.glb`.

  - `LOCOMOTIVE`       European double-cab freight diesel: full-width carbody, raked cab fronts with
                       twin windscreens, yellow warning ends, three-light headlight sets, side
                       radiator grilles, roof fans and silencer, visible Co-Co bogies and fuel tank.
  - `RAIL_CAR_CLOSED`  sliding-wall covered wagon: barrel roof, two ribbed sliding panels per side,
                       ribbed end walls, hand-brake wheel, Y25-style bogies.
  - `RAIL_CAR_OPEN`    high-sided open wagon: stanchioned steel walls, side doors, end platform,
                       heaped crushed-stone load.
  - `*_WRECK`          burnt-out versions of all three: the builder's wreck pass chars every painted
                       part (no runtime tint), plus shell holes, soot, torn roofs, bent panels,
                       smouldering embers and debris, still standing on the bogies.

Painted parts (`mat 1`) are neutral white and take the runtime `paintHex` (locomotive blue,
wagon colours); the warning ends, glass, steel and load keep their own colours.
Coordinates match `tactical_armored_train.py`: X width, -Y front, Z up, z = 0 at wheel contact.
"""
import math

from tactical_armored_train import (
    ACCENT, DARK_STEEL, GLASS, GLOW, HOLE, MATTE, P_DARK, P_HULL, P_PANEL, PAINT, RUST, SOOT, STEEL,
    STEEL_LIGHT, STEEL_MID, ArmorBuilder, debris, embers, move, rot, running_gear,
)

WARNING_YELLOW = 0xF2C200
TAIL_RED = 0xDC2626
ROOF_GREY = 0x6B6F73
STONE = 0x9A9184
STONE_DARK = 0x77706A
ASH = 0x3A3632
ASH_DARK = 0x2A2724


def _hole(b, s, side_x, y, z, r=0.07):
    """Shell penetration on a vertical side wall at |x| = side_x: soot ring, rust ring, dark core."""
    b.cyl(r * 1.9, r * 1.9, 0.012, x=s * (side_x + 0.006), y=y, z=z, axis='X', segments=12, color=SOOT, mat=MATTE,
          keep=True)
    b.cyl(r * 1.35, r * 1.35, 0.02, x=s * (side_x + 0.008), y=y, z=z, axis='X', segments=10, color=RUST, mat=MATTE,
          keep=True)
    b.cyl(r, r, 0.03, x=s * (side_x + 0.01), y=y, z=z, axis='X', segments=10, color=HOLE, mat=MATTE, keep=True)


def _soot(b, s, side_x, y, z, d, h):
    """Flat soot streak licking up a side wall from a fire inside."""
    b.box(0.008, d, h, x=s * (side_x + 0.004), y=y, z=z, color=SOOT, mat=MATTE, keep=True)


def _lean(wreck, ry):
    """Burnt bodies sag on their burnt-out springs: a small roll about the underframe."""
    return move(0, 0, 0.5) @ rot(ry=ry) @ move(0, 0, -0.5) if wreck else move()


def _grab_iron(b, x, y, z, h=0.42):
    b.cyl(0.013, 0.013, h, x=x, y=y, z=z + h * 0.5, segments=6, color=STEEL_LIGHT)


# ---------------------------------------------------------------------------
# Double-cab freight diesel
# ---------------------------------------------------------------------------

LOCO_BODY = [(0.0, 0.60), (0.73, 0.60), (0.73, 1.78), (0.66, 1.96), (0.42, 2.06), (0.0, 2.09)]
LOCO_NOSE = [(0.0, 0.60), (0.71, 0.60), (0.71, 1.18), (0.66, 1.26), (0.40, 1.30), (0.0, 1.31)]


def build_locomotive(b, wreck=False):
    half = 1.92
    running_gear(b, half, bogie_y=1.24, axles=3, pitch=0.40, skirts=False, beam_mat=STEEL)
    # Main frame, fuel tank and air reservoirs between the bogies
    b.box(1.48, half * 2.0 - 0.06, 0.12, z=0.48, color=P_DARK)
    b.box(1.22, 1.10, 0.30, z=0.10, color=0x23272B, mat=STEEL)
    b.box(1.26, 1.14, 0.04, z=0.40, color=DARK_STEEL, mat=STEEL)
    for s in (-1, 1):
        b.cyl(0.07, 0.07, 0.80, x=s * 0.66, y=0.0, z=0.28, axis='Y', segments=10, color=STEEL_MID)
        b.box(0.03, 1.0, 0.04, x=s * 0.62, y=0.0, z=0.14, color=WARNING_YELLOW, mat=ACCENT)

    # Carbody: full-width box with raked cab fronts at both ends (a wreck sags to one side)
    with b.frame(_lean(wreck, 0.028)):
        _locomotive_body(b, half, wreck)
    if wreck:
        _locomotive_wreck(b, half)


def _locomotive_body(b, half, wreck):
    b.loft([(-half, LOCO_NOSE), (-1.58, LOCO_BODY), (1.58, LOCO_BODY), (half, LOCO_NOSE)])
    for e in (-1, 1):
        rake = ((e * half, 1.30), (e * 1.58, 2.05))
        # Twin windscreens with a centre pillar and wipers
        for x in (-0.29, 0.29):
            b.slope_plate(*rake, x=x, w=0.50, t0=0.10, t1=0.78, thick=0.02, color=GLASS, mat=STEEL)
            b.slope_plate(*rake, x=x - 0.08, w=0.02, t0=0.18, t1=0.50, thick=0.035, color=0x111111, mat=MATTE)
        b.slope_plate(*rake, x=0.0, w=0.06, t0=0.08, t1=0.80, thick=0.03, color=P_DARK)
        b.slope_plate(*rake, x=0.0, w=1.30, t0=0.82, t1=0.98, thick=0.02, color=WARNING_YELLOW, mat=ACCENT)
        # Yellow warning end with buffer-height light clusters
        b.box(1.40, 0.02, 0.70, y=e * (half + 0.006), z=0.60, color=WARNING_YELLOW, mat=ACCENT)
        for s in (-1, 1):
            b.box(0.24, 0.05, 0.14, x=s * 0.47, y=e * (half + 0.02), z=0.84, color=0x1C1C1C, mat=STEEL)
            b.cyl(0.045, 0.045, 0.02, x=s * 0.52, y=e * (half + 0.05), z=0.91, axis='Y', segments=12,
                  color=0xFFFFFF, mat=GLOW, smooth=False)
            b.cyl(0.035, 0.035, 0.02, x=s * 0.41, y=e * (half + 0.05), z=0.91, axis='Y', segments=10,
                  color=TAIL_RED if e > 0 else 0x3A0A0A, mat=ACCENT if e > 0 else STEEL, smooth=False)
            # Corner steps and grab irons
            b.box(0.22, 0.14, 0.03, x=s * 0.56, y=e * (half - 0.02), z=0.20, color=DARK_STEEL, mat=STEEL)
            b.box(0.03, 0.12, 0.28, x=s * 0.67, y=e * (half - 0.02), z=0.20, color=DARK_STEEL, mat=STEEL)
            _grab_iron(b, s * 0.74, e * (half - 0.10), 0.66, 0.50)
        b.box(0.30, 0.03, 0.10, y=e * (half + 0.012), z=1.10, color=0x1C1C1C, mat=STEEL)
        b.cyl(0.05, 0.05, 0.02, y=e * (half + 0.03), z=1.40, axis='Y', segments=12, color=0xFFFFFF, mat=GLOW,
              smooth=False)
        b.box(0.22, 0.06, 0.10, y=e * (half - 0.02), z=1.32, color=P_DARK)
        # Snowplough lip under the buffer beam
        b.box(1.20, 0.06, 0.12, y=e * (half + 0.02), z=0.08, color=0x1C1C1C, mat=STEEL)
        # Cab side windows and doors
        for s in (-1, 1):
            b.box(0.02, 0.30, 0.26, x=s * 0.735, y=e * 1.42, z=1.42, color=GLASS, mat=STEEL)
            b.box(0.02, 0.34, 1.02, x=s * 0.733, y=e * 1.10, z=0.66, color=P_PANEL)
            b.box(0.022, 0.24, 0.22, x=s * 0.735, y=e * 1.10, z=1.36, color=GLASS, mat=STEEL)
            _grab_iron(b, s * 0.76, e * 0.90, 0.72, 0.62)
            _grab_iron(b, s * 0.76, e * 1.30, 0.72, 0.62)
            b.box(0.10, 0.04, 0.06, x=s * 0.78, y=e * 1.52, z=1.52, color=0x1C1C1C, mat=STEEL)

    # Engine-room sides: radiator grilles, filter louvres, small windows, livery band
    for s in (-1, 1):
        b.box(0.02, 3.0, 0.10, x=s * 0.735, y=0.0, z=0.64, color=P_DARK)
        for gy in (-0.38, 0.38):
            b.box(0.02, 0.62, 0.62, x=s * 0.735, y=gy, z=1.00, color=0x1E2226, mat=STEEL)
            for k in range(7):
                b.box(0.025, 0.58, 0.025, x=s * 0.742, y=gy, z=1.05 + k * 0.08, color=STEEL_MID, mat=STEEL)
        for wy in (-0.80, 0.80):
            b.box(0.02, 0.22, 0.16, x=s * 0.735, y=wy, z=1.48, color=GLASS, mat=STEEL)
            b.box(0.02, 0.30, 0.50, x=s * 0.734, y=wy, z=0.82, color=P_PANEL)
        b.box(0.02, 2.0, 0.025, x=s * 0.738, y=0.0, z=1.70, color=P_DARK)

    # Roof: cooling fans, silencer and exhaust, horns, antennas, roof hatches
    for fy in (0.20, 0.82):
        b.box(0.86, 0.56, 0.06, y=fy, z=2.06, color=ROOF_GREY, mat=STEEL)
        b.cyl(0.24, 0.24, 0.04, y=fy, z=2.12, segments=18, color=0x1E2226, smooth=False)
        for k in range(4):
            b.box(0.46, 0.02, 0.02, y=fy - 0.15 + k * 0.10, z=2.14, color=STEEL_MID, mat=STEEL)
    b.box(0.60, 0.50, 0.18, y=-0.52, z=2.04, color=P_PANEL)
    b.cyl(0.06, 0.07, 0.14, x=0.12, y=-0.52, z=2.28, segments=10, color=0x1C1C1C)
    b.cyl(0.05, 0.05, 0.02, x=0.12, y=-0.52, z=2.36, segments=10, color=0x0A0A0A, mat=MATTE)
    for e in (-1, 1):
        b.box(0.50, 0.24, 0.04, y=e * 1.30, z=2.07, color=ROOF_GREY, mat=STEEL)
        b.cyl(0.025, 0.035, 0.14, x=-0.30, y=e * 1.40, z=2.12, axis='Y', segments=8, color=STEEL_LIGHT)
        b.cyl(0.006, 0.004, 0.32, x=0.32, y=e * 1.25, z=2.24, segments=5, color=0x1C1C1C)
    if not wreck:
        b.box(1.10, 1.30, 0.03, y=0.51, z=2.05, color=ROOF_GREY, mat=STEEL)


def _locomotive_wreck(b, half):
    with b.frame(_lean(True, 0.028)):
        # Blown-out windscreens and cab side windows
        for e in (-1, 1):
            rake = ((e * half, 1.30), (e * 1.58, 2.05))
            for x in (-0.29, 0.29):
                b.slope_plate(*rake, x=x, w=0.46, t0=0.14, t1=0.74, thick=0.022, color=HOLE, mat=MATTE, keep=True,
                              lift=0.004)
            for s in (-1, 1):
                b.box(0.024, 0.30, 0.26, x=s * 0.738, y=e * 1.42, z=1.42, color=HOLE, mat=MATTE, keep=True)
        # Burnt-through engine-room roof: dark opening, smouldering inside, a curled roof sheet
        b.box(0.92, 1.20, 0.03, y=0.51, z=2.075, color=HOLE, mat=MATTE, keep=True)
        embers(b, [(-0.20, 0.30, 2.09), (0.18, 0.62, 2.10), (0.02, 0.95, 2.09), (-0.28, 0.85, 2.10)])
        with b.frame(move(0.55, 0.20, 2.08) @ rot(ry=-1.15, rz=0.12)):
            b.box(0.48, 0.70, 0.03, x=-0.24, color=0x55595D, mat=STEEL)
        for s, y, z in ((1, -0.62, 1.12), (1, 0.70, 0.92), (-1, 0.15, 1.20), (-1, -1.05, 0.95), (1, 1.15, 1.30)):
            _hole(b, s, 0.735, y, z, r=0.06)
        # Peeled radiator grille plate and soot above the engine room
        b.box(0.03, 0.56, 0.48, x=0.86, y=0.38, z=0.86, ry=-0.55, color=0x3B4046, mat=STEEL)
        for s in (-1, 1):
            _soot(b, s, 0.735, 0.35 * s, 1.35, 1.10, 0.62)
    # Roof fan housing blown off and lying beside the track
    with b.frame(move(-1.12, 0.40, 0.0) @ rot(rx=0.25, rz=0.9)):
        b.box(0.86, 0.56, 0.06, color=0x55595D, mat=STEEL)
        b.cyl(0.24, 0.24, 0.04, z=0.08, segments=18, color=0x1E2226, smooth=False)
    debris(b, [(1.05, -0.9, 0.0, 0.5), (-1.02, -1.3, 0.0, 1.3), (0.98, 1.4, 0.0, 2.2), (-0.95, 1.6, 0.0, 0.1)])


# ---------------------------------------------------------------------------
# Sliding-wall covered wagon
# ---------------------------------------------------------------------------

BOX_PROFILE = [(0.0, 0.56), (0.70, 0.56), (0.71, 1.66), (0.66, 1.82), (0.46, 1.93), (0.0, 1.97)]


def build_rail_car_closed(b, wreck=False):
    half = 1.90
    running_gear(b, half, bogie_y=1.28, axles=2, pitch=0.56, skirts=False, beam_mat=STEEL)
    for s in (-1, 1):
        b.box(0.07, half * 2.0 - 0.10, 0.18, x=s * 0.68, z=0.40, color=0x23272B, mat=STEEL)
    with b.frame(_lean(wreck, -0.03)):
        _closed_body(b, half, wreck)
    if wreck:
        debris(b, [(0.98, 0.7, 0.0, 0.6), (-1.0, -0.4, 0.0, 1.7), (0.92, -1.5, 0.0, 2.6), (-0.9, 1.5, 0.0, 0.3)])


def _closed_body(b, half, wreck):
    b.loft([(-1.84, BOX_PROFILE), (1.84, BOX_PROFILE)])
    # Two sliding wall panels per side with vertical stiffening ribs, door tracks and handles
    for s in (-1, 1):
        b.box(0.03, 3.62, 0.05, x=s * 0.72, z=0.56, color=DARK_STEEL, mat=STEEL)
        b.box(0.03, 3.62, 0.05, x=s * 0.72, z=1.62, color=DARK_STEEL, mat=STEEL)
        for py in (-0.91, 0.91):
            if wreck and (s, py) == (1, 0.91):
                # Sliding panel blown off its track: a dark, scorched opening into the burnt load
                b.box(0.02, 1.70, 0.98, x=s * 0.718, y=py, z=0.62, color=HOLE, mat=MATTE, keep=True)
                embers(b, [(s * 0.60, py - 0.4, 0.62), (s * 0.58, py + 0.3, 0.64), (s * 0.62, py, 0.66)])
                continue
            if wreck and (s, py) == (-1, -0.91):
                # Buckled panel hanging off its top track
                with b.frame(move(s * 0.73, py, 1.62) @ rot(ry=s * 0.38) @ move(-s * 0.73, -py, -1.62)):
                    b.box(0.022, 1.76, 1.02, x=s * 0.722, y=py, z=0.60, color=P_PANEL)
                continue
            b.box(0.022, 1.76, 1.02, x=s * 0.722, y=py, z=0.60, color=P_PANEL)
            for k in range(7):
                b.box(0.03, 0.05, 1.0, x=s * 0.735, y=py - 0.75 + k * 0.25, z=0.61, color=P_HULL)
            b.box(0.04, 0.05, 0.24, x=s * 0.745, y=py + math.copysign(0.80, py), z=0.98,
                  color=STEEL_LIGHT, mat=STEEL)
        # Label board and placard holder
        b.box(0.03, 0.40, 0.18, x=s * 0.74, y=-0.20, z=0.66, color=0x1C1C1C, mat=MATTE)
        b.box(0.032, 0.34, 0.03, x=s * 0.745, y=-0.20, z=0.79, color=0xE5E7EB, mat=MATTE)
    # Ribbed end walls, hand-brake wheel, ladders, corner steps
    for e in (-1, 1):
        ey = e * 1.84
        for k in range(5):
            b.box(0.06, 0.04, 1.30, x=-0.52 + k * 0.26, y=ey + e * 0.02, z=0.58, color=P_DARK)
        b.box(1.36, 0.04, 0.06, y=ey + e * 0.02, z=1.12, color=P_DARK)
        for s in (-1, 1):
            b.box(0.20, 0.12, 0.03, x=s * 0.60, y=e * (half - 0.04), z=0.22, color=DARK_STEEL, mat=STEEL)
            _grab_iron(b, s * 0.72, ey + e * 0.05, 0.62, 0.50)
        for k in range(5):
            b.box(0.26, 0.03, 0.02, x=0.42, y=ey + e * 0.06, z=0.70 + k * 0.20, color=STEEL_LIGHT, mat=STEEL)
    b.cyl(0.13, 0.13, 0.025, x=-0.40, y=-1.92, z=1.02, axis='Y', segments=16, color=0x1C1C1C, smooth=False)
    b.cyl(0.02, 0.02, 0.10, x=-0.40, y=-1.88, z=1.02, axis='Y', segments=6, color=STEEL_MID)
    # Roof seams
    for k in range(-3, 4):
        if wreck and -1 <= k <= 1:
            continue
        b.box(0.88, 0.03, 0.05, y=k * 0.50, z=1.925, color=P_DARK)
    if wreck:
        # Roof burnt through in the middle: dark opening, glowing load, a torn sheet curled up
        b.box(0.80, 1.30, 0.03, y=-0.05, z=1.95, color=HOLE, mat=MATTE, keep=True)
        embers(b, [(-0.18, -0.40, 1.96), (0.16, 0.05, 1.97), (-0.05, 0.42, 1.96)])
        with b.frame(move(-0.40, 0.60, 1.94) @ rot(ry=0.95, rz=-0.15)):
            b.box(0.40, 0.62, 0.025, x=0.20, color=P_PANEL)
        for s, y, z in ((1, -0.95, 1.10), (-1, 0.70, 0.95), (-1, 1.40, 1.30), (1, 1.50, 0.80)):
            _hole(b, s, 0.735, y, z, r=0.065)
        for s in (-1, 1):
            _soot(b, s, 0.735, -0.05 + s * 0.4, 1.20, 1.20, 0.55)


# ---------------------------------------------------------------------------
# High-sided open wagon
# ---------------------------------------------------------------------------

def build_rail_car_open(b, wreck=False):
    half = 1.90
    top = 1.56
    running_gear(b, half, bogie_y=1.28, axles=2, pitch=0.56, skirts=False, beam_mat=STEEL)
    for s in (-1, 1):
        b.box(0.07, half * 2.0 - 0.10, 0.18, x=s * 0.68, z=0.40, color=0x23272B, mat=STEEL)
    b.box(1.40, 3.70, 0.06, z=0.54, color=DARK_STEEL, mat=STEEL)
    with b.frame(_lean(wreck, 0.025)):
        _open_body(b, half, top, wreck)
    if wreck:
        debris(b, [(1.0, -0.6, 0.0, 0.9), (-0.98, 0.9, 0.0, 2.1), (0.95, 1.6, 0.0, 0.2)])


def _open_body(b, half, top, wreck):
    # Side walls with external U-stanchions, top chord and two doors per side
    for s in (-1, 1):
        b.box(0.05, 3.70, top - 0.60, x=s * 0.685, z=0.60, color=P_HULL)
        b.box(0.07, 3.72, 0.05, x=s * 0.69, z=top - 0.04, color=P_DARK)
        b.box(0.06, 3.72, 0.05, x=s * 0.69, z=0.58, color=P_DARK)
        for k in range(10):
            sy = -1.75 + k * (3.50 / 9)
            b.box(0.05, 0.07, top - 0.62, x=s * 0.725, y=sy, z=0.60, color=P_DARK)
        for dy in (-0.58, 0.58):
            if wreck and (s, dy) == (1, 0.58):
                # Door flap blown open and hanging down from its bottom hinge
                b.box(0.02, 0.60, top - 0.74, x=s * 0.716, y=dy, z=0.67, color=HOLE, mat=MATTE, keep=True)
                with b.frame(move(s * 0.74, dy, 0.66) @ rot(ry=s * 2.2) @ move(-s * 0.74, -dy, -0.66)):
                    b.box(0.022, 0.62, top - 0.72, x=s * 0.72, y=dy, z=0.66, color=P_PANEL)
                continue
            b.box(0.022, 0.62, top - 0.72, x=s * 0.72, y=dy, z=0.66, color=P_PANEL)
            b.box(0.04, 0.10, 0.04, x=s * 0.74, y=dy, z=0.70, color=STEEL_LIGHT, mat=STEEL)
        b.box(0.03, 0.40, 0.16, x=s * 0.75, y=-1.25, z=0.64, color=0x1C1C1C, mat=MATTE)
    # End walls
    for e in (-1, 1):
        ey = e * 1.825
        b.box(1.32, 0.05, top - 0.60, y=ey, z=0.60, color=P_HULL)
        b.box(1.40, 0.07, 0.05, y=ey, z=top - 0.04, color=P_DARK)
        for x in (-0.40, 0.0, 0.40):
            b.box(0.07, 0.05, top - 0.62, x=x, y=ey + e * 0.04, z=0.60, color=P_DARK)
        for s in (-1, 1):
            b.box(0.20, 0.12, 0.03, x=s * 0.60, y=e * (half - 0.04), z=0.22, color=DARK_STEEL, mat=STEEL)
            _grab_iron(b, s * 0.72, ey + e * 0.06, 0.62, 0.40)
    # Brake platform with railing and hand-brake wheel at the rear end
    b.box(1.20, 0.22, 0.03, y=1.95, z=0.56, color=DARK_STEEL, mat=STEEL)
    b.cyl(0.012, 0.012, 1.10, y=2.04, z=0.92, axis='X', segments=6, color=STEEL_LIGHT)
    for x in (-0.55, 0.55):
        b.cyl(0.012, 0.012, 0.36, x=x, y=2.04, z=0.75, segments=6, color=STEEL_LIGHT)
    b.cyl(0.12, 0.12, 0.025, x=0.30, y=1.88, z=1.10, axis='Y', segments=16, color=0x1C1C1C, smooth=False)
    # Heaped crushed-stone load with a few loose boulders (a wreck's load is charred and slumped)
    low = [(0.0, 1.10), (0.62, 1.10), (0.62, 1.34), (0.36, 1.48), (0.0, 1.52)]
    heap = [(0.0, 1.10), (0.62, 1.10), (0.62, 1.42), (0.38, 1.62), (0.0, 1.68)]
    if wreck:
        low = [(0.0, 1.00), (0.62, 1.00), (0.62, 1.16), (0.36, 1.26), (0.0, 1.30)]
        heap = [(0.0, 1.00), (0.62, 1.00), (0.62, 1.22), (0.38, 1.36), (0.0, 1.42)]
    b.loft([(-1.78, low), (-1.20, heap), (-0.55, low), (0.0, heap), (0.55, low), (1.20, heap), (1.78, low)],
           color=ASH if wreck else STONE, mat=MATTE, keep=wreck)
    for i, (x, y, z) in enumerate(((0.25, -1.1, 1.58), (-0.30, -0.25, 1.46), (0.18, 0.15, 1.62),
                                   (-0.22, 0.95, 1.55), (0.35, 1.45, 1.42), (-0.10, -1.45, 1.50))):
        if wreck:
            z -= 0.20
        b.box(0.12 + (i % 3) * 0.04, 0.10 + (i % 2) * 0.05, 0.08, x=x, y=y, z=z, rz=i * 0.9, rx=0.2,
              color=(ASH_DARK if i % 2 else ASH) if wreck else (STONE_DARK if i % 2 else 0x8A8278), mat=MATTE,
              keep=wreck)
    if wreck:
        embers(b, [(-0.20, -0.95, 1.30), (0.22, 0.10, 1.38), (-0.10, 1.10, 1.32), (0.30, -0.30, 1.25)])
        # One side wall bowed outward by the blast, holes and soot on both sides
        b.box(0.03, 1.10, 0.55, x=-0.80, y=-0.95, z=0.82, ry=0.42, color=P_PANEL)
        for s, y, z in ((1, -1.15, 0.95), (-1, 0.40, 1.05), (-1, 1.30, 0.85), (1, -0.20, 1.20)):
            _hole(b, s, 0.75, y, z, r=0.06)
        for s in (-1, 1):
            _soot(b, s, 0.75, 0.2 * s, 1.05, 1.40, 0.45)


def build_rail_stock_models(materials):
    """Build the civilian locomotive, both freight wagons and their burnt wrecks; returns (name, obj, tris)."""
    built = []
    for idx, (name, fn, wreck) in enumerate((
        ('RAIL_CAR_CLOSED', build_rail_car_closed, False),
        ('RAIL_CAR_OPEN', build_rail_car_open, False),
        ('LOCOMOTIVE', build_locomotive, False),
        ('RAIL_CAR_CLOSED_WRECK', build_rail_car_closed, True),
        ('RAIL_CAR_OPEN_WRECK', build_rail_car_open, True),
        ('LOCOMOTIVE_WRECK', build_locomotive, True),
    )):
        b = ArmorBuilder(name, materials, wreck=wreck, seed=idx + 21)
        fn(b, wreck=wreck)
        obj, tris = b.finish()
        built.append((name, obj, tris))
    return built
