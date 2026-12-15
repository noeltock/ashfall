// Compare the same exported edit across runs. Input is a handoff JSON
// draft or a folder of them. No media access or running server is required.
import fs from "node:fs";
import path from "node:path";
import { measures, changes } from "../app/field/benchmark.js";

function read(file) {
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  if (d.kind !== "film" || !Array.isArray(d.scenes)) throw new Error("Expected a film draft in " + file);
  return d;
}

const [source, against] = process.argv.slice(2);
if (!source) throw new Error("Supply a film JSON file or folder, optionally followed by a baseline file or folder.");
const folder = fs.statSync(source).isDirectory();
const files = folder ? fs.readdirSync(source).filter(f => f.endsWith(".json")).sort().map(f => path.join(source,f)) : [source];
const results = files.map(file => {
  const film = read(file);
  const base = against && read(folder ? path.join(against, path.basename(file)) : against);
  return { film: film.title, id: film.id, revision: film.rev, edit: measures(film),
    baseline: base ? measures(base) : undefined, changes: base ? changes(base, film) : undefined };
});
console.log(JSON.stringify(results, null, 2));
