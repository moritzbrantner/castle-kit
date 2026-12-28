import { defineKit, type Source } from "@moritzbrantner/asset-kit-core";
import { pieces } from "./src/pieces.ts";

const kept = (name: string, sha256: string, textures: string, publish: string, family = "Landscape of the showcase", prefix = `${name}.kit.`): Source => ({
  name, url: `${process.env.KIT_SOURCES ?? "https://github.com/moritzbrantner/castle-kit/releases/download/sources-v1"}/${name}.tar`, sha256, license: textures ? "MIT AND CC0-1.0" : "MIT",
  credit: `Moritz Brantner, asset-tooling release ${name} of 2026${textures ? `, with ${textures}` : ""}`, family, publish: publish.split(" ").map((k) => prefix + k),
});
export default defineKit({
  name: "castle-kit",
  title: "Castle",
  sources: [
    kept("greyhaven-trees", "894cb77711a80f2177f48f960d2928a39064840e684045fa83287697ba9740fd", "bark by Quaternius (CC0)", "oak beech beech-2 birch"),
    kept("greyhaven-pines", "18023c8f334d61a61811f3db6945f950c7639eec61bb67c11cc667706c0e2ff6", "bark by Quaternius and twigs by Poly Haven (CC0)", "spruce scots-pine"),
    kept("woodland-bushes", "e22bf8769f6b1d9f93b25fbfa2742955b298ec35dd8ea81b1f059d3a43d81749", "", "hawthorn-1 hazel-1 juniper-1 bramble-1"),
    kept("siege-garrison", "131efd4ba04ae28f173c594ffb0c9e8aaa61c12a0651df55667d5061b7c9f6ef", "", "person.guard person.archer person.crew-1", "People for scale", "siege-garrison."),
  ],
  budget: { triangles: 260_000, materials: 8, megabytes: 220 },
  pieces: () => pieces(process.env.KIT_ONLY ? new RegExp(process.env.KIT_ONLY) : undefined),
});
