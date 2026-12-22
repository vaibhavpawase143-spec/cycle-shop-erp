import json
import subprocess
import sys
from pathlib import Path

from gtts import gTTS

SCENES = {
    "mr": [
        (
            "01_intro",
            "नमस्कार! सायकल आणि ई-सायकल शोरूमसाठी खास बनवलेले CyclePro ERP मध्ये तुमचे स्वागत आहे. स्मार्ट बिलिंग, फ्रेम आणि बॅटरी ट्रॅकिंग, आणि ऑटोमॅटिक बॅकअप — सर्व काही एकाच ठिकाणी.",
        ),
        (
            "02_dashboard",
            "डॅशबोर्डवर आजची विक्री, उपलब्ध स्टॉक, आणि उधारीचा सारांश एका नजरेत दिसतो. डावीकडील सोपा मेनू गरजेनुसार कोलॅप्स करता येतो.",
        ),
        (
            "03_stock",
            "स्टॉक आणि फ्रेम नंबर विभागात प्रत्येक सायकल आणि ई-सायकलचा ब्रँड, मॉडेल साईज, फ्रेम नंबर आणि बॅटरी सिरियल नंबर अचूक जतन राहतो.",
        ),
        (
            "04_pos_customer",
            "आता F2 दाबून पी ओ एस बिलिंग उघडूया. ग्राहकाचे नाव आणि दहा अंकी मोबाईल नंबर टाकून ग्राहक त्वरित जोडता येतो.",
        ),
        (
            "05_pos_stock",
            "युनिफाईड सर्च मधून थेट स्टॉकमधील सायकल किंवा ई-सायकल निवडा. मॉडेल, साईज आणि जी एस टी आपोआप कॅल्क्युलेट होतात.",
        ),
        (
            "06_pos_payment",
            "स्मार्ट ऑटो-कॅश मुळे पूर्ण रक्कम रोखमध्ये तयार राहते. हवे असल्यास यूपीआय, उधार किंवा स्प्लिट पेमेंट एका क्लिकमध्ये बदलता येते.",
        ),
        (
            "07_pos_print",
            "F4 दाबताच सुंदर जी एस टी टॅक्स इनव्हॉइस तयार होते आणि एका क्लिकमध्ये A4 किंवा थर्मल प्रिंट घेता येते.",
        ),
        (
            "08_ledger_reports",
            "ग्राहकांची उधारी, पेमेंट इतिहास, आणि जी एस टी रिपोर्ट्स नेहमी अपडेट राहतात. वरच्या बारमधून ए ई एस २५६ एन्क्रिप्टेड गुगल ड्राईव्ह ऑटो-बॅकअप सुरक्षित चालतो.",
        ),
        (
            "09_outro",
            "आजच तुमचा ७ दिवसांचा मोफत ट्रायल सुरू करा किंवा लाईव्ह डेमोसाठी संपर्क साधा. 96993, 53648, 96042, 31760, किंवा 76660, 84107.",
        ),
    ],
    "en": [
        (
            "01_intro",
            "Welcome to CyclePro ERP, built specifically for bicycle and e-cycle showrooms. Smart P O S billing, frame and battery tracking, and automatic backup in one place.",
        ),
        (
            "02_dashboard",
            "On the dashboard, you see today's sales, live stock summary, and pending dues at a glance, with a clean collapsible sidebar.",
        ),
        (
            "03_stock",
            "In Stock and Frame Tracking, search any model to inspect brand, size, unique frame numbers, and e-cycle battery serials.",
        ),
        (
            "04_pos_customer",
            "Press F2 to open P O S Billing. Enter the customer's name and mandatory ten-digit mobile number in seconds.",
        ),
        (
            "05_pos_stock",
            "Pick an available cycle directly from live stock. Model, size, and G S T tax calculate automatically on one screen.",
        ),
        (
            "06_pos_payment",
            "Smart Auto-Cash pre-fills the full bill total. Switch between U P I, Credit Due, or split payments in a single click.",
        ),
        (
            "07_pos_print",
            "Press F4 to save and preview a clean G S T tax invoice ready for A4, A5, or thermal printing.",
        ),
        (
            "08_ledger_reports",
            "Customer Udhar dues, payment history, and G S T reports stay organized, while A E S two fifty six encrypted Google Drive auto-backup protects your data.",
        ),
        (
            "09_outro",
            "Start your seven-day free trial or reply DEMO for a live walkthrough. Call 96993, 53648, 96042, 31760, or 76660, 84107.",
        ),
    ],
}

VOICES = {
    "mr": ("mr", "co.in"),
    "en": ("en", "co.in"),
}


def ffprobe_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        text=True,
    ).strip()
    return float(out)


def synth_scene(tts_lang: str, tld: str, text: str, out_mp3: Path):
    gTTS(text=text, lang=tts_lang, tld=tld, slow=False).save(str(out_mp3))


def build_lang(lang: str, base_dir: Path):
    tts_lang, tld = VOICES[lang]
    lang_dir = base_dir / lang
    lang_dir.mkdir(parents=True, exist_ok=True)

    timings = {}
    padded_wavs = []

    for idx, (key, text) in enumerate(SCENES[lang]):
        raw_mp3 = lang_dir / f"{key}.mp3"
        wav_path = lang_dir / f"{key}.wav"
        synth_scene(tts_lang, tld, text, raw_mp3)
        dur = ffprobe_duration(raw_mp3)
        # Add clean breathing room (0.65s after voiceover)
        pad_dur = round(dur + 0.65, 3)
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(raw_mp3),
                "-af",
                "aresample=44100,apad=pad_dur=0.65",
                "-t",
                str(pad_dur),
                "-ac",
                "2",
                "-ar",
                "44100",
                str(wav_path),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        timings[key] = {"duration_sec": pad_dur, "voice_sec": round(dur, 3)}
        padded_wavs.append(wav_path)

    concat_list = lang_dir / "concat.txt"
    concat_list.write_text(
        "\n".join(f"file '{w.name}'" for w in padded_wavs), encoding="utf-8"
    )
    voice_full = lang_dir / "voice_full.wav"
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(concat_list),
            "-c",
            "copy",
            str(voice_full),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    total_dur = ffprobe_duration(voice_full)
    # Generate soft warm ambient pad and duck under voice + normalize loudness
    mix_m4a = lang_dir / "narration_mix.m4a"
    filter_complex = (
        f"[1:a]lowpass=f=480,volume=0.055[bg];"
        f"[bg][0:a]sidechaincompress=threshold=0.02:ratio=6:attack=40:release=350[bg_ducked];"
        f"[0:a][bg_ducked]amix=inputs=2:duration=first:dropout_transition=2,"
        f"loudnorm=I=-16:TP=-1.5:LRA=11[outa]"
    )
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(voice_full),
            "-f",
            "lavfi",
            "-t",
            f"{total_dur:.3f}",
            "-i",
            "sine=frequency=196:sample_rate=44100",
            "-filter_complex",
            filter_complex,
            "-map",
            "[outa]",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-ar",
            "44100",
            str(mix_m4a),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    (lang_dir / "timings.json").write_text(
        json.dumps({"lang": lang, "total_sec": round(total_dur, 3), "scenes": timings}, indent=2),
        encoding="utf-8",
    )
    print(f"[{lang}] Audio mix ready: {mix_m4a} ({total_dur:.2f}s)")


def main():
    base_dir = Path("scripts/.tmp-demo-audio")
    langs = sys.argv[1:] or ["mr", "en"]
    for lang in langs:
        build_lang(lang, base_dir)


if __name__ == "__main__":
    main()
