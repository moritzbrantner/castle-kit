# Castle kit

Castles built stone by stone from a plan. Every stone knows what carries it, so a wall that is struck comes down where it has lost its footing and nowhere else.

![A northern castle on its hill](docs/castle.jpg)

**[Open the showcase](https://moritzbrantner.github.io/castle-kit/)**: move the corners of a plan, lay a wall, breach it, turn the windlass, and download any piece as GLB.

## What it does

| System | What you can rely on |
| --- | --- |
| **Castles from a plan** (`plan`, `castle`, `route`) | Give it corners, or a seed, and a height for every place on the ground. You get curtain walls that fit between their towers to the millimetre and step with the land, round or square towers, a gatehouse over a ditch, stairs, battlements, halls and a keep. A person can walk from the field over the bridge to every wall walk, through every tower. |
| **Masonry** (`masonry`, `dress`) | Coursed ashlar, squared rubble, brick on fieldstone. Joints are staggered, corners have quoins that alternate, arches have voussoirs and a key, and openings have jambs. It works on flat walls, round towers, battered feet and vaults. |
| **Structure and damage** (`structure`, `breach`, `collision`) | A stone stands while the bed under it holds its middle. An arch stands while every wedge is in place. Take stones away and the rest follows, round by round. The heap below holds as much stone as the wall is missing, with loose stone taking 1.4 times the room. |
| **Laying a wall** (`laying`) | The same beds give the order in which a mason can work, with centring under each arch until the key is in, and the load on every stone. |
| **The gate** (`gate`) | Portcullis, drawbridge and counterweight hang on one windlass. The chains keep their length at every moment. The drum's radius follows from the chain it has to take up, and the push on the crank follows from the weights. |

## Three styles, any age

![Three ages of one corner](docs/ages.jpg)

**Northern grey** is squared rubble with round towers under slate cones. **Southern sandstone** is combed ashlar with square towers on battered feet, swallowtail merlons and striped arches. **Brick order castle** stands on fieldstone, with pointed arches, stepped gables and tiled wall walks. A style is one entry in `src/style.ts`. Age runs from 0 for just built to 1 for a ruin. Walls begin to fall above 0.75.

## Use the pieces

Download the archive of the [latest release](https://github.com/moritzbrantner/castle-kit/releases/latest). `kit.json` lists every piece with its levels of detail, cost, bounds, collision, clips, licence and origin. Files are glTF 2.0 in metres, Y up, without mesh compression. Textures are KTX2 and shared by all pieces: three materials draw a whole castle.

- **Castles** come with a collision mesh, their towers, the heights of their land and every way on foot in `data.ways`. The gate is a piece of its own. Put `working-gate` at `data.gate`. It fits all three styles.
- **The working gate** has the clip `open`. Play it backwards to close the gate.
- **Walls in bodies** (`<style>-fracture-wall`) have one node for each body. `data.bodies` gives its mass, its box and what it rests on, with the area of each bed. Remove a body, drop what has lost its beds, and hand the rest to your physics engine.
- **Single towers, walls and the gatehouse** come from one castle on level ground with walks at 7 m, so they fit each other.

## Use the code

```sh
bun add "git+https://github.com/moritzbrantner/castle-kit.git#<commit>" three
```

```ts
import { castle, collision, finishFrom, land, reach, styles } from "@moritzbrantner/castle-kit";

const finish = finishFrom(await loadGlb("north-masonry-sample"));
const built = castle({ style: styles.north, seed: 4, ground: land("hill", 4), age: 0.6 }, finish);
scene.add(built.object);
const mesh = collision(built);           // for a character controller
const ways = reach(built.walkways);      // lines from the field to every node
const y = built.plan.ground(x, z);       // the earth, with the ditch and the levelled court
```

`outline` takes corners in either direction. Walls work best with corners of more than about 60 degrees and sides of more than 12 metres. The side with the gate needs about 28 metres.

To add a style, add an entry to `src/style.ts` and a set of photographs to `tools/atlas.py`. To add a piece, add an entry to `src/pieces.ts`.

## Limits

- Support is judged stone by stone in each layer of a wall. It knows beds, arches and friction, but no bending, no thrust on a buttress and no wind.
- The fall in `breach` follows one path for each stone, chosen so that it ends on the heap. Stones do not push each other on the way. Use the walls in bodies for that.
- Towers have one room at the height of the walk and a deck above it. There are no stairs inside them. The keep and the halls are empty.
- A castle needs land that a mason would accept. On slopes steeper than about one in four the walls get very high on one side.
- Ruined castles are not among the files, because of their size. Build one with `age: ages.ruined`.
- A new castle takes some seconds to build, because every stone is laid. Build it ahead of time in a game.
- The guards in the showcase are simple figures for scale. Trees more than a hundred metres away are painted cards, and the land is part of the page and not of the kit's files.

## Build it

```sh
bun install
bun run check          # types, masonry, support, routes, mechanics
bunx asset-kit all     # kit, page, pictures and archive in dist/
bunx asset-kit serve
```

## Credits

Code and models are MIT. Stone, brick, timber, slate and iron are cut from [ambientCG](https://ambientcg.com) photographs (CC0), listed in `assets/photographs.json`. Trees, bushes and guards come from releases of asset-tooling, with bark by Quaternius and twigs by Poly Haven (CC0). Skies and ground come with [asset-kit-core](https://github.com/moritzbrantner/asset-kit-core), which also makes the page, the export and the checks.
