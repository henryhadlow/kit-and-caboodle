# Kit and Caboodle

You play the drums. The band follows you.

Kit and Caboodle runs in a web browser. Play any beat on an electronic drum
kit, and a bass player (Cab) and a keyboard player (Oodle) join in at your
speed. They follow your kick, get louder when you do, lift into a chorus when
you move to the ride cymbal, and stop when you stop. A second player can choose
the chords on a MIDI keyboard.

There are no scores and no wrong notes. Kick, snare, kick, snare is enough to
make a song.

No drum kit? Tap the drums on the screen, or use the computer keyboard. To hear
it first, press **Show me how it goes**.

## Run it

There is nothing to install and no build step.

```bash
python3 -m http.server 8106
```

Then open <http://localhost:8106> in Chrome, Edge or Firefox on a computer.
Opening `index.html` straight from disk does not work, because browsers will not
load JavaScript modules that way.

All paths are relative, so any web host will do, including GitHub Pages. MIDI
needs `https://` or `localhost`.

## Connect a drum kit

1. **Find the kit's MIDI socket.** It is on the drum module (the box with the
   buttons).
   - *A square USB socket*: use an ordinary USB printer cable, plus a USB-C
     adapter if the computer needs one.
   - *Only a round five-pin socket marked MIDI OUT*: use a USB MIDI adapter. Its
     plug marked IN goes into the kit's OUT.
2. Switch the kit on.
3. Open the page and press **Let me play**. Say yes if the browser asks about
   MIDI.
4. The **Drums** light at the top goes green and shows the kit's name. It
   flashes white with every hit.

If the page does not know what you have plugged in, it asks: a drum kit, a
keyboard, or ignore it. It remembers the answer. A five-pin adapter nearly
always needs this, because it does not say what is on the other end.

The kit makes its own drum sound, so the page stays quiet when you hit it. To
hear drums from the page too, tick *Play drum sounds from here too* in **Set
up**. To hear yourself and the band together, play the computer through a
speaker, or run it into the kit's AUX or MIX IN socket. Avoid Bluetooth
speakers: they are late.

### Teach it your kit

Most kits use the standard drum notes and work straight away. If the wrong drum
lights up, open **Set up** and press **Teach me your kit**. Hit each drum once
when asked. If you don't have one, hit the kick to skip it. To add a rim, a
cymbal edge or a second crash, use *One more sound for*.

## Play

1. Play a beat, any beat, at any speed. Start on the kick.
2. After about four beats the band knows your speed. It comes in at the next bar.
3. Keep going. Speed up, slow down, miss some: the band stays with you.

| You do this | The band does this |
|---|---|
| Play softer or louder | Plays softer or louder |
| Move from the hi-hat to the ride | Goes into the chorus, with strings |
| Go back to the hi-hat | Goes back to the verse |
| Play a fill (toms, or a run on the snare) | Leaves you room, then starts a new section |
| Hit the crash after a fill | Takes that as beat one |
| Stop | Lets the last chord ring, then stops |
| Hit the crash three times while it is resting | Changes the song |

You can read the screen from across the room. The whole wall changes colour:
yellow is waiting, green is the verse and red is the chorus.

If the band plays twice as fast as you feel it, press **Half**. If it plays half
as fast, press **Double**.

### Songs

Garage Door (rock), Bus Stop Sunshine (pop), Big Boots (stomp), Odd Socks
(funk), Slow Biscuit (reggae), Monday Again (a twelve-bar blues), Kitchen Disco
(dance) and Night Bus (slow). The titles are made up and the chord patterns are
common, generic ones. Any beat works with any song.

### Computer keyboard

| Key | Does |
|---|---|
| Space | Kick |
| F | Snare |
| J, H | Hi-hat, open hi-hat |
| K, L | Ride, crash |
| D, S, A | High, middle and floor tom |
| 1 to 7 | Choose a chord (hold Shift for a second set) |
| 0 | Give the chords back to the song |
| Left, right | Change song |
| Esc | Stop |

## A second player on a keyboard

Plug in a MIDI keyboard as well. Each of the twelve keys from C3 plays a whole
chord that suits the song, as in Notia: the first key is the home chord. Press
one and the band moves to it at the next bar line. If you press just after the
bar line, it changes straight away. The keys above play a tune, with wrong
notes pulled into line.

As soon as you choose a chord, you have the chords. **Song picks** gives them
back, and so does the drummer stopping.

In **Set up** you can change where the chord keys start, whether chords change
on the bar, half bar or beat, and how spicy they are.

The Arturia MiniLab is set up like this to begin with. Its pads:

| Pad | Does | Pad | Does |
|---|---|---|---|
| 1 | Second chord (hold) | 5 | Bass in or out |
| 2 | Song picks the chords | 6 | Keys in or out |
| 3 | Song before | 7 | Strings in or out |
| 4 | Next song | 8 | Stop |

The mod strip sets chord spice, and the knobs and faders set the volumes. Change
any of them under **Set up**, *Knobs and pads*.

A keyboard's pads send the same notes as a drum kit. The page tells devices
apart by which one is speaking, not by the notes, so a keyboard never plays the
drums and a kit never plays chords.

To play the band through other instruments, choose one under *Send the band to*.
Keys go out on channel 1, bass on 2, strings on 4 and the tune on 5.

## How it works

**Finding the beat.** With each hit, the page tries every speed from 56 to 190
beats a minute and every likely starting point. It scores each by how well the
drums land where drums usually go: kick on 1 and 3, snare on 2 and 4. Evenly
spaced hits must be a sensible part of a beat apart. When two speeds fit equally
well, the more ordinary one wins.

**Following.** After that, a small Kalman filter holds the time of the beat and
the length of a beat, and nudges both with every hit. A hit a long way out counts
for less, and so do hits in a fill. It jumps to a new answer only when that has
been clearly better for several beats running. Switching to a half-time beat
changes the feel, not the tempo.

**Stopping.** The page knows the longest gap you usually leave. A silence about a
beat longer than that means you have stopped. Start again quickly and it carries
on where it was.

**Playing.** The bass learns your kick pattern from the last few bars and plays
it on time. A kick it did not expect gets a bass note straight away. The keys
play less when your cymbals are busy. In funk and reggae they leave the snare's
beats empty.

### How accurate it is

`npm run accuracy` marks it against a pretend drummer. "Wobble" is how unsteady
the drummer is. The error is how far the band's next beat, judged 0.12 seconds
ahead, was from where the beat really fell.

| Drummer | Beats to find the speed | Usual error | 95% of beats within |
|---|---|---|---|
| Steady (5 ms wobble) | 4.0 | 3 ms | 8 ms |
| Beginner (25 ms wobble) | 4.0 | 10 ms | 32 ms |
| Very wobbly (40 ms wobble) | 4.0 | 16 ms | 57 ms |
| Speeding up, 90 to 115 | 4.0 | 10 ms | 29 ms |
| Slowing down, 115 to 90 | 4.0 | 10 ms | 29 ms |
| Missing 1 hit in 8 | 4.2 | 10 ms | 29 ms |
| Fill every 4 bars | 4.0 | 9 ms | 28 ms |
| Wobble, drift, misses, strays and fills together | 4.1 | 18 ms | 53 ms |

It found the right speed in every one of these runs. The weak spots:

- At about 60 beats a minute it often counts twice as fast. Press **Half**.
- Half-time beats and lone kicks at the very slow and very fast ends may also be
  counted at double or half speed. The band still fits.
- With a very wobbly drummer, beat one is in the wrong place about 2% of the time.
- Everything is in 4/4. A waltz will confuse it.

## What has not been checked

- **A real drum kit.** The kit code has been tested with pretend MIDI messages
  only. Kits differ, which is what *Teach me your kit* is for.
- **A real MiniLab.** The knob, fader and pad numbers come from the MiniLab 3
  factory preset by way of Notia and Bum Notes. Use *Knobs and pads* to correct
  any that are wrong.
- **Real people.** The accuracy figures are for a pretend drummer.
- **The mix.** Levels have been measured but not judged by ear. Use *How loud*
  in **Set up**.

## Code

| File | Contents |
|---|---|
| `js/tempo.js` | Finds and follows the beat. |
| `js/listener.js` | Loudness, fills, crashes, hat or ride, sections. |
| `js/band.js` | What the bass, keys and strings play, and when. |
| `js/songs.js` | The songbook. |
| `js/harmony.js` | Chords and voicing, adapted from Notia. |
| `js/kit.js` | Drum notes, double triggers, hi-hat pedal, the lesson. |
| `js/devices.js` | Tells a drum kit from a keyboard. |
| `js/midi.js` | MIDI in and out, and Teach. |
| `js/drummer.js`, `js/demo.js` | The pretend drummer. |
| `js/accuracy.js`, `tools/accuracy.js` | Marks the beat follower. |
| `js/audio.js` | The synth and the drum sounds. |
| `js/main.js` | The page. |

```bash
npm test
```

runs the tests (Node 20 or later, nothing to install). Everything except
`audio.js` and `main.js` runs without a browser.

`window.caboodle` in the browser console gives you the working parts.
