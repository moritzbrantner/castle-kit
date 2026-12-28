# Castle kit

- `src/` holds the systems. `masonry` lays stones into walls, `structure` knows what carries them, `plan` places a castle on its land, `castle` builds it, `route` and `collision` say where people walk, `breach` and `laying` take a wall down and put it up, `gate` works the drawbridge. No system may import from `site/`.
- A wall is a flat sheet of stones: `u` along it, `v` up, `d` out of its face. A `Frame` bends that sheet round a tower, over a vault or along a floor. Never place a stone in world coordinates.
- Everything follows from the seed and the options. Motion is a closed function of time. Do not keep state from frame to frame: scenes are scrubbed, reversed and photographed.
- `Dress.detail` runs from 2 (relief in the mesh) over 1 and 0 to -1 (tiling wall texture for distance). A new part has to work at all of them. `test/levels.ts` compares the average colours of a piece's levels from each side. `SHOW=1` prints them. `atlas.json` holds the average colour of every cell.
- A new way through a castle needs an edge in `route.ts`. `test/castle.test.ts` then walks it with rays through the finished stones and through the collision mesh.
- Three materials draw everything: `stone`, `wall` and `works`. Which cell of the atlas a stone wears is decided in `surface.ts` and `dress.ts`. All three styles have to look right.
- `tools/atlas.py` cuts the atlases from ambientCG photographs (CC0) and writes `assets/textures` and `assets/atlas.json`. It needs Python with Pillow and numpy, and `ktx`.
- `bun run check`, then `bunx asset-kit all`. `KIT_ONLY="^north-(keep|hall)"` builds a few pieces only. The scenes need `<style>-masonry-sample`.
- Look at the pictures in `dist/shots`, in all three styles: `bunx asset-kit shots castle --query "style=south&view=road"`. `cam=x,y,z,x,y,z,fov` sets a free view.
- The kit publishes masonry, timber and iron only. Plants and people belong to other kits. What a scene needs beside a castle is made in `site/` and is not exported.
- The release `sources-v1` holds archives that the first release of the kit was built from. Never replace or delete it.
