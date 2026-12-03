import * as THREE from 'three';

// Cheap mesh simplification by vertex clustering: every vertex snaps to the
// mean of the vertices in its cell of a grid, and triangles that collapse
// are dropped. Fast (one pass, no dependencies) and good for things seen
// from afar, like the robots in the zoo, whose CAD meshes carry far more
// detail than a few pixels can show. Detail smaller than a cell is lost.
//
// cell: grid size, in the geometry's own units.
// Flat-shaded (non-indexed) geometry stays flat; indexed geometry with
// normals stays smooth, with vertices split where normals differ a lot so
// hard edges stay hard. Other attributes (uv, colours) are dropped, so
// geometry that needs them is returned as is. Returns the input unchanged
// if simplifying wouldn't save much.
export function simplifyGeometry(geometry, cell) {
  const position = geometry.attributes.position;
  const attributes = Object.keys(geometry.attributes);
  if (attributes.some((a) => a !== 'position' && a !== 'normal')) return geometry;
  const index = geometry.index;
  const corners = index ? index.count : position.count;
  if (corners < 3 * 500) return geometry; // already light
  const smooth = !!index && !!geometry.attributes.normal;
  const normal = geometry.attributes.normal;

  geometry.computeBoundingBox();
  const { min } = geometry.boundingBox;
  const n = position.count;
  const cellOf = new Float64Array(n);
  const cells = new Map(); // cell key -> [sum x, y, z, count]
  for (let v = 0; v < n; v++) {
    const ix = Math.floor((position.getX(v) - min.x) / cell);
    const iy = Math.floor((position.getY(v) - min.y) / cell);
    const iz = Math.floor((position.getZ(v) - min.z) / cell);
    const key = (ix * 2048 + iy) * 2048 + iz;
    cellOf[v] = key;
    let c = cells.get(key);
    if (!c) cells.set(key, (c = [0, 0, 0, 0]));
    c[0] += position.getX(v); c[1] += position.getY(v); c[2] += position.getZ(v); c[3]++;
  }

  // The output vertex of each input vertex: its cell, and for smooth
  // geometry also its normal's rough direction (27 cones).
  const outOf = new Int32Array(n);
  const outs = new Map();
  const pos = [];
  const nrm = [];
  for (let v = 0; v < n; v++) {
    let key = cellOf[v];
    if (smooth) {
      key = key * 27 + (Math.round(normal.getX(v)) + 1) * 9 + (Math.round(normal.getY(v)) + 1) * 3 + Math.round(normal.getZ(v)) + 1;
    }
    let o = outs.get(key);
    if (o === undefined) {
      o = outs.size;
      outs.set(key, o);
      const c = cells.get(cellOf[v]);
      pos.push(c[0] / c[3], c[1] / c[3], c[2] / c[3]);
      if (smooth) nrm.push(0, 0, 0);
    }
    if (smooth) {
      nrm[3 * o] += normal.getX(v); nrm[3 * o + 1] += normal.getY(v); nrm[3 * o + 2] += normal.getZ(v);
    }
    outOf[v] = o;
  }

  const corner = (i) => (index ? index.getX(i) : i);
  const triangles = [];
  for (let i = 0; i + 2 < corners; i += 3) {
    const a = corner(i), b = corner(i + 1), c = corner(i + 2);
    // Collapsed: two corners in the same cell.
    if (cellOf[a] === cellOf[b] || cellOf[b] === cellOf[c] || cellOf[a] === cellOf[c]) continue;
    triangles.push(outOf[a], outOf[b], outOf[c]);
  }
  if (triangles.length > corners * 0.7) return geometry; // not worth it

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setIndex(triangles);
  if (smooth) {
    const normals = new THREE.Float32BufferAttribute(nrm, 3);
    out.setAttribute('normal', normals);
    for (let o = 0; o < normals.count; o++) {
      const len = Math.hypot(normals.getX(o), normals.getY(o), normals.getZ(o)) || 1;
      normals.setXYZ(o, normals.getX(o) / len, normals.getY(o) / len, normals.getZ(o) / len);
    }
    return out;
  }
  const flat = out.toNonIndexed();
  flat.computeVertexNormals();
  out.dispose();
  return flat;
}
