// Node 24. Uses the production handlers with synthetic effects; does not render React.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {stripTypeScriptTypes} from "node:module";
import {ScreenAwareness} from "../src/companion/screenAwareness.ts";

const source=readFileSync(new URL("../src/companion/CompanionChat.tsx",import.meta.url),"utf8");
const start=source.indexOf("function toggleAutoAwareness()");
const end=source.indexOf("  function newConversation()",start);
assert.ok(start>=0 && end>start);
const handlers=stripTypeScriptTypes(source.slice(start,end));
const map="A map is open showing city streets.";
const sheet="A spreadsheet is open with rows of expenses.";

function fixture() {
  const store=new ScreenAwareness(),calls=[],spoken=[];
  const state={
    AbortController,screenAwareness:store,visionRequest:{current:null},shareSession:{current:1},
    inFlight:{current:false},busy:false,speakingNow:()=>false,frames:0,analyses:0,
    screenCapture:{active:true,async captureFrame(){state.frames++;return "fake"},stop(){this.active=false}},
    analyzeScreen:async()=>{state.analyses++;return state.description},
    commentOnScreen:async(text,signal,history)=>{calls.push({text,signal,history});return "generated"},
    companionSpeak:async text=>spoken.push(text),waitForSpeech:async()=>{},
    useCompanionExpression:{getState:()=>({setState:()=>{}})},
  };
  for(const key of ["autoAwareness","screenStatus","screenError","screenPreview","visionResult","visionBusy"])
    state["set"+key[0].toUpperCase()+key.slice(1)]=value=>state[key]=value;
  const api=runInNewContext(handlers+"\n({auto:runAutomaticObservation,manual:askWhatGhostSees,toggle:toggleAutoAwareness,stop:stopScreenSharing})",state);
  return {state,store,calls,spoken,...api,observe(text){state.description=text;return api.auto()}};
}

for(const risk of [
  "The panel lists Aurora as running and Borealis as failed.",
  "A tutorial displays an example of a failed build.",
  "An example shows a terminal with a single running build.",
  "One job is running. Another is queued.",
]) test("auto suppresses and excludes earlier context: "+risk,async()=>{
  const h=fixture();
  await h.observe(map);assert.equal(h.state.frames,0);
  h.toggle();
  for(const text of [sheet,risk,map])await h.observe(text);
  assert.equal(h.calls.length,0);assert.equal(h.store.getNote(),"");
  await h.observe(sheet);
  assert.equal(h.state.frames,4);assert.equal(h.state.analyses,4);
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].text,sheet);
  assert.deepEqual(h.calls[0].history,[map]);
  assert.deepEqual(h.spoken,[]);assert.equal(h.store.getNote(),"generated");
  await h.observe(map);assert.equal(h.calls.length,1);
  h.stop();assert.deepEqual(h.store.getRecentObservations(),[]);assert.equal(h.store.getNote(),"");
});

test("a baseline-eligible status gets no earlier job context",async()=>{
  const h=fixture();h.toggle();
  await h.observe("Aurora build is running in the terminal.");
  await h.observe("Build Borealis failed.");
  assert.equal(h.calls.length,1);assert.deepEqual(h.calls[0].history,[]);
  assert.equal(h.calls[0].text,"Build Borealis failed.");
  assert.deepEqual(h.spoken,[]);
});

test("manual tutorial description still uses generated speech, isolated from automatic notes",async()=>{
  const h=fixture();h.state.description="A tutorial shows a failed build.";
  await h.manual();
  assert.equal(h.state.frames,1);assert.equal(h.calls.length,1);
  assert.equal(h.calls[0].text,h.state.description);assert.equal(h.calls[0].history,undefined);
  assert.deepEqual(h.spoken,["generated"]);assert.equal(h.store.getNote(),"");
  assert.deepEqual(h.store.getRecentObservations(),[]);
});

test("framed scenes keep a quiet generated note and exclude earlier instructional imagery",async()=>{
  const h=fixture();
  const a="The screenshot shows a weekly calendar with appointments and time slots.";
  const b="The screenshot shows an email inbox listing unread messages from clients.";
  await h.observe(a);assert.equal(h.state.frames,0);
  h.toggle();
  for(const text of [sheet,"The screenshot shows a tutorial about calendars.",a,b])
    await h.observe(text);
  assert.equal(h.state.frames,4);assert.equal(h.state.analyses,4);
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].text,b);
  assert.deepEqual(h.calls[0].history,[a]);assert.deepEqual(h.spoken,[]);
  assert.equal(h.store.getNote(),"generated");
  await h.observe(a);assert.equal(h.calls.length,1);
  h.stop();assert.deepEqual(h.store.getRecentObservations(),[]);assert.equal(h.store.getNote(),"");
});
