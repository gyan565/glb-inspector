# Changelog

## 1.2.0
- Download format dropdown: GLB (compressed), GLTF (embedded base64), OBJ + MTL (+ texture files).
- Preview zoom fixed: mouse wheel / pinch zooms only the model, page no longer scrolls/zooms.
- FBX is not offered: no genuine in-browser FBX exporter exists here, so it is not faked.

## 1.1.0
- Proper textured 3D preview with PBR materials and lighting (was point cloud).
- 200 MB maximum file size with a clear error for larger files.

## 1.0.0
- Drag & drop GLB inspection: 3D point preview with orbit, triangles, vertices,
  meshes, materials, textures with dimensions, animations, bounding box.
- Texture compressor: downscale to 1024/512/256 px, JPEG re-encode, download new GLB.
- Works offline from a single `index.html`, no login, no server.
