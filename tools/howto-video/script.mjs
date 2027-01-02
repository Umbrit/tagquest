// The words of the how-to-play video. One entry per chapter; each line is said in one go.
//
//   [[cue]]         a moment the pictures wait for (scenes.ts uses them by name). It sits before a word.
//   {thirty|30}     said "thirty", shown as "30" in the captions.
//   { how, text }   a line in one of the narrator's other moods: hype, hush or calm (voice.json). Plain lines are a chat.
//   { text, gap }   a line followed by a pause other than the usual one, in seconds.
//
// Write it the way you'd say it to a mate. Instructions read out as instructions sound like a robot, whoever says them.
// Every rule said here has to match the app: src/engine/room.ts (RULES), src/engine/settings.ts (MODES).

export const CHAPTERS = [
  {
    id: 'welcome',
    title: 'Welcome',
    lead: 1.5,
    lines: [
      { how: 'hype', text: "Hey, welcome to Tag Quest! It's tag, but in real life, out in the park, [[ref]]and your phone's the referee." },
      "[[six]]These six are about to play a full game. Watch how they get on, and you'll be ready for your first one.",
    ],
  },
  {
    id: 'quick',
    title: 'The game in 30 seconds',
    lines: [
      "Okay, first, here's the whole game in {thirty|30} seconds.",
      '[[split]]The app splits you into runners, and taggers. [[hide]]Runners get a head start, so go on, run and hide! [[hunt]]And then, the taggers come looking.',
      { how: 'hype', text: "[[tag]]Get tagged, and you're out!", gap: 0.75 },
      "[[ping]]Every few minutes, the runners flash up on the taggers' map. [[zone]]And the play area keeps on shrinking, so you can't just hide in one place forever.",
      "[[win1]]If the taggers catch everyone, they win. [[win2]]But if even one runner's still free when the time runs out? [[over]]The runners win!",
      { text: "[[go]]Got it? Right, let's do it step by step.", gap: 0.5 },
    ],
  },
  {
    id: 'setup',
    title: 'Start a game',
    tail: 1,
    lines: [
      "[[host]]So, one person hosts. Today, that's Maya. [[tap]]You just tap Host a game, [[code]]and there you go, you get a code.",
      "[[join]]Everyone else types that code on their own phone, [[qr]]or scans the host's QR code. [[free]]And it runs in your browser, so there's nothing to install, and no account to make.",
      "[[lobby]]Now you're all in the lobby, and the host gets to pick the rules.",
      "[[mode]]First, the mode. Classic's the best one to start with. [[taggers]]Then, the taggers! [[pick]]The app can pick them at [[drawn]]random, [[choose]]or you can choose. If there's {six|6} of you, {two|2} taggers works really well.",
      { text: "[[zone]]Next up, the zone. That's your play area. [[move]]Tap the map to move it, [[size]]and change the size to fit your park.", gap: 0.7 },
      '[[nogo]]Is there a road in there? Or a lake? Just mark it as a no-go area, [[nogo2]]and phones buzz if anyone walks in.',
      '[[rules]]And in the rules, you can change how long you play for. The standard game is {thirty|30} minutes.',
      { how: 'hype', text: '[[start]]Everybody ready? [[press]]Tap Start!' },
    ],
  },
  {
    id: 'roles',
    title: 'Runner or tagger?',
    lines: [
      { how: 'hush', text: "Okay, so your phone tells you which side you're on. [[maya]]Maya's a runner. [[kai]]And Kai? Kai's a tagger." },
      { how: 'hype', text: "[[run]]Runners, you've got {two|2} minutes to run and hide! [[wait]]Taggers, you wait at the start. And no peeking!" },
    ],
  },
  {
    id: 'screen',
    title: "What's on your screen",
    lines: [
      "While they're hiding, let's have a quick look at the screen.",
      { text: '[[you]]So, this is you.', gap: 0.6 },
      "[[ring]]The ring around you? That's the zone. Stay inside it!",
      "[[clock]]This is how much time's left. [[pingin]]This one counts down to the next ping, [[shrinkin]]and this one's for the next time the zone shrinks.",
      '[[free]]And here, you can see how many runners are still free.',
      { how: 'hush', text: "[[mates]]You can see your own team on the map. [[nosee]]But runners can't see the taggers. [[look]]So keep looking around you!" },
    ],
  },
  {
    id: 'pings',
    title: 'Pings',
    lines: [
      { how: 'hype', text: "[[hunt]]Okay, the head start's over, so the hunt is on! [[comes]]And here comes the first ping.", gap: 1.3 },
      { how: 'hype', text: "[[buzz]]Every runner's phone buzzes, [[seen]]and the taggers see where each runner was, right at that moment.", gap: 0.6 },
      "[[snap]]But it's only a snapshot, it doesn't follow you. [[move]]So as soon as you get pinged? Move!",
      { how: 'hush', text: '[[ava]]Ava runs to the spot where Leo was. [[gone]]But Leo? Long gone.', gap: 0.7 },
      "[[every]]You'll get a ping every {four|4} minutes. [[rush]]And then, for the last {five|5} minutes? Every single minute.",
    ],
  },
  {
    id: 'tag',
    title: 'Tagging',
    lines: [
      { how: 'hype', text: "[[chase]]Ooh, Kai's spotted Sam!", gap: 1.7 },
      "[[touch]]Now, to tag a runner, you've got to touch them for real. Just a light tap, though. No pushing!",
      { text: '[[qr]]Then Kai taps Show tag QR, [[scan]]and Sam taps Got tagged, and scans it.', gap: 0.7 },
      { text: "[[pin]]And if the camera won't play along, just type the PIN under the code instead.", gap: 0.9 },
      "[[out]]So Sam's out. [[watch]]But even then, you can still watch everyone live, right until the end.",
    ],
  },
  {
    id: 'safe',
    title: 'Safe zones',
    lines: [
      { how: 'hush', text: "[[chase]]Uh oh, Ava's closing in on Maya. [[plan]]But, Maya's got a plan.", gap: 1.2 },
      "[[in]]See this green circle? That's a safe zone. In here, nobody can tag you for {one|1} whole minute.",
      { text: '[[over]]Stay any longer, though, and the taggers can see you live. So catch your breath, [[leave]]and go!', gap: 0.9 },
      '[[lobby]]The host adds safe zones in the lobby, and they only last for the first {five|5} minutes of the hunt.',
    ],
  },
  {
    id: 'drops',
    title: 'Quest drops and powers',
    lines: [
      { how: 'hype', text: "[[drop]]Ooh, something's just landed on Leo's map! [[landed]]It's a quest drop." },
      { text: '[[stand]]Be the first to stand on it for {five|5} seconds, [[got]]and you win a power!', gap: 1.3 },
      { how: 'hush', text: '[[ghost]]Leo gets Ghost, so the next ping just skips him. Sneaky.' },
      '[[decoy]]Runners can also win Decoy, which shows the taggers a fake spot, [[radar]]or Radar, which lets you see the taggers for {twenty|20} seconds.',
      '[[scan]]And taggers can win Scan, which pings every runner right now, [[sonar]]or Sonar, which tells you how close the nearest runner is.',
      '[[switch]]Quest drops are off to start with, so the host turns them on in the rules.',
    ],
  },
  {
    id: 'zone',
    title: 'The shrinking zone',
    tail: 1.1,
    lines: [
      '[[warn]]And keep an eye on the zone! [[minute]]A minute before it shrinks, your phone warns you, [[dash]]and a dashed line shows you the new edge. So get inside it!',
      "[[shrink]]Oh no, Zara's too late. [[live]]After {thirty|30} seconds outside, the taggers can see her live. [[two]]And after {two|2} minutes? She'd be out of the game.",
      { how: 'hush', text: "[[back]]She makes it back in! [[caught]]But, Ava's waiting." },
    ],
  },
  {
    id: 'radio',
    title: 'Talk to your team',
    lines: [
      { how: 'hush', text: "[[radio]]Got a plan? Tap Radio. [[all]]You can message everyone, [[team]]or just your own team. [[call]]Or join your team's voice chat, and talk while you run!" },
    ],
  },
  {
    id: 'final',
    title: 'The last five minutes',
    lines: [
      { how: 'hush', text: "[[five]]{Five|5} minutes left. The zone is tiny, and the pings just won't stop." },
      { how: 'hype', text: '[[leo]]Kai and Ava come at Leo from both sides, [[got]]and they get him!', gap: 0.9 },
      { how: 'hush', text: "[[maya]]So now, it's all down to Maya." },
      { how: 'hype', text: "[[chase]]{Sixty|60} seconds to go, and Kai's right behind her! Keep going, Maya!", gap: 2.2 },
      { how: 'hype', text: "[[time]]And that's time! The runners win!", gap: 0.8 },
      '[[over]]Everybody gets points, [[awards]]and you get awards for the best bits. [[replay]]In the replay, you can see where everyone really went. [[rematch]]Then just tap Rematch, and the app swaps the taggers.',
    ],
  },
  {
    id: 'modes',
    title: 'More ways to play',
    lines: [
      "So, that was Classic. But there's {three|3} more modes!",
      { text: '[[inf]]In Infection, if you get tagged, you become a tagger. [[inf2]]Last runners standing win.', gap: 0.9 },
      { how: 'hype', text: '[[surge]]In Surge, the zone jumps to a smaller spot every few minutes. [[surge2]]So be ready to sprint!', gap: 0.8 },
      { how: 'hush', text: '[[und]]And in Undercover, one of you is secretly a tagger. [[quest]]You do quests together, [[vote]]then meet up, and vote out whoever you think it is.' },
    ],
  },
  {
    id: 'safety',
    title: 'Stay safe',
    lines: [
      { how: 'calm', text: 'Last thing. Play safe, yeah? [[road]]Never chase anyone into a road, [[private]]and stay off private land.', gap: 0.9 },
      { how: 'calm', text: '[[sos]]If someone gets hurt, tap {S O S|SOS}. [[where]]It shows where you are and who to call, [[pause]]and you can pause the game for everyone.' },
      { how: 'calm', text: '[[screen]]Keep the app open, with your screen on. [[android]]Or on Android, you can get our app, and that works with the screen off too.' },
    ],
  },
  {
    id: 'outro',
    title: 'Go and play',
    tail: 2.6,
    lines: [{ how: 'hype', text: "And that's it! So grab your mates, find a park, [[host]]and tap Host a game. [[bye]]See you out there!" }],
  },
];
