import { narrate, editMarkers } from "../app/field/narration.js";
import test from "node:test";
import assert from "node:assert/strict";
import { scriptLines, pictureChoices } from "../app/field/visuals.js";
import { experiment } from "../app/field/critic.js";
import { dialogue } from "../app/field/dialogue.js";

const shot = (id, lines=[]) => ({id, source:id, in:0, out:30, duration:30, lines});
function library(...shots) {
  return {shots:new Map(shots.map(s=>[s.id,s])), all:shots, messages:new Map(), films:[]};
}

test("two adjacent spoken phrases share a picture without moving speech or overwriting a lock", ()=>{
  const film = {speaker:"mic",voiceover:true,scenes:[
    {line:"We came,",in:0,out:1},{line:"and then we stayed.",in:1,out:4},
    {line:"Earlier.",in:4,out:6,locked:true}
  ].map(s=>({...s,shot:"mic",source:"mic"}))};
  const lines = scriptLines(film);
  const group = [{id:"street",source:"street",at:10,score:.32}];
  const result = pictureChoices(library(shot("street")),film,lines,[group,group]);
  assert.equal(result.length,2);
  assert.ok(result[0].linked);
  assert.equal(result[0].scene.out,result[1].scene.in);
  assert.deepEqual(result.map(p=>[p.scene.voice.in,p.scene.voice.out]),[[0,1],[1,4]]);
});

test("a timing copy can finish a clipped phrase and leaves locked and original scenes alone", ()=>{
  const s = {shot:"field",source:"field",in:0,out:1,cues:[[0,2,"We crossed the river."]],cueSource:"field"};
  const lib = library(shot("field"));
  const result = experiment(lib,{scenes:[s]});
  assert.equal(result.after.fast,0);
  assert.equal(result.film.scenes[0].out,2);
  assert.equal(s.out,1);
  assert.deepEqual(experiment(lib,{scenes:[{...s,locked:true}]}).edits,[]);
});

test("questions stay with their reply, respecting edit boundaries and muted source music", ()=>{
  const source = shot("river",[[2,"Where are we going?",3.4],[3.6,"Over the bridge.",5]]);
  const find = s => dialogue(library(s),new Set(),"4:5","bridge");
  assert.equal(find(source)[0].draft.scenes[0].cues.length,2);
  assert.deepEqual(find({...source,music:true}),[]);
  assert.deepEqual(find({...source,cuts:[3.5]}),[]);
});

test("a typed caption survives a new take even when it matches the script", () => {
  const picture = shot("pier");
  const take = shot("take", [[1, "The lights came on.", 3]]);
  const scene = {shot: "pier", in: 2, out: 5, line: "The lights came on.", caption: "The lights came on."};
  const next = narrate(library(picture, take), take, editMarkers({scenes: [scene]}));
  assert.equal(next.scenes[0].caption, scene.caption);
  assert.equal(next.scenes[0].voice.shot, take.id);
});

test("the trim strip frames the kept range with room either side, inside the recording", async ()=>{
  const { stripWindow } = await import("../app/field/editor.js");
  const recording = {duration:20};
  assert.deepEqual(stripWindow({in:8,out:10}, recording), {from:4, to:14, span:10});
  const start = stripWindow({in:1,out:3}, recording);
  assert.equal(start.from, 0);
  const end = stripWindow({in:12,out:19}, recording);
  assert.equal(end.to, 20);
  assert.ok(end.from <= 12 - 4);
});
