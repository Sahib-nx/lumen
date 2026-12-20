# Hey Luma Wake-Word Models (`assets/wakeword/`)

The `react-native-nitro-wakeword` Expo config plugin copies every `*.onnx` file in this directory
into `android/app/src/main/assets/` during `expo prebuild`.

## Required model status

- **`hey_luma.onnx`**: **Not yet trained / bundled.**
  Do **not** place placeholder, empty, or renamed unrelated `.onnx` models here.

## Exact native contract (`react-native-nitro-wakeword@0.2.3`)

Verified from `OpenWakeWordEngine.kt`:

- **Audio:** `16,000 Hz`, mono, `PCM16` (int16-scaled float32 `[-32768, 32767]`)
- **Chunk size:** `1280` samples (`80 ms`) with `480`-sample sliding mel context (`1760` samples)
- **Bundled base models** (already shipped inside `node_modules/react-native-nitro-wakeword/models/`):
  - `melspectrogram.onnx` (Apache 2.0, openWakeWord v0.5.1) — input `"input"` `[1, 1760]`, scaled `x / 10 + 2`
  - `embedding_model.onnx` (Apache 2.0, Google speech_embedding via openWakeWord v0.5.1) — input `"input_1"` `[1, 76, 32, 1]` → `96`-dim embedding
  - `silero_vad.onnx` (MIT, Silero VAD) — input `"input"` `[1, 512]` normalized `[-1, 1]`
- **Custom classifier (`hey_luma.onnx`):**
  - Input: `float32`, shape **`[1, 16, 96]`** (or `[1, N, 96]`, auto-detected by native engine)
  - Output: `float32`, shape **`[1, 1]`** (sigmoid probability in `[0, 1]`)
  - Default runtime tuning: `threshold: 0.6`, `patience: 2`, `vadThreshold: 0.3`, `refractoryMs: 1800`, `foregroundService: false`

## How to train & validate

1. Optional (strongly recommended for Indian/Hinglish accuracy): follow [RECORDING_GUIDE.md](../../training/hey_luma/RECORDING_GUIDE.md).
2. Open [train_hey_luma.ipynb](../../training/hey_luma/train_hey_luma.ipynb) in Google Colab (**T4 GPU**), run all cells, and download `hey_luma.onnx` + `hey_luma_eval_report.json`.
3. Place `hey_luma.onnx` in this folder and validate it against the exact native pipeline:

   ```sh
   python scripts/validate_hey_luma_model.py assets/wakeword/hey_luma.onnx
   ```

4. Only after validation passes and FAR/FRR metrics are acceptable, rebuild the Android development APK.
