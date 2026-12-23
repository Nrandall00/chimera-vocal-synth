// Node 24. Only local code and synthetic inputs. No app startup, React, devices or sockets.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {stripTypeScriptTypes} from "node:module";
import {chatAnswer} from "../src/companion/ghostReply.ts";
import {ScreenAwareness} from "../src/companion/screenAwareness.ts";

const read=name=>readFileSync(new URL("../src/companion/"+name,import.meta.url),"utf8");
const brain=read("brain.ts"),ui=read("CompanionChat.tsx");
function section(text,from,to){
  const i=text.indexOf(from),j=text.indexOf(to,i);
  assert.ok(i>=0 && j>i);
  return text.slice(i,j);
}
// Execute the actual vision function in the same sandbox as the handler.
const vision=read("screenVision.ts").replace("export async function","async function");
const js=stripTypeScriptTypes([
  vision,
  section(brain,"export async function commentOnScreen(","if (import.meta.env").replace("export ",""),
  section(ui,"async function askWhatGhostSees()","  function newConversation()"),
].join("\n"));
const ok=content=>({done:true,done_reason:"stop",message:{content}});
const secret="PRIVATE_FIXTURE";
const finalText="A blue square is visible.";
const fail=()=>{throw Error(secret)};
function fixture({fault="",reply=ok(finalText),pause=""}={}){
  const calls=[],logs=[],spoken=[],entered=Promise.withResolvers(),release=Promise.withResolvers();
  const state={
    AbortController,chatAnswer,MODEL:"qwen3:4b",PERSONALITY:"Synthetic",
    shareSession:{current:1},visionRequest:{current:null},inFlight:{current:false},busy:false,
    screenAwareness:new ScreenAwareness(),frames:0,speakingNow:()=>false,
    console:Object.fromEntries(["debug","log","warn","error","info"].map(k=>[k,(...xs)=>logs.push(xs)])),
    useCompanionExpression:{getState:()=>({state:state.pose,setState:x=>state.pose=x})},
    screenCapture:{active:true,stop(){this.active=false},async captureFrame(){
      state.frames++;
      if(pause==="capture"){entered.resolve();await release.promise}
      if(fault==="capture")fail();
      return "data:image/png;base64,ZmFrZQ==";
    }},
    requireMemoryOwner:()=>{if(fault==="owner")fail()},
    fetch:async(url,opts)=>{
      const arm=calls.length===0?"vision":"commentary";
      calls.push({url,signal:opts.signal,model:JSON.parse(opts.body).model});
      if(pause===arm){entered.resolve();await release.promise}
      if(fault===arm+"-transport")fail();
      const status=fault===arm+"-http"?503:200;
      return {ok:status===200,status,json:async()=>{
        if(fault===arm+"-json")fail();
        if(arm==="vision")return ok(fault==="vision-empty"?"":secret);
        return reply;
      }};
    },
    companionSpeak:async text=>{spoken.push(text);if(fault==="speech")fail()},
    waitForSpeech:async()=>{if(fault==="wait")fail()},
  };
  for(const key of ["autoAwareness","screenStatus","screenError","screenPreview","visionResult","visionBusy"])
    state["set"+key[0].toUpperCase()+key.slice(1)]=v=>state[key]=v;
  const api=runInNewContext(js+"\n({ask:askWhatGhostSees,stop:stopScreenSharing})",state);
  function check(count){
    assert.equal(state.frames,1);
    assert.deepEqual(calls.map(c=>c.model),["qwen3-vl:2b-instruct","qwen3:4b"].slice(0,count));
    for(const c of calls){assert.equal(c.url,"/ollama/api/chat");assert.equal(c.signal,calls[0].signal)}
    assert.equal(state.visionBusy,false);assert.equal(state.visionRequest.current,null);
    assert.equal(state.screenAwareness.getNote(),"");
    assert.deepEqual(state.screenAwareness.getRecentObservations(),[]);
    assert.deepEqual(logs,[]);
    assert.ok(!JSON.stringify([state.screenError,state.visionResult,spoken]).includes(secret));
  }
  return {state,calls,spoken,entered,release,...api,check};
}
test("sharing off or work pending prevents manual capture",async()=>{
  for(const key of ["off","chat","busy","vision"]){
    const h=fixture();
    if(key==="off")h.state.screenCapture.active=false;
    if(key==="chat")h.state.inFlight.current=true;
    if(key==="busy")h.state.busy=true;
    if(key==="vision")h.state.visionRequest.current=new AbortController();
    await h.ask();assert.equal(h.state.frames,0);assert.equal(h.calls.length,0);
  }
});
for(const [fault,n,pattern] of [
  ["capture",0,/capture a frame/],["vision-http",1,/vision model/],
  ["vision-transport",1,/vision model/],["vision-json",1,/vision model/],["vision-empty",1,/vision model/],
  ["owner",1,/ownership/],["commentary-transport",2,/commentary request/],
  ["commentary-http",2,/commentary request/],["commentary-json",2,/read the commentary response/],
  ["speech",2,/speech encountered/],["wait",2,/speech encountered/],
])test("fixed diagnostic for "+fault,async()=>{
  const h=fixture({fault});await h.ask();h.check(n);
  assert.match(h.state.screenError,pattern);
  const audio=fault==="speech" || fault==="wait";
  assert.equal(h.state.visionResult,audio?finalText:"");
  assert.deepEqual(h.spoken,audio?[finalText]:[]);
});
for(const [name,reply,pattern] of [
  ["draft",ok("Analysis: "+secret),/reply check/],
  ["unfinished tag",ok("<think>"+secret),/reply check/],
  ["only hidden content",ok("<think>"+secret+"</think>"),/reply check/],
  ["empty",ok("  "),/no usable text/],
  ["non-string",ok({text:secret}),/no usable text/],
  ["not done",{...ok(secret),done:false},/did not finish/],
  ["length stop",{...ok(secret),done_reason:"length"},/did not finish/],
])test("two HTTP 200s, guarded "+name,async()=>{
  assert.equal(chatAnswer(reply),"");
  const h=fixture({reply});await h.ask();h.check(2);
  assert.match(h.state.screenError,pattern);assert.equal(h.state.visionResult,"");assert.deepEqual(h.spoken,[]);
});
test("closed block with clean final answer preserves existing guard behavior",async()=>{
  for(const text of [finalText,"<think>"+secret+"</think>"+finalText]){
    const h=fixture({reply:ok(text)});await h.ask();h.check(2);
    assert.equal(h.state.screenError,"");assert.equal(h.state.visionResult,finalText);
    assert.deepEqual(h.spoken,[finalText]);
  }
});
for(const pause of ["capture","vision","commentary"])test("stop during "+pause+" suppresses late errors after restart",async()=>{
  const h=fixture({pause,fault:pause==="capture"?"capture":pause+"-json"});
  const work=h.ask();
  await Promise.race([h.entered.promise,work.then(()=>assert.fail("Expected in-flight work"))]);
  const controller=h.state.visionRequest.current;assert.ok(!controller.signal.aborted);
  h.stop();assert.ok(controller.signal.aborted);
  h.state.screenCapture.active=true;h.state.screenError="new session";h.state.visionResult="new result";
  h.release.resolve();await work;
  h.check(["capture","vision","commentary"].indexOf(pause));
  assert.equal(h.state.screenError,"new session");assert.equal(h.state.visionResult,"new result");
  assert.deepEqual(h.spoken,[]);
});
