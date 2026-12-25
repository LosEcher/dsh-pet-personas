"""Draw an original tabby from pixel geometry and export timed animations."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import NamedTuple

from PIL import Image, ImageChops, ImageDraw, ImageFilter


ART = Path(__file__).resolve().parents[1] / 'pixel' / 'art'
BASE = 48
CELL = 96
INK = '#382535'
MILK = '#fff6d9'
SHADE = '#e9b490'
PINK = '#fb9690'
MOUTH = '#9f4a4c'
WHISKER = '#704b45'


class Coat(NamedTuple):
    fur: str
    stripe: str
    highlight: str
    iris: str
    shadow: str


COATS = {
    'honey': Coat('#f39743', '#9b4132', '#ffcb69', '#45c5a1', '#d56432'),
    'mist': Coat('#98abc4', '#596b91', '#d3ddec', '#ffb245', '#758bab'),
    'cocoa': Coat('#bd7958', '#804038', '#efb481', '#79c675', '#9b5c4c'),
}
TIMINGS = {
    'idle': [1160, 230, 70, 90, 70, 350, 160, 480],
    'walk': [110, 100, 90, 100] * 2,
    'run': [90, 80, 70, 80, 80, 70],
    'crouch': [160, 180, 220, 180],
    'stretch': [200, 160, 220, 440, 220, 200],
    'groom': [240, 150, 130, 170, 180, 160, 180, 280],
    'sleep': [520, 420, 420, 560, 520, 700],
    'pounce': [250, 100, 90, 110, 90, 90, 120, 230],
    'alert': [220, 260, 240, 360],
    'yawn': [220, 180, 160, 420, 180, 240],
    'knead': [180, 160, 150, 180, 160, 150, 180, 220],
    'tail-flick': [120, 100, 90, 100, 120, 100, 90, 160],
}
KEYFRAMES = dict(idle=0, walk=0, run=1, crouch=2, stretch=3, groom=3, sleep=2, pounce=3,
                 alert=1, yawn=3, knead=2, **{'tail-flick': 3})
YAWN = (0, 1, 3, 5, 2, 0)
PRESS = (2, 3, 4, 3, 2, 1, 0, 1)
FLICK = ((38, 27), (40, 24), (39, 20), (35, 17), (34, 20), (37, 24), (40, 28), (39, 29))
ADVANCE = {
    'walk': (2, 3, 3, 2, 2, 3, 3, 2),
    'run': (5, 8, 6, 5, 4, 4),
    'pounce': (0, 0, 5, 10, 10, 3, 0, 0),
}
WINDOW_SEQUENCE = (
    ('idle', 1), ('tail-flick', 1), ('alert', 1), ('walk', 3), ('run', 1),
    ('crouch', 1), ('pounce', 1), ('groom', 1), ('idle', 1), ('walk', -6),
    ('knead', 2), ('yawn', 1), ('sleep', 2), ('stretch', 1),
)


def layer():
    return Image.new('RGBA', (BASE, BASE))


def outline(canvas, part):
    canvas.paste(INK, (0, 0, BASE, BASE), part.getchannel('A').filter(ImageFilter.MaxFilter(3)))
    canvas.alpha_composite(part)


FRONT = (
    '..hh.............hh..',
    '..hho...........hho..',
    '..hpro.........hopd..',
    '..hppro.hhh.hhooppd..',
    '..hppohhhrorhhhoppr..',
    '..hohhhrorororhoood..',
    '..ohhhooororooooood..',
    '..hhoooooohoooooood..',
    '.hhhooooohwhoooooodd.',
    '.hooooooohwhoooooodd.',
    'orrooooohwwwhooooodrr',
    '.oohhooowwwwwooohood.',
    'wooppowwwwwwwwwoppodw',
    '.wwwwwwwwpppwwwwwwws.',
    'wwwwwwwwwwmwwwwwwwsss',
    '..wwwwwwmmwmmwwwwss..',
    '....swwwwwwwwwwss....',
    '.......sssssss.......',
)
SIDE = (
    '....ho.......ho..',
    '....hdo.....hho..',
    '....hppo...hprd..',
    '....ooohhhhpppd..',
    '...hhrhhhohppod..',
    '...hhorhooooood..',
    '..hhoooooooooddd.',
    '..hoooooooorrro..',
    '..hoooooohhooddd.',
    '.wwhooooowworro..',
    'mpwwwwoppwwwwwwws',
    'swwwwwwwwwwwwsss.',
    '.mmmwwwwwwwwsss..',
    '...wwwwwwssss....',
    '.....sssss.......',
)


def head(coat, state, frame, profile=False):
    face = layer()
    draw = ImageDraw.Draw(face)
    palette = dict(h=coat.highlight, o=coat.fur, d=coat.shadow, r=coat.stripe,
                   w=MILK, s=SHADE, p=PINK, m=MOUTH)
    twitch = (state, frame) in {('idle', 6), ('sleep', 4), ('alert', 2), ('tail-flick', 1), ('knead', 6)}
    jaw = YAWN[frame] if state == 'yawn' else 0
    for row, pixels in enumerate(SIDE if profile else FRONT):
        for column, tone in enumerate(pixels):
            if tone != '.':
                fold = twitch and column >= 14 and row < 4
                swept = profile and state in ('run', 'pounce') and frame in (1, 2, 3, 4) and row < 4
                shift = (4 - row) // 2 if fold or swept else 0
                draw.point((column + shift, row + shift), palette[tone])
    for center in ([5] if profile else [5, 15]):
        height = 9 if profile else 11
        if state in ('sleep', 'stretch', 'groom', 'knead') or jaw or (state == 'idle' and frame == 3):
            draw.line([(center - 2, height - 1), (center - 1, height),
                       (center + 1, height), (center + 2, height - 1)], INK)
        elif state == 'idle' and frame in (2, 4):
            draw.line((center - 1, height, center + 1, height), INK)
        else:
            top = height - (4 if state == 'alert' else 3)
            draw.rectangle((center - 1, top, center + 1, height), INK)
            draw.point((center - 1, top + 1), '#ffffff')
            draw.line((center, height, center + 1, height), coat.iris)
    if not profile:
        for edge in (0, 18):
            draw.line((edge, 13, edge + 2, 13), WHISKER)
    if state == 'groom' and frame in (1, 2, 5):
        draw.rectangle((10, 15, 11, 17), PINK)
    if jaw:
        draw.ellipse((6, 14, 14, 16 + jaw), MILK)
        draw.ellipse((7, 15, 13, 15 + jaw), MOUTH, outline=INK)
        if jaw >= 3:
            draw.line((9, 14 + jaw, 11, 14 + jaw), PINK)
            draw.point((8, 16), MILK)
            draw.point((12, 16), MILK)
    return face


def tail(canvas, coat, path):
    part = layer()
    draw = ImageDraw.Draw(part)
    for index, ((start, top), (end, bottom)) in enumerate(zip(path, path[1:])):
        steps = max(abs(end - start), abs(bottom - top), 1)
        for step in range(steps + 1):
            center = round(start + (end - start) * step / steps)
            level = round(top + (bottom - top) * step / steps)
            color = coat.stripe if index % 2 else coat.fur
            if index == len(path) - 2:
                color = MILK
            draw.ellipse((center - 2, level - 2, center + 2, level + 2), color)
    mask = part.getchannel('A')
    underside = ImageChops.subtract(mask, ImageChops.offset(mask, 0, -1))
    part.paste(coat.shadow, (0, 0, BASE, BASE), underside)
    outline(canvas, part)


def seated_body(canvas, draw, coat, state, frame, bob, sway):
    head_left, head_top = 10, 10 + bob
    if state == 'alert':
        head_top = 7 - bob
        head_left += sway
    if state == 'groom':
        head_top += [1, 3, 3, 2, 1, 3, 2, 1][frame]
    if state == 'yawn':
        head_top -= YAWN[frame] // 2
    if state == 'knead':
        head_left += (0, -1, -2, -1, 0, 1, 2, 1)[frame]
        head_top = 12 + abs(PRESS[frame] - 2) // 2
    if state == 'tail-flick':
        tip, height = FLICK[frame]
        tail(canvas, coat, [(31, 39), (36, 40), (40, 38), (42, 34),
                            (42, (34 + height) // 2), ((43 + tip) // 2, height + 1), (tip, height)])
    else:
        tail(canvas, coat, [(31, 39), (36, 40), (40, 39), (42, 36),
                            (42, 32), (41 + sway // 2, 29), (38 + sway, 27 - bob)])
    draw.polygon([(14, 22), (27, 21), (32, 27), (35, 33), (34, 41),
                  (14, 41), (12, 33)], coat.shadow)
    draw.polygon([(15, 23), (26, 22), (31, 27), (33, 34), (27, 37), (13, 34)], coat.fur)
    draw.polygon([(14, 23), (26, 23), (24, 31), (26, 30), (24, 40),
                  (14, 40), (13, 31), (15, 32)], MILK)
    draw.line([(14, 27 + bob), (18, 29 + bob), (22, 29 + bob), (25, 27 + bob)], SHADE, 2)
    draw.ellipse((24, 30, 35, 41), coat.stripe)
    draw.ellipse((25, 30, 35, 40), coat.shadow)
    draw.ellipse((25, 30, 34, 38), coat.fur)
    draw.line([(26, 33), (28, 31), (31, 31)], coat.highlight)
    for level in (32, 35):
        draw.polygon([(35, level), (30, level + 1), (35, level + 2)], coat.stripe)
    draw.ellipse((25, 39, 32, 42), SHADE)
    if state == 'knead':
        draw.rectangle((12, 34, 24, 42), (0, 0, 0, 0))
        opposite = (frame + len(PRESS) // 2) % len(PRESS)
        for foot, phase in ((15, frame), (22, opposite)):
            level = 38 + PRESS[phase]
            spread = 1 if PRESS[phase] == 4 else 0
            draw.rectangle((foot - 2, 33, foot + 2, level - 1), MILK)
            draw.line((foot + 2, 34, foot + 2, level - 1), SHADE)
            draw.rounded_rectangle((foot - 3 - spread, level - 2, foot + 2 + spread, level), 1, MILK)
            for toe in (foot - 2, foot):
                draw.point((toe, level), SHADE)
        return head_left, head_top
    if state == 'groom':
        draw.rectangle((19, 35, 24, 42), (0, 0, 0, 0))
        draw.ellipse((19, 34, 27, 41), coat.shadow)
    draw.line((19, 34, 19, 42), WHISKER)
    draw.line((25, 36, 25, 41), WHISKER)
    for foot in ((15,) if state == 'groom' else (15, 22)):
        draw.ellipse((foot - 3, 39, foot + 2, 42), MILK)
        draw.line((foot - 1, 41, foot - 1, 42), SHADE)
        draw.point((foot + 1, 41), SHADE)
    return head_left, head_top


def leg(draw, coat, joint, paw, rear, far):
    root, start = joint
    foot, ground = paw
    knee = ((root + foot) // 2 + (-2 if rear else 1), (start + ground) // 2)
    draw.line([joint, knee, paw], coat.stripe if far else coat.shadow, 3 if far else 4, joint='curve')
    if not far:
        draw.line([joint, knee, paw], coat.fur, 2, joint='curve')
    draw.ellipse((foot - 3, ground - 1, foot + 1, ground + 1), SHADE if far else MILK)
    draw.point((foot - 1, ground + 1), WHISKER if far else SHADE)


def moving_body(canvas, draw, coat, state, frame, sway, lift):
    front, back = 22 - lift, 22 - lift
    head_left = 4
    if state == 'walk':
        front += [1, 0, -1, 0][frame % 4]
        back += [0, -1, 0, 1][frame % 4]
        cycle = [(-5, 0), (-3, 0), (0, 0), (3, 0), (5, 0), (3, 3), (0, 5), (-4, 3)]
        feet = [(hip + cycle[phase % 8][0], 41 - cycle[phase % 8][1])
                for hip, phase in ((16, frame), (30, frame + 3), (16, frame + 4), (30, frame + 7))]
    elif state == 'run':
        front += [0, 0, 4, 3, 0, -1][frame]
        back += [1, 0, -1, -3, -2, 1][frame]
        lead = [(11, 35), (8, 35), (12, 41), (19, 38), (22, 34), (16, 31)][frame]
        trail = [(36, 41), (38, 34), (32, 35), (25, 37), (23, 41), (30, 41)][frame]
        feet = [lead, trail, (lead[0] + 4, lead[1] - 2), (trail[0] - 3, trail[1] - 2)]
    elif state == 'stretch':
        reach = [0, 3, 6, 8, 6, 3][frame]
        front += reach
        back -= reach // 2
        head_left = 8 - reach // 2
        feet = [(15 - reach, 41), (32, 41), (19 - reach, 40), (28, 40)]
    elif state == 'pounce' and frame in (2, 3, 4, 5):
        front += [-4, -1, 3, 5][frame - 2]
        back += [3, 0, -3, -3][frame - 2]
        lead = [25, 21, 29, 41][frame - 2]
        trail = [41, 23, 26, 33][frame - 2]
        feet = [(6, lead), (39, trail), (10, lead - 2), (35, trail - 2)]
    else:
        if state == 'pounce':
            front, back = {0: (29, 26), 1: (31, 29), 6: (32, 27), 7: (30, 26)}[frame]
        else:
            front, back = 30 + sway // 2, 27 + sway
        feet = [(12, 41), (29, 41), (16, 40), (32, 40)]
    if state in ('stretch', 'walk'):
        path = [(30, back + 6), (35, back + 4), (39, back), (40, back - 4),
                (40, back - 8), (38 + sway, back - 11), (35 + sway, back - 11)]
    elif state in ('run', 'pounce'):
        lag = ((3, 6, -1, -5, -4, 0) if state == 'run' else (0, -3, 6, 8, 3, -3, -8, -4))[frame]
        path = [(30, back + 6), (33, back + 4), (35, back + 2), (37, back + 1),
                (39, back + lag // 3), (41, back + 2 * lag // 3), (43, back + lag)]
    else:
        path = [(30, back + 6), (33, back + 4), (35, back + 1), (37, back - 1),
                (39, back - 2), (41, back - 2 + sway), (43, back + sway)]
    tail(canvas, coat, path)
    for far in (True, False):
        index = 2 if far else 0
        leg(draw, coat, (16, front + 6), feet[index], False, far)
        leg(draw, coat, (30, back + 6), feet[index + 1], True, far)
        if far:
            draw.polygon([(12, front + 6), (16, front), (29, back), (34, back + 3),
                          (35, back + 8), (31, back + 12), (23, (front + back) // 2 + 10),
                          (16, front + 12)], coat.shadow)
            draw.line([(16, front + 10), (24, (front + back) // 2 + 9), (29, back + 9)], MILK, 3)
            draw.polygon([(14, front + 6), (17, front), (30, back), (34, back + 5),
                          (32, back + 9), (23, (front + back) // 2 + 7)], coat.fur)
            draw.line((17, front, 30, back), coat.highlight, 2)
            for column in (21, 25, 29):
                level = round(front + (back - front) * (column - 17) / 13)
                draw.polygon([(column - 1, level), (column + 1, level), (column - 2, level + 5)], coat.stripe)
    draw.line((29, back + 6, 33, back + 5), coat.stripe)
    return head_left, front - 7


def cat_frame(coat, state, frame):
    canvas = layer()
    bob = [0, 0, 1, 1, 1, 0, 0, 0][frame]
    sway = [0, 1, 2, 1, 0, -1, -2, -1][frame]
    lift = 0
    if state == 'pounce':
        lift = [0, 0, 6, 11, 9, 4, 0, 0][frame]
    elif state == 'run':
        lift = [1, 4, 1, 0, 2, 2][frame]
    ImageDraw.Draw(canvas).ellipse((7 + lift // 2, 40, 41 - lift // 2, 45), (50, 34, 46, 48))
    body = layer()
    draw = ImageDraw.Draw(body)
    if state in ('idle', 'alert', 'groom', 'yawn', 'knead', 'tail-flick'):
        position = seated_body(canvas, draw, coat, state, frame, bob, sway)
    elif state == 'sleep':
        position = (6, 23)
        draw.ellipse((10, 22 - bob, 42, 42), coat.fur)
        draw.ellipse((15, 29, 36, 42), MILK)
        for column in (28, 33, 38):
            draw.line((column, 25 - bob, column - 2, 29 - bob), coat.stripe, 2)
    else:
        position = moving_body(canvas, draw, coat, state, frame, sway, lift)
    outline(canvas, body)
    placed = layer()
    profile = state in ('walk', 'run', 'crouch', 'stretch', 'pounce')
    placed.alpha_composite(head(coat, state, frame, profile), position)
    outline(canvas, placed)
    if state == 'sleep':
        tail(canvas, coat, [(39, 34), (38, 37), (35, 39), (32, 40), (29, 40), (26, 40), (23 + sway, 40)])
    elif state == 'groom':
        paw = layer()
        draw = ImageDraw.Draw(paw)
        tip = [39, 32, 29, 24, 22, 31, 26, 39][frame]
        center = [22, 21, 21, 25, 27, 22, 26, 22][frame]
        draw.line([(24, 37), (25, (tip + 37) // 2), (center, tip)], SHADE, 5, joint='curve')
        draw.line([(23, 37), (24, (tip + 37) // 2), (center, tip)], MILK, 4, joint='curve')
        draw.ellipse((center - 3, tip - 2, center + 2, tip + 3), MILK)
        draw.line((center - 1, tip - 1, center - 1, tip), SHADE)
        draw.point((center + 1, tip), SHADE)
        outline(canvas, paw)
    return canvas.resize((CELL, CELL), Image.Resampling.NEAREST)


def windowsill():
    scene = Image.new('RGB', (240, 96), '#95b7dc')
    draw = ImageDraw.Draw(scene)
    for level, color in ((14, '#a1c5e2'), (29, '#bcd8e6'), (42, '#f6d5ba'), (56, '#ffdfae')):
        draw.rectangle((0, level, 239, 75), color)
    draw.ellipse((145, 10, 171, 36), '#fff4c6')
    for left, top in ((19, 24), (78, 38), (162, 31), (210, 18)):
        for offset, rise, length in ((0, 0, 48), (8, 3, 31), (14, 6, 12)):
            draw.rectangle((left + offset, top - rise, left + offset + length, top + 1), '#fff3da')
    for left, top, width in ((0, 45, 28), (28, 57, 20), (48, 50, 16), (64, 61, 32),
                             (96, 53, 18), (114, 43, 15), (129, 59, 34), (163, 51, 24),
                             (187, 58, 18), (205, 46, 36)):
        draw.rectangle((left, top, left + width, 75), '#918da9')
        draw.rectangle((left, top, left + 3, 75), '#827f9d')
        for column in range(left + 6, left + width - 1, 5):
            for level in range(top + 3, 72, 6):
                draw.rectangle((column, level, column + 1, level + 2), '#f8c29c' if column % 3 else '#b8acc0')
    for column in range(-5, 260, 9):
        top = 63 + (column * 7) % 8
        draw.ellipse((column - 8, top, column + 9, 85), '#638787')
        draw.ellipse((column - 6, top + 4, column + 10, 87), '#496c73')
    for column in (0, 74, 179, 233):
        draw.rectangle((column, 0, column + 6, 75), '#745365')
        draw.rectangle((column + 2, 0, column + 5, 75), '#bc7f70')
        draw.line((column + 5, 0, column + 5, 75), '#ffc78e')
    for level, color in ((74, '#533e54'), (76, '#ffdb99'), (78, '#e5a171'),
                         (86, '#ffcc8d'), (88, '#9b5853'), (90, '#744858'), (94, '#493448')):
        draw.rectangle((0, level, 239, 95), color)
    for left in (6, 37, 86, 141, 171, 219):
        draw.line((left, 82, left + 16, 82), '#cb8464')
    for center, base in ((17, 80), (224, 81)):
        for lean, height in ((-11, 23), (9, 28), (1, 34), (-6, 30), (11, 20)):
            peak = (center + lean, base - height)
            draw.polygon([(center, base - 9), (peak[0] - 4, peak[1] + 6), peak,
                          (peak[0] + 3, peak[1] + 6)], '#335761')
            draw.line((center, base - 10, *peak), '#7aaf80', 2)
        draw.polygon([(center - 9, base - 13), (center + 9, base - 13),
                      (center + 6, base), (center - 6, base)], '#a4514e', INK)
        draw.rectangle((center - 10, base - 15, center + 10, base - 11), '#e28860', INK)
        draw.rectangle((center - 5, base - 10, center, base - 2), '#ce7255')
    return scene


def scene_preview(atlas, states, output):
    scene = windowsill()
    start = 156
    position = start
    frames, delays = [], []
    for state, cycles in WINDOW_SEQUENCE:
        spec = states[state]
        top = spec['row'] * CELL
        for _ in range(abs(cycles)):
            for column, delay in enumerate(spec['durations']):
                left = column * CELL
                sprite = atlas.crop((left, top, left + CELL, top + CELL)).resize((BASE, BASE), Image.Resampling.NEAREST)
                step = spec['advance'][column]
                if cycles < 0:
                    sprite = sprite.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
                    step = -step
                if not 0 <= position <= scene.width - BASE:
                    raise ValueError(f'{state} outside window: {position}')
                image = scene.copy()
                image.paste(sprite, (position, 38), sprite)
                frames.append(image.resize((720, 288), Image.Resampling.NEAREST))
                delays.append(delay)
                position -= step
    if position != start:
        raise ValueError(f'Window loop drifts by {position - start} pixels')
    frames[0].save(output, save_all=True, append_images=frames[1:], duration=delays, loop=0)


def build(output, name):
    output.mkdir(parents=True, exist_ok=True)
    stem = 'cat-behavior' if name == 'honey' else f'cat-behavior-{name}'
    cols = max(map(len, TIMINGS.values()))
    atlas = Image.new('RGBA', (CELL * cols, CELL * len(TIMINGS)))
    preview = Image.new('RGB', (648, 216 * ((len(TIMINGS) + 2) // 3)), '#faf4e6')
    states = {}
    reel = []
    for row, (state, times) in enumerate(TIMINGS.items()):
        action = 'sit' if state == 'idle' else state
        advance = ADVANCE.get(state, (0,) * len(times))
        if len(advance) != len(times):
            raise ValueError(f'{state}: one displacement required per frame')
        states[state] = {'row': row, 'durations': times, 'action': action, 'advance': advance}
        for col in range(len(times)):
            frame = cat_frame(COATS[name], state, col)
            atlas.alpha_composite(frame, (col * CELL, row * CELL))
            tile = Image.new('RGB', (216, 216), '#dce9e3' if row % 2 else '#faf1df')
            large = frame.resize((192, 192), Image.Resampling.NEAREST)
            tile.paste(large, (12, -4), large)
            ImageDraw.Draw(tile).text((108, 195), action.upper(), fill=INK, anchor='mm')
            if col == KEYFRAMES[state]:
                preview.paste(tile, (row % 3 * 216, row // 3 * 216))
            reel.append(tile)
    atlas.save(output / f'{stem}.atlas.png')
    atlas.save(output / f'{stem}.atlas.webp', lossless=True, method=6, quality=100)
    metadata = {
        'role': 'behavior-candidate', 'coat': name, 'cell': [CELL, CELL], 'atlas': list(atlas.size),
        'states': states, 'actions': [spec['action'] for spec in states.values()],
        'motion': {'unitsPerCell': BASE, 'facing': 'left', 'ground': 44},
        'source': 'tools/draw-cat-behavior.py', 'license': 'MIT',
    }
    (output / f'{stem}.atlas.json').write_text(json.dumps(metadata, indent=2) + '\n', encoding='utf-8')
    preview.save(output / f'{stem}.preview.png')
    durations = [ms for times in TIMINGS.values() for ms in times]
    if any(ms <= 0 or ms % 10 for ms in durations):
        raise ValueError('GIF frame durations must be positive multiples of 10 ms')
    reel[0].save(output / f'{stem}.preview.gif', save_all=True, append_images=reel[1:],
                 duration=durations, loop=0)
    scene_preview(atlas, states, output / f'{stem}.window.gif')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--coat', choices=COATS, default='honey')
    parser.add_argument('--output', type=Path, default=ART)
    args = parser.parse_args()
    build(args.output, args.coat)
