// From the repo root: bun test tests/ghost-screen-session.test.mjs.
// Exercise actual pre-JSX handler bodies with fake state setters. No React render.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const stripTypeScriptTypes = s => new Bun.Transpiler({loader:'ts'}).transformSync(s);
import {ScreenAwareness, SCREEN_CHECK_INTERVAL} from "../src/companion/screenAwareness.ts";

const read = file => readFileSync(new URL("../src/companion/"+file,import.meta.url),"utf8");
const chat = read("CompanionChat.tsx");
const start = chat.indexOf("  useEffect(",chat.indexOf("return unsubscribe;"));
const end = chat.indexOf("  function newConversation()",start);
assert.ok(start > 0 && end > start);
const js = stripTypeScriptTypes(read("screenCapture.ts").replace("export class","class") +
  "\nconst screenCapture = new ScreenCapture();\n"+chat.slice(start,end));
function stream() {
  const track = Object.assign(new EventTarget(),{
    readyState:"live", stop(){this.readyState="ended"},
    end(){this.stop();this.dispatchEvent(new Event("ended"))},
  });
  return {track,getTracks:()=>[track],getVideoTracks:()=>[track]};
}
function harness() {
  const effects=[], log=[], spoken=[], calls=[], timers=new Set();
  const state = {autoAwareness:false,screenStatus:"off",
    AbortController,SCREEN_CHECK_INTERVAL,screenAwareness:new ScreenAwareness(),
    shareSession:{current:0},visionRequest:{current:null},inFlight:{current:false},busy:false,
    useEffect:fn=>effects.push(fn), speakingNow:()=>false,
    useCompanionExpression:{getState:()=>({state:state.pose,setState:v=>state.pose=v})},
    window:{setInterval(fn,ms){assert.equal(ms,30000);timers.add(fn);return fn},clearInterval:fn=>timers.delete(fn)},
    console:{debug:(...args)=>log.push(args),warn:(...args)=>log.push(args)},
    navigator:{mediaDevices:{getDisplayMedia(opts){
      assert.equal(opts.video,true);assert.equal(opts.audio,false);
      const request=Promise.withResolvers();calls.push(request);return request.promise;
    }}},
    document:{createElement(name){
      if(name==="video")return {paused:false,pause(){},videoWidth:640,videoHeight:480};
      assert.equal(name,"canvas");return {getContext:()=>({drawImage(){}}),toDataURL:()=>"synthetic-frame"};
    }},
    analyzeScreen:async()=>"synthetic observation",commentOnScreen:async()=>"synthetic reply",
    companionSpeak:async value=>spoken.push(value),waitForSpeech:async()=>{},
  };
  for(const key of ["autoAwareness","screenStatus","screenError","screenPreview","visionResult","visionBusy"])
    state["set"+key[0].toUpperCase()+key.slice(1)]=v=>state[key]=v;
  const api=runInNewContext(js+'\n'+
    '({screenCapture,startScreenSharing,stopScreenSharing,testScreenCapture,askWhatGhostSees,toggleAutoAwareness,runAutomaticObservation})',state);
  const unmount=effects[0]();
  async function share() {
    const source=stream(), pending=api.startScreenSharing();
    calls.at(-1).resolve(source);await pending;assert.equal(state.screenStatus,"active");return source;
  }
  return {state,api,share,calls,log,spoken,unmount,timers,schedule:effects[1]};
}
function stopped(h) {
  const s=h.state;
  assert.equal(s.screenStatus,"off");assert.equal(s.autoAwareness,false);
  assert.equal(s.screenPreview,"");assert.equal(s.visionResult,"");assert.equal(s.screenError,"");
  assert.equal(s.visionBusy,false);assert.equal(s.visionRequest.current,null);
  assert.equal(h.api.screenCapture.active,false);assert.equal(s.screenAwareness.active,false);
  assert.deepEqual(s.screenAwareness.getRecentObservations(),[]);
}
test("share and preview do not invoke analysis or speech, auto needs a separate opt-in",async()=>{
  const h=harness();stopped(h);assert.equal(h.calls.length,0);
  let count=0;h.state.analyzeScreen=async()=>{count++;return "secret"};
  await h.share();await h.api.testScreenCapture();assert.equal(h.state.screenPreview,"synthetic-frame");
  h.schedule();await h.api.runAutomaticObservation();assert.equal(h.timers.size,0);assert.equal(count,0);
  h.api.toggleAutoAwareness();const clear=h.schedule();assert.equal(h.timers.size,1);
  await h.api.runAutomaticObservation();assert.equal(count,1);assert.deepEqual(h.log,[]);
  assert.deepEqual(h.spoken,[]);clear();assert.equal(h.timers.size,0);
});
for (const browser of [true,false]) test((browser?"browser":"button")+" stop clears session data and disables auto on restart",async()=>{
  const h=harness(), s=await h.share();
  await h.api.testScreenCapture();await h.api.askWhatGhostSees();assert.equal(h.state.visionResult,"synthetic reply");
  h.api.toggleAutoAwareness();await h.api.runAutomaticObservation();
  assert.deepEqual(h.state.screenAwareness.getRecentObservations(),["synthetic observation"]);
  if(browser)s.track.end();else h.api.stopScreenSharing();
  stopped(h);assert.equal(s.track.readyState,"ended");
  await h.share();assert.equal(h.state.autoAwareness,false);s.track.end();assert.equal(h.api.screenCapture.active,true);
});
for(const reject of [true,false]) test("stale picker "+(reject?"denial":"approval")+" cannot affect replacement",async()=>{
  const h=harness(),pending=h.api.startScreenSharing();h.api.stopScreenSharing();
  const fresh=h.api.startScreenSharing(),old=stream();
  if(reject)h.calls[0].reject(Error("private"));else h.calls[0].resolve(old);
  await pending;if(!reject)assert.equal(old.track.readyState,"ended");
  assert.equal(h.state.screenStatus,"requesting");assert.equal(h.state.screenError,"");
  h.calls[1].resolve(stream());await fresh;assert.equal(h.state.screenStatus,"active");
});
for(const reject of [true,false]) test("stale preview "+(reject?"error":"image")+" discarded",async()=>{
  const h=harness(),s=await h.share(),d=Promise.withResolvers();
  h.api.screenCapture.captureFrame=()=>d.promise;const preview=h.api.testScreenCapture();
  s.track.end();await h.share();if(reject)d.reject(Error("private"));else d.resolve("private");
  await preview;assert.equal(h.state.screenPreview,"");assert.equal(h.state.screenError,"");
});
for(const auto of [true,false]) test("abort and ignore late "+(auto?"auto":"manual")+" commentary",async()=>{
  const h=harness(),s=await h.share(),d=Promise.withResolvers(),entered=Promise.withResolvers();
  h.state.commentOnScreen=(_,signal)=>{entered.resolve(signal);return d.promise};
  if(auto){h.api.toggleAutoAwareness();h.state.screenAwareness.remember("completely different");}
  const work=auto?h.api.runAutomaticObservation():h.api.askWhatGhostSees();
  const signal=await entered.promise;s.track.end();assert.ok(signal.aborted);stopped(h);
  await h.share();d.resolve("private");await work;assert.deepEqual(h.spoken,[]);
  assert.equal(h.state.visionResult,"");assert.deepEqual(h.log,[]);
});
test("automatic failure stops polling without exposing raw error or stopping shared track",async()=>{
  const h=harness();await h.share();h.api.toggleAutoAwareness();
  h.state.analyzeScreen=async()=>{throw Error("private")};await h.api.runAutomaticObservation();
  assert.equal(h.state.autoAwareness,false);assert.equal(h.state.screenAwareness.active,false);
  assert.equal(h.api.screenCapture.active,true);assert.match(h.state.screenError,/stopped/);
  assert.ok(!h.state.screenError.includes("private"));assert.deepEqual(h.log,[]);
});
test("unmount during permission selection releases delayed track",async()=>{
  const h=harness(),s=stream(),pending=h.api.startScreenSharing();h.unmount();
  h.calls[0].resolve(s);await pending;assert.equal(s.track.readyState,"ended");assert.equal(h.api.screenCapture.active,false);
});
