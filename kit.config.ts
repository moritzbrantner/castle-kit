import { defineKit } from "@moritzbrantner/asset-kit-core";
import { pieces } from "./src/pieces.ts";

export default defineKit({
  name: "castle-kit",
  title: "Castle",
  budget: { triangles: 260_000, materials: 8, megabytes: 220 },
  pieces: () => pieces(process.env.KIT_ONLY ? new RegExp(process.env.KIT_ONLY) : undefined),
});
