#!/usr/bin/env python3
"""Render the Phoenix right-to-left charging animation for AOHi smart chargers.

Composites the transparent Phoenix crawl sprite onto a pure-black LCD canvas
with a glowing AOHi-yellow (#FFC21A) charging rail that runs right-to-left
ahead of Phoenix, complete with traveling current pulses, spark particles,
and a left-hand charging terminal bolt.

Usage:
  python3 scripts/render_phoenix_animation.py \\
    --input /home/veedy/Downloads/phoenix_crawl_moving_transparent_1280x960.gif \\
    --output assets/animations/phoenix-charging-480x480.gif \\
    --width 480 --height 480
"""

from __future__ import annotations

import argparse
import math
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

AOHI_YELLOW = (255, 194, 26)
AOHI_AMBER = (255, 148, 0)
AOHI_CORE = (255, 244, 196)
TRACK_BG = (32, 32, 38)
TRACK_TICK = (52, 52, 60)
BOLT_IDLE = (58, 58, 66)


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    if edge1 == edge0:
        return 0.0 if x < edge0 else 1.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def charging_state(frame_idx: int, total_frames: int) -> dict[str, float]:
    """Return normalized right-to-left charging line state for a 100-frame cycle.

    Coordinates are normalized [0.0 .. 1.0] across the canvas width, where
    1.0 is the right bezel edge and ~0.10 is the left terminal bolt.
    """
    # Map any frame count cleanly onto the 100-frame reference timeline.
    f = (frame_idx * 100.0) / total_frames

    # Rotate timeline so cycle starts when Phoenix enters from the right (f=93).
    # t in [0, 100):
    #   0..7   (orig 93..99): enters right, settles at x0=547 (norm ~0.427)
    #   7..28  (orig 0..20):  rests + winds up on right
    #   28..36 (orig 21..28): scoots to center x0=272 (norm ~0.212)
    #   36..56 (orig 29..48): rests + winds up in center
    #   56..64 (orig 49..56): scoots to left edge x0=0
    #   64..84 (orig 57..76): rests at left edge, line locked onto terminal
    #   84..88 (orig 77..80): exits left edge
    #   88..100(orig 81..92): full-charge pulse + clean fade reset
    t = (f - 93.0) % 100.0

    bolt_x = 0.10
    origin_x = 1.00

    # Leading tip trails slightly behind Phoenix's nose so she visibly pulls the bar across.
    if t < 8.0:
        # Phoenix enters first (t=0..1), then the yellow rail follows under her front paws
        p = smoothstep(0.8, 8.0, t)
        tip_x = lerp(origin_x, 0.50, p)
        surge = 0.70 * math.sin(math.pi * p)
        intensity = smoothstep(0.5, 2.2, t)
        bolt_charge = 0.0
    elif t < 29.0:
        # Calm hold tucked under Phoenix while she rests on the right
        p = (t - 8.0) / 21.0
        tip_x = lerp(0.50, 0.48, p)
        surge = 0.12 * smoothstep(20.0, 29.0, t)
        intensity = 1.0
        bolt_charge = 0.0
    elif t < 36.5:
        # Glides left right behind Phoenix's first scoot to center (x0: 0.43 -> 0.21)
        p = smoothstep(29.0, 36.5, t)
        tip_x = lerp(0.48, 0.27, p)
        surge = 0.85 * math.sin(math.pi * p)
        intensity = 1.0
        bolt_charge = 0.0
    elif t < 57.0:
        # Holds under Phoenix in center, leaving unlit track ahead to the bolt
        p = (t - 36.5) / 20.5
        tip_x = lerp(0.27, 0.255, p)
        surge = 0.15 * smoothstep(49.0, 57.0, t)
        intensity = 1.0
        bolt_charge = 0.0
    elif t < 63.5:
        # Connects into the left bolt right as Phoenix lands on the left edge
        p = smoothstep(57.0, 63.5, t)
        tip_x = lerp(0.255, bolt_x, p)
        surge = 0.90 * math.sin(math.pi * p)
        intensity = 1.0
        bolt_charge = smoothstep(60.5, 63.5, t)
    elif t < 88.0:
        # Full rail connected, flowing current into the glowing bolt
        tip_x = bolt_x
        surge = 0.25 + 0.15 * math.sin(2.0 * math.pi * (t - 63.0) / 12.5)
        intensity = 1.0
        bolt_charge = 1.0
    elif t < 94.0:
        # Charge-complete bright pulse flash while screen is clear
        p = (t - 88.0) / 6.0
        tip_x = bolt_x
        surge = 1.0 * math.sin(math.pi * p)
        intensity = 1.0
        bolt_charge = 1.0 + 0.6 * math.sin(math.pi * p)
    else:
        # Smooth fade back down to dark rail just before Phoenix re-enters
        p = smoothstep(94.0, 100.0, t)
        tip_x = bolt_x
        surge = 0.0
        intensity = 1.0 - p
        bolt_charge = 1.0 - p

    return {
        "tip_x": tip_x,
        "bolt_x": bolt_x,
        "origin_x": origin_x,
        "surge": surge,
        "intensity": intensity,
        "bolt_charge": bolt_charge,
        "cycle_t": t,
    }


def draw_lightning_bolt(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    size: float,
    fill: tuple[int, int, int, int],
) -> None:
    """Draw a crisp geometric lightning bolt centered at (cx, cy)."""
    # Normalized bolt polygon coordinates in [-0.5, 0.5]
    pts = [
        (0.10, -0.52),
        (-0.34, 0.06),
        (-0.02, 0.06),
        (-0.14, 0.52),
        (0.34, -0.08),
        (0.02, -0.08),
    ]
    poly = [(cx + x * size, cy + y * size) for x, y in pts]
    draw.polygon(poly, fill=fill)


def render_frame(
    sprite: Image.Image,
    frame_idx: int,
    total_frames: int,
    width: int,
    height: int,
) -> Image.Image:
    """Compose one antialiased RGBA frame at (width, height)."""
    st = charging_state(frame_idx, total_frames)
    tip_px = st["tip_x"] * width
    bolt_px = st["bolt_x"] * width
    origin_px = st["origin_x"] * width
    intensity = st["intensity"]
    surge = st["surge"]
    bolt_charge = st["bolt_charge"]

    # Rail baseline and vertical framing (optically centered on square LCD)
    rail_y = int(round(height * 0.63))
    rail_h = max(3, int(round(height * 0.016)))

    # Scale sprite to span canvas width seamlessly (1280 -> width)
    src_w, src_h = sprite.size
    scale = width / src_w
    scaled_w = width
    scaled_h = int(round(src_h * scale))
    sprite_resized = sprite.resize((scaled_w, scaled_h), Image.Resampling.LANCZOS)

    # In source 1280x960, Phoenix's bottom sits at y=840.
    # Align Phoenix's belly right onto the charging rail.
    phoenix_bottom_src = 840.0
    sprite_y = int(round(rail_y - phoenix_bottom_src * scale - rail_h * 0.6))

    # Start on pure LCD black
    canvas = Image.new("RGBA", (width, height), (0, 0, 0, 255))

    # 1. Soft ambient floor/back glow from the active charging line (behind Phoenix)
    if intensity > 0.01:
        glow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        gdraw = ImageDraw.Draw(glow)

        # Wide soft yellow line bloom
        bloom_alpha = int(min(255, (72 + 52 * surge) * intensity))
        gdraw.rounded_rectangle(
            [tip_px - rail_h * 1.5, rail_y - rail_h * 3.0, origin_px + rail_h, rail_y + rail_h * 3.0],
            radius=rail_h * 3,
            fill=(*AOHI_YELLOW, bloom_alpha),
        )

        # Brighter pool around the leading tip so Phoenix crawls toward warm light
        tip_r = max(10, int(round(width * (0.065 + 0.02 * surge))))
        tip_alpha = int(min(255, (120 + 60 * surge) * intensity))
        gdraw.ellipse(
            [tip_px - tip_r, rail_y - tip_r * 0.75, tip_px + tip_r, rail_y + tip_r * 0.75],
            fill=(*AOHI_YELLOW, tip_alpha),
        )

        # Bolt halo when locked / charged
        if bolt_charge > 0.02:
            br = max(12, int(round(width * (0.075 + 0.025 * min(1.5, bolt_charge)))))
            ba = int(min(255, 130 * min(1.4, bolt_charge) * intensity))
            gdraw.ellipse(
                [bolt_px - br, rail_y - br, bolt_px + br, rail_y + br],
                fill=(*AOHI_YELLOW, ba),
            )

        blur_r = max(4.0, width * 0.032)
        glow = glow.filter(ImageFilter.GaussianBlur(radius=blur_r))
        canvas.alpha_composite(glow)

    # 2. Dark unlit charging track + subtle tick marks (behind active fill)
    track = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    tdraw = ImageDraw.Draw(track)
    track_top = rail_y - rail_h // 2
    track_bot = track_top + rail_h

    tdraw.rounded_rectangle(
        [bolt_px, track_top, origin_px + rail_h, track_bot],
        radius=rail_h // 2,
        fill=(*TRACK_BG, 255),
    )

    # Subtle ruler ticks below the rail
    tick_y0 = track_bot + max(2, int(round(height * 0.012)))
    tick_h_small = max(2, int(round(height * 0.010)))
    tick_h_major = max(4, int(round(height * 0.018)))
    num_ticks = 16
    for i in range(num_ticks + 1):
        tx = lerp(bolt_px + width * 0.05, origin_px - width * 0.02, i / num_ticks)
        is_major = (i % 4 == 0)
        th = tick_h_major if is_major else tick_h_small
        lit = (tx >= tip_px) and (intensity > 0.05)
        if lit:
            tcol = (*AOHI_YELLOW, int(130 * intensity))
        else:
            tcol = (*TRACK_TICK, 190)
        tdraw.line([(tx, tick_y0), (tx, tick_y0 + th)], fill=tcol, width=max(1, width // 240))

    canvas.alpha_composite(track)

    # 3. Active glowing charging line (right -> left) + traveling current pulses
    if intensity > 0.01:
        line_layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        ldraw = ImageDraw.Draw(line_layer)

        # Solid AOHi yellow active bar
        bar_a = int(min(255, 255 * intensity))
        ldraw.rounded_rectangle(
            [tip_px, track_top, origin_px + rail_h, track_bot],
            radius=rail_h // 2,
            fill=(*AOHI_YELLOW, bar_a),
        )

        # Crisp hot inner filament
        inner_pad = max(1, rail_h // 3)
        if track_bot - track_top > 2 * inner_pad:
            ldraw.rounded_rectangle(
                [tip_px + inner_pad, track_top + inner_pad, origin_px + rail_h, track_bot - inner_pad],
                radius=max(1, (rail_h - 2 * inner_pad) // 2),
                fill=(*AOHI_CORE, int(160 * intensity)),
            )

        # Traveling energy pulses moving right-to-left along the lit segment
        # Exact integer frequency (4 pulses per full 100-frame loop) -> seamless wrap
        phase = (frame_idx / total_frames) * 4.0
        span = origin_px - tip_px
        if span > 6:
            pulse_layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
            pdraw = ImageDraw.Draw(pulse_layer)
            pulse_w = max(8.0, width * 0.075)
            for k in range(3):
                # Moves monotonically from 1.0 -> 0.0 across canvas width
                u = (1.0 - ((phase + k / 3.0) % 1.0))
                px = lerp(bolt_px, origin_px, u)
                if px >= tip_px - pulse_w * 0.3:
                    x0 = max(tip_px, px - pulse_w * 0.5)
                    x1 = min(origin_px, px + pulse_w * 0.5)
                    if x1 > x0:
                        pdraw.rounded_rectangle(
                            [x0, track_top - 1, x1, track_bot + 1],
                            radius=max(1, rail_h // 2),
                            fill=(255, 252, 224, int(195 * intensity)),
                        )
            pulse_layer = pulse_layer.filter(ImageFilter.GaussianBlur(radius=max(1.2, width * 0.006)))
            line_layer.alpha_composite(pulse_layer)

        # Bright leading head spark (only while moving or charging)
        head_r = max(3.0, rail_h * (0.95 + 0.35 * surge))
        ldraw.ellipse(
            [tip_px - head_r * 1.4, rail_y - head_r, tip_px + head_r * 1.4, rail_y + head_r],
            fill=(*AOHI_CORE, int(min(255, (235 + 20 * surge) * intensity))),
        )

        # Deterministic tiny sparks drifting upward/rightward off the moving tip
        if tip_px > bolt_px + 2.0:
            for s_idx in range(6):
                # Integer cycles per 100 frames for exact loop continuity
                sp = ((frame_idx * 5.0 / total_frames) + s_idx / 6.0) % 1.0
                life = 1.0 - sp
                sx = tip_px + sp * width * (0.045 + 0.025 * (s_idx % 3))
                drift_sign = -1.0 if (s_idx % 2 == 0) else 0.45
                sy = rail_y + drift_sign * (rail_h * 0.8 + sp * height * (0.032 + 0.014 * (s_idx % 2)))
                sr = max(1.0, (width / 240.0) * (1.25 - 0.7 * sp))
                sa = int(220 * life * life * intensity * (0.65 + 0.35 * surge))
                if sa > 8 and sx <= origin_px:
                    ldraw.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=(*AOHI_CORE, sa))

        canvas.alpha_composite(line_layer)

    # 4. Left-hand charging terminal node + lightning bolt
    node = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    ndraw = ImageDraw.Draw(node)
    node_r = max(9, int(round(width * 0.056)))
    ring_w = max(2, int(round(width * 0.008)))

    # Interpolate node ring & bolt colors between idle charcoal and AOHi yellow
    bc = min(1.0, bolt_charge)
    flash = max(0.0, bolt_charge - 1.0)
    ring_col = tuple(
        int(round(lerp(TRACK_TICK[c], AOHI_YELLOW[c], bc) * (1.0 - 0.4 * flash) + 255 * 0.4 * flash))
        for c in range(3)
    )
    bolt_col = tuple(
        int(round(lerp(BOLT_IDLE[c], AOHI_YELLOW[c], bc) * (1.0 - 0.65 * flash) + 255 * 0.65 * flash))
        for c in range(3)
    )

    # Dark circular housing so rail terminates cleanly into the node
    ndraw.ellipse(
        [bolt_px - node_r, rail_y - node_r, bolt_px + node_r, rail_y + node_r],
        fill=(10, 10, 12, 255),
        outline=(*ring_col, 255),
        width=ring_w,
    )
    draw_lightning_bolt(ndraw, bolt_px, rail_y, node_r * 1.15, (*bolt_col, 255))

    # Expanding subtle shockwave ring on full-charge pulse (cycle_t 88..94)
    ct = st["cycle_t"]
    if 88.0 <= ct <= 96.0:
        rp = (ct - 88.0) / 8.0
        rr = node_r * (1.05 + 1.15 * rp)
        ra = int(190 * (1.0 - rp) * (1.0 - rp))
        if ra > 4:
            ndraw.ellipse(
                [bolt_px - rr, rail_y - rr, bolt_px + rr, rail_y + rr],
                outline=(*AOHI_YELLOW, ra),
                width=max(1, ring_w - 1),
            )

    canvas.alpha_composite(node)

    # 5. Composite Phoenix cleanly over the glowing floor/rail
    canvas.alpha_composite(sprite_resized, dest=(0, sprite_y))

    # 6. Subtle warm foreground reflection lip right under Phoenix's belly where she meets the rail
    if intensity > 0.05:
        lip = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        lip_draw = ImageDraw.Draw(lip)
        lip_draw.rounded_rectangle(
            [tip_px, track_top, origin_px + rail_h, track_bot],
            radius=rail_h // 2,
            fill=(*AOHI_YELLOW, int(55 * intensity)),
        )
        canvas.alpha_composite(lip)

    return canvas.convert("RGB")


def save_gif_ffmpeg(frame_dir: Path, output: Path, fps: int) -> None:
    """Encode PNG sequence into a high-quality looping GIF using ffmpeg palettegen."""
    output.parent.mkdir(parents=True, exist_ok=True)
    palette = frame_dir / "palette.png"
    pattern = str(frame_dir / "frame_%04d.png")

    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-framerate",
            str(fps),
            "-i",
            pattern,
            "-vf",
            "palettegen=max_colors=256:stats_mode=diff",
            str(palette),
        ],
        check=True,
    )
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-framerate",
            str(fps),
            "-i",
            pattern,
            "-i",
            str(palette),
            "-lavfi",
            "paletteuse=dither=sierra2_4a:diff_mode=rectangle",
            "-loop",
            "0",
            str(output),
        ],
        check=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Render Phoenix AOHi charging animation GIF.")
    parser.add_argument(
        "--input",
        type=Path,
        default=Path("/home/veedy/Downloads/phoenix_crawl_moving_transparent_1280x960.gif"),
        help="Path to transparent Phoenix crawl GIF",
    )
    parser.add_argument(
        "--output",
        type=Path,
        required=True,
        help="Output GIF path",
    )
    parser.add_argument("--width", type=int, default=190)
    parser.add_argument("--height", type=int, default=190)
    parser.add_argument("--fps", type=int, default=20, help="Output FPS (20 = full 100 frames, 10 = 50 frames)")
    parser.add_argument("--contact-sheet", type=Path, default=None, help="Optional PNG contact sheet of key frames")
    args = parser.parse_args()

    src = Image.open(args.input)
    src_frames = getattr(src, "n_frames", 1)
    # Sample frames proportionally if fps < 20
    step = max(1, round(20 / args.fps))
    indices = list(range(0, src_frames, step))
    total = len(indices)

    rendered_keys: list[Image.Image] = []
    # Key frames spanning the full crawl + pulse cycle
    key_src_frames = [95, 0, 22, 32, 50, 62, 78, 83, 91]
    key_set = {min(indices, key=lambda idx: abs(idx - kf)): kf for kf in key_src_frames}

    with tempfile.TemporaryDirectory(prefix="phoenix_anim_") as tmp:
        tmp_path = Path(tmp)
        for out_idx, src_idx in enumerate(indices):
            src.seek(src_idx)
            sprite = src.convert("RGBA")
            frame = render_frame(sprite, out_idx, total, args.width, args.height)
            frame.save(tmp_path / f"frame_{out_idx:04d}.png")
            if src_idx in key_set:
                rendered_keys.append((key_src_frames.index(key_set[src_idx]), src_idx, frame))

        save_gif_ffmpeg(tmp_path, args.output, args.fps)

    if args.contact_sheet is not None:
        args.contact_sheet.parent.mkdir(parents=True, exist_ok=True)
        rendered_keys.sort(key=lambda item: item[0])
        cols, rows = 3, 3
        pad = 8
        tw, th = args.width, args.height
        sheet = Image.new("RGB", (cols * tw + (cols + 1) * pad, rows * th + (rows + 1) * pad), (28, 28, 32))
        sdraw = ImageDraw.Draw(sheet)
        for slot, (_, src_idx, img) in enumerate(rendered_keys[:9]):
            c, r = slot % cols, slot // cols
            ox = pad + c * (tw + pad)
            oy = pad + r * (th + pad)
            sheet.paste(img, (ox, oy))
            sdraw.text((ox + 8, oy + 6), f"f={src_idx:02d}", fill=(180, 180, 190))
        sheet.save(args.contact_sheet)

    size_kb = args.output.stat().st_size / 1024.0
    print(f"wrote {args.output} ({args.width}x{args.height}, {total} frames @ {args.fps} fps, {size_kb:.1f} KiB)")


if __name__ == "__main__":
    main()
