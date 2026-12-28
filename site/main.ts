import { showcase } from "@moritzbrantner/asset-kit-core/stage";
import { scenes } from "./scenes.ts";

await showcase({
  title: "Castle",
  tagline: "Walls laid stone by stone. Every stone knows what carries it.",
  repository: "https://github.com/moritzbrantner/castle-kit",
  theme: { accent: "#c9a45c", paper: "#1b1c1e", ink: "#ece7dc" },
  scenes,
});
