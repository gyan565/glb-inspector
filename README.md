# glb-inspector

[![CI](https://github.com/gyan565/glb-inspector/actions/workflows/ci.yml/badge.svg)](https://github.com/gyan565/glb-inspector/actions/workflows/ci.yml)
![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)

**Browser-only GLB Inspector & Compressor.** Drag & drop a `.glb` file and see
what is inside it — then shrink its textures and download it as GLB, GLTF or OBJ + MTL.
No login, no server, no upload: your file never leaves your browser.

![Demo screenshot](assets/demo-screenshot.png)

**Live demo:** https://gyan565.github.io/glb-inspector/

## What it shows

- Proper textured 3D preview (PBR materials, lighting) with drag-to-orbit, scroll/pinch zoom (model only — page does not zoom)
- Files up to 200 MB; larger files are rejected with a clear message
- File size, triangle count, vertex count
- Mesh, material and animation names
- Every embedded texture with format, size and pixel dimensions
- Bounding box size

## Download formats

Pick from the dropdown: **GLB** (compressed), **GLTF** (single JSON file with
buffer and textures embedded as base64 — larger than GLB), or **OBJ + MTL**
(geometry, UVs, normals, world transforms baked in; texture files download
alongside — allow multiple downloads if the browser asks). FBX is not
offered: there is no genuine in-browser FBX exporter in this tool, and a fake
one would produce files other software cannot open.

## Compressor

Downscales embedded textures to 1024 / 512 / 256 px and re-encodes them as
JPEG, then rebuilds a valid `.glb` you can download. Geometry, animations and
materials are untouched.

How much smaller your file gets depends on how much of it is texture. On a
3.89 MB character model with two 2048×2048 textures, the 512 px setting
produced a valid 1.31 MB GLB. A model that is mostly geometry will shrink far
less — this tool does not promise a fixed percentage.

Note: JPEG has no transparency, so textures that rely on alpha will lose it.
The preview renders embedded PBR textures and materials; skinned models show
in bind pose and animations are listed but not played.

## Use it

Open `index.html` in any browser — double-clicking the file works, no build
step and no internet needed (Three.js is vendored).

## Library

```js
const GlbInspector = require('./src/glb.js');
const parsed = GlbInspector.parseGLB(fs.readFileSync('model.glb'));
console.log(GlbInspector.stats(parsed));
```

## Tests

```
npm test   # Node 18+, built-in test runner, zero dependencies
```

## License

MIT — see [LICENSE](LICENSE). Three.js is MIT licensed by its authors.
