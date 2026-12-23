// Bun: bun test tests/ghost-quiet-notes.test.mjs
// Run the actual handlers with synthetic inputs. This does not mount React.
import { test, afterEach } from "bun:test"; const realNow = Date.now; afterEach(() => { Date.now = realNow; });
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const stripTypeScriptTypes = (source) => new Bun.Transpiler({ loader: "ts" }).transformSync(source);
import { runInNewContext } from "node:vm";
import { ScreenAwareness, COMMENT_COOLDOWN } from "../src/companion/screenAwareness.ts";

const src = readFileSync(new URL("../src/companion/CompanionChat.tsx",import.meta.url),"utf8");
const begin = src.indexOf("function toggleAutoAwareness()");
const end = src.indexOf("  function newConversation()",begin);
assert.ok(begin >= 0 && end > begin);
const handlers = stripTypeScriptTypes(src.slice(begin,end));
const initial = "Map with several road labels";
const changed = "Spreadsheet containing totals";
function fixture() {
  const store = new ScreenAwareness();
  const spoken = [], poses = [], comments = [];
  const state = {
    AbortController, screenAwareness:store, shareSession:{current:1}, visionRequest:{current:null},
    inFlight:{current:false}, busy:false, speakingNow:()=>false, visionResult:"prior manual answer",
    screenCapture:{active:true, captureFrame:async()=>"fake",stop(){this.active=false}},
    analyzeScreen:async()=>changed,
    commentOnScreen:async text=>{comments.push(text);return "A possible change."},
    companionSpeak:async text=>spoken.push(text),waitForSpeech:async()=>{},
    useCompanionExpression:{getState:()=>({setState:value=>poses.push(value)})},
  };
  for(const key of ["autoAwareness","screenStatus","screenError","screenPreview","visionResult","visionBusy"])
    state["set"+key[0].toUpperCase()+key.slice(1)]=v=>state[key]=v;
  const api = runInNewContext(handlers+
    "\n({auto:runAutomaticObservation,manual:askWhatGhostSees,toggle:toggleAutoAwareness,stop:stopScreenSharing})",state);
  return {store,state,spoken,poses,comments,...api};
}

test("a meaningful change produces a silent note without replacing the manual answer",async()=>{
  const h=fixture();
  h.toggle(); h.store.remember(initial); await h.auto();
  assert.deepEqual(h.comments,[changed]);
  assert.deepEqual(h.spoken,[]);
  assert.deepEqual(h.poses,[]);
  assert.equal(h.state.visionResult,"prior manual answer");
  assert.equal(h.store.getNote(),"A possible change.");
  await h.manual();
  assert.deepEqual(h.spoken,["A possible change."]);
  assert.equal(h.store.getNote(),"A possible change.");
});

test("opt-in, initial observation, duplicate suppression, busy and speech gates",async()=>{
  const h=fixture();
  let frames=0;
  h.state.screenCapture.captureFrame=async()=>{frames++;return "fake"};
  await h.auto(); h.toggle(); h.state.inFlight.current=true; await h.auto();
  h.state.inFlight.current=false; h.state.speakingNow=()=>true; await h.auto();
  assert.equal(frames,0);
  h.state.speakingNow=()=>false; await h.auto(); await h.auto();
  assert.equal(frames,2);assert.equal(h.store.getNote(),"");assert.deepEqual(h.comments,[]);
});

test("one latest note, cooldown, notification and unsubscribe",async t=>{
  let now=1000000;
  Date.now=()=>now;
  const h=fixture(),changes=[];
  const unsubscribe=h.store.subscribe(()=>changes.push(h.store.getNote()));
  h.toggle();h.store.remember(initial);await h.auto();
  now+=COMMENT_COOLDOWN-1; h.state.analyzeScreen=async()=>initial; await h.auto();
  assert.equal(h.comments.length,1);
  now++;h.state.analyzeScreen=async()=>changed;h.state.commentOnScreen=async()=>"Updated.";
  await h.auto();assert.equal(h.store.getNote(),"Updated.");
  h.toggle(); assert.equal(h.store.getNote(),""); unsubscribe();
  h.toggle();h.store.markComment("Another.");h.stop();
  assert.deepEqual(changes,["A possible change.","Updated.",""]);
  assert.equal(h.store.getNote(),"");assert.deepEqual(h.spoken,[]);
});

for (const mode of ["disable","stop","failure"]) test(mode+" clears the note and temporary context",async()=>{
  const h=fixture();h.toggle();h.store.remember(initial);await h.auto();
  assert.ok(h.store.getNote());
  if(mode==="disable")h.toggle();
  if(mode==="stop")h.stop();
  if(mode==="failure"){h.state.analyzeScreen=async()=>{throw Error("synthetic")};await h.auto()}
  assert.equal(h.store.active,false);assert.equal(h.store.getNote(),"");
  assert.deepEqual(h.store.getRecentObservations(),[]);
  assert.equal(h.state.visionResult,mode==="stop"?"":"prior manual answer");
});

for(const mode of ["restart","chat","speech"])test("late commentary discarded on "+mode,async()=>{
  const h=fixture(), entered=Promise.withResolvers(), delayed=Promise.withResolvers();
  h.state.commentOnScreen=()=>{entered.resolve();return delayed.promise};
  h.toggle();h.store.remember(initial);const work=h.auto();await entered.promise;
  if(mode==="restart"){h.toggle();h.toggle()}
  if(mode==="chat")h.state.inFlight.current=true;
  if(mode==="speech")h.state.speakingNow=()=>true;
  delayed.resolve("stale");await work;
  assert.equal(h.store.getNote(),"");assert.deepEqual(h.spoken,[]);
  assert.equal(h.state.visionResult,"prior manual answer");
});
