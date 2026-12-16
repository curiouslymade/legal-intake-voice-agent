// A scripted call for the preview. All names are fictitious.
// [[key|words]] underlines the words as they are spoken, then runs on[key].
// Each step is a method of the call page and its arguments, so a live call can
// drive the page with the same steps. `settled` waits for the form to catch up.
const CODE = "482719";

export const SAMPLE_CALL = [
  { who: "agent", say: "Hello, you’ve reached {name}. I’m an AI assistant. What’s happened?" },
  {
    who: "caller",
    say: "Hi. I got knocked off my bike in September and broke my wrist, so I was [[story|off work for six weeks]]. And then [[sacked|Redfern Retail sacked me]] for it.",
    on: {
      story: [["answer", "YOU-05", "Sacked after a bike accident"]],
      sacked: [
        ["answer", "YOU-06", "Redfern Retail Ltd"],
        ["matter", "employment"],
        ["answer", "EMP-01", "Employee"],
        ["answer", "EMP-02", "Redfern Retail Ltd"],
        ["answer", "EMP-04", "Dismissed"],
        ["answer", "EMP-05", "Sacked for sickness absence"],
      ],
    },
  },
  {
    who: "agent",
    say: "I’m sorry, that’s a lot at once. If you have a screen nearby, open our web page and enter [[code|four eight two, seven one nine]]. You can watch your form there, and fix anything I mishear.",
    on: { code: [["enterCode", CODE]] },
  },
  { who: "caller", say: "Oh, that’s handy. I can see it." },
  { who: "agent", say: "What’s your name, and how can we reach you?", asking: "YOU-01" },
  {
    who: "caller",
    say: "It’s [[name|Chloe Evans]], just for me. [[phone|07700 900123]], or [[email|chloe.evans@example.com]].",
    on: {
      name: [["answer", "YOU-01", "Chloe Evens"]], // misheard, so that the caller can correct it
      phone: [["answer", "YOU-02", "07700 900123"], ["answer", "YOU-04", "Themselves"]],
      email: [["answer", "YOU-03", "chloe.evans@example.com"]],
    },
    then: [["retype", "YOU-01", "Chloe Evans"]],
  },
  { who: "agent", settled: true, say: "When did Redfern Retail tell you?", asking: "EMP-06" },
  {
    who: "caller",
    say: "It was [[first|the thirty-first of October]]. No, sorry, [[fixed|the thirtieth]]. They sent a letter.",
    on: { first: [["answer", "EMP-06", "31 October"]], fixed: [["answer", "EMP-06", "30 October 2026"]] },
  },
  { who: "agent", say: "What was your job there, and when did you start?", asking: "EMP-03" },
  {
    who: "caller",
    say: "[[job|Store supervisor]]. I’d been there since June 2023.",
    on: { job: [["answer", "EMP-03", "Store supervisor, June 2023"]] },
  },
  { who: "agent", say: "Has anyone contacted ACAS, or offered you any payment?", asking: "EMP-07" },
  {
    who: "caller",
    say: "Oh, hang on, I just need to",
  },
  { drop: "The line goes dead", back: "Chloe rings back" },
  { who: "agent", say: "Hello again, this is the {name} AI assistant. It looks like we were cut off. Is that Chloe?" },
  { who: "caller", say: "Yes! Sorry, I put the phone down by accident.", then: [["welcomeBack"]] },
  { who: "agent", say: "Welcome back, Chloe. You don’t need to start again. Has anyone contacted ACAS, or offered you any payment?", asking: "EMP-07" },
  {
    who: "caller",
    say: "[[no|No, not yet]]. Should I have? And [[none|no offer]]. I have [[appeal|put in an appeal]], though.",
    on: { no: [["answer", "EMP-07", "Not yet"]], none: [["answer", "EMP-10", "No offer"]], appeal: [["answer", "EMP-08", "Appeal sent, no reply yet"]] },
  },
  { who: "agent", say: "I can’t advise on that, but the team will know you asked. What would you like to happen?", asking: "EMP-14" },
  { who: "caller", say: "Honestly? [[want|My job back]]. Or some compensation.", on: { want: [["answer", "EMP-14", "Job back, or compensation"]] } },
  { who: "agent", say: "And the accident. Was that a driver’s fault?" },
  {
    who: "caller",
    say: "Yes, [[crash|a car pulled out on me]]. It was the second of September.",
    on: {
      crash: [
        ["matter", "other"],
        ["answer", "OTH-01", "Personal injury"],
        ["answer", "OTH-02", "Car pulled out on cyclist. Broken wrist"],
        ["answer", "OTH-03", "Accident 2 September 2026"],
      ],
    },
  },
  {
    who: "agent",
    say: "So Redfern Retail dismissed you on the thirtieth of October for being off sick, after a car knocked you off your bike. Have I got that right, and is there anything to add?",
  },
  { who: "caller", say: "That’s right, and [[dates|no, nothing else]].", on: { dates: [["answer", "YOU-07", "None", "", true]] } },
  {
    who: "agent",
    say: "I’ve passed the dismissal to our employment team, and the accident to client services. You’d normally hear within one working day. Take care of that wrist.",
    then: [["sent", "employment", true], ["sent", "other"]],
  },
];
