"""Bake local OSM extracts. Needs Python 3.10+ and shapely 2.1+, no web server.

Use a directory of Overpass 'out geom' JSON responses as the argument. The
result is a distributable ODbL database, with only geometry and height fields.
No address, inhabitant, business, or contributor metadata is kept.
"""
import csv
import datetime
import json
import math
import re
import sys
from pathlib import Path

from shapely import (LineString, Point, Polygon, box, constrained_delaunay_triangles,
                     get_parts, orient_polygons, set_precision)

origin = Point(0, 0)
root = Path('art/indonesia')
areas = list(csv.DictReader((root / 'places.csv').open()))
cache = Path(sys.argv[1])
elements, dates = {}, set()
for path in sorted(cache.glob('*.json')):
    dataset = json.loads(path.read_text())
    if not isinstance(dataset, dict) or 'osm3s' not in dataset:
        continue
    dates.add(dataset['osm3s']['timestamp_osm_base'][:10])
    for el in dataset['elements']:
        if el['type'] == 'way' and el.get('geometry') and 'tags' in el:
            elements[el['id']] = el
ways = list(elements.values())


def measurement(text):
    m = re.fullmatch(r'(\d+(?:[.,]\d+)?)\s*m?', text.strip())
    return float(m.group(1).replace(',', '.')) if m else None


def flatten(coords):
    return [round(v, 1) for xy in coords for v in xy]


def building(poly, tags, wayid, radius, key):
    if not poly.is_valid:
        poly = poly.buffer(0)
    if poly.geom_type != 'Polygon' or poly.area < 6:
        return None
    poly = set_precision(poly.simplify(min(1.6, max(.26, radius / 170))), .1)
    if poly.geom_type != 'Polygon' or not poly.area or len(poly.exterior.coords) < 4:
        return None
    # Use a single outline, including for courtyards, at miniature scale.
    poly = orient_polygons(Polygon(poly.exterior))
    outline = list(poly.exterior.coords)[:-1]
    indices = []
    for tri in get_parts(constrained_delaunay_triangles(poly)):
        indices.extend(outline.index(p) for p in list(tri.exterior.coords)[:3])
    if not indices:
        return None
    height, levels = measurement(tags.get('height', '')), measurement(tags.get('building:levels', ''))
    result = dict(way=wayid, ring=flatten(outline), roof=indices)
    if height and 1 <= height < 600:
        result['meters'] = height
    if levels and 1 <= levels < 145:
        result['levels'] = levels
    score = poly.centroid.distance(origin)/radius - min(0.26, math.sqrt(poly.area) / radius * .25)
    if key == wayid:
        score = -100
    return score, result


def bake(row):
    y, x, r = float(row['lat']), float(row['lon']), int(row['radius'])
    focus = int(row['feature'])
    m = 111320 * math.cos(math.radians(y))
    window = box(-r, -r, r, r)
    buildings, roads = [], []
    for el in ways:
        tags, pts = el.get('tags', {}), el['geometry']
        if not all(pts) or len(pts) < 2:
            continue
        fid = el['id']
        if fid != focus and not any(abs(p['lat']-y)*110560 < r*1.4 and abs(p['lon']-x)*m < r*1.4 for p in pts):
            continue
        coords = [((p['lon']-x)*m, (y-p['lat'])*110560) for p in pts]
        if 'building' in tags and len(pts) >= 4 and pts[0] == pts[-1] and tags['building'] not in ('no', 'ruins'):
            poly = Polygon(coords)
            if fid != focus and (not window.covers(poly) or poly.area > r*r*2):
                continue
            obj = building(poly, tags, fid, r, focus)
            if obj:
                buildings.append(obj)
        elif ('highway' in tags or 'railway' in tags or 'waterway' in tags) and len(pts) >= 2:
            typ = 'road'
            if 'waterway' in tags:
                typ = 'dam' if tags['waterway'] == 'dam' else 'water'
            elif tags.get('railway') == 'rail':
                typ = 'rail'
            elif tags.get('highway') in ('motorway','trunk','primary','secondary'):
                typ = 'main'
            elif tags.get('highway') in ('service','living_street','track','residential'):
                typ = 'lane'
            for line in get_parts(LineString(coords).intersection(window)):
                if line.geom_type == 'LineString' and line.length > r*.036:
                    pts = flatten(line.simplify(max(.4,r/205)).coords)
                    weight = 2 if typ in ('water','dam','rail','main') else .55 if typ=='lane' else 1
                    roads.append((-line.length*weight,dict(way=fid,kind=typ,path=pts)))
    buildings = [b for _, b in sorted(buildings,key=lambda v:v[0])[:64]]
    roads = [v for _, v in sorted(roads,key=lambda v:v[0])[:48]]
    model = row['model'] or None
    result = dict(label=row['label'],lat=y,lon=x,radius=r,kind=row['kind'],model=model,
                  buildings=buildings,streets=roads)
    if focus and any(b['way']==focus for b in buildings):
        result['feature'] = focus
    print('%-13s %2d buildings %2d lines'% (row['key'],len(buildings),len(roads)),
          'missing: '+str(focus) if focus and not result.get('feature') else '',
          ('NO CONTEXT' if not buildings and not roads and not model else ''))
    return row['key'], result


out = dict(credit='© OpenStreetMap contributors',license='ODbL 1.0',
           licenseUrl='https://opendatacommons.org/licenses/odbl/1-0/',
           source='https://www.openstreetmap.org/copyright',snapshots=sorted(dates),
           projection='Local metres east and south from each origin. Ring coordinates alternate x,z. '
                      'Outlines simplified to 0.1 m precision. Height and levels absent when untagged. '
                      'Streets clipped at radius. Features identified by OpenStreetMap way ID.',
           places=dict(bake(area) for area in areas))
Path('src/city/indonesia.json').write_text(json.dumps(out, ensure_ascii=False,separators=(',',':'))+'\n')
