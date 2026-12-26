#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把原始图册数据拆成 catalog.json（元数据，首屏就够用）+ products.json（商品，按需加载）。
同时修数据：

  1. 品类归位：按名称/规格/描述判定，吊扇灯回风扇灯、浴霸换气扇回浴霸、
     名称与现有品类冲突的（如「餐吊灯 86186」被标成吸顶灯）以名称为准；
  2. 名称纠错：品类是风扇灯但名字还写「吸顶灯 …」的，前缀改成「风扇灯」；
  3. 重号标记：同一型号出现多款的，每一行都标 dup=1（卡片与详情据此提示带款号）；
  4. 所有款数（小类 / 专区 / 大类 / 全册）只从 products 现算，不再读死数。

用法：python3 tools/build_data.py
输入：tools/catalog.full.json（原始全量文件）
输出：data/catalog.json、data/products.json
"""
import json, os, re, sys, collections

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
FULL = os.path.join(HERE, 'catalog.full.json')
OUT_META = os.path.join(ROOT, 'data', 'catalog.json')
OUT_PROD = os.path.join(ROOT, 'data', 'products.json')

CEIL = {'吸顶灯', '水晶吸顶灯', '红木吸顶灯', '异形吸顶灯', '三防灯', '空气净化灯'}
PEND = {'吊灯', '小吊灯', '全铜吊灯', '新中式吊灯', '圈形吊灯', '艺术吊灯', '餐吊灯', '水晶吊灯', '楼梯长吊灯', '藤编吊灯'}
INCH = re.compile(r'\d+\s*寸')
FANKW = re.compile(r'吊扇|风扇|扇叶|正反转|电机|风速|变频')
BATHKW = re.compile(r'浴霸|换气扇|风暖|暖气扇')


def load():
    src = FULL if os.path.exists(FULL) else OUT_META
    with open(src, encoding='utf-8') as f:
        return json.load(f)


def name_prefix(name, allkinds):
    for k in allkinds:
        if name.startswith(k):
            return k
    return None


def main():
    d = load()
    ps = d.get('products') or []
    if not ps:
        sys.exit('catalog 里没有 products，别重复跑（先从备份还原 tools/catalog.full.json）')

    allkinds = sorted({p.get('kind') for p in ps if p.get('kind')}, key=len, reverse=True)

    # 同型号分组，用于「这个型号整体是风扇灯」的少数行纠偏
    bymodel = collections.defaultdict(list)
    for p in ps:
        if p.get('model'):
            bymodel[p['model']].append(p)

    moved = collections.Counter()
    renamed = 0
    for p in ps:
        k = p.get('kind')
        nm = p.get('name') or ''
        blob = ' '.join(filter(None, [p.get('spec'), p.get('desc'), nm]))

        if BATHKW.search(blob) and k != '浴霸':
            p['kind'] = '浴霸'
            if nm.startswith('灯带'):
                p['name'] = '浴霸' + nm[2:]
                renamed += 1
            moved['->浴霸'] += 1
        elif k in CEIL or k in PEND:
            if INCH.search(p.get('spec') or '') or FANKW.search(blob):
                p['kind'] = '风扇灯'
                moved['->风扇灯'] += 1
            else:
                pk = name_prefix(nm, allkinds)
                if pk and pk != k:
                    p['kind'] = pk
                    moved['按名称'] += 1


    # 2. 少数派行纠偏：整个型号基本都是风扇灯，这一行却挂在吸顶灯下
    for p in ps:
        if p.get('kind') == '吸顶灯' and p.get('model'):
            rows = bymodel[p['model']]
            fans = sum(1 for r in rows if r.get('kind') == '风扇灯')
            if len(rows) > 1 and fans / len(rows) >= 0.6:
                p['kind'] = '风扇灯'
                moved['型号纠偏'] += 1

    # 2.1 名称纠错：品类是风扇灯但名字还写「吸顶灯 …」
    for p in ps:
        nm2 = p.get('name') or ''
        if p.get('kind') != '风扇灯':
            continue
        if nm2.startswith('水晶吸顶灯'):
            p['name'] = '风扇灯' + nm2[5:]
            renamed += 1
        elif nm2.startswith('吸顶灯'):
            p['name'] = '风扇灯' + nm2[3:]
            renamed += 1

    # 3. 重号：同一型号多于一款，每一行都标 dup
    mcount = collections.Counter(p['model'] for p in ps if p.get('model'))
    dup = 0
    for p in ps:
        if p.get('model') and mcount[p['model']] > 1:
            p['dup'] = 1
            dup += 1

    # 4. 精简商品字段
    slim = []
    for p in ps:
        q = {
            'id': p['id'], 'name': p.get('name') or '', 'kind': p.get('kind') or '',
            'sec': p['sec'], 'page': p.get('page') or 0, 'cell': p.get('cell') or 0,
        }
        if p.get('model'):
            q['model'] = p['model']
        if p.get('price') is not None:
            q['price'] = p['price']
        if p.get('desc'):
            q['desc'] = p['desc']
        if p.get('spec'):
            q['spec'] = p['spec']
        thumb = p.get('thumb') or ''
        img = p.get('img') or ''
        q['thumb'] = thumb
        if img and img != thumb:
            q['img'] = img
        if p.get('dup'):
            q['dup'] = 1
        slim.append(q)

    # 5. 现算各类款数
    kc = collections.Counter(q['kind'] for q in slim if q.get('kind'))
    sc = collections.Counter(q['sec'] for q in slim)
    sk = collections.defaultdict(collections.Counter)
    for q in slim:
        if q.get('kind'):
            sk[q['sec']][q['kind']] += 1

    kinds = [{'name': k, 'count': v} for k, v in kc.most_common()]

    cats = d.get('categories') or []
    for c in cats:
        tot = 0
        for z in c.get('children') or []:
            z['count'] = sc.get(z['id'], 0)
            z['kinds'] = [k for k, _ in sk[z['id']].most_common()]
            tot += z['count']
        c['count'] = tot
        c['kinds'] = [k for k, _ in collections.Counter(
            {k: v for z in c.get('children') or [] for k, v in sk[z['id']].items()}).most_common()]

    meta = {
        'brand': d.get('brand'),
        'generated': d.get('generated'),
        'stats': {
            'products': len(slim),
            'pages': len(d.get('pages') or []),
            'info': len(d.get('info') or []),
            'with_price': sum(1 for q in slim if q.get('price') is not None),
            'with_model': sum(1 for q in slim if q.get('model')),
            'kinds': len(kinds),
            'no_pic': sum(1 for q in slim if '_pending' in (q.get('thumb') or '')),
            'dup_rows': dup,
        },
        'kinds': kinds,
        'categories': cats,
        'pages': d.get('pages') or [],
        'info': d.get('info') or [],
    }

    with open(OUT_META, 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, separators=(',', ':'))
    with open(OUT_PROD, 'w', encoding='utf-8') as f:
        json.dump(slim, f, ensure_ascii=False, separators=(',', ':'))

    print('products %d（归位 %s，改名 %d，重号标记 %d）' % (len(slim), dict(moved), renamed, dup))
    print('kinds %d；无图 %d' % (len(kinds), meta['stats']['no_pic']))
    for k, v in kc.most_common(8):
        print('  ', k, v)
    print('catalog.json %.1f KB / products.json %.1f KB' % (
        os.path.getsize(OUT_META) / 1024, os.path.getsize(OUT_PROD) / 1024))


if __name__ == '__main__':
    main()
