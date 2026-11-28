import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../node_modules/nexrad-level-2-data/src/classes/', import.meta.url);

function replace(file, original, replacement) {
  const path = new URL(file, root);
  const source = readFileSync(path, 'utf8');
  if (source.includes(replacement)) return;
  if (!source.includes(original)) throw new Error(`Review Level II decoder patch for ${file}`);
  writeFileSync(path, source.replace(original, replacement));
}

// Retain raw codes before scaling so 0 (below threshold) and 1 (range folded)
// stay distinguishable. This app consumes the raw field rather than the accessors.
const momentFile = 'Level2Record-31.parsers.mjs';
const start = '\t// pre-allocate the output';
const source = readFileSync(new URL(momentFile, root), 'utf8');
if (!source.includes('data.rawValues = rawValues;')) {
  const begin = source.indexOf(start);
  const end = source.indexOf('\treturn data;', begin);
  if (begin < 0 || end < 0) throw new Error('Review the Message 31 moment parser patch');
  replace(momentFile, source.slice(begin, end), '\tdata.rawValues = rawValues;\n');
}
replace(momentFile, 'first_gate: raf.readShort()', 'first_gate: raf.readSignedInt()');
replace(momentFile, 'elevation: raf.readShort(),\n\tfeedhorn_height:', 'elevation: raf.readSignedInt(),\n\tfeedhorn_height:');
replace('RandomAccessFile.mjs', 'const values = new Array(count);', 'const values = byteLength === 1 ? new Uint8Array(count) : new Uint16Array(count);');

// Emit the Emscripten binary as a Vite asset in the browser build. Node resolves
// the original path before reaching this branch.
replace('../../../@foxglove/wasm-bz2/wasm/module.js',
  'const wasmPath = require("./module.wasm");\n    return wasmPath;',
  'const wasmPath = require("./module.wasm?url");\n    return wasmPath.default || wasmPath;');
