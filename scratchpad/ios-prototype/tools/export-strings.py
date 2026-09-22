# 原型用：从桌面三语文案表抽取手机用到的 key，生成 Resources/strings.json（正式工程 M2 改为 Node 脚本）
# author: wangjie
import json, re, pathlib
ROOT = pathlib.Path(__file__).resolve().parents[3]
LOC = ROOT / 'desktop/src/renderer/src/i18n/locales'
PREFIXES = ('prices.', 'mods.', 'craftGroup.', 'items.', 'time.', 'view.', 'settings.', 'app.')
PAT = re.compile(r"""^\s*'([^']+)'\s*:\s*(['"`])((?:\\.|(?!\2).)*)\2\s*,?\s*$""")
out = {}
for lang in ('cn', 'tw', 'en'):
    d = {}
    for line in (LOC / f'{lang}.ts').read_text(encoding='utf-8').splitlines():
        m = PAT.match(line)
        if m and m.group(1).startswith(PREFIXES):
            d[m.group(1)] = m.group(3).replace("\\'", "'")
    out[lang] = d
(pathlib.Path(__file__).resolve().parents[1] / 'Resources/strings.json').write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf-8')
print({k: len(v) for k, v in out.items()})
