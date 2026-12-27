const test=require('node:test'),assert=require('node:assert'),fs=require('node:fs'),path=require('node:path');
const G=require('../src/glb.js');
function makeGLB(){ // one triangle, one fake png image
 const pos=new Float32Array([0,0,0, 1,0,0, 0,1,0]); const img=new Uint8Array([137,80,78,71,1,2,3,4]);
 const bin=new Uint8Array(pos.byteLength+img.length); bin.set(new Uint8Array(pos.buffer),0); bin.set(img,pos.byteLength);
 const json={asset:{version:'2.0',generator:'test'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0,name:'n'}],
  meshes:[{name:'tri',primitives:[{attributes:{POSITION:0},material:0}]}],
  materials:[{name:'mat'}],images:[{name:'tex',mimeType:'image/png',bufferView:1}],
  animations:[{name:'wave',channels:[],samplers:[]}],
  accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]}],
  bufferViews:[{buffer:0,byteOffset:0,byteLength:pos.byteLength},{buffer:0,byteOffset:pos.byteLength,byteLength:img.length}],
  buffers:[{byteLength:bin.length}]};
 const jb=new TextEncoder().encode(JSON.stringify(json)); const jp=(4-jb.length%4)%4,bp=(4-bin.length%4)%4;
 const out=new Uint8Array(12+8+jb.length+jp+8+bin.length+bp),dv=new DataView(out.buffer);
 dv.setUint32(0,0x46546c67,true);dv.setUint32(4,2,true);dv.setUint32(8,out.length,true);
 dv.setUint32(12,jb.length+jp,true);dv.setUint32(16,0x4e4f534a,true);out.set(jb,20);
 for(let i=0;i<jp;i++)out[20+jb.length+i]=32;
 const bo=20+jb.length+jp;dv.setUint32(bo,bin.length+bp,true);dv.setUint32(bo+4,0x004e4942,true);out.set(bin,bo+8);
 return out;
}
test('parse + stats',()=>{const p=G.parseGLB(makeGLB()),s=G.stats(p);
 assert.equal(s.triangles,1);assert.equal(s.vertices,3);assert.deepEqual(s.meshes,['tri']);
 assert.deepEqual(s.animations,['wave']);assert.equal(s.textures[0].bytes,8);
 assert.deepEqual(s.boundingBox.size,[1,1,0]);});
test('bad magic throws',()=>assert.throws(()=>G.parseGLB(new Uint8Array(24))));
test('rebuild with smaller image stays valid',()=>{const p=G.parseGLB(makeGLB());
 const out=G.rebuildGLB(p,{0:{bytes:new Uint8Array([255,216,255]),mimeType:'image/jpeg'}});
 const s=G.stats(G.parseGLB(out));assert.equal(s.triangles,1);assert.equal(s.textures[0].mimeType,'image/jpeg');
 assert.equal(s.textures[0].bytes,3);});
test('readPositions',()=>{const pts=G.readPositions(G.parseGLB(makeGLB()),100);assert.equal(pts.length,9);});
test('real GLB if present',()=>{const f=path.join(__dirname,'..','..','main-character-hunyuan.glb');
 if(!fs.existsSync(f))return; const s=G.stats(G.parseGLB(fs.readFileSync(f)));
 assert.ok(s.triangles>1000);assert.ok(s.textures.length>=1);});
test('200 MB limit',()=>{assert.equal(G.MAX_FILE_BYTES,200*1024*1024);
 assert.equal(G.isTooLarge(200*1024*1024),false);
 assert.equal(G.isTooLarge(200*1024*1024+1),true);});
test('export GLTF embedded',()=>{const p=G.parseGLB(makeGLB());
 const j=JSON.parse(G.exportGLTF(p));
 assert.ok(j.buffers[0].uri.startsWith('data:application/octet-stream;base64,'));
 assert.equal(Buffer.from(j.buffers[0].uri.split(',')[1],'base64').length,j.buffers[0].byteLength);
 assert.ok(j.images[0].uri.startsWith('data:image/png;base64,'));
 assert.equal(j.images[0].bufferView,undefined);});
test('export OBJ + MTL',()=>{const p=G.parseGLB(makeGLB());
 const o=G.exportOBJ(p,null,'model');
 assert.equal(o.vertices,3);assert.equal(o.faces,1);
 assert.equal((o.obj.match(/^v /gm)||[]).length,3);
 assert.equal((o.obj.match(/^f /gm)||[]).length,1);
 assert.ok(o.obj.includes('mtllib model.mtl'));assert.ok(o.mtl.includes('newmtl mat'));});
