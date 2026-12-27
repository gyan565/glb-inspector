/* glb-inspector core: GLB parse / stats / rebuild. UMD: browser global + Node. MIT */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlbInspector = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function parseGLB(buffer) {
    var bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new Error('Not a GLB file (bad magic)');
    var version = dv.getUint32(4, true);
    var length = dv.getUint32(8, true);
    var jsonLen = dv.getUint32(12, true);
    if (dv.getUint32(16, true) !== 0x4e4f534a) throw new Error('GLB JSON chunk missing');
    var jsonText = new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen));
    var json = JSON.parse(jsonText);
    var bin = new Uint8Array(0), off = 20 + jsonLen;
    if (off + 8 <= bytes.byteLength) {
      var binLen = dv.getUint32(off, true);
      if (dv.getUint32(off + 4, true) === 0x004e4942) bin = bytes.subarray(off + 8, off + 8 + binLen);
    }
    return { version: version, length: length, json: json, bin: bin, byteLength: bytes.byteLength };
  }
  function accessorCount(json, idx) { return (json.accessors && json.accessors[idx]) ? json.accessors[idx].count : 0; }
  function stats(parsed) {
    var j = parsed.json, tris = 0, verts = 0, prims = 0;
    (j.meshes || []).forEach(function (m) {
      (m.primitives || []).forEach(function (p) {
        prims++;
        var pos = p.attributes && p.attributes.POSITION;
        if (pos !== undefined) verts += accessorCount(j, pos);
        var mode = p.mode === undefined ? 4 : p.mode;
        var n = p.indices !== undefined ? accessorCount(j, p.indices) : (pos !== undefined ? accessorCount(j, pos) : 0);
        if (mode === 4) tris += Math.floor(n / 3);
        else if (mode === 5 || mode === 6) tris += Math.max(0, n - 2);
      });
    });
    var min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], hasBox = false;
    (j.accessors || []).forEach(function (a) {
      if (a.type === 'VEC3' && a.min && a.max && a.min.length === 3) {
        // only POSITION accessors are referenced; approximate with all VEC3 min/max that look positional is risky,
        // so caller may refine; here collect from mesh POSITION only below
      }
    });
    (j.meshes || []).forEach(function (m) { (m.primitives || []).forEach(function (p) {
      var a = j.accessors && j.accessors[p.attributes.POSITION];
      if (a && a.min && a.max) { hasBox = true; for (var i = 0; i < 3; i++) { min[i] = Math.min(min[i], a.min[i]); max[i] = Math.max(max[i], a.max[i]); } }
    }); });
    return {
      fileSize: parsed.byteLength, version: parsed.version,
      triangles: tris, vertices: verts, primitives: prims,
      meshes: (j.meshes || []).map(function (m, i) { return m.name || ('mesh_' + i); }),
      materials: (j.materials || []).map(function (m, i) { return m.name || ('material_' + i); }),
      textures: (j.images || []).map(function (im, i) {
        var bv = im.bufferView !== undefined && j.bufferViews ? j.bufferViews[im.bufferView] : null;
        return { name: im.name || ('image_' + i), mimeType: im.mimeType || (im.uri ? 'external' : 'unknown'), bytes: bv ? bv.byteLength : 0, bufferView: im.bufferView };
      }),
      animations: (j.animations || []).map(function (a, i) { return a.name || ('animation_' + i); }),
      nodes: (j.nodes || []).length,
      boundingBox: hasBox ? { min: min, max: max, size: [max[0]-min[0], max[1]-min[1], max[2]-min[2]] } : null,
      generator: (j.asset && j.asset.generator) || ''
    };
  }
  function imageBytes(parsed, imageIndex) {
    var im = parsed.json.images[imageIndex];
    if (!im || im.bufferView === undefined) return null;
    var bv = parsed.json.bufferViews[im.bufferView];
    var start = bv.byteOffset || 0;
    return { bytes: parsed.bin.subarray(start, start + bv.byteLength), mimeType: im.mimeType };
  }
  // replacements: {imageIndex: {bytes:Uint8Array, mimeType}} -> new GLB ArrayBuffer.
  // Rebuilds binary chunk: non-image bufferViews copied, image views replaced, offsets recomputed.
  function rebuildGLB(parsed, replacements) {
    var j = JSON.parse(JSON.stringify(parsed.json));
    var imageView = {}; // bufferView index -> replacement
    Object.keys(replacements || {}).forEach(function (k) {
      var im = j.images[+k]; if (!im || im.bufferView === undefined) return;
      imageView[im.bufferView] = replacements[k]; im.mimeType = replacements[k].mimeType;
    });
    var chunks = [], offset = 0;
    (j.bufferViews || []).forEach(function (bv, i) {
      var data;
      if (imageView[i]) data = imageView[i].bytes;
      else { var s = bv.byteOffset || 0; data = parsed.bin.subarray(s, s + bv.byteLength); }
      var pad = (4 - (offset % 4)) % 4;
      if (pad) { chunks.push(new Uint8Array(pad)); offset += pad; }
      bv.byteOffset = offset; bv.byteLength = data.byteLength;
      chunks.push(data); offset += data.byteLength;
    });
    if (j.buffers && j.buffers[0]) j.buffers[0].byteLength = offset;
    var jsonBytes = new TextEncoder().encode(JSON.stringify(j));
    var jsonPad = (4 - (jsonBytes.byteLength % 4)) % 4;
    var binPad = (4 - (offset % 4)) % 4;
    var total = 12 + 8 + jsonBytes.byteLength + jsonPad + 8 + offset + binPad;
    var out = new Uint8Array(total), dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
    dv.setUint32(12, jsonBytes.byteLength + jsonPad, true); dv.setUint32(16, 0x4e4f534a, true);
    out.set(jsonBytes, 20);
    for (var i = 0; i < jsonPad; i++) out[20 + jsonBytes.byteLength + i] = 0x20;
    var bo = 20 + jsonBytes.byteLength + jsonPad;
    dv.setUint32(bo, offset + binPad, true); dv.setUint32(bo + 4, 0x004e4942, true);
    var pos = bo + 8;
    chunks.forEach(function (c) { out.set(c, pos); pos += c.byteLength; });
    return out.buffer;
  }
  function formatBytes(n) {
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(2) + ' MB';
  }
  // Read POSITION points (subsampled) for wireframe/point preview.
  function readPositions(parsed, maxPoints) {
    var j = parsed.json, pts = [];
    var compSize = { 5120:1,5121:1,5122:2,5123:2,5125:4,5126:4 };
    (j.meshes || []).forEach(function (m) { (m.primitives || []).forEach(function (p) {
      var a = j.accessors[p.attributes.POSITION]; if (!a) return;
      var bv = j.bufferViews[a.bufferView];
      var stride = bv.byteStride || 12, base = (bv.byteOffset || 0) + (a.byteOffset || 0);
      var step = Math.max(1, Math.floor(a.count / (maxPoints || 20000)));
      var dv = new DataView(parsed.bin.buffer, parsed.bin.byteOffset, parsed.bin.byteLength);
      for (var i = 0; i < a.count; i += step) {
        var o = base + i * stride;
        if (a.componentType === 5126) pts.push(dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true));
      }
    }); });
    return new Float32Array(pts);
  }
  function bytesToBase64(bytes) {
    if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
    var s = '', CH = 32768;
    for (var i = 0; i < bytes.length; i += CH)
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  }
  // Export standalone .gltf JSON: binary buffer + images embedded as base64 data URIs.
  // replacements (compressed textures) applied same as rebuildGLB.
  function exportGLTF(parsed, replacements) {
    var j = JSON.parse(JSON.stringify(parsed.json));
    var imageBV = {};
    (j.images || []).forEach(function (im) { if (im.bufferView !== undefined) imageBV[im.bufferView] = true; });
    // rebuild binary without image bufferViews, remap indices
    var chunks = [], offset = 0, remap = {};
    (j.bufferViews || []).forEach(function (bv, i) {
      if (imageBV[i]) return;
      var s = bv.byteOffset || 0, data = parsed.bin.subarray(s, s + bv.byteLength);
      var pad = (4 - (offset % 4)) % 4;
      if (pad) { chunks.push(new Uint8Array(pad)); offset += pad; }
      remap[i] = Object.keys(remap).length;
      bv.byteOffset = offset; bv.byteLength = data.byteLength;
      chunks.push(data); offset += data.byteLength;
    });
    var bin = new Uint8Array(offset), pos = 0;
    chunks.forEach(function (c) { bin.set(c, pos); pos += c.byteLength; });
    j.bufferViews = (j.bufferViews || []).filter(function (_, i) { return !imageBV[i]; });
    (function walk(o) {
      if (!o || typeof o !== 'object') return;
      Object.keys(o).forEach(function (k) {
        if (k === 'bufferView' && typeof o[k] === 'number' && remap[o[k]] !== undefined) o[k] = remap[o[k]];
        else walk(o[k]);
      });
    })(j.accessors);
    if (j.extensions) (function walk2(o) {
      if (!o || typeof o !== 'object') return;
      Object.keys(o).forEach(function (k) {
        if (k === 'bufferView' && typeof o[k] === 'number' && remap[o[k]] !== undefined) o[k] = remap[o[k]];
        else walk2(o[k]);
      });
    })(j.extensions);
    j.buffers = [{ byteLength: offset, uri: 'data:application/octet-stream;base64,' + bytesToBase64(bin) }];
    (j.images || []).forEach(function (im, i) {
      var repl = replacements && replacements[i];
      var orig = repl ? null : imageBytes(parsed, i);
      var data = repl || orig;
      if (data) {
        im.uri = 'data:' + (data.mimeType || 'image/png') + ';base64,' + bytesToBase64(data.bytes);
        delete im.bufferView; delete im.mimeType;
      }
    });
    return JSON.stringify(j);
  }
  var COMP_INFO = { 5120: [Int8Array, 1], 5121: [Uint8Array, 1], 5122: [Int16Array, 2],
                    5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] };
  var NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  function readAccessor(parsed, idx) {
    var j = parsed.json, a = j.accessors[idx];
    if (!a || a.bufferView === undefined) return null;
    var bv = j.bufferViews[a.bufferView];
    var info = COMP_INFO[a.componentType], n = NCOMP[a.type] || 1;
    var elemBytes = info[1] * n, stride = bv.byteStride || elemBytes;
    var base = (bv.byteOffset || 0) + (a.byteOffset || 0), bin = parsed.bin;
    var out = new Float64Array(a.count * n);
    var dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    var max = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] || 1;
    for (var i = 0; i < a.count; i++) for (var c = 0; c < n; c++) {
      var o = base + i * stride + c * info[1], v;
      if (a.componentType === 5126) v = dv.getFloat32(o, true);
      else if (a.componentType === 5125) v = dv.getUint32(o, true);
      else if (a.componentType === 5123) v = dv.getUint16(o, true);
      else if (a.componentType === 5122) v = dv.getInt16(o, true);
      else if (a.componentType === 5121) v = dv.getUint8(o);
      else v = dv.getInt8(o);
      if (a.normalized) v = Math.max(v / max, -1);
      out[i * n + c] = v;
    }
    return out;
  }
  function matMul(a, b) { // column-major 4x4
    var o = new Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      var s = 0; for (var k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
    return o;
  }
  function nodeMatrix(node) {
    if (node.matrix) return node.matrix.slice();
    var t = node.translation || [0, 0, 0], q = node.rotation || [0, 0, 0, 1], s = node.scale || [1, 1, 1];
    var x = q[0], y = q[1], z = q[2], w = q[3];
    var m = [
      (1 - 2 * (y * y + z * z)) * s[0], (2 * (x * y + z * w)) * s[0], (2 * (x * z - y * w)) * s[0], 0,
      (2 * (x * y - z * w)) * s[1], (1 - 2 * (x * x + z * z)) * s[1], (2 * (y * z + x * w)) * s[1], 0,
      (2 * (x * z + y * w)) * s[2], (2 * (y * z - x * w)) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
      t[0], t[1], t[2], 1];
    return m;
  }
  function safeName(n, fallback) {
    var s = String(n || fallback).replace(/[^A-Za-z0-9_.-]+/g, '_');
    return s || fallback;
  }
  // Export Wavefront OBJ + MTL. Node world transforms baked in.
  // Returns {obj, mtl, textures:[{name,bytes,mimeType}], vertices, faces}
  function exportOBJ(parsed, replacements, baseName) {
    var j = parsed.json;
    var objLines = ['# Exported by glb-inspector', 'mtllib ' + safeName(baseName, 'model') + '.mtl'];
    var mtlLines = ['# Exported by glb-inspector'];
    var textures = [], texFile = {};
    var matNames = (j.materials || []).map(function (m, i) { return safeName(m.name, 'material_' + i); });
    (j.materials || []).forEach(function (m, i) {
      mtlLines.push('newmtl ' + matNames[i]);
      var pbr = m.pbrMetallicRoughness || {}, f = pbr.baseColorFactor || [1, 1, 1, 1];
      mtlLines.push('Kd ' + f[0].toFixed(4) + ' ' + f[1].toFixed(4) + ' ' + f[2].toFixed(4));
      if (f[3] !== undefined && f[3] < 1) mtlLines.push('d ' + f[3].toFixed(4));
      if (m.emissiveFactor) mtlLines.push('Ke ' + m.emissiveFactor.map(function (v) { return v.toFixed(4); }).join(' '));
      if (pbr.baseColorTexture) {
        var tex = (j.textures || [])[pbr.baseColorTexture.index];
        if (tex && tex.source !== undefined) {
          var si = tex.source;
          if (!texFile[si]) {
            var repl = replacements && replacements[si];
            var data = repl || imageBytes(parsed, si);
            if (data) {
              var ext = (data.mimeType || '').indexOf('jpeg') >= 0 ? '.jpg' : '.png';
              texFile[si] = safeName(baseName, 'model') + '_texture_' + si + ext;
              textures.push({ name: texFile[si], bytes: data.bytes, mimeType: data.mimeType });
            }
          }
          if (texFile[si]) mtlLines.push('map_Kd ' + texFile[si]);
        }
      }
      mtlLines.push('');
    });
    var vOff = 1, totalV = 0, totalF = 0;
    function fmt(n) { return (+n.toFixed(6)).toString(); }
    function emitPrimitive(prim, world, meshName) {
      var attrs = prim.attributes || {};
      if (attrs.POSITION === undefined) return;
      var pos = readAccessor(parsed, attrs.POSITION);
      var nor = attrs.NORMAL !== undefined ? readAccessor(parsed, attrs.NORMAL) : null;
      var uv = attrs.TEXCOORD_0 !== undefined ? readAccessor(parsed, attrs.TEXCOORD_0) : null;
      var count = parsed.json.accessors[attrs.POSITION].count;
      // normal matrix: inverse-transpose of upper 3x3 (cofactor / det)
      var a = world[0], b = world[4], c = world[8], d = world[1], e = world[5], f2 = world[9],
          g = world[2], h = world[6], i2 = world[10];
      var A = e * i2 - f2 * h, B = -(d * i2 - f2 * g), C = d * h - e * g;
      var det = a * A + b * B + c * C || 1;
      var nm = [A / det, B / det, C / det,
                -(b * i2 - c * h) / det, (a * i2 - c * g) / det, -(a * h - b * g) / det,
                (b * f2 - c * e) / det, -(a * f2 - c * d) / det, (a * e - b * d) / det];
      objLines.push('o ' + safeName(meshName, 'mesh'));
      for (var v = 0; v < count; v++) {
        var px = pos[v * 3], py = pos[v * 3 + 1], pz = pos[v * 3 + 2];
        objLines.push('v ' + fmt(world[0] * px + world[4] * py + world[8] * pz + world[12]) + ' ' +
          fmt(world[1] * px + world[5] * py + world[9] * pz + world[13]) + ' ' +
          fmt(world[2] * px + world[6] * py + world[10] * pz + world[14]));
      }
      if (uv) for (var t = 0; t < count; t++)
        objLines.push('vt ' + fmt(uv[t * 2]) + ' ' + fmt(1 - uv[t * 2 + 1]));
      if (nor) for (var n2 = 0; n2 < count; n2++) {
        var nx = nor[n2 * 3], ny = nor[n2 * 3 + 1], nz = nor[n2 * 3 + 2];
        var ox = nm[0] * nx + nm[3] * ny + nm[6] * nz;
        var oy = nm[1] * nx + nm[4] * ny + nm[7] * nz;
        var oz = nm[2] * nx + nm[5] * ny + nm[8] * nz;
        var len = Math.hypot(ox, oy, oz) || 1;
        objLines.push('vn ' + fmt(ox / len) + ' ' + fmt(oy / len) + ' ' + fmt(oz / len));
      }
      if (prim.material !== undefined && matNames[prim.material])
        objLines.push('usemtl ' + matNames[prim.material]);
      var idx;
      if (prim.indices !== undefined) idx = readAccessor(parsed, prim.indices);
      else { idx = new Float64Array(count); for (var q = 0; q < count; q++) idx[q] = q; }
      var mode = prim.mode === undefined ? 4 : prim.mode, tris = [];
      if (mode === 4) for (var k = 0; k + 2 < idx.length; k += 3) tris.push([idx[k], idx[k + 1], idx[k + 2]]);
      else if (mode === 5) for (var k2 = 0; k2 + 2 < idx.length; k2++)
        tris.push(k2 % 2 ? [idx[k2 + 1], idx[k2], idx[k2 + 2]] : [idx[k2], idx[k2 + 1], idx[k2 + 2]]);
      else if (mode === 6) for (var k3 = 1; k3 + 1 < idx.length; k3++) tris.push([idx[0], idx[k3], idx[k3 + 1]]);
      tris.forEach(function (tri) {
        var parts = tri.map(function (vi) {
          var s = String(vOff + vi);
          if (uv && nor) s += '/' + (vOff + vi) + '/' + (vOff + vi);
          else if (uv) s += '/' + (vOff + vi);
          else if (nor) s += '//' + (vOff + vi);
          return s;
        });
        objLines.push('f ' + parts.join(' '));
        totalF++;
      });
      vOff += count; totalV += count;
    }
    var nodes = j.nodes || [], visited = {};
    function walkNode(ni, parent) {
      var node = nodes[ni]; if (!node) return;
      visited[ni] = true;
      var world = matMul(parent, nodeMatrix(node));
      if (node.mesh !== undefined && j.meshes && j.meshes[node.mesh]) {
        var mesh = j.meshes[node.mesh];
        (mesh.primitives || []).forEach(function (prim, pi) {
          emitPrimitive(prim, world, (mesh.name || node.name || 'mesh') + (mesh.primitives.length > 1 ? '_' + pi : ''));
        });
      }
      (node.children || []).forEach(function (c) { walkNode(c, world); });
    }
    var IDENT = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
    var sceneDef = (j.scenes || [])[j.scene || 0];
    var roots = sceneDef && sceneDef.nodes ? sceneDef.nodes : nodes.map(function (_, i) { return i; });
    roots.forEach(function (r) { walkNode(r, IDENT); });
    if (!totalV) (j.meshes || []).forEach(function (mesh) {
      (mesh.primitives || []).forEach(function (prim) { emitPrimitive(prim, IDENT, mesh.name || 'mesh'); });
    });
    return { obj: objLines.join('\n') + '\n', mtl: mtlLines.join('\n'), textures: textures,
             vertices: totalV, faces: totalF };
  }
  var MAX_FILE_BYTES = 200 * 1024 * 1024; // 200 MB hard limit
  function isTooLarge(size) { return size > MAX_FILE_BYTES; }
  return { parseGLB: parseGLB, stats: stats, imageBytes: imageBytes, rebuildGLB: rebuildGLB, formatBytes: formatBytes, readPositions: readPositions, exportGLTF: exportGLTF, exportOBJ: exportOBJ, MAX_FILE_BYTES: MAX_FILE_BYTES, isTooLarge: isTooLarge };
});
