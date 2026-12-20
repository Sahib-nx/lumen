# Recording Guide for `"Hey Luma"` Human Audio Samples

Synthetic TTS voices (Piper) get you ~80–85% of the way to a solid wake-word model,
but adding **your own real voice recordings** makes Indian/Hinglish pronunciation,
room acoustics, and phone-microphone response dramatically better.

You do **not** have to record thousands of clips — just **4–5 minutes total** makes a huge difference.

## What to record

Use any phone recorder (or laptop mic) and save as **WAV (16 kHz, mono, 16-bit PCM)** if possible
(the Colab notebook will auto-convert `.m4a` / `.mp3` / `.ogg` / `.wav` to 16 kHz mono PCM16 automatically).

### 1. Positives — `positives/` (30–50 short clips, ~1–2 seconds each)
Say **"Hey Luma"** naturally across:
- **Normal distance** (arm's length, quiet room): 10 clips
- **Further away** (1.5–2 m across desk/room): 8 clips
- **Different speeds & tones** (fast, slow, sleepy/soft, louder, slightly rising tone): 10 clips
- **Different background noise** (fan on, light TV/music, walking/keyboard): 8 clips
- **Optional (huge boost):** Ask 1–2 family members or friends to say **"Hey Luma"** 10 times each (keep each speaker in a separate subfolder like `positives/speaker_sahib/`, `positives/speaker_2/` so the notebook holds one speaker cleanly for testing!).

### 2. Hard Negatives — `hard_negatives/` (20–30 short clips, ~2–4 seconds each)
These teach the model **when NOT to wake up**:
- Saying just **"Luma"** (without "Hey")
- Similar words/phrases: **"Hey Luna"**, **"Hey Puma"**, **"Hey Human"**, **"Hey Rama"**, **"Hello Luma"**, **"Lumen"**, **"Hey look at this"**
- **Luma's own voice** saying *"I'm Luma, your personal finance assistant"* played on a speaker and recorded from another phone/mic
- Normal English / Hindi / Hinglish sentences containing **"Luma"** or **"Lumen"**

### 3. Background Noise — `background/` (1–2 minutes total)
- Quiet room tone (fan/AC running)
- Normal TV/YouTube chatter in the room

## How to provide them to the Colab notebook

1. Zip your folders into `hey_luma_recordings.zip`:
   ```text
   hey_luma_recordings.zip
     positives/
       speaker_sahib/  (clip_01.wav, clip_02.wav, ...)
       speaker_friend/ (optional)
     hard_negatives/   (neg_01.wav, ...)
     background/       (room_01.wav, ...)
   ```
2. Open `training/hey_luma/train_hey_luma.ipynb` in Google Colab (Runtime → Change runtime type → **T4 GPU**).
3. Upload `hey_luma_recordings.zip` in the **Optional Human Recordings** cell.
4. Run all cells — at the end, download:
   - `hey_luma.onnx`
   - `hey_luma_eval_report.json`
5. Put `hey_luma.onnx` inside `assets/wakeword/hey_luma.onnx` and share `hey_luma_eval_report.json` here so we can validate tensor compatibility, tune threshold/patience from real FAR/FRR metrics, and build your new dev APK.
