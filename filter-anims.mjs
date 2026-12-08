import { NodeIO } from '@gltf-transform/core';

const [input, output, ...keep] = process.argv.slice(2);
if (!input || !output || !keep.length) {
  console.error('usage: node filter-anims.mjs input output clip1 clip2 ...');
  process.exit(1);
}
const io = new NodeIO();
const doc = await io.read(input);
const root = doc.getRoot();
const keepSet = new Set(keep);
let removed = 0;
for (const animation of root.listAnimations()) {
  if (!keepSet.has(animation.getName())) {
    animation.dispose();
    removed += 1;
  }
}
await io.write(output, doc);
console.log(JSON.stringify({ input, output, kept: keep, removed }));
