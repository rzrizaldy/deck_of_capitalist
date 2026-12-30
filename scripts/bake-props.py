"""Convert selected Asia 3D Assets GLB geometry into flat shaded miniatures.

Usage: python3 scripts/bake-props.py /path/to/asia-3d-assets
Requires the pinned revision in art/indonesia/props.json plus NumPy. No images,
textures or other files from that repository are shipped inside this game.
"""
import base64
import hashlib
import json
import struct
import sys
from pathlib import Path

import numpy as np

SOURCE = Path(sys.argv[1])
REV = '18cbf321df62de124f578debcb145adafcd57937'
AUTH = 'https://github.com/PandhuWibowo/asia-3d-assets'
# Triangle budgets are per object. The full map uses higher detail for landmarks.
budgets = dict(
    warung=330, coffee_shop_corner=230, colonial_corner_building=640,
    cluster_house=300, kampung_house=360, joglo=480, market_stall=380, shophouse=340,
    coffee_shop_glass=400, old_trading_house=430, colonial_house=490, pecel_lele_tent=510,
    minimarket=280, fuel_station=310, paddy_hut=220, market_umbrella=120, coffee_kiosk=340,
    ampera_bridge=1100, gedung_sate=1450, lawang_sewu=1620, gbk_stadium=1500, borobudur=1630,
    angkot=290, becak=315, city_bus=285, pickup_truck=285, coconut_palm=240, motor_yacht=455,
    bakso_cart=265, rain_tree=305, banana_plant=236, delman=365, cluster_gate=224,
    intercity_bus=325, colonial_long_block=520)
lookup = {
    'glass':0x277e96,'window':0x27677c,'paint_white':0xfff3d8,'roof_rusty':0xa24730,
    'red':0xd14238,'tarp_blue':0x2990aa,'roof_tiles':0xb53d2f,'clay_tiles':0xde5c3e,
    'roof_sheet':0xffebcc,'roof_metal':0x568289,'wall_white':0xffefcf,'wall':0xf5c283,
    'wall_b':0xf8ab64,'floor_tiles':0xffdb97,'gold':0xeeb33d,'coral':0xf26854,
    'shingles':0x3a4755,'bronze':0xd19c46,'timber':0x8d4d2e,'planks_old':0xa76f41,
    'dark':0x294255,'white':0xfff0d8,'wood':0xa06339,'asphalt':0x474563,
    'cream':0xffe9ae,'teal':0x18a895,'grey':0x8196a5,'roof':0x407883,'sign':0xffcb49,
    'cloth':0xfaab45,'grass':0x86c453,'tyre':0x263541,'bus_livery':0x19b699,
    'bus_roof':0x0f695e,'bus_black':0x203746,'plaster':0xffecd4,'seat':0xe55942,
    'andesite':0x615752,'carving':0xb8a67c,'far':0x7f817d,'stone':0x87766b,'concrete':0xcac1a7,
    'lamp':0xffe784,'hedge':0x409663,'bark':0x8a593e,'leaf':0x56a458,'canvas':0xd28b44,
    'becak_paint':0xffbd48,'becak_hood':0xe45531,'becak_panel':0x15847b,'orange':0xe3792e,
    'bamboo':0xe5b462,'yellow':0xf9be44,'door':0x3b6066,'fruit':0xffd566,'copper':0xdd905b,
    'palm_bark':0x875029,'joinery':0x658c86,'glazed_brick':0xa24332,'cobble':0xd2b791,
    'wood_brown':0x77533c,'frieze':0xffdd99,'recess':0x194453,
}
def material(m):
    name = m['name']
    if name in lookup:
        return [name,lookup[name]]
    color = m.get('pbrMetallicRoughness',{}).get('baseColorFactor',[1,1,1,1])[:3]
    if min(color)>.96 or 'glass' in name:
        for word,rgb in lookup.items():
            if word in name:
                return [name,rgb]
    return [name,int(''.join(f'{round((v**.45)*248):02x}' for v in color),16)]

def packed(arr):
    return base64.b64encode(arr.tobytes()).decode('ascii')

def encode(v,t,materials):
    return {'v':packed(np.rint(v).astype('<i2')), 'i':packed(t.astype('<u2')), 'm':packed(materials.astype('u1'))}

def simplify(v,t,materials,goal,keep_material=None):
    if len(t)<=goal:
        return encode(v,t,materials),len(t)
    # A trunk narrower than one cell collapses to a line. Preserve its
    # original ring vertices while clustering the much denser foliage.
    fixed=np.unique(t[materials==keep_material]) if keep_material is not None else []
    low, high = 6, 202
    best = None
    while low <= high:
        count=(low+high)//2
        # Anisotropic cells maintain thin arches, eaves and long bridge spans.
        resolution=np.maximum(np.ptp(v,axis=0)/count,1)
        grid=np.rint((v-v.min(axis=0))/resolution)
        if len(fixed):grid[fixed,1]=-1-np.arange(len(fixed))
        _,idx=np.unique(grid,axis=0,return_inverse=True)
        idx=idx.ravel()
        avg=np.stack([np.bincount(idx,weights=a)/np.bincount(idx) for a in v.T],axis=1)
        tris=idx[t]
        a,b,c=avg[tris].transpose(1,0,2)
        valid=np.where(np.linalg.norm(np.cross(b-a,c-a),axis=1)>.05)[0]
        _,k=np.unique(np.sort(tris[valid],axis=1),axis=0,return_index=True)
        keep=valid[np.sort(k)]
        candidate=encode(avg,tris[keep],materials[keep]),len(keep)
        if best is None or abs(candidate[1]-goal)<abs(best[1]-goal):
            best=candidate
        if len(keep)>goal:
            high=count-1
        else:
            low=count+1
    return best

def process(path,goal):
    name=path.parent.name
    binary=path.read_bytes()
    magic,version,size,length,tag=struct.unpack('<4sIII4s',binary[:20])
    assert (magic,version,size,tag)==(b'glTF',2,len(binary),b'JSON')
    doc=json.loads(binary[20:20+length])
    def access(k):
        acc=doc['accessors'][k]
        view=doc['bufferViews'][acc['bufferView']]
        dtype={5121:'u1',5123:'<u2',5125:'<u4',5126:'<f4'}[acc['componentType']]
        offset=length+28+view.get('byteOffset',0)+acc.get('byteOffset',0)
        dims=3 if acc['type']=='VEC3' else 1
        assert 'byteStride' not in view
        return np.frombuffer(binary,dtype,count=acc['count']*dims,offset=offset)
    triangles,ids=[],[]
    def visit(nid,pos):
        node=doc['nodes'][nid]
        assert set(node)<=set(['name','mesh','translation','children'])
        pos=pos+node.get('translation',[0,0,0])
        if 'mesh' in node:
            for p in doc['meshes'][node['mesh']]['primitives']:
                assert p.get('mode',4)==4
                verts=access(p['attributes']['POSITION']).reshape(-1,3)+pos
                tri=verts[access(p['indices']).reshape(-1,3)]
                triangles.append(tri)
                ids.extend([p['material']]*len(tri))
        for child in node.get('children',[]):visit(child,pos)
    for n in doc['scenes'][doc.get('scene',0)]['nodes']:visit(n,np.zeros(3))
    pts=np.concatenate(triangles)
    bottom=pts.min(axis=(0,1))
    top=pts.max(axis=(0,1))
    center=(bottom+top)*.5
    center[1]=bottom[1]
    pts=(pts-center)*(22000/max(top-bottom))
    vertices,tri=np.unique(np.rint(pts.reshape((-1,3))),axis=0,return_inverse=True)
    tri=tri.reshape(-1,3)
    preserve={'coconut_palm':'palm_bark','gedung_sate':'bronze','lawang_sewu':'clay_tiles'}.get(name)
    keep=next((i for i,m in enumerate(doc['materials']) if m['name']==preserve),None)
    mesh,num=simplify(vertices,tri,np.array(ids),goal,keep)
    if path.parts[-3]=='landmarks' or name in ('pecel_lele_tent','becak','bakso_cart'):
        # The gallery draws one landmark at a time, so keep its original
        # silhouettes, doors, eaves, and stupas intact at close range.
        mesh['detail']=encode(vertices,tri,np.array(ids))
    elif num<len(ids):
        mesh['detail'],_=simplify(vertices,tri,np.array(ids),min(2600,len(ids)),keep)
    mesh['palette']=[material(mat) for mat in doc['materials']]
    print(name,len(ids),'->',num)
    return mesh,{'path':str(path.relative_to(SOURCE)), 'sha256':hashlib.sha256(binary).hexdigest()}
result,files={},[]
for name,goal in budgets.items():
    path=next((SOURCE/'assets').glob(f'*/{name}/{name}_lod2.glb'))
    result[name],description=process(path,goal)
    files.append(description)
Path('src/city/props.json').write_text(json.dumps(result,separators=(',',':'))+'\n')
Path('art/indonesia/props.json').write_text(json.dumps({
    'credit':'Asia 3D Assets by PandhuWibowo', 'repository':AUTH, 'revision':REV,
    'license':'https://creativecommons.org/licenses/by/4.0/',
    'changes':'Extracted geometry, flattened transforms, simplified and recoloured. Textures omitted.', 'files':files
},indent=2)+'\n')
