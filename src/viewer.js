/* glb-inspector textured viewer: builds a Three.js scene from a parsed GLB.
   Classic script (file:// safe). Requires global THREE + GlbInspector. MIT */
(function (root) {
  'use strict';
  var COMP = { 5120: [Int8Array, 1], 5121: [Uint8Array, 1], 5122: [Int16Array, 2],
               5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] };
  var NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

  function readAccessor(parsed, idx) {
    var j = parsed.json, a = j.accessors[idx];
    if (!a || a.bufferView === undefined) return null;
    var bv = j.bufferViews[a.bufferView];
    var info = COMP[a.componentType], n = NCOMP[a.type] || 1;
    var elemBytes = info[1] * n;
    var stride = bv.byteStride || elemBytes;
    var base = (bv.byteOffset || 0) + (a.byteOffset || 0);
    var bin = parsed.bin;
    if (stride === elemBytes && !a.normalized) {
      // fast path: direct view (copy if unaligned)
      var start = bin.byteOffset + base;
      if (start % info[1] === 0) return new info[0](bin.buffer, start, a.count * n);
      return new info[0](bin.slice(base, base + a.count * elemBytes).buffer);
    }
    var out = a.normalized ? new Float32Array(a.count * n) : new info[0](a.count * n);
    var dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    var max = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] || 1;
    for (var i = 0; i < a.count; i++) {
      for (var c = 0; c < n; c++) {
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
    }
    return out;
  }

  function makeTexture(parsed, texIdx, srgb, cache) {
    if (texIdx === undefined || texIdx === null) return null;
    var key = texIdx + (srgb ? ':s' : ':l');
    if (cache[key]) return cache[key];
    var j = parsed.json, tex = (j.textures || [])[texIdx];
    if (!tex || tex.source === undefined) return null;
    var im = GlbInspector.imageBytes(parsed, tex.source);
    if (!im) return null;
    var url = URL.createObjectURL(new Blob([im.bytes], { type: im.mimeType }));
    var texture = new THREE.Texture();
    texture.flipY = false; // glTF UV origin
    if (srgb && THREE.sRGBEncoding !== undefined) texture.encoding = THREE.sRGBEncoding;
    var sampler = tex.sampler !== undefined ? (j.samplers || [])[tex.sampler] : null;
    var wrap = { 33071: THREE.ClampToEdgeWrapping, 33648: THREE.MirroredRepeatWrapping, 10497: THREE.RepeatWrapping };
    texture.wrapS = wrap[sampler && sampler.wrapS] || THREE.RepeatWrapping;
    texture.wrapT = wrap[sampler && sampler.wrapT] || THREE.RepeatWrapping;
    var img = new Image();
    img.onload = function () { texture.image = img; texture.needsUpdate = true; URL.revokeObjectURL(url); };
    img.onerror = function () { URL.revokeObjectURL(url); };
    img.src = url;
    cache[key] = texture;
    return texture;
  }

  function makeMaterial(parsed, matIdx, cache) {
    var j = parsed.json;
    var m = matIdx !== undefined && j.materials ? j.materials[matIdx] : null;
    if (!m) return new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.8, metalness: 0 });
    var pbr = m.pbrMetallicRoughness || {};
    var params = {
      roughness: pbr.roughnessFactor !== undefined ? pbr.roughnessFactor : 1,
      metalness: pbr.metallicFactor !== undefined ? pbr.metallicFactor : 1,
      side: m.doubleSided ? THREE.DoubleSide : THREE.FrontSide
    };
    if (pbr.baseColorFactor) {
      params.color = new THREE.Color(pbr.baseColorFactor[0], pbr.baseColorFactor[1], pbr.baseColorFactor[2]);
      params.opacity = pbr.baseColorFactor[3] !== undefined ? pbr.baseColorFactor[3] : 1;
    }
    if (pbr.baseColorTexture) params.map = makeTexture(parsed, pbr.baseColorTexture.index, true, cache);
    if (pbr.metallicRoughnessTexture) {
      params.roughnessMap = makeTexture(parsed, pbr.metallicRoughnessTexture.index, false, cache);
      params.metalnessMap = params.roughnessMap;
    }
    if (m.normalTexture) params.normalMap = makeTexture(parsed, m.normalTexture.index, false, cache);
    if (m.emissiveTexture) params.emissiveMap = makeTexture(parsed, m.emissiveTexture.index, true, cache);
    if (m.emissiveFactor) params.emissive = new THREE.Color(m.emissiveFactor[0], m.emissiveFactor[1], m.emissiveFactor[2]);
    if (m.alphaMode === 'BLEND') params.transparent = true;
    if (m.alphaMode === 'MASK') params.alphaTest = m.alphaCutoff !== undefined ? m.alphaCutoff : 0.5;
    return new THREE.MeshStandardMaterial(params);
  }

  function buildPrimitive(parsed, prim, cache) {
    var attrs = prim.attributes || {};
    if (attrs.POSITION === undefined) return null;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(readAccessor(parsed, attrs.POSITION), 3));
    if (attrs.NORMAL !== undefined) geo.setAttribute('normal', new THREE.BufferAttribute(readAccessor(parsed, attrs.NORMAL), 3));
    if (attrs.TEXCOORD_0 !== undefined) geo.setAttribute('uv', new THREE.BufferAttribute(readAccessor(parsed, attrs.TEXCOORD_0), 2));
    if (attrs.COLOR_0 !== undefined) {
      var col = readAccessor(parsed, attrs.COLOR_0);
      var n = parsed.json.accessors[attrs.COLOR_0].type === 'VEC4' ? 4 : 3;
      geo.setAttribute('color', new THREE.BufferAttribute(col, n));
    }
    if (prim.indices !== undefined) geo.setIndex(new THREE.BufferAttribute(readAccessor(parsed, prim.indices), 1));
    if (attrs.NORMAL === undefined) geo.computeVertexNormals();
    var mat = makeMaterial(parsed, prim.material, cache);
    if (attrs.COLOR_0 !== undefined) mat.vertexColors = true;
    var mode = prim.mode === undefined ? 4 : prim.mode;
    if (mode === 0) return new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.02, vertexColors: !!attrs.COLOR_0 }));
    if (mode === 1 || mode === 2 || mode === 3) return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x333333 }));
    return new THREE.Mesh(geo, mat);
  }

  function buildModel(parsed) {
    var j = parsed.json, cache = {};
    var group = new THREE.Group();
    var nodes = j.nodes || [];
    var objects = nodes.map(function () { return new THREE.Group(); });
    nodes.forEach(function (node, i) {
      var obj = objects[i];
      if (node.matrix) obj.applyMatrix4(new THREE.Matrix4().fromArray(node.matrix));
      else {
        if (node.translation) obj.position.fromArray(node.translation);
        if (node.rotation) obj.quaternion.fromArray(node.rotation);
        if (node.scale) obj.scale.fromArray(node.scale);
      }
      if (node.mesh !== undefined && j.meshes && j.meshes[node.mesh]) {
        (j.meshes[node.mesh].primitives || []).forEach(function (prim) {
          var mesh = buildPrimitive(parsed, prim, cache);
          if (mesh) obj.add(mesh);
        });
      }
      (node.children || []).forEach(function (c) { if (objects[c]) obj.add(objects[c]); });
    });
    var sceneDef = (j.scenes || [])[j.scene || 0];
    var roots = sceneDef && sceneDef.nodes ? sceneDef.nodes : nodes.map(function (_, i) { return i; });
    var childSet = {};
    nodes.forEach(function (n) { (n.children || []).forEach(function (c) { childSet[c] = true; }); });
    roots.forEach(function (r) { if (objects[r] && !childSet[r]) group.add(objects[r]); });
    if (!group.children.length) { // fallback: every mesh once
      (j.meshes || []).forEach(function (m) {
        (m.primitives || []).forEach(function (prim) {
          var mesh = buildPrimitive(parsed, prim, cache);
          if (mesh) group.add(mesh);
        });
      });
    }
    return group;
  }

  root.GlbViewer = { buildModel: buildModel, readAccessor: readAccessor };
})(typeof self !== 'undefined' ? self : this);
