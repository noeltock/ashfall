import { ref, select, dayOf } from "./library.js";
import { reading } from "./motion.js";

// Work from timed words, independent of the picture model. A question and
// the exchange that follows it stay together even when the camera moves.
const usable = ([start,text,end],shot) => start>=shot.in && end<=shot.out && end-start>=.32 &&
  end-start<=7 && typeof text==="string" && text.length<=110 && /[a-z]/i.test(text) &&
  !/[<>]|https?:|[\u0400-\u04ff]/i.test(text) && text.length<=Math.max(24,(end-start)*21);
const question = /^(?:who|which|when|what|how|where|can|will|do|is|are|did|does|was|could|why|have)\b/i;

function exchanges(shot) {
  const lines = shot.lines || [];
  const picks = [];
  for (const [i,line] of lines.entries()) {
    if (!usable(line,shot) || !line[1].includes("?") || line[1].length<8 || !question.test(line[1])) continue;
    const [start] = line;
    const block = [line];
    for (const next of lines.slice(i+1,i+8)) {
      const gap = next[0]-block.at(-1)[2];
      if (gap>1.1 || gap<-.02 || next[2]-start>10 || !usable(next,shot) ||
          shot.cuts?.some(t=>t>start && t<next[2])) break;
      block.push(next);
    }
    if (block.length<2 || block[1][1].endsWith("?") || block.at(-1)[2]-start<1.5) continue;
    const lo = Math.max(shot.in,lines[i-1]?.[2] || 0,start-.32,...(shot.cuts||[]).filter(t=>t<=start));
    const end = block.at(-1)[2];
    const hi = Math.min(shot.out,lines[i+block.length]?.[0] ?? Infinity,end+1.15,...(shot.cuts||[]).filter(t=>t>=end));
    if (lo>start || hi<end || picks.at(-1)?.out>lo) continue;
    const scene = select(shot,+lo.toFixed(3),+hi.toFixed(3));
    const cues = [];
    for (const [j,[a,t,b]] of block.entries()) {
      const prev = cues.at(-1);
      const end = Math.min(block[j+1]?.[0] ?? hi, Math.max(b,a+t.length/17));
      if (prev && a-prev[1]<.3 && (prev[1]-prev[0]<1.1 || end-a<.95) &&
          end-prev[0]<3.6 && prev[2].length+t.length<55) {
        prev[1] = end;
        prev[2] += " "+t;
      } else cues.push([a,end,t]);
    }
    if (cues.some(([a,b,t])=>t.length>(b-a)*18)) continue;
    scene.cues = cues;
    scene.cueSource = ref(shot);
    scene.line = block.map(t=>t[1]).join(" ");
    scene.basis = "Timed speech";
    picks.push(scene);
  }
  return picks;
}

export function dialogue(lib, ready, ratio, query="") {
  const chosen = new Set(lib.films.flatMap(f=>(f.board?.moments || []).map(m=>m.source)));
  const candidates = [];
  const seen = new Set();
  for (const shot of lib.all) {
    if (shot.story || shot.music || !shot.lines?.length || shot.kind==="Audio" ||
        (shot.rec && !ready.has(ref(shot))) || seen.has(ref(shot))) continue;
    const sections = exchanges(shot);
    if (!sections.length) continue;
    seen.add(ref(shot));
    const message = lib.messages.get(shot.message);
    const words = query.toLowerCase().trim().split(/\s+/);
    const options = sections.map((first,i)=>{
      const second = sections[i+1];
      const pair = second && second.in-first.out<50;
      const scenes = pair ? [first,second] : [first];
      const text = [shot.place,shot.title,dayOf(shot),...scenes.map(s=>s.line)].join(" ").toLowerCase();
      if (!words.every(w=>text.includes(w))) return null;
      const pace = (reading(shot,first.in,first.out)?.penalty || 0);
      const score = (pair ? 4 : 0) + (chosen.has(ref(shot)) ? 0 : 2) + Math.min(5,first.cues.length)*.55 +
        (message ? 1 : 0) + (/^(?:what|how|where|who|why)\b/i.test(first.line) ? 2 : 0) - pace;
      return {score,scenes};
    }).filter(Boolean).sort((a,b)=>b.score-a.score);
    if (!options.length) continue;
    const {score,scenes} = options[0];
    const title = scenes[0].line.split("?")[0]+"?";
    const brief = scenes.map(s=>s.line).join("\n\n");
    const draft = {title,brief,type:"Footage",ratio:shot.frameInfo?.aspect<.74 ? "9:16" :
      shot.frameInfo?.aspect>1.5 ? "16:9" : ratio,scenes:scenes.map((s,i)=>({...s,beat:i ? "Scene" : "Hook"})),
      pool:[shot.id],messages:message ? [message.id] : [],draftSpeech:true};
    const lead = {title:[dayOf(shot),shot.place,shot.file || shot.title].filter(Boolean).join(" · "),
      shots:[shot],messages:message ? [message] : []};
    candidates.push({score,lead,draft,result:{books:[],dialogue:true}});
  }
  return candidates.sort((a,b)=>b.score-a.score);
}
