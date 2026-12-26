// The words of the how-to-play video. One entry per chapter; each line is one breath of the voice-over.
//
//   [[cue]]        a moment the pictures wait for (scenes.ts uses them by name). It sits before a word.
//   {thirty|30}    said "thirty", shown as "30" in the captions.
//   { text, gap }  a line followed by a pause other than the usual one, in seconds.
//
// Every rule said here has to match the app: src/engine/room.ts (RULES), src/engine/settings.ts (MODES).

export const CHAPTERS = [
  {
    id: 'welcome',
    title: 'Welcome',
    lead: 1.5,
    lines: [
      "Welcome to Tag Quest! It's real-life tag, played outside, with your phone as the referee.",
      "[[six]]Six friends are about to play a full game in the park. Watch how it goes, and you'll be ready for your first one.",
    ],
  },
  {
    id: 'quick',
    title: 'The game in 30 seconds',
    lines: [
      "First, here's the whole game in {thirty|30} seconds.",
      '[[split]]The app splits you into runners and taggers. [[hide]]Runners get a head start to go and hide. [[hunt]]Then the taggers come looking.',
      "[[tag]]If you get tagged, you're out.",
      "[[ping]]Every few minutes, the runners flash up on the taggers' map. [[zone]]And the play area keeps shrinking, so you can't hide in one place forever.",
      '[[win1]]If the taggers catch everyone, they win. [[win2]]But if even one runner is still free when the time runs out, the runners win.',
      { text: "[[go]]Got it? Right, let's see it step by step.", gap: 0.5 },
    ],
  },
  {
    id: 'setup',
    title: 'Start a game',
    lines: [
      "[[host]]One person hosts. Today, that's Maya. [[tap]]Tap Host a game, [[code]]and you get a code.",
      "[[join]]Everyone else types the code on their own phone, [[qr]]or scans the host's QR code. [[free]]It runs in your browser, so there's nothing to install, and no account to make.",
      "[[lobby]]Now you're all in the lobby, and the host picks the rules.",
      '[[mode]]First, the mode. Classic is the best one to start with. [[taggers]]Then the taggers. The app can pick them at random, or you can choose. For {six|6} players, {two|2} taggers works well.',
      "[[zone]]Next, the zone. That's your play area. [[move]]Tap the map to move it, [[size]]and change the size to fit your park.",
      "[[nogo]]If there's a road or a lake inside, mark it as a no-go area. [[nogo2]]Phones buzz if anyone walks in.",
      '[[rules]]In the rules, you can change how long you play for. The standard game is {thirty|30} minutes.',
      '[[start]]Everybody ready? [[press]]Tap Start.',
    ],
  },
  {
    id: 'roles',
    title: 'Runner or tagger?',
    lines: [
      "Your phone tells you which side you're on. [[maya]]Maya is a runner. [[kai]]Kai is a tagger.",
      '[[run]]Runners get {two|2} minutes to run and hide. [[wait]]Taggers wait at the start. No peeking!',
    ],
  },
  {
    id: 'screen',
    title: "What's on your screen",
    lines: [
      "While they hide, let's look at the screen.",
      { text: '[[you]]This is you.', gap: 0.6 },
      '[[ring]]The ring around you is the zone. Stay inside it.',
      '[[clock]]This is the time left. [[pingin]]This counts down to the next ping, [[shrinkin]]and this one to the next time the zone shrinks.',
      '[[free]]And here you can see how many runners are still free.',
      "[[mates]]You can see your own team on the map. [[nosee]]But runners can't see the taggers, so keep looking around you!",
    ],
  },
  {
    id: 'pings',
    title: 'Pings',
    lines: [
      { text: '[[hunt]]The head start is over, so the hunt is on. And here comes the first ping.', gap: 1.3 },
      { text: "[[buzz]]Every runner's phone buzzes, [[seen]]and the taggers see where each runner was at that moment.", gap: 0.6 },
      "[[snap]]But it's only a snapshot. It won't follow you. [[move]]So as soon as you're pinged, move!",
      { text: '[[ava]]Ava runs to the spot where Leo was. [[gone]]But Leo is long gone.', gap: 0.7 },
      "[[every]]You'll get a ping every {four|4} minutes. [[rush]]Then, for the last {five|5} minutes, every single minute.",
    ],
  },
  {
    id: 'tag',
    title: 'Tagging',
    lines: [
      { text: '[[chase]]Kai has spotted Sam!', gap: 1.7 },
      '[[touch]]To tag a runner, you have to touch them for real. Just a light tap. No pushing.',
      { text: '[[qr]]Then Kai taps Show tag QR. [[scan]]Sam taps Got tagged, and scans it.', gap: 0.7 },
      { text: "[[pin]]If the camera won't play along, type the PIN under the code instead.", gap: 0.9 },
      '[[out]]Now Sam is out, [[watch]]but can still watch everyone live until the end.',
    ],
  },
  {
    id: 'safe',
    title: 'Safe zones',
    lines: [
      { text: '[[chase]]Ava is closing in on Maya. But Maya has a plan.', gap: 1.2 },
      '[[in]]This green circle is a safe zone. In here, nobody can tag you for {one|1} minute.',
      '[[over]]Stay any longer, and the taggers can see you live. So catch your breath, [[leave]]and go.',
      '[[lobby]]The host adds safe zones in the lobby. They only last for the first {five|5} minutes of the hunt.',
    ],
  },
  {
    id: 'drops',
    title: 'Quest drops and powers',
    lines: [
      "[[drop]]Something just landed on Leo's map. It's a quest drop.",
      { text: '[[stand]]Be the first to stand on it for {five|5} seconds, [[got]]and you win a power.', gap: 0.8 },
      '[[ghost]]Leo gets Ghost, so the next ping skips him.',
      '[[decoy]]Runners can also win Decoy, which shows the taggers a fake spot, [[radar]]or Radar, which lets you see the taggers for {twenty|20} seconds.',
      '[[scan]]Taggers can win Scan, which pings every runner right now, [[sonar]]or Sonar, which tells you how close the nearest runner is.',
      '[[switch]]Quest drops are off to start with. The host turns them on in the rules.',
    ],
  },
  {
    id: 'zone',
    title: 'The shrinking zone',
    lines: [
      '[[warn]]Keep an eye on the zone. A minute before it shrinks, your phone warns you, [[dash]]and a dashed line shows the new edge. Get inside it.',
      "[[shrink]]Zara is too late. [[live]]After {thirty|30} seconds outside, the taggers can see her live. [[two]]After {two|2} minutes, she'd be out of the game.",
      '[[back]]She makes it back in. [[caught]]But Ava is waiting.',
    ],
  },
  {
    id: 'radio',
    title: 'Talk to your team',
    lines: [
      "[[radio]]Got a plan? Tap Radio. [[all]]You can message everyone, [[team]]or just your own team. [[call]]Or join your team's voice chat, and talk while you run.",
    ],
  },
  {
    id: 'final',
    title: 'The last five minutes',
    lines: [
      "[[five]]{Five|5} minutes left. The zone is tiny, and the pings won't stop.",
      { text: '[[leo]]Kai and Ava come at Leo from both sides, [[got]]and they get him.', gap: 0.9 },
      "[[maya]]Now it's all down to Maya.",
      { text: '[[chase]]{Sixty|60} seconds to go. Kai is right behind her. Keep going, Maya!', gap: 2.2 },
      { text: "[[time]]And that's time! The runners win!", gap: 0.8 },
      '[[over]]Everybody gets points, [[awards]]and there are awards for the best bits. [[replay]]In the replay, you can see where everyone really went. [[rematch]]Then tap Rematch, and the app swaps the taggers.',
    ],
  },
  {
    id: 'modes',
    title: 'More ways to play',
    lines: [
      'That was Classic. There are {three|3} more modes.',
      '[[inf]]In Infection, tagged runners become taggers. [[inf2]]The last runners standing win.',
      '[[surge]]In Surge, the zone jumps to a smaller spot every few minutes. [[surge2]]So be ready to sprint.',
      '[[und]]And in Undercover, one of you is secretly a tagger. [[quest]]Do quests together, [[vote]]then meet up, and vote out whoever you think it is.',
    ],
  },
  {
    id: 'safety',
    title: 'Stay safe',
    lines: [
      'Last thing: play safe. [[road]]Never chase anyone into a road. [[private]]And stay off private land.',
      '[[sos]]If someone gets hurt, tap {S O S|SOS}. [[where]]It shows where you are and who to call, [[pause]]and you can pause the game for everyone.',
      '[[screen]]Keep the app open, with your screen on. [[android]]On Android, you can get our app, and that works with the screen off too.',
    ],
  },
  {
    id: 'outro',
    title: 'Go and play',
    tail: 2.6,
    lines: ["That's everything. Grab your friends, find a park, [[host]]and tap Host a game. [[bye]]See you out there!"],
  },
];
