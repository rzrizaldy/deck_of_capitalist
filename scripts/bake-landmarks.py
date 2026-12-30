"""Bake the six licensed Indonesian GLB files into a small indexed Y-up mesh atlas.

Run from the project root with Python 3.10+ and NumPy. No network or 3D engine is
needed at runtime. All inputs have one identity node, unindexed triangles and no
textures. Fail on a changed source instead of guessing a transform or licence.
"""
import base64
import hashlib
import json
import struct
from pathlib import Path

import numpy as np

SOURCE = Path("art/indonesia")


def encode(buffer):
    return base64.b64encode(buffer.tobytes()).decode("ascii")


def bake(info):
    slug = info["id"].split("/")[-1]
    binary = (SOURCE / f"{slug}.glb").read_bytes()
    assert info["license"] == "CC0 1.0" and hashlib.sha256(binary).hexdigest() == info["sha256"]
    magic, version, size, length, tag = struct.unpack("<4sIII4s", binary[:20])
    assert (magic, version, size, tag) == (b"glTF", 2, len(binary), b"JSON")
    gltf = json.loads(binary[20:20 + length])
    assert len(gltf["nodes"]) == 1 and set(gltf["nodes"][0]) <= {"mesh", "name"}
    assert not gltf.get("images")
    blocks, colors = [], []
    for primitive in gltf["meshes"][0]["primitives"]:
        assert "indices" not in primitive and primitive.get("mode", 4) == 4
        access = gltf["accessors"][primitive["attributes"]["POSITION"]]
        view = gltf["bufferViews"][access["bufferView"]]
        assert access["type"] == "VEC3" and access["componentType"] == 5126 and view.get("byteStride", 12) == 12
        offset = length + 28 + view.get("byteOffset", 0) + access.get("byteOffset", 0)
        pts = np.frombuffer(binary, "<f4", count=access["count"] * 3, offset=offset).reshape((-1, 3, 3))
        blocks.append(pts)
        colors.extend([primitive["material"]] * len(pts))
    xyz = np.concatenate(blocks)
    # 1 cm precision, exact shared vertices across material boundaries.
    assert np.isfinite(xyz).all() and np.abs(xyz).max() < 327.67
    quant = np.rint(xyz * 100).astype("<i2")
    verts, triangles = np.unique(quant.reshape(-1, 3), axis=0, return_inverse=True)
    assert len(verts) < 65536
    triangles = triangles.reshape((-1, 3)).astype("<u2")
    rgb = []
    for mat in gltf["materials"]:
        name = mat["name"].removeprefix("lm_")
        color = mat["pbrMetallicRoughness"]["baseColorFactor"]
        rgb.append([name, int("".join(f"{round(c*255):02x}" for c in color[:3]), 16)])
    # On the table each plot is often less than 70 pixels across. Weld
    # neighbours for that view only, retaining the triangle's source material.
    materials = np.asarray(colors, dtype=np.uint8)
    points = verts.astype(float)
    steps = 92 if slug == 'monumen-nasional' else 32 if slug == 'telkom-sto-gambir' else 60
    units = np.ptp(points,axis=0).max()/steps
    bins = np.rint((points-points.min(axis=0))/units)
    _, group = np.unique(bins,axis=0,return_inverse=True)
    group = group.ravel()
    average = np.stack([np.bincount(group, weights=axis)/np.bincount(group) for axis in points.T], axis=1)
    small = np.rint(average).astype('<i2')
    low = group[triangles].astype('<u2')
    a,b,c = small[low].astype(float).transpose(1,0,2)
    keep = np.where(np.linalg.norm(np.cross(b-a,c-a),axis=1) > 0)[0]
    # Co-planar details sometimes collapse onto a shared triangle. Retain
    # exactly one to prevent flicker when the camera turns.
    _, which = np.unique(np.sort(low[keep], axis=1), axis=0, return_index=True)
    keep = keep[np.sort(which)]
    print(slug, len(triangles), "triangles near,", len(keep), "at table scale")
    return slug, {
        "name": info["name"], "source": info["page"], "palette": rgb,
        "v": encode(verts), "i": encode(triangles), "m": encode(materials),
        "mini": {"v": encode(small), "i": encode(low[keep]), "m": encode(materials[keep])}
    }


if __name__ == "__main__":
    sources = json.loads((SOURCE / "models.json").read_text())
    output = dict(bake(m) for m in sources)
    Path("src/city/landmarks.json").write_text(json.dumps(output, separators=(",", ":")) + "\n")
