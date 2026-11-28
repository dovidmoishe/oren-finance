# Kinetic type and reveals

These patterns come from studying a strong agent-tool launch film: the Avnac Studio MCP launch by @_techafresh, posted on X in November 2026 (https://x.com/_techafresh/status/2123145591790444715). They are notes on craft, not a style to copy. Its frames are not bundled here; use the link if you need to look again. Keep Oren's own identity: Valley colors, one lavender accent, the official mascot, and Onest type.

That film uses cuts between white scenes. The continuous-camera rules in SKILL.md still win for Oren films. Use these patterns *inside* a scene, or as the single closing transition.

## What made it work

- **The words are the motion.** Most scenes are one short line on white, and the line itself animates. Nothing decorates the space around it.
- **One accent, used as a highlighter.** Color appears only on the words that carry the idea. Everything else is near-black on white.
- **Each beat swaps one thing.** "Stop designing by hand." becomes "Just speak to your agent." The product name gains a suffix ("Studio." becomes "Studio. mcp."). The viewer reads the change, not a new sentence.
- **Real artifacts as proof.** Finished outputs (posters, a menu, a flyer) appear at full fidelity, then fan out as a deck to show range.
- **A loud close.** After a long white film, an accent-color flood carries the logo and URL. The contrast makes the ending feel decided.

## Patterns

### Word-by-word build with a pill highlight

1. Type the setup words in place in ink: "Stop designing by".
2. The payoff word arrives inside a filled accent pill ("hand.").
3. The pill shrinks away and leaves the word in accent-colored text.

For a multi-word payoff ("speak to your agent."), give each word its own pill. Pills arrive at 40–60 ms intervals, start at about 30% opacity, then fill to full. They sit edge to edge, so the row reads as one shape.

- Timing: about 0.25 s per word, power3.out, 4 px blur to sharp.
- Seek-safe: build every word and pill in the markup and animate only scale, opacity and clip. Never append text.
- Oren: use `--brand-soft` for pills and `--brand-text` for the settled word. Ink text stays ink.

### Suffix pill on a name

The settled lockup gains one extra word in a pill attached to its end, such as "Oren." followed by "agents." or "Autonomous trading" followed by "soon.". The pill pushes in from the right with a small squash (scaleX 0.85 to 1) as the lockup shifts left to stay centered. It works as a "what's new" beat without another sentence.

### Rolling word list

A fixed lead ("You can design") with a vertical list after it ("a poster. / a flyer. / a menu."):

- The current item is in an accent pill at full opacity. The next two items sit below it at about 35% and 15% opacity, so the viewer sees what is coming.
- Each step moves the list up one line (0.45 s, expo.out). The pill moves with the current word, resizing to its width.
- A small brand chip sits before the lead text to tie the line to the product.
- The film also passes a blurred magnifier over the line. Use that only if it reveals something. Otherwise skip it.
- Oren: "Ask about NVDA. / Set a limit. / Review a trade." Keep items real and shipped.

### Giant composer

The prompt field is scaled until it fills about 70% of the frame width, with a 40–60 px type size. Typed text after the first word turns accent-colored, so the request reads as the hero. A blinking caret is finite and seek-safe (see motion-recipes.md). This is stronger than a small chat box in a full app frame.

### Tilted artifact sheet

To show what the agent did, lay the result sheet on a 3D plane:

- Use `perspective` about 1600 px, `rotateX` 18–28° and `rotateZ` -6 to -10°.
- Slowly dolly across it (about 2 s, sine.inOut).
- Section labels in small accent uppercase ("WHAT THE AGENT PLACED"), then plain rows.
- One accent bar sweeps along a header row as the camera passes.

The tilt makes a dense list feel like a place rather than a screenshot. Keep text large enough to read at the angle.

### Deck fan of outputs

To show range, stack 6–9 real outputs in perspective, offset like cards in a hand (each about 14 px right and 6° rotateY further back). Flip through by sliding the front card out and pulling the next one forward (0.35 s each, power4.out). End on the strongest one. In Oren films, use real screens such as a stock page, a basket or a receipt. Never use fabricated performance.

### Inline thumbnail in a sentence

"Your kit [stack of tiny thumbnails] 9 designs." The thumbnails sit on the text baseline at about the cap height and expand into the full artifact on the next beat. It turns a count into something you can see. Only use a count that is true.

### Notification stack

Toasts stack upward, each new one pushing the others back (scale 0.96, 60% opacity). Use dark translucent cards with a small icon, a title, one detail line and a relative time. Add motion blur only during the push (about 120 ms). This is good for a sequence of real system events: "Connected", "Checked", "Exported". For Oren, use "Agent connected", "Within your limits" and "Trade confirmed", only for shipped behavior.

### Orbit of clients

A centered line ("Connect any coding agent." or "It speaks MCP.") sits inside faint concentric rings (1 px, 6% ink). Client chips (logo and name in white pills) sit on the rings, and small accent dots ride the rings slowly (a ring traverse of 20 s or more, so it reads as alive rather than busy). Chips enter with a 60 ms stagger and blur to sharp. Oren already has the Claude, Cursor, Codex and Grok marks. Use the official logos.

### Accent flood close

A circle of accent color grows from behind the last element (or from a corner) until it covers the frame (0.6–0.8 s, expo.inOut). Toasts or the last UI ride over it, then clear. The logo lockup lands centered, with the URL below in plain ink. Hold for 1–1.5 s, then end. For Oren, flood with a Valley painting or `--valley-mist`, not saturated lavender. The brand keeps lavender as an accent, not a background. Alternatively, close on the painted valley with the mascot.

## Checks for these patterns

- Every highlighted word is the one that carries the meaning. If two words compete, highlight one.
- Pills never cover descenders or clip punctuation. Check the settled frame at delivery size.
- Each swap changes one thing. A line that changes three words at once is a new sentence and needs its own beat.
- Real artifacts only. No invented counts, prices, ratings or performance.
- Respect reduced-motion when a pattern is reused on the website. Show the settled state.
