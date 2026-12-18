# Sound

## Layers

1. **Score**: one track for the whole film, plus at most one deliberate silence.
2. **Archive voices**: isolated, subtitled, and placed on picture.
3. **Texture**: crowd roar, projector hum, a bell. Keep it low under the voices.
4. **UI effects**: key taps, a press, a whoosh into a transition, one impact on the arrival, one soft chime on the end card.

## Score

- Generate it with ElevenLabs music (`/v1/music` with a `composition_plan`) or license a track. Ask for a felt piano or ticking pulse, layers entering every few bars, a riser, a full arrival and a ringing final chord.
- **Generators ignore section durations**, even with `respect_sections_durations`. Don't regenerate hoping it lands. Measure what you got:
  ```bash
  python3 $S/onsets.py score.wav          # onsets, tempo, biggest arrivals
  python3 $S/onsets.py score.wav 40 50 --env
  ```
- Move the **edit** to the music, or edit the music by whole phrases: repeat or remove complete bars with a 10 to 15 ms equal-power join on a quiet point. Never cut a fraction of a bar before a downbeat, because it stumbles.
- If one visual hit is off the music, move the hit (and the effects tied to it) to the measured onset rather than splicing the score.
- A deliberate silence: stop the score with a tape-stop effect at the pivot, and bring it back from the same source time on a measured onset.

## Voices

```bash
python3 $S/voices.py cut lines.json      # 1.5 s padding, 1 s gaps, one file
ELEVENLABS_ENV_FILE=path/to/.env python3 $S/voices.py isolate lines.json
python3 $S/voices.py split lines.json    # trims at the quietest 10 ms near each bound
```

Take the in and out points from the transcript's word timestamps, then check each cut by transcribing it again. One isolation pass over the joined file sounds more consistent than many separate passes. Never print the API key.

## Mix

- Voices sit clearly above everything else. Duck the texture to about half under a voice.
- Put the impact exactly on the measured arrival. Its attack starts at 0, so start it at the onset time.
- Lead a whoosh about 0.25 s into the hit.
- Final loudness is about -14 LUFS integrated, with true peak at or below -1 dBTP. Check with `scan.py`.
- Transcribe the final mix (`hyperframes transcribe render.mp4`). Every voice line should come back readable.
