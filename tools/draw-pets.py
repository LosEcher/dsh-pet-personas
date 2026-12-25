"""从角色分层原画合成透明动画图集。需要 Pillow 和 rsvg-convert。"""
import json
import subprocess
import sys
from io import BytesIO
from pathlib import Path
from xml.etree import ElementTree as ET

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / 'pixel/art'
CELL = 96
ET.register_namespace('', 'http://www.w3.org/2000/svg')


def add(parent, shapes):
    parent.append(ET.fromstring(f'<g>{shapes}</g>'))


def insert_before(parent, target, shapes):
    node = ET.fromstring(f'<g>{shapes}</g>')
    children = list(parent)
    if target in children:
        parent.insert(children.index(target), node)
    else:
        parent.append(node)


def detach(root, node):
    """Remove node from its actual parent and return it (SVG nesting varies by source)."""
    for parent in list(root.iter()):
        for child in list(parent):
            if child is node:
                parent.remove(child)
                return node
    return node


# 独立动作表，空闲时只播放一轮。复用原画的手、爪、发梢和尾鳍。
ACTIONS = {
    'whale-maid': ['rice', 'bubbles', 'chin', 'wave'],
    'cat': ['lick', 'wash', 'chase', 'belly'],
}


# 通用帧时长之外，按动作安排发力、停顿和收回。
POSE_TIMINGS = {
    'whale-maid': {
        'rice': [240, 260, 480, 280, 260],
        'bubbles': [240, 300, 360, 420, 520],
        'chin': [300, 380, 1180, 400, 320],
        'wave': [220, 200, 260, 200, 240],
    },
    'cat': {'lick': [230, 200, 330, 200, 280], 'chase': [300, 200, 180, 240, 360]},
}


# 交互动作按事件播放，独立于随机空闲动作的冷却和抽选。
REACTIONS = {
    'cat': {
        'swat': [130, 95, 155, 170],
        'held': [280, 165, 155, 180],
        'yawn': [210, 330, 440, 240],
        'stretch': [190, 290, 380, 240],
    },
    'whale-maid': {
        'pout': [140, 110, 180, 170],
        'held': [260, 170, 160, 180],
        'yawn': [210, 330, 440, 240],
        'stretch': [190, 290, 380, 240],
    },
}


def whale_pose(layers, action, index):
    # 坐姿各部件共享 whale-pose 的坐标。旋转轴分别落在领口、尾根和两肩。
    pose = layers['whale-pose']
    head, tail = layers['av-head'], layers['av-tail']
    arms = layers['av-arms']
    left, right = layers['hand-left'], layers['hand-right']

    def tilt(angle, y=0):
        head.set('transform', f'translate(0 {y}) rotate({angle} 452 610)')

    def sweep(angle):
        tail.set('transform', f'rotate({angle} 722 780)')

    def lift(left_angle, right_angle):
        left.set('transform', f'rotate({left_angle} 390 650)')
        right.set('transform', f'rotate({-right_angle} 556 650)')

    def expression(paths):
        head.remove(layers['av-expr-happy'])
        insert_before(head, layers['av-hair-front'], paths)

    def prop(paths):
        insert_before(pose, arms, paths)

    if action == 'idle':
        angle = [0, -3, -6, -9, -7, -4, 1, 3][index]
        sweep(angle)
        layers['av-ahoge'].set('transform', f'rotate({angle * .55} 391 202)')
        tilt(0, [0, -3, -5, -5, -5, -3, 0, 2][index])
        if index == 3:
            eyes = layers['av-eyes']
            eyes.clear()
            add(eyes, '<use href="#closed-eyes"/>')
        elif index in (2, 4):
            layers['av-eyes'].set('transform', 'translate(0 253) scale(1 .52)')
    elif action == 'busy':
        tilt([-1, 0, 1, 0][index], 8 * (index % 2))
        sweep([-2, -6, -4, 0][index])
        prop('''<path fill="#223260" d="M221 728H671L723 805V849H174V805Z"/>
          <path fill="#94c4f7" d="M221 728H671L723 805H174Z"/>
          <path stroke="#3c5794" stroke-width="19" d="M231 772h28m33 0h28m33 0h28m33 0h70m33 0h28m33 0h28m33 0h28"/>
          <path stroke="#66f4ff" stroke-width="12" d="M585 827h63"/>''')
        left.set('transform', f'translate(390 650) scale(.76 {[1.24, 1, .7, 1][index]}) translate(-390 -650)')
        right.set('transform', f'translate(556 650) scale(1 {[.58, .75, .93, .75][index]}) translate(-556 -650)')
    elif action == 'alert':
        tilt(-2 * index)
        sweep(-9 * index)
        lift(45 + 14 * index, 72 + 12 * index)
        for x in ([883] if index == 0 else [843, 954]):
            add(pose, f'<path stroke="#ec4657" stroke-width="46" d="M{x} 80v118m0 80v2"/>')
    elif action == 'unknown':
        tilt(5)
        layers['av-ahoge'].set('transform', 'rotate(-13 391 202)')
        add(pose, '''<path fill="#e4f7ff" d="M823 50C926 8 1000 120 931 195L919 233H868V188C960 113 888 63 849 133L798 111Z"/>
          <circle cx="894" cy="296" r="29" fill="#e4f7ff"/>''')
    elif action == 'sleep':
        breath = [0, 6, 12, 6][index]
        expression('<use href="#closed-eyes"/><path stroke="#ca707c" stroke-width="7" d="M456 575q11 14 24-3"/>')
        tilt(-6, 43 + breath)
        sweep([-2, -5, -7, -5][index])
        prop(f'''<g transform="translate(0 {breath})">
          <path fill="#69b5ff" d="M595 722Q644 704 660 647L706 693L759 677Q749 755 661 760C617 858 249 862 255 731C261 617 531 582 595 722Z"/>
          <path fill="#fffaf1" stroke="none" d="M277 765Q407 835 605 773Q459 881 277 765Z"/>
          <path fill="#4080cf" d="M472 714Q526 698 548 750Q482 764 472 714Z"/>
          <path d="M423 701q23 23 46-3"/>
        </g>''')
        left.set('transform', f'translate(0 {breath}) rotate(8 390 650)')
        right.set('transform', f'translate(0 {breath}) rotate(-13 556 650)')
        add(pose, f'''<g transform="translate({800 + index * 24} {114 - index * 38})" stroke-width="23">
          <path d="M0 0H92L0 108H92" stroke="#fff" stroke-width="48"/>
          <path d="M0 0H92L0 108H92" stroke="#355eaa"/>
        </g>''')
    elif action == 'happy':
        expression('''<path stroke="#201736" stroke-width="16" d="M308 533Q347 463 399 516M509 502Q552 433 605 483"/>
          <path fill="#df687e" stroke="#9e3f61" stroke-width="6" d="M434 561L494 554Q473 632 434 561Z"/>''')
        tilt([0, -2, -3, -2, 0][index], [0, -8, -18, -8, 0][index])
        lift([12, 49, 76, 50, 19][index], [15, 60, 96, 60, 15][index])
        sweep([0, -6, -11, -6, 0][index])
        add(pose, f'''<path fill="#ff6c94" transform="translate(813 {198 - index * 42})"
          d="M81 36C15-60-62 50 81 145C221 50 159-60 81 36Z"/>''')
    elif action in ACTIONS['whale-maid']:
        amount = [.25, .72, 1, .72, .25][index]
        sweep([-2, -7, -10, -6, -1][index])
        if action == 'rice':
            tilt([-2, 1, 3, 1, 0][index], 12 * amount)
            rise = 32 * amount
            prop(f'''<g transform="translate(0 {-rise})">
              <path fill="#fff" d="M338 704Q338 647 381 658Q408 609 450 641Q502 614 522 661Q573 647 574 704Z"/>
              <path fill="#b7e6ff" d="M322 698H588Q570 820 456 813Q341 813 322 698Z"/>
              <path stroke="#3975c2" stroke-width="13" d="M352 740Q443 775 558 740"/>
              <path stroke="#fff" stroke-width="12" opacity=".9" d="M391 604q-22-21 0-42M458 {603 - index * 5}q22-23 0-52M515 611q-17-16 0-36"/>
            </g>''')
            left.set('transform', f'translate({-12 * amount} {-rise})')
            right.set('transform', f'translate(570 650) scale(1 .77) translate(-540 -650) translate(0 {-rise})')
        elif action == 'bubbles':
            tilt(-5 * amount)
            for step in range(0, index + 1, 2):
                age = index - step
                x, y, radius = 683 + age * 65, 562 - age * 97, 36 + age * 6
                add(pose, f'''<g transform="translate({x} {y})" stroke-width="9">
                  <circle r="{radius}" fill="#95edff" fill-opacity=".82" stroke="#2e72c3"/>
                  <path d="M-22-11q6-13 18-14" stroke="white"/>
                </g>''')
        elif action == 'chin':
            tilt(6 * amount, 11 * amount)
            layers['av-ahoge'].set('transform', f'rotate({10 * amount} 391 202)')
            right.set('transform', f'translate(556 650) rotate({97 * amount}) scale({1 - .31 * amount}) translate(-556 -650)')
        elif action == 'wave':
            tilt([-1, 1, -2, 1, 0][index])
            lift([20, 54, 83, 51, 20][index], -7 * amount)
            add(pose, f'''<g transform="translate({93 + index * 12} {310 - index * 46})" fill="#63dff4">
              <ellipse rx="29" ry="23"/><path d="M25 0V-91l59-17V-30" fill="none" stroke-width="16"/>
              <ellipse cx="59" cy="-30" rx="29" ry="23"/>
            </g>''')
    elif action == 'pout':
        amount = [.15, .7, 1, .4][index]
        tilt(-4 * amount)
        lift(64 * amount, -23 * amount)
        sweep(-12 * amount)
        expression('''<use href="#open-eyes" transform="translate(0 139) scale(1 .73)"/>
          <path stroke="#1c2253" stroke-width="14" d="M305 478l87 22M510 478l79-46"/>
          <path stroke="#b24c6d" d="M440 580q12-17 26-4q14-19 24-5"/>''')
    elif action == 'held':
        kick = [0, 1, -.8, .3][index]
        tilt(-2 * kick, -19)
        sweep(7 * kick)
        lift(66 + 14 * kick, 65 - 14 * kick)
        layers['av-hair-back'].set('transform', f'rotate({3 * kick} 450 520)')
        expression('<use href="#open-eyes"/><ellipse cx="467" cy="579" rx="14" ry="18" stroke-width="6" fill="#c25c76" stroke="#8b3f5b"/>')
    elif action in ('yawn', 'stretch'):
        amount = [.25, .8, 1, .4][index]
        if action == 'yawn':
            tilt(-4 * amount, 12 * amount)
            lift(113 * amount, 0)
            left.set('transform', f'translate({73 * amount} {33 * amount}) ' + left.get('transform'))
            expression(f'<use href="#closed-eyes"/><ellipse cx="467" cy="578" rx="22" ry="{24 * amount}" fill="#d86986" stroke="#8b3f5b" stroke-width="6"/>')
        else:
            tilt(2 * amount, -14 * amount)
            sweep(-12 * amount)
            lift(74 * amount, 130 * amount)
            expression('<use href="#closed-eyes"/><path stroke="#b24c6d" stroke-width="8" d="M445 576q22 28 44-6"/>')


# Cindy WinterCatArt / winter.css (Apache-2.0, third_party/cindy).
# 在原图坐标中变换部件，只由 cat-pose 将整只猫放入方格。
def cat_pose(root, layers, action, index):
    pose, head, tail = layers['cat-pose'], layers['av-head'], layers['av-tail']
    left, right = layers['paw-left'], layers['paw-right']

    def tilt(angle, x=0, y=0):
        head.set('transform', f'translate({x} {y}) rotate({angle} 39 65)')

    def sweep(angle):
        tail.set('transform', f'rotate({angle} 68 74)')

    def close_eyes(style='rest'):
        for part in layers['av-eyes'].iter():
            name = part.get('class')
            if name in ('winter-lid', 'winter-pupil'):
                part.set('display', 'none')
            elif name == 'winter-eye-' + style:
                part.attrib.pop('display')

    def reach(amount):
        tilt(4 * amount, 2 * amount, 2 * amount)
        sweep(-7 * amount)
        right.set('transform', f'translate({18 * amount} {-21 * amount}) rotate({32 * amount} 53 82)')
        if amount >= .6:
            layers['leg-right'].set('d', 'M54 65 Q63 65 69 58 Q75 59 73 66 Q67 77 51 75Z')
            right[0][1].attrib.pop('display')

    if action == 'idle':
        sweep([0, -3, -6, -7, -5, -2, 1, 4, 3, 1][index])
        if index == 5:
            close_eyes()
        if index in (7, 8):
            layers['ear-left'].set('transform', f'rotate({-12 if index == 7 else 3} 18 25)')
    elif action == 'busy':
        tilt(-2 * (index % 2), y=index % 2)
        left.set('transform', f'translate(-2 {[-4, 0, 1, 0][index]}) rotate(8 21 82)')
        right.set('transform', f'translate(2 {[1, 0, -4, 0][index]}) rotate(-8 53 82)')
        layers['ear-right'].set('transform', f'rotate({[0, 10, 0, -3][index]} 56 25)')
    elif action == 'alert':
        tilt(-3 * index)
        add(root, f'<path stroke="#d83a43" stroke-linecap="round" stroke-width="6" transform="translate(0 {-5 * index})" d="M97 16v12m0 10v1"/>')
    elif action == 'unknown':
        tilt(-4)
        add(root, '<path stroke="#686580" stroke-linecap="round" stroke-width="4" fill="none" d="M90 19C90 9 106 9 104 19Q103 22 97 26V28M97 36v.3"/>')
    elif action == 'sleep':
        close_eyes()
        pose.set('transform', 'translate(6 -7) scale(1.05)')
        head.set('transform', 'translate(37 78.5) rotate(-4) scale(1 .93) translate(-39 -65)')
        layers['winter-perch-tail'].set('d',
            'M67 63 C81 62 91 72 90 86 C89 99 84 111 73 115 C65 118 57 115 56 110 '
            'C55 105 59 102 63 104 C70 107 75 101 77 94 C81 84 78 75 69 75 C64 74 63 66 67 63Z')
        layers['av-paws'].set('display', 'none')
        layers['av-legs'].set('display', 'none')
        layers['winter-tucked-paws'].attrib.pop('display')
        breath = [1, 1.012, 1.034, 1.045, 1.034, 1.012][index]
        layers['winter-cat-flank'].set('transform', f'translate(0 83) scale(1 {breath}) translate(0 -83)')
    elif action == 'happy':
        close_eyes('smile')
        tilt([0, 3, -2.5, 0, 1, 0][index], y=[2, -1, .8, -1.2, -.4, 0][index])
        sweep([0, 4, 7, -4, -2, 0][index])
        left.set('transform', f'translate(1 {[1, -13, 0, -10, -8, 0][index]})')
        right.set('transform', f'translate(-1 {[0, -6, -13, 0, -10, 0][index]})')
    elif action == 'swat':
        reach([.05, .64, 1, .35][index])
    elif action == 'held':
        kick = [0, 1, -.8, .3][index]
        pose.set('transform', 'translate(18 1) scale(.89)')
        layers['winter-hind-legs'].attrib.pop('display')
        layers['winter-perch-tail'].set('d',
            'M40.2 84 C39.2 98 39.7 112 42.6 120 C45.4 127 55.6 128 60 121.6 '
            'C62.6 117.6 61.4 112.4 57.4 112.6 C54.6 112.8 54 115.4 53.4 116.6 '
            'C52.2 118.4 49.2 118.2 49.4 114.4 C49.7 106 50.4 95 50.8 84 C47.2 82.4 43.8 82.4 40.2 84Z')
        tail.set('transform', f'rotate({kick * 10} 45.5 84)')
        for side, direction in [('left', -1), ('right', 1)]:
            layers['hind-' + side].set('transform', f'translate(0 {direction * kick * 5})')
            layers['paw-' + side].set('transform', f'translate({direction * 2} {-direction * kick * 3})')
    elif action == 'yawn':
        tilt([0, -4, 2, 0][index], y=1)
        if index in (1, 2):
            close_eyes()
    elif action == 'stretch':
        sweep([0, 8, -3, 0][index])
        stretch = [1, .98, 1.02, 1][index]
        layers['av-body'].set('transform', f'translate(0 79) scale(1 {stretch}) translate(0 -79)')
    elif action in ('lick', 'wash'):
        amount = [.1, .7, 1, .75, .2][index]
        tilt(-6 * amount, y=3 * amount)
        sweep(5 * amount)
        lift = 18 if action == 'lick' else 38
        left.set('transform', f'translate({10 * amount} {-lift * amount})')
        if index in (1, 2, 3):
            close_eyes()
            left[0][1].attrib.pop('display')
    elif action == 'chase':
        reach([.05, .25, 1, .65, .1][index])
        add(root, f'<circle fill="#d83a43" cx="{[80, 90, 98, 105, 111][index]}" cy="{[56, 62, 68, 59, 64][index]}" r="4"/>')
    elif action == 'belly':
        turn = [0, 44, 100, 65, 0][index]
        pose.set('transform', f'translate(60 60) rotate({turn}) scale(.86) translate(-51 -55)')
        if turn:
            close_eyes('smile')
            for paw in (left, right):
                paw[0][1].attrib.pop('display')


def winter_layer(layers, action, persona):
    layer = ET.Element('svg', {'xmlns': 'http://www.w3.org/2000/svg', 'viewBox': '0 0 120 120'})
    if persona == 'cat':
        if action == 'sleep':
            pose = ET.SubElement(layer, 'g', transform=layers['cat-pose'].get('transform'))
            for part, snow in [('winter-cat-flank', 'winter-back-snow'), ('av-head', 'winter-head-snow')]:
                group = ET.SubElement(pose, 'g', transform=layers[part].get('transform'))
                patch = ET.SubElement(group, 'path', layers[snow].attrib)
                patch.attrib.pop('display')
        return layer

    layer.set('stroke-linejoin', 'round')
    pose = ET.SubElement(layer, 'g', transform=layers['whale-pose'].get('transform'))
    cap = ET.SubElement(pose, 'g', transform=layers['av-head'].get('transform', ''))
    # 鲸尾少女圣诞贝雷帽（微偏左斜戴在发箍上，让出前弯呆毛与两侧鲸鳍耳）
    layer.set('stroke', '#1B2D5A')
    layer.set('stroke-width', '1.65')
    add(cap, '''<g transform="translate(287 -30) scale(5.4) rotate(15 55 30)">
      <path fill="#D93649" d="M26 24Q31 6 49 6Q62 5 72 18L78 29L64 27Q43 23 26 24Z"/>
      <path fill="#FF7366" stroke="none" d="M35 17Q43 6 56 10Q46 11 42 17Z"/>
      <path fill="#FFF8EE" d="M22 24Q41 11 70 19Q78 21 74 29Q72 33 67 31Q48 25 28 35Q19 36 22 24Z"/>
      <circle cx="78" cy="27" r="7.5" fill="#FFFAF2"/>
      <path fill="#278769" stroke-width="1.8" d="M33 21Q20 22 21 11Q32 10 33 21Q32 10 42 9Q43 18 33 21Z"/>
      <circle cx="33" cy="21" r="3.6" fill="#FFCA44" stroke-width="1.8"/>
    </g>''')
    if action == 'sleep':
        add(layer, '<path fill="#F4FCFF" stroke="#85B8D9" stroke-width="1.4" d="M12 89Q12 85 15 86Q18 81 21 85Q26 84 26 88Q20 86 12 89Z"/>')
    return layer


def raster(root, size=CELL):
    png = subprocess.run(['rsvg-convert', '-w', str(size), '-h', str(size)], input=ET.tostring(root),
                         stdout=subprocess.PIPE, check=True).stdout
    return Image.open(BytesIO(png)).convert('RGBA')


def draw(source, persona, state, index, winter=None, slot=0, *, size=CELL, dressed=False):
    root = ET.fromstring(source)
    layers = {name: node for node in root.iter() for name in node.get('class', '').split()}
    head = layers['av-head']
    face = {'alert': 'worry', 'busy': 'focused', 'unknown': 'confused'}.get(state, 'happy')
    if persona == 'cat' and state in ('swat', 'held', 'chase'):
        face = 'worry'
    layers['av-expr-' + face].attrib.pop('display', None)
    for child in list(head):
        if 'av-expr' in child.get('class', '') and child != layers['av-expr-' + face]:
            head.remove(child)
    detach(root, layers['av-shadow'])
    detach(root, layers['av-mark'])

    if persona == 'cat':
        cat_pose(root, layers, state, index)
    else:
        whale_pose(layers, state, index)

    if winter is not None:
        winter.paste(raster(winter_layer(layers, state, persona)), (index * CELL, slot * CELL))
    frame = raster(root, size)
    if dressed:
        frame.alpha_composite(raster(winter_layer(layers, state, persona), size))
    if size == CELL:
        bounds = frame.getchannel('A').getbbox()
        if not bounds or min(bounds[:2]) == 0 or max(bounds[2:]) == size:
            raise ValueError(f'{persona} {state} 第 {index + 1} 帧为空或触边：{bounds}')
    return frame


def build(persona):
    asset = f'personas/{persona}.svg'
    source = (ROOT / asset).read_bytes()
    stem = f'{persona}-sheet'
    cadence = json.loads((ART / 'pet-cadence.json').read_text())
    states = {}
    for row, state in enumerate(['idle', 'busy', 'alert', 'sleep', 'happy', 'unknown']):
        spec = cadence[state]
        durations = spec.get('catDurations', spec['durations']) if persona == 'cat' else spec['durations']
        states[state] = {'row': row, 'durations': durations}
    cols = max(len(spec['durations']) for spec in states.values())
    atlas = Image.new('RGBA', (CELL * cols, CELL * len(states)))
    pose_start = len(states)
    persona_reactions = REACTIONS[persona]
    reaction_start = pose_start + len(ACTIONS[persona])
    winter = Image.new('RGBA', (CELL * cols, CELL * (reaction_start + len(persona_reactions))))
    for state, spec in states.items():
        for col in range(len(spec['durations'])):
            frame = draw(source, persona, state, col, winter, spec['row'])
            atlas.paste(frame, (col * CELL, spec['row'] * CELL))
    atlas = atlas.quantize(colors=256 if persona == 'cat' else 192, method=Image.Quantize.FASTOCTREE,
                           dither=Image.Dither.NONE).convert('RGBA')
    atlas.save(ART / f'{stem}.atlas.png')
    atlas.save(ART / f'{stem}.atlas.webp', lossless=True, method=6, quality=100)
    metadata = {'cell': [CELL, CELL], 'atlas': atlas.size, 'states': states, 'source': asset}
    poses = Image.new('RGBA', (CELL * 5, CELL * len(ACTIONS[persona])))
    for row, action in enumerate(ACTIONS[persona]):
        for col in range(5):
            poses.paste(draw(source, persona, action, col, winter, pose_start + row), (col * CELL, row * CELL))
    poses = poses.quantize(colors=160, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).convert('RGBA')
    poses.save(ART / f'{stem}.poses.webp', lossless=True, method=6, quality=100)
    metadata['poses'] = {'atlas': poses.size, 'actions': ACTIONS[persona], 'durations': [280, 330, 620, 360, 300],
                         'timings': POSE_TIMINGS[persona],
                         'delays': {'normal': [25000, 75000], 'active': [15000, 35000]}, 'cooldown': 180000}
    reactions = Image.new('RGBA', (CELL * max(map(len, persona_reactions.values())), CELL * len(persona_reactions)))
    for row, (action, durations) in enumerate(persona_reactions.items()):
        for col in range(len(durations)):
            frame = draw(source, persona, action, col, winter, reaction_start + row)
            reactions.paste(frame, (col * CELL, row * CELL))
    for name, sheet in [('reactions', reactions), ('winter', winter)]:
        sheet = sheet.quantize(colors=192, method=Image.Quantize.FASTOCTREE,
                               dither=Image.Dither.NONE).convert('RGBA')
        sheet.save(ART / f'{stem}.{name}.webp', lossless=True, method=6, quality=100)
    metadata['reactions'] = {'atlas': reactions.size, 'actions': list(persona_reactions), 'timings': persona_reactions}
    metadata['winter'] = {'atlas': winter.size, 'poses': pose_start, 'reactions': reaction_start}
    if '--preview' in sys.argv:
        sample = Image.new('RGBA', (CELL * 4, CELL * 6), '#e6efff')
        for i, (sheet, row, col, offset) in enumerate([
            *((atlas, row, 0, 0) for row in range(len(states))),
            (poses, 0, 2, pose_start), (poses, 2, 2, pose_start),
            *((reactions, row, col, reaction_start) for row in range(len(persona_reactions)) for col in range(4)),
        ]):
            for image, y in [(sheet, row), (winter, row + offset)]:
                tile = image.crop((col * CELL, y * CELL, (col + 1) * CELL, (y + 1) * CELL))
                sample.alpha_composite(tile, (i % 4 * CELL, i // 4 * CELL))
        sample.save(ART / f'{stem}.winter.preview.png')
    (ART / f'{stem}.atlas.json').write_text(json.dumps(metadata, indent=1) + '\n')
    if '--preview' in sys.argv:
        count = sum(len(spec['durations']) for spec in states.values())
        preview = Image.new('RGBA', (CELL * 5, CELL * ((count + 4) // 5)), '#e6efff')
        preview_index = 0
        for spec in states.values():
            for col in range(len(spec['durations'])):
                left, top = col * CELL, spec['row'] * CELL
                frame = atlas.crop((left, top, left + CELL, top + CELL))
                preview.alpha_composite(frame, (preview_index % 5 * CELL, preview_index // 5 * CELL))
                preview_index += 1
        preview.save(ART / f'{stem}.preview.png')


if __name__ == '__main__':
    for entry in json.loads((ROOT / 'personas/index.json').read_text())['personas']:
        build(entry['id'])
