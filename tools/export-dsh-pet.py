"""Export the original cat atlas as a hidden dsh-pet candidate pack."""
from __future__ import annotations

import argparse
import json
import runpy
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_ATLAS = ROOT / 'pixel' / 'art' / 'cat-behavior.atlas.png'
DEFAULT_META = ROOT / 'pixel' / 'art' / 'cat-behavior.atlas.json'
DEFAULT_OUTPUT = ROOT / 'pixel' / 'art' / 'cat-behavior-dsh'
WINTER_META = ROOT / 'pixel' / 'art' / 'cat-sheet.atlas.json'
WINTER_OUTPUT = ROOT / 'pixel' / 'art' / 'cat-winter-dsh'
FPS = 25
PET_REF_WIDTH = 462
EXPORTS = {
    'idle': '待机',
    'walk': '走路',
    'run': '奔跑',
    'crouch': '蹲伏',
    'stretch': '伸懒腰',
    'groom': '洗脸',
    'sleep': '睡觉',
    'pounce': '扑跃',
    'alert': '警觉',
    'yawn': '打哈欠',
    'knead': '踩奶',
    'tail-flick': '甩尾',
}


def verify_video(video: Path, size: int, duration_ms: int, frame_count: int) -> None:
    probe = json.loads(subprocess.check_output([
        'ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
        'stream=codec_name,width,height:stream_tags=alpha_mode:format=duration', '-of', 'json', str(video),
    ]))
    stream = probe['streams'][0]
    if (stream['codec_name'] != 'vp9' or (stream['width'], stream['height']) != (size, size)
            or stream.get('tags', {}).get('alpha_mode') != '1'):
        raise ValueError(f'{video.name}: 预期 {size}×{size} VP9 alpha')
    actual_ms = round(float(probe['format']['duration']) * 1000)
    if abs(actual_ms - duration_ms) > 500 / FPS:
        raise ValueError(f'{video.name}: {actual_ms} ms 偏离原稿 {duration_ms} ms 超过半帧')
    alpha = subprocess.check_output([
        'ffmpeg', '-v', 'error', '-c:v', 'libvpx-vp9', '-i', str(video), '-vf', 'alphaextract',
        '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1',
    ])
    pixels = size * size
    if len(alpha) != pixels * frame_count:
        raise ValueError(f'{video.name}: 解码帧数与预期 {frame_count} 不符')
    for index in range(frame_count):
        plane = alpha[index * pixels:(index + 1) * pixels]
        if max(plane[0], plane[size - 1], plane[-size], plane[-1]) > 8 or max(plane) < 247:
            raise ValueError(f'{video.name}: 第 {index + 1} 帧缺少透明背景或不透明主体')
    print(f'{video.name}: {frame_count} frames, {duration_ms} -> {actual_ms} ms, alpha OK')


def run_ffmpeg(atlas: Image.Image, cell: tuple[int, int], spec: dict, video: Path, size: int, crf: int) -> None:
    width, height = cell
    top = spec['row'] * height
    elapsed_ms = 0
    frame_count = 0
    raw = bytearray()
    for column, duration in enumerate(spec['durations']):
        elapsed_ms += duration
        end = (elapsed_ms * FPS + 500) // 1000
        if end <= frame_count:
            raise ValueError(f'{video.name}: 第 {column + 1} 帧太短，无法在 {FPS} fps 下保留')
        frame = atlas.crop((column * width, top, (column + 1) * width, top + height))
        raw.extend(frame.tobytes() * (end - frame_count))
        frame_count = end
    with tempfile.TemporaryDirectory(dir=video.parent) as temp:
        output = Path(temp) / video.name
        command = [
            'ffmpeg', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{width}x{height}',
            '-framerate', str(FPS), '-i', 'pipe:0',
            '-vf', f'scale={size}:{size}:flags=neighbor,format=rgba', '-an',
            '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', str(crf),
            '-row-mt', '1', '-auto-alt-ref', '0', str(output),
        ]
        subprocess.run(command, input=raw, check=True)
        verify_video(output, size, elapsed_ms, frame_count)
        output.replace(video)


def movement_actions(metadata: dict) -> list[dict]:
    moves = []
    for state, name in EXPORTS.items():
        spec = metadata['states'][state]
        moving = [index for index, step in enumerate(spec['advance']) if step]
        if not moving:
            continue
        distance = int(sum(spec['advance']) * PET_REF_WIDTH / metadata['motion']['unitsPerCell'] + 0.5)
        moves.append({'name': name, 'params': {
            'minDist': distance, 'maxDist': distance,
            'leadSec': sum(spec['durations'][:moving[0]]) / 1000,
            'tailSec': sum(spec['durations'][moving[-1] + 1:]) / 1000,
        }})
    return moves


def export(atlas_path: Path, metadata_path: Path, output: Path, size: int, crf: int) -> None:
    metadata = json.loads(metadata_path.read_text(encoding='utf-8'))
    atlas = Image.open(atlas_path).convert('RGBA')
    output.mkdir(parents=True, exist_ok=True)
    animation_dir = output / 'cat-behavior-animation'
    animation_dir.mkdir(exist_ok=True)
    manifest = {'source': metadata['source'], 'license': metadata['license'], 'assetRoot': 'cat-behavior',
                'cell': metadata['cell'], 'video': {'size': size, 'fps': FPS, 'codec': 'vp9-alpha', 'crf': crf},
                'actions': {}}
    for state, action_name in EXPORTS.items():
        spec = metadata['states'][state]
        video = animation_dir / f'{action_name}.webm'
        run_ffmpeg(atlas, tuple(metadata['cell']), spec, video, size, crf)
        manifest['actions'][state] = {'name': action_name, 'file': video.name,
                                      'frames': len(spec['durations']), 'durations': spec['durations']}
    moves = movement_actions(metadata)
    moving_names = {move['name'] for move in moves}
    config = {
        'pets': [{
            'id': 'cat-behavior', 'name': '蜜糖', 'size': 320, 'balanceEnabled': False,
            'whisperEnabled': False, 'workStatusEnabled': False, 'fixedEnabled': False,
            'display': 'none', 'position': {'corner': 'bottom-right', 'marginX': 40, 'marginY': 40},
        }],
        'notificationsEnabled': True,
        'animations': {
            'idle': ['待机', '打哈欠', '甩尾', '洗脸', '踩奶', '睡觉'],
            'turn': [], 'drag': [], 'clicks': ['洗脸', '警觉'],
            'moves': {'default': {**moves[0]['params'], 'margin': 20}, 'actions': moves},
            'categories': [{'id': '原创行为', 'weight': 20,
                            'actions': [name for name in EXPORTS.values() if name not in moving_names]}],
            'events': {'balance': ['待机'], 'workStatus': ['待机', '警觉', '洗脸', '伸懒腰', '踩奶']},
        },
        'animationWeights': {'idle': 60, 'turn': 0, 'move': 10},
    }
    (output / 'cat-behavior-config.json').write_text(json.dumps(config, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (output / 'cat-behavior-manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def export_winter(metadata_path: Path, output: Path, size: int, crf: int, persona: str = 'cat') -> None:
    """Export a hidden winter/Cindy-parity DSH candidate pack without changing active packs."""
    metadata = json.loads(metadata_path.read_text(encoding='utf-8'))
    # 直接按视频尺寸渲染同一套分层 SVG，避免放大 96px 的 Web 图集。
    draw = runpy.run_path(str(ROOT / 'tools/draw-pets.py'))['draw']
    source = (ROOT / metadata['source']).read_bytes()
    output.mkdir(parents=True, exist_ok=True)
    slug = 'cat-winter' if persona == 'cat' else 'whale-winter'
    animation_dir = output / f'{slug}-animation'
    animation_dir.mkdir(exist_ok=True)
    state_names = {'idle': '待机', 'busy': '忙碌', 'alert': '警觉', 'sleep': '睡觉',
                   'happy': '开心', 'unknown': '待确认'}
    if persona == 'cat':
        pose_names = {'lick': '舔爪', 'wash': '洗脸', 'chase': '追逐', 'belly': '翻肚'}
        reaction_names = {'swat': '扑爪', 'held': '悬空', 'yawn': '哈欠', 'stretch': '伸展'}
        for filename in ('LICENSE', 'NOTICE'):
            shutil.copyfile(ROOT / 'third_party/cindy' / filename, output / filename)
        pet_name = '圣诞栗子'
        category_name = '栗子行为'
        click_actions = ['扑爪', '开心']
    else:
        pose_names = {'rice': '干饭', 'bubbles': '泡泡', 'chin': '思考', 'wave': '挥手'}
        reaction_names = {'pout': '傲娇', 'held': '悬空', 'yawn': '哈欠', 'stretch': '伸展'}
        pet_name = '冬装鲸尾少女'
        category_name = '鲸尾日常'
        click_actions = ['傲娇', '开心']
    manifest = {
        'source': metadata['source'], 'assetRoot': slug,
        'license': 'Apache-2.0' if persona == 'cat' else 'MIT',
        'cell': [size, size], 'video': {'size': size, 'fps': FPS, 'codec': 'vp9-alpha', 'crf': crf},
        'actions': {},
    }

    def emit(key: str, name: str, durations: list[int]) -> None:
        strip = Image.new('RGBA', (size * len(durations), size))
        for index in range(len(durations)):
            frame = draw(source, persona, key, index, size=size, dressed=True)
            strip.paste(frame, (index * size, 0))
        video = animation_dir / f'{name}.webm'
        run_ffmpeg(strip, (size, size), {'row': 0, 'durations': durations}, video, size, crf)
        manifest['actions'][key] = {'name': name, 'file': video.name,
                                    'frames': len(durations), 'durations': durations}

    for key, name in state_names.items():
        emit(key, name, metadata['states'][key]['durations'])
    poses = metadata['poses']
    for key, name in pose_names.items():
        emit(key, name, poses['timings'].get(key, poses['durations']))
    for key, name in reaction_names.items():
        emit(key, name, metadata['reactions']['timings'][key])

    config = {
        'pets': [{
            'id': slug, 'name': pet_name, 'size': 320, 'balanceEnabled': False,
            'whisperEnabled': False, 'workStatusEnabled': False, 'fixedEnabled': False,
            'display': 'none', 'position': {'corner': 'bottom-right', 'marginX': 40, 'marginY': 40},
        }],
        'notificationsEnabled': True,
        'animations': {
            'idle': ['待机'], 'turn': [], 'drag': ['悬空'], 'clicks': click_actions,
            'moves': {'default': {}, 'actions': []},
            'categories': [{'id': category_name, 'weight': 20, 'actions': list(pose_names.values())}],
            'sleep': [{'start': ['哈欠'], 'loop': ['睡觉'], 'end': ['伸展']}],
            'events': {'balance': ['待机'], 'workStatus': ['待机', '忙碌', '待机', '警觉', '开心', '警觉']},
        },
        'animationWeights': {'idle': 60, 'turn': 0, 'move': 0},
    }
    (output / f'{slug}-config.json').write_text(json.dumps(config, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (output / f'{slug}-manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--atlas', type=Path)
    parser.add_argument('--metadata', type=Path)
    parser.add_argument('--output', type=Path)
    parser.add_argument('--size', type=int, default=512)
    parser.add_argument('--crf', type=int, default=32)
    parser.add_argument('--winter', action='store_true', help='导出默认隐藏的冬装/圣诞候选包')
    parser.add_argument('--persona', choices=('cat', 'whale-maid'), default='cat')
    args = parser.parse_args()
    for tool in ('ffmpeg', 'ffprobe'):
        if shutil.which(tool) is None:
            raise SystemExit(f'{tool} 不在 PATH 中')
    if args.winter:
        if args.atlas:
            parser.error('--winter 直接使用分层 SVG，请用 --metadata 指定来源')
        if shutil.which('rsvg-convert') is None:
            raise SystemExit('rsvg-convert 不在 PATH 中')
        default_meta = WINTER_META if args.persona == 'cat' else ROOT / 'pixel/art/whale-maid-sheet.atlas.json'
        default_out = WINTER_OUTPUT if args.persona == 'cat' else ROOT / 'pixel/art/whale-winter-dsh'
        export_winter(args.metadata or default_meta, args.output or default_out, args.size, args.crf, args.persona)
    else:
        export(args.atlas or DEFAULT_ATLAS, args.metadata or DEFAULT_META,
               args.output or DEFAULT_OUTPUT, args.size, args.crf)
