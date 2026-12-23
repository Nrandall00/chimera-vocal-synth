import { test } from "node:test";
import { strictEqual as eq, deepStrictEqual as same } from "node:assert";
import { ScreenAwareness, SCREEN_CHECK_INTERVAL, COMMENT_COOLDOWN } from "../src/companion/screenAwareness.ts";

const map = "A map is open showing city streets.";
const sheet = "A spreadsheet is open with rows of expenses.";
const running = "A build is still running in the terminal.";
const done = "The build finished successfully in the terminal.";
const mixed = "Aurora is running. Borealis failed.";
const tutorial = "A tutorial shows how to interpret a build failure.";
const ambiguous = [
  mixed, tutorial, "Aurora: running | Borealis: failed",
  "One process is running while another has stopped.",
  "The dashboard shows two jobs. Only Aurora is running.",
  "Aurora and Borealis are running.", "Several builds appear in the terminal.",
  "An example panel displays Build failed.", "A walkthrough of deployment logs.",
  "A screenshot shows a failed test.", "Documentation shows a running job.",
  "The terminal contains “Build failed”.", "The task may have failed.",
  "No build failed.", "An error from a previous run.", "The terminal shows a retry or cancel button.",
];

// Independent copy of the baseline eligibility calculation for the finite matrix.
function baseline(a: string,b: string){
  const tokens=(s:string)=>new Set(s.toLowerCase().replace(/[^\w\s]/g,"").split(/\s+/).filter(Boolean));
  const x=tokens(a),y=tokens(b);
  return x.size>0 && y.size>0 && 2*[...x].filter(t=>y.has(t)).length/(x.size+y.size)<0.65;
}

test("mixed, instructional and ambiguous examples veto either side of a comparison",()=>{
  const s=new ScreenAwareness();
  for(const text of ambiguous){
    eq(baseline(map,text),true,text);
    eq(s.hasMeaningfulChange(map,text),false,text);
    eq(s.hasMeaningfulChange(text,map),false,text);
  }
});

test("ordinary view changes and clear current-only outcomes retain the baseline decision",()=>{
  const s=new ScreenAwareness();
  for(const [a,b] of [[sheet,map],[running,done],["A code editor displays TypeScript source.","A video meeting shows several participants."]]){
    eq(s.hasMeaningfulChange(a,b),true,a);
    eq(baseline(a,b),true);
  }
  eq(s.hasMeaningfulChange(undefined,map),false);
  eq(s.hasMeaningfulChange(map,map),false);
});

test("no new eligibility on the synthetic cross product, including baseline misses",()=>{
  const s=new ScreenAwareness();
  const cases=[...ambiguous,map,sheet,running,done,"","A terminal shows a running build.","A terminal shows a failed build."];
  for(const a of cases)for(const b of cases)
    if(!baseline(a,b))eq(s.hasMeaningfulChange(a,b),false,a+" -> "+b);
});

test("no status continuity, even for matching process names; no replay across risky context",()=>{
  const s=new ScreenAwareness();
  for(const last of ["Build Aurora is running.","Build Borealis is running.","Aurora failed.",mixed,tutorial]){
    same(s.commentaryContext("Build Aurora failed.",[map,last]),[]);
    same(s.commentaryContext(map,[sheet,last]),[]);
    same(s.commentaryContext(map,["Earlier.",last,sheet]),[sheet]);
  }
  same(s.commentaryContext(sheet,["a","b","c","d","e"]),["b","c","d","e"]);
});

test("volatile observations, prior note and cooldown remain independent of veto",()=>{
  const s=new ScreenAwareness();s.start();s.markComment("existing");
  for(const text of ["old",map,mixed,tutorial,sheet,done])s.remember(text);
  const before=s.getRecentObservations();
  same(before,[map,mixed,tutorial,sheet,done]);
  same(s.commentaryContext(map,before),[]);
  same(s.getRecentObservations(),before);
  eq(s.getNote(),"existing");eq(s.canComment(),false);
  eq(SCREEN_CHECK_INTERVAL,30000);eq(COMMENT_COOLDOWN,300000);
  s.stop();same(s.getRecentObservations(),[]);eq(s.getNote(),"");
});

const calendar = "a weekly calendar with appointments and time slots.";
const inbox = "an email inbox listing unread messages from clients.";
const frames = ["The screenshot shows ", "This screenshot displays ", "A screenshot depicts "];

test("neutral framing preserves ordinary baseline switches in either direction", () => {
  const s = new ScreenAwareness();
  for (const frame of frames) {
    const a = frame + calendar, b = frame + inbox;
    for (const [left, right] of [[a,b],[b,a],[calendar,b],[a,inbox]]) {
      eq(baseline(left,right), true);
      eq(s.hasMeaningfulChange(left,right), true, left);
      same(s.commentaryContext(right,[left]), [left]);
    }
    // Keep the original words in the overlap calculation.
    const short = frame + "a calendar.";
    eq(baseline(short,frame + "a mailbox."), false);
    eq(s.hasMeaningfulChange(short,frame + "a mailbox."), false);
    eq(s.hasMeaningfulChange(a,a), false);
  }
});

test("framing cannot launder examples, quoted imagery, ambiguity or status cues", () => {
  const s = new ScreenAwareness();
  const risky = [
    "An example screenshot shows an inbox.",
    "A document contains a screenshot showing a calendar.",
    "The screenshots show calendars.",
    "The screenshot shows ",
    ...frames.flatMap(frame => [
      ...ambiguous, "an example of an inbox.", "a tutorial on calendar views.",
      "a guide to reading email.", "a screenshot of a calendar.",
      "an embedded image of an inbox.", "a sample schedule.",
      "«weekly calendar».", "a screen shot of an inbox.", "‘weekly calendar’.", '"an inbox".', "a quoted list of events.",
      "a mock calendar.", "a simulated mailbox.", "possibly an email inbox.",
      "Aurora is running and Borealis failed.", "a failed test.", "a running build.",
    ].map(body => frame + body)),
  ];
  for (const text of risky) {
    eq(s.hasMeaningfulChange(map,text), false, text);
    eq(s.hasMeaningfulChange(text,map), false, text);
    same(s.commentaryContext(map,[sheet,text]), [], text);
    same(s.commentaryContext(text,[map]), [], text);
  }
});
