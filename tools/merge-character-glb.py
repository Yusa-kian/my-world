"""把一个角色的多个 GLB 包合并成单个带全部动画的 GLB。

源包来自同一套骨架（nodes / skins 完全一致），每个包有 10 段动作。
做法：以第一个包为底座（保留 mesh / 材质 / 贴图 / skins），把其余包动画
引用到的 accessor 和 bufferView 拷进同一个 BIN chunk，重映射索引后追加动画。

用法：
  python tools/merge-character-glb.py <源目录> <输出目录>
"""

import copy
import glob
import json
import os
import struct
import sys


def read_glb(data):
    magic, version, _ = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2:
        raise ValueError("not a GLB v2 file")
    offset = 12
    gltf = None
    binary = bytearray()
    while offset < len(data):
        length, kind = struct.unpack_from("<I4s", data, offset)
        payload = data[offset + 8:offset + 8 + length]
        if kind == b"JSON":
            gltf = json.loads(payload.decode("utf-8").rstrip(" \x00"))
        elif kind == b"BIN\x00":
            binary.extend(payload)
        offset += 8 + length
    if gltf is None:
        raise ValueError("GLB has no JSON chunk")
    return gltf, bytes(binary)


def write_glb(gltf, binary, path):
    data = json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    data += b" " * ((4 - len(data) % 4) % 4)
    buffer_length = len(binary)
    binary += b"\x00" * ((4 - len(binary) % 4) % 4)
    total = 12 + 8 + len(data) + 8 + len(binary)
    with open(path, "wb") as handle:
        handle.write(struct.pack("<4sII", b"glTF", 2, total))
        handle.write(struct.pack("<I4s", len(data), b"JSON"))
        handle.write(data)
        handle.write(struct.pack("<I4s", len(binary), b"BIN\x00"))
        handle.write(binary)
    return buffer_length


def pack_glb(zip_path, member):
    import zipfile
    with zipfile.ZipFile(zip_path) as archive:
        return read_glb(archive.read(member))


def merge_packs(packs):
    base, base_bin, _ = packs[0]
    gltf = copy.deepcopy(base)
    binary = bytearray(base_bin)

    # 前 8（神兽是前 10）个 accessor 属于 mesh，其余都是动作数据。
    mesh_accessors = set()
    for mesh in base.get("meshes", []):
        for primitive in mesh.get("primitives", []):
            mesh_accessors.update(primitive.get("attributes", {}).values())
            if "indices" in primitive:
                mesh_accessors.add(primitive["indices"])
    first_anim_accessor = max(mesh_accessors) + 1

    animations = copy.deepcopy(gltf.get("animations", []))
    manifest_anims = [
        {"name": a.get("name", ""), "source": os.path.basename(packs[0][2])}
        for a in animations
    ]

    for source_gltf, source_bin, source_name in packs[1:]:
        used = set()
        for anim in source_gltf.get("animations", []):
            for sampler in anim.get("samplers", []):
                used.add(sampler["input"])
                used.add(sampler["output"])

        accessor_map = {}
        buffer_view_map = {}
        for old_index in sorted(used):
            accessor = source_gltf["accessors"][old_index]
            old_view = accessor["bufferView"]
            if old_view not in buffer_view_map:
                view = source_gltf["bufferViews"][old_view]
                start = view.get("byteOffset", 0)
                chunk = source_bin[start:start + view["byteLength"]]
                binary.extend(b"\x00" * ((4 - len(binary) % 4) % 4))
                new_offset = len(binary)
                binary.extend(chunk)
                new_view = copy.deepcopy(view)
                new_view["buffer"] = 0
                new_view["byteOffset"] = new_offset
                buffer_view_map[old_view] = len(gltf["bufferViews"])
                gltf["bufferViews"].append(new_view)
            new_accessor = copy.deepcopy(accessor)
            new_accessor["bufferView"] = buffer_view_map[old_view]
            accessor_map[old_index] = len(gltf["accessors"])
            gltf["accessors"].append(new_accessor)

        for anim in source_gltf.get("animations", []):
            item = copy.deepcopy(anim)
            for sampler in item.get("samplers", []):
                sampler["input"] = accessor_map[sampler["input"]]
                sampler["output"] = accessor_map[sampler["output"]]
            animations.append(item)
            manifest_anims.append({"name": anim.get("name", ""), "source": source_name})

    gltf["animations"] = animations
    gltf["buffers"][0]["byteLength"] = len(binary)
    return gltf, bytes(binary), manifest_anims, first_anim_accessor


def verify(gltf, expected, first_anim_accessor):
    max_accessor = len(gltf["accessors"]) - 1
    max_view = len(gltf["bufferViews"]) - 1
    for anim in gltf["animations"]:
        for sampler in anim["samplers"]:
            assert first_anim_accessor <= sampler["input"] <= max_accessor, anim["name"]
            assert sampler["output"] <= max_accessor, anim["name"]
            for index in (sampler["input"], sampler["output"]):
                assert gltf["accessors"][index]["bufferView"] <= max_view, anim["name"]
    assert len(gltf["animations"]) == expected, (len(gltf["animations"]), expected)
    names = [a["name"] for a in gltf["animations"]]
    assert len(names) == len(set(names)), "duplicate animation names"


def main():
    source_dir, output_dir = sys.argv[1:3]
    characters = [
        ("fox", "最终版本小狐狸10个动作", "base_basic_pbr.glb"),
        ("fox-shaded", "最终版本小狐狸10个动作", "base_basic_shaded.glb"),
        ("rora", "最终版本小狐狸女友rora10个动作", "base_basic_pbr.glb"),
        ("rora-shaded", "最终版本小狐狸女友rora10个动作", "base_basic_shaded.glb"),
        ("beast", "神兽10动作", "base_basic_pbr.glb"),
        ("beast-shaded", "神兽10动作", "base_basic_shaded.glb"),
    ]
    os.makedirs(output_dir, exist_ok=True)
    manifest = {"source": source_dir, "characters": {}}

    for key, prefix, member in characters:
        paths = sorted(glob.glob(os.path.join(source_dir, prefix + "*.zip")))
        # 无数字后缀的压缩包排最前，作为底座
        paths.sort(key=lambda p: (len(os.path.basename(p)), p))
        packs = [pack_glb(p, member) + (os.path.basename(p),) for p in paths]
        gltf, binary, anims, first = merge_packs(packs)
        verify(gltf, len(paths) * 10, first)
        output = os.path.join(output_dir, key + ".glb")
        write_glb(gltf, binary, output)
        manifest["characters"][key] = {
            "file": key + ".glb",
            "material": "pbr" if key == key.split("-")[0] else "shaded",
            "packs": [os.path.basename(p) for p in paths],
            "animationCount": len(anims),
            "animations": anims,
            "bytes": os.path.getsize(output)
        }
        print(f"{key}: {len(anims)} animations, {os.path.getsize(output) / 1048576:.1f} MB")

    with open(os.path.join(output_dir, "manifest.json"), "w", encoding="utf-8") as handle:
        json.dump(manifest, handle, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
