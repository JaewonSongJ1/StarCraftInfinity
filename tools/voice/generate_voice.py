"""
English TTS + Blizzard-style Race DSP & Mastering Pipeline for StarCraft Infinite Campaign.
See docs/BRIEFING_GUIDE.md for acoustic targets and preset rules.
Outputs StarCraft: Remastered native WAVs (44100Hz / 16-bit / Mono PCM).
Target loudness: RMS -12.5 dBFS, Peak <= -1.0 dBFS, 0 clipped samples.
"""

import argparse
import asyncio
import json
import math
import os
import struct
import subprocess
import tempfile
import wave

import edge_tts
import imageio_ffmpeg

TARGET_SR = 44100

VOICE_PRESETS = {
    # --- ZERG ---
    "zerg_cerebrate": {
        "voice": "en-US-ChristopherNeural",
        "rate": "-10%",
        "pitch": "-18Hz",
        # Non-human dual-layer Zerg Cerebrate: main pitched voice + subtle sub-octave alien layer + hive resonance
        "ffmpeg_complex": (
            "[0:a]asplit=2[m][s];"
            "[m]asetrate=24000*0.80,aresample=44100,atempo=1.16,"
            "highpass=f=90,equalizer=f=2800:t=q:w=1.1:g=5.0,equalizer=f=120:t=q:w=0.9:g=4.0[main];"
            "[s]asetrate=24000*0.58,aresample=44100,atempo=1.60,"
            "lowpass=f=900,volume=0.38[sub];"
            "[main][sub]amix=inputs=2:duration=first:normalize=0,"
            "aecho=0.82:0.75:24|56|105:0.28|0.18|0.10,"
            "acompressor=threshold=-20dB:ratio=4:attack=5:release=65:makeup=4"
        ),
    },
    "zerg_queen": {
        "voice": "en-US-AriaNeural",
        "rate": "-6%",
        "pitch": "-10Hz",
        "ffmpeg_filter": (
            "asetrate=24000*0.90,aresample=44100,atempo=1.08,"
            "highpass=f=110,"
            "equalizer=f=3000:t=q:w=1.2:g=4.5,"
            "aecho=0.82:0.72:32|68:0.22|0.12,"
            "acompressor=threshold=-20dB:ratio=4:attack=5:release=60:makeup=4"
        ),
    },
    "zerg_brute": {
        "voice": "en-US-ChristopherNeural",
        "rate": "-6%",
        "pitch": "-16Hz",
        "ffmpeg_filter": (
            "asetrate=24000*0.80,aresample=44100,atempo=1.14,"
            "highpass=f=85,"
            "equalizer=f=135:t=q:w=0.9:g=4.0,"
            "equalizer=f=2800:t=q:w=1.2:g=4.5,"
            "aecho=0.84:0.72:46|88:0.20|0.10,"
            "acompressor=threshold=-20dB:ratio=4:attack=5:release=60:makeup=4"
        ),
    },
    "zerg_hunter": {
        "voice": "en-US-GuyNeural",
        "rate": "+4%",
        "pitch": "-8Hz",
        "ffmpeg_filter": (
            "asetrate=24000*0.90,aresample=44100,atempo=1.07,"
            "highpass=f=130,"
            "equalizer=f=3400:t=q:w=1.2:g=5.0,"
            "aecho=0.84:0.65:24|50:0.18|0.09,"
            "acompressor=threshold=-20dB:ratio=4:attack=5:release=60:makeup=4"
        ),
    },
    # --- TERRAN ---
    "terran_adjutant": {
        "voice": "en-US-JennyNeural",
        "rate": "+2%",
        "pitch": "+2Hz",
        # Clean, emotionless synthetic female AI computer with subtle metallic cockpit sheen
        "ffmpeg_filter": (
            "highpass=f=260,lowpass=f=3900,"
            "equalizer=f=2600:t=q:w=1.1:g=4.0,"
            "aecho=0.9:0.55:14|28:0.18|0.08,"
            "acompressor=threshold=-20dB:ratio=5:attack=3:release=45:makeup=5"
        ),
    },
    "terran_radio": {
        "voice": "en-US-EricNeural",
        "rate": "+4%",
        "pitch": "+0Hz",
        "ffmpeg_filter": (
            "highpass=f=300,lowpass=f=3400,"
            "equalizer=f=2200:t=q:w=1.0:g=4.0,"
            "acompressor=threshold=-20dB:ratio=4:attack=4:release=50:makeup=5"
        ),
    },
    # --- PROTOSS ---
    "protoss_hero": {
        "voice": "en-US-ChristopherNeural",
        "rate": "-12%",
        "pitch": "-14Hz",
        # Grave, noble, mysterious Protoss hero with spacious Khala psionic echo & chest resonance
        "ffmpeg_complex": (
            "[0:a]asplit=2[m][w];"
            "[m]asetrate=24000*0.86,aresample=44100,atempo=1.08,"
            "highpass=f=85,equalizer=f=150:t=q:w=0.9:g=4.0,"
            "equalizer=f=2600:t=q:w=1.1:g=4.0,equalizer=f=4500:t=q:w=1.2:g=3.0[main];"
            "[w]asetrate=24000*0.72,aresample=44100,atempo=1.26,"
            "highpass=f=200,lowpass=f=2400,volume=0.26[ghost];"
            "[main][ghost]amix=inputs=2:duration=first:normalize=0,"
            "aecho=0.86:0.82:55|115|190:0.32|0.20|0.12,"
            "acompressor=threshold=-20dB:ratio=4:attack=5:release=65:makeup=4"
        ),
    },
    "protoss_psi": {
        "voice": "en-US-RogerNeural",
        "rate": "-4%",
        "pitch": "-4Hz",
        "ffmpeg_filter": (
            "highpass=f=100,"
            "equalizer=f=3200:t=q:w=1.2:g=3.5,"
            "aecho=0.85:0.75:45|95:0.22|0.12,"
            "acompressor=threshold=-20dB:ratio=4:attack=5:release=60:makeup=4"
        ),
    },
}


def normalize_wav_to_broadcast(wav_path: str, target_rms_db: float = -12.5, max_peak_db: float = -1.0):
    with wave.open(wav_path, "rb") as w:
        params = w.getparams()
        raw = w.readframes(w.getnframes())

    samples = list(struct.unpack(f"<{len(raw) // 2}h", raw))
    if not samples:
        return 0.0, 0.0, 0

    rms = math.sqrt(sum(s * s for s in samples) / len(samples))
    if rms < 1.0:
        return -99.0, -99.0, 0

    target_rms = 32768.0 * (10.0 ** (target_rms_db / 20.0))
    gain = target_rms / rms
    max_peak = 32767.0 * (10.0 ** (max_peak_db / 20.0))
    knee = max_peak * 0.80

    out = []
    for s in samples:
        v = s * gain
        av = abs(v)
        if av > knee:
            sign = 1.0 if v >= 0 else -1.0
            excess = (av - knee) / (max_peak - knee)
            v = sign * (knee + (max_peak - knee) * math.tanh(excess))
        out.append(max(-32767, min(32767, int(round(v)))))

    with wave.open(wav_path, "wb") as w:
        w.setparams(params)
        w.writeframes(struct.pack(f"<{len(out)}h", *out))

    peak = max(abs(x) for x in out)
    new_rms = math.sqrt(sum(x * x for x in out) / len(out))
    clipped = sum(1 for x in out if abs(x) >= 32500)
    return 20 * math.log10(peak / 32768.0), 20 * math.log10(new_rms / 32768.0), clipped


async def synthesize_one(preset_name: str, text: str, out_wav: str, fallback_voice: str = "en-US-GuyNeural"):
    preset = VOICE_PRESETS[preset_name]
    ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
    os.makedirs(os.path.dirname(os.path.abspath(out_wav)), exist_ok=True)

    with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tmp:
        tmp_mp3 = tmp.name

    try:
        try:
            comm = edge_tts.Communicate(text=text, voice=preset["voice"], rate=preset["rate"], pitch=preset["pitch"])
            await comm.save(tmp_mp3)
        except Exception as e:
            print(f"[WARN] Voice '{preset['voice']}' failed ({e}), falling back to '{fallback_voice}'")
            comm = edge_tts.Communicate(text=text, voice=fallback_voice, rate=preset["rate"], pitch=preset["pitch"])
            await comm.save(tmp_mp3)

        cmd = [ffmpeg_exe, "-y", "-loglevel", "error", "-i", tmp_mp3]
        if "ffmpeg_complex" in preset:
            cmd += ["-filter_complex", preset["ffmpeg_complex"]]
        else:
            cmd += ["-af", preset["ffmpeg_filter"]]
        cmd += ["-ar", str(TARGET_SR), "-ac", "1", "-sample_fmt", "s16", out_wav]
        subprocess.run(cmd, check=True)

        peak_db, rms_db, clipped = normalize_wav_to_broadcast(out_wav)
        with wave.open(out_wav, "rb") as w:
            dur = w.getnframes() / float(w.getframerate())
        return dur, peak_db, rms_db, clipped
    finally:
        if os.path.exists(tmp_mp3):
            os.remove(tmp_mp3)


async def run_batch(script_path: str, out_dir: str):
    with open(script_path, "r", encoding="utf-8-sig") as f:
        items = json.load(f)

    results = []
    for item in items:
        out_path = os.path.join(out_dir, item["file"])
        dur, peak_db, rms_db, clipped = await synthesize_one(item["preset"], item["text"], out_path)
        size = os.path.getsize(out_path)
        print(f"{item['file']} ({item['preset']}): dur={dur:.2f}s sr={TARGET_SR}Hz peak={peak_db:.1f}dBFS rms={rms_db:.1f}dBFS clipped={clipped} size={size}")
        results.append({
            "file": item["file"],
            "preset": item["preset"],
            "durationMs": int(dur * 1000) + 300,
            "bytes": size,
            "peakDb": round(peak_db, 1),
            "rmsDb": round(rms_db, 1),
            "clipped": clipped,
        })

    with open(os.path.join(out_dir, "durations.json"), "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False, indent=2)


def main():
    parser = argparse.ArgumentParser(description="Blizzard-style TTS Mastering Generator")
    parser.add_argument("--preset", choices=list(VOICE_PRESETS.keys()))
    parser.add_argument("--text")
    parser.add_argument("--out")
    parser.add_argument("--batch")
    parser.add_argument("--out-dir", default="work/wav")
    args = parser.parse_args()

    if args.batch:
        asyncio.run(run_batch(args.batch, args.out_dir))
    elif args.preset and args.text and args.out:
        dur, peak_db, rms_db, clipped = asyncio.run(synthesize_one(args.preset, args.text, args.out))
        print(f"Generated {args.out}: dur={dur:.2f}s peak={peak_db:.1f}dBFS rms={rms_db:.1f}dBFS clipped={clipped}")
    else:
        parser.error("Provide either --batch or (--preset, --text, --out).")


if __name__ == "__main__":
    main()
