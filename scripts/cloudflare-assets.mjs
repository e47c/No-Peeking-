import { copyFile, mkdir } from "node:fs/promises";

await mkdir("dist/legal", { recursive: true });
await Promise.all(["terms.html", "privacy.html"].map((file) => copyFile(`docs/${file}`, `dist/legal/${file}`)));
